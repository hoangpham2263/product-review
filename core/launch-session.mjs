// Starts (or reuses) ONE session's server (src/mac/server.mjs) with no window, the same way on macOS and Windows. Used by the entry
// (core/tabs/shell-web.mjs "Mở dự án" / "Mở phiên mới") and by core/tabs/launch-web.mjs (start-app.cmd / start-app.command).
// The server is started detached (it survives the caller), its output goes to <session workspace>/logs/server-<port>.log / .err.log,
// and <session workspace>/server-address.json = {root, service, session, port} is written (Vaniecom Hub reads workspace/server-address.json).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const SESSION_NAME_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
export const PROJECT_NAME_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const same = (a, b) => String(a || "").replace(/[\\/]+$/, "").toLowerCase() === String(b || "").replace(/[\\/]+$/, "").toLowerCase();

export const cleanSession = (s) => { s = String(s ?? "").trim().toLowerCase(); return SESSION_NAME_RE.test(s) ? s : ""; };
export const cleanProject = (p) => { p = String(p ?? "").trim().toLowerCase(); return PROJECT_NAME_RE.test(p) ? p : ""; };

// The port src/mac/server.mjs picks for this folder and session (BASE_PORT there); the server may move up to 20 ports when one is taken.
export const sessionBasePort = (root, session) => 47000 + (parseInt(createHash("sha1").update(root + (session ? "|" + session : "")).digest("hex").slice(0, 6), 16) % 1000);
export const sessionWorkspaceDir = (root, session) => (session ? join(root, "workspace-sessions", session) : join(root, "workspace"));

async function getRoot(port) {
  try { return await (await fetch(`http://127.0.0.1:${port}/api/root`, { signal: AbortSignal.timeout(2000) })).json(); } catch { return null; }
}
const isOurs = (a, root, session) => !!a && same(a.root, root) && a.service === "product-review" && a.protocol === 1 && String(a.session || "") === session;
const portFree = (port) => new Promise((ok) => {
  const s = createServer();
  s.once("error", () => ok(false));
  s.listen(port, "127.0.0.1", () => s.close(() => ok(true)));
});

async function selectPort(root, session, base, addressFile) {
  try {
    const saved = JSON.parse(readFileSync(addressFile, "utf8").replace(/^﻿/, ""));
    if (same(saved.root, root) && saved.service === "product-review" && String(saved.session || "") === session && saved.port >= base && saved.port <= base + 20 && isOurs(await getRoot(saved.port), root, session)) return Number(saved.port);
  } catch { /* no usable address file */ }
  let firstFree = 0;
  for (let p = base; p <= base + 20; p++) {
    if (await portFree(p)) { if (!firstFree) firstFree = p; continue; }
    if (isOurs(await getRoot(p), root, session)) return p;
  }
  if (firstFree) return firstFree;
  throw new Error("No free port found for Product Review. Close the old sessions, then reopen.");
}

// Resolves { port, started } once the session's server answers; throws with a Vietnamese message otherwise.
export async function ensureSession(root, { session = "", project = "", node = process.execPath } = {}) {
  root = resolve(root);
  session = cleanSession(session); project = cleanProject(project);
  const entry = join(root, "src", "mac", "server.mjs");
  const workspace = sessionWorkspaceDir(root, session), logs = join(workspace, "logs");
  mkdirSync(logs, { recursive: true });
  const addressFile = join(workspace, "server-address.json");
  const env = { ...process.env, PR_SESSION: session, PR_PROJECT: project, PR_WORKSPACE: workspace };
  delete env.PR_PORT;
  let base = sessionBasePort(root, session);
  for (let attempt = 0; attempt < 3; attempt++) {
    const port = await selectPort(root, session, base, addressFile);
    if (isOurs(await getRoot(port), root, session)) { saveAddress(addressFile, root, session, port); return { port, started: false }; }
    const out = join(logs, `server-${port}.log`), err = join(logs, `server-${port}.err.log`);
    for (const f of [out, err]) { try { if (existsSync(f) && statSync(f).size > 1048576) renameSync(f, f.replace(/\.log$/, ".old.log")); } catch { /* keep appending */ } }
    const fo = openSync(out, "a"), fe = openSync(err, "a");
    let exited = false;
    const child = spawn(node, [entry], { cwd: root, env: { ...env, PR_PORT: String(port) }, detached: true, windowsHide: true, stdio: ["ignore", fo, fe] });
    child.once("exit", () => { exited = true; }); child.once("error", () => { exited = true; });
    closeSync(fo); closeSync(fe);
    const deadline = Date.now() + 20000;
    let ready = false;
    while (Date.now() < deadline) {
      if (isOurs(await getRoot(port), root, session)) { ready = true; break; }
      if (exited) break;
      await sleep(250);
    }
    if (ready) { child.unref(); saveAddress(addressFile, root, session, port); return { port, started: true }; }
    // Not this launcher's to leave running: a server that never answered is stopped. One that exited because the same session already runs
    // there is found by the next round.
    if (!exited) { try { child.kill(); } catch { /* gone */ } }
    child.unref();
    if (!exited || attempt === 2) base = port + 1;
  }
  throw new Error(`Could not open session "${session || "default"}". See ${join(logs, "server-<port>.err.log")}.`);
}
function saveAddress(file, root, session, port) {
  try {
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ root, service: "product-review", session, port }));
    renameSync(tmp, file);
  } catch { /* best effort, as before */ }
}

// Run directly: node core/launch-session.mjs [session] [project]
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  ensureSession(resolve(here, ".."), { session: process.argv[2], project: process.argv[3] })
    .then((r) => console.log(JSON.stringify(r)), (e) => { console.error(e.message); process.exit(1); });
}
