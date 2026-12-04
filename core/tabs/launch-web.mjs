// Opens Product Review as a web app, the same way on macOS and Windows (start-app.cmd / start-app.command call this):
// 1. a named session ("<session>" "<project>") is started WITHOUT a window (core/launch-session.mjs); without arguments NO session is started (shell only);
// 2. the entry (core/tabs/shell-web.mjs, ONE fixed port from core/tabs/shell-port.mjs, no fallback) is started detached when it is not running
//    (it survives this process and the terminal), or reused;
// 3. the default browser opens the entry page: http://product-review.local/ when the shared local-domains name answers, else http://<this machine's IP>:<port>/ (LAN on by default; login always required), or 127.0.0.1 with --local.
// Closing the browser tab changes nothing: the servers keep running; stop-app.cmd / stop-app.command stop them.
// Usage: node core/tabs/launch-web.mjs [--local|--lan] [--no-open] [session] [project]
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanProject, cleanSession, ensureSession } from "../launch-session.mjs";
import { shellBase, shellPort } from "./shell-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const entry = join(here, "shell-web.mjs");
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
let local = flag("--local"); flag("--lan");
const noOpen = flag("--no-open");
if (/^(1|true|yes)$/i.test(process.env.PR_LOCAL || "")) local = true;
const session = cleanSession(args[0]), project = cleanProject(args[1]);
// The friendly name (shared ..\local-domains, started by start-app.cmd): the servers started here accept it (merged with an existing value).
const domain = "product-review.local";
{
  const hosts = String(process.env.PR_ALLOWED_HOSTS || "").split(",").map((h) => h.trim()).filter(Boolean);
  if (!hosts.includes(domain)) process.env.PR_ALLOWED_HOSTS = [...hosts, domain].join(",");
}
for (const name of ["PR_SESSION", "PR_PROJECT", "PR_WORKSPACE", "PR_PORT"]) delete process.env[name];

const port = shellPort(root), api = shellBase(root);
const logs = join(root, "workspace", "logs");
mkdirSync(logs, { recursive: true });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const same = (a, b) => String(a || "").replace(/[\\/]+$/, "").toLowerCase() === String(b || "").replace(/[\\/]+$/, "").toLowerCase();
const fail = (text) => { console.error(text); process.exit(1); };
const portTaken = `Port ${port} (the fixed port of Product Review) is in use by another program. Close that program, then reopen.`;

async function getShell() {
  try {
    const a = await (await fetch(`${api}/api/shell`, { signal: AbortSignal.timeout(1500) })).json();
    if (a.service === "product-review-tabs" && same(a.root, root)) return a;
  } catch { /* not running */ }
  return null;
}
const portFree = (p) => new Promise((ok) => {
  const s = createServer();
  s.once("error", () => ok(false));
  s.listen(p, "0.0.0.0", () => s.close(() => ok(true)));
});

// No arguments = the shell only: no blank default session is created; the user picks a project (Open project) and THAT starts its session.
if (session || project) { try { await ensureSession(root, { session, project }); } catch (e) { fail(e.message); } }

let shell = await getShell();
if (shell && shell.ui !== "web") fail(`An old Product Review tab window is running on port ${port}. Close it, then reopen (stop-app).`);
if (shell && Boolean(shell.lan) === local) {
  const now = shell.lan ? "local network (default)" : "this computer only (--local)";
  console.warn(`Product Review is running in ${now} mode. Run stop-app, then reopen start-app${local ? " --local" : ""} to change the mode.`);
}
if (!shell) {
  if (!(await portFree(port))) fail(portTaken);
  const out = openSync(join(logs, "shell-web.log"), "w"), err = openSync(join(logs, "shell-web.err.log"), "w");
  let exitCode = null;
  const child = spawn(process.execPath, [entry, ...(local ? ["--local"] : [])], { cwd: root, detached: true, windowsHide: true, stdio: ["ignore", out, err] });
  child.once("exit", (c) => { exitCode = c ?? -1; }); child.once("error", () => { exitCode = -1; });
  closeSync(out); closeSync(err);
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline && exitCode === null && !(shell = await getShell())) await sleep(200);
  child.unref();
  if (!shell) fail(exitCode === 2 ? portTaken : `Could not open Product Review (port ${port}). See workspace/logs/shell-web.err.log.`);
}

// Select the named session's tab (local call, no login, no Origin; best effort).
if (session) { try { await fetch(`${api}/api/focus`, { method: "POST", body: JSON.stringify({ session }), signal: AbortSignal.timeout(1500) }); } catch { /* best effort */ } }

// The live entry decides the mode: in --local mode only loopback answers. Its own primary private IPv4 first; an older entry that does not report it
// is read from workspace/shell-address.json.
let open = `http://127.0.0.1:${port}/`;
if (shell.lan) {
  let primary = shell.primary || "";
  if (!primary) { try { primary = JSON.parse(readFileSync(join(root, "workspace", "shell-address.json"), "utf8")).urls?.[0] || ""; } catch { /* none */ } }
  if (primary && !primary.startsWith(`http://127.`)) open = primary;
}
// Prefer http://product-review.local/ (port-80 proxy of ..\local-domains) when it answers within ~8 s; otherwise the IP link above.
// Only where the helper exists (Windows install with ..\local-domains); other systems skip the wait.
if (shell.lan && existsSync(join(root, "..", "local-domains", "ensure-local-domains.ps1"))) {
  const answers = () => new Promise((ok) => {
    const r = httpRequest({ host: "127.0.0.1", port: 80, path: "/login", headers: { host: domain }, timeout: 2000 }, (res) => {
      res.resume(); ok(res.statusCode === 200);
    });
    r.on("error", () => ok(false)); r.on("timeout", () => { r.destroy(); ok(false); }); r.end();
  });
  const until = Date.now() + 8000;
  let ok = await answers();
  while (!ok && Date.now() < until) { await sleep(500); ok = await answers(); }
  if (ok) open = `http://${domain}/`;
}
const msg = `Product Review: ${open}` + (shell.lan ? "  (local network, login required; --local for this computer only)" : "  (--local, this computer only)");
console.log(msg);
try { appendFileSync(join(logs, "launch-web.log"), `${new Date().toISOString()} ${msg}\n`); } catch { /* log only */ }
if (!noOpen) {
  // Default browser: `start` on Windows, `open` on macOS, xdg-open elsewhere. Detached, so it never holds this process.
  const [cmd, cmdArgs] = process.platform === "win32" ? ["cmd.exe", ["/c", "start", "", open]] : process.platform === "darwin" ? ["open", [open]] : ["xdg-open", [open]];
  const b = spawn(cmd, cmdArgs, { detached: true, stdio: "ignore", windowsHide: true });
  b.on("error", () => console.warn(`Open a browser and go to ${open}`));
  b.unref();
}
