// The "one window with tabs" shell: one page with a tab bar, one tab per live session of the registry (core/setup/session.mjs), each tab =
// that session's own UI in an iframe on its own http://127.0.0.1:<port>/. Loopback only, one fixed port (core/tabs/shell-port.mjs).
// Started by core/tabs/launch-tabs.ps1 (start-tabs.cmd); POST /api/quit (the window closing) stops only this server.
// What it does with sessions (never with a run): reads the registry and each session's own state (its chosen project, its run status, GET
// only); "+" starts a project's session WITHOUT a window (core/launch.ps1 -Headless, the normal start code); "Dừng phiên" stops an IDLE,
// windowless, non-default session through its own /api/quit (the same call its window makes when closed). It never writes the registry or a lock.
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { execFile } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { listSessions, sessionWorkspace, projectBusyBy, readJsonFile, SESSION_RE } from "../setup/session.mjs";
import { shellPort, shellOrigin, shellBase, readTabsSettings, saveTabsSettings, startHeadlessSession } from "./shell-port.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const PORT = shellPort(root);
const ORIGIN = shellOrigin(root);
const SERVICE = "product-review-tabs";
const FILES = { "/": ["shell.html", "text/html"], "/shell.js": ["shell.js", "text/javascript"], "/shell.css": ["shell.css", "text/css"], "/star.svg": ["../../src/mac/ui/star.svg", "image/svg+xml"],
  "/app.css": ["../../src/mac/ui/app.css", "text/css"] }; // the app's own stylesheet, one source: the shell looks like the app

// Only this machine, by the names a loopback client uses: a page of another site that resolves its own name to 127.0.0.1 (DNS rebinding)
// sends its own Host and is refused; a browser request from another origin is refused too (no Origin = curl / PowerShell / Node: allowed).
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const allowed = (req) => HOSTS.has(String(req.headers.host || "").toLowerCase()) && (!req.headers.origin || req.headers.origin === ORIGIN || req.headers.origin === shellBase(root));

const PROJECT_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const projectsDir = join(root, "workspace", "projects");
const projectExists = (id) => PROJECT_RE.test(id) && existsSync(join(projectsDir, id, "project.json"));
function projectInfo(id) { try { return JSON.parse(readFileSync(join(projectsDir, id, "project.json"), "utf8").replace(/^﻿/, "")); } catch { return {}; } }
const projectNameOf = (id) => projectInfo(id).name || id;

// The project a session works on, from its own state: the focus in the registry (the Dự án popup's choice, what its "Đang mở" line shows).
// The default session starts without a focus, so for it only: the project last picked in its Dự án popup (lastProject in its own
// run-settings.json, read straight from the file), unless another live session holds that project. Other sessions never use lastProject:
// their run-settings.json starts as a copy of the default session's, so its lastProject may not be theirs. Re-read on every list, so a
// switch inside the tab shows within one refresh.
function projectOf(e, live) {
  if (PROJECT_RE.test(e.project || "") && projectExists(e.project)) return e.project;
  if (e.session) return "";
  const last = String(readJsonFile(join(sessionWorkspace(root, "", {}), "config", "run-settings.json"), {}).lastProject || "");
  return projectExists(last) && !live.some((x) => x !== e && (x.project === last || x.session === last)) ? last : "";
}

const send = (res, status, data) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(data)); };
const readBody = (req) => new Promise((ok) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > 4096) req.destroy(); }); req.on("end", () => { try { ok(JSON.parse(b || "{}")); } catch { ok({}); } }); });
const getJson = async (port, path, ms = 1500) => (await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(ms) })).json();

// A closed port is refused at once, even when the session is too busy to answer HTTP quickly: a session that stopped loses its tab
// without waiting for its pid to leave the registry (a quitting server can take a while to exit).
// The time limit is a plain timer, not the socket's idle timeout, so the answer always comes (unknown = not closed).
const portClosed = (port) => new Promise((ok) => {
  let s = null, settled = false;
  const done = (v) => { if (settled) return; settled = true; clearTimeout(timer); try { s?.destroy(); } catch {} ok(v); };
  const timer = setTimeout(() => done(false), 800);
  try { s = connect({ host: "127.0.0.1", port, family: 4 }); } catch { return done(false); }
  s.once("connect", () => done(false)); s.once("error", (e) => done(e.code === "ECONNREFUSED"));
});
// Never let one slow session hold the whole tab list: after ms the fallback answer is used.
const within = (promise, ms, fallback) => Promise.race([promise, new Promise((ok) => setTimeout(() => ok(fallback), ms))]);

// Run status per session, from its existing APIs (GET /api/agent/status: Claude/Antigravity runs; GET /api/run: the classic run), polled
// lightly in the background (every ~5 s per session, never awaited by the tab list). state: running | done | error | stopped | idle.
const statuses = new Map(); // session|pid -> { state, line, at, busy }
const STATE_WORD = { running: "Đang chạy", done: "Xong", error: "Lỗi", stopped: "Đã dừng", idle: "Chưa chạy" };
async function readStatus(t) {
  const [a, r] = await Promise.all([getJson(t.port, "/api/agent/status").catch(() => null), getJson(t.port, "/api/run").catch(() => null)]);
  if (!a && !r) return null;
  let state = "idle", text = "";
  if (a?.active || r?.running || t.running) { state = "running"; text = a?.active ? a.last_text : ""; }
  else if (a && a.status === "failed") { state = "error"; text = a.error || a.last_text; }
  else if (a && a.status === "stopped") { state = "stopped"; text = a.error || a.last_text; }
  else if (a && a.status === "done") { state = "done"; text = a.last_text; }
  else if (r?.done) { state = r.stopped ? "stopped" : r.exitCode ? "error" : "done"; }
  return { state, line: (STATE_WORD[state] + (text ? " · " + String(text).replace(/\s+/g, " ").trim() : "")).slice(0, 200), at: Date.now(), active: state === "running" };
}
function pollStatus(t, key) {
  const cur = statuses.get(key);
  if (cur && (cur.busy || Date.now() - cur.at < 5000)) return;
  statuses.set(key, { ...(cur || { line: "", at: 0 }), busy: true }); // no state until the first answer: the registry's running flag stands in
  readStatus(t).then((s) => statuses.set(key, s ? { ...s, busy: false } : { ...(statuses.get(key) || {}), at: Date.now(), busy: false }));
}

// Live tabs: registry entries whose pid is alive (listSessions) and whose port answered /api/root ONCE with that pid and session (as
// liveSessions in src/mac/server.mjs). The answer is remembered per session|pid|port, so a session busy loading never loses its tab;
// it goes when the registry drops it, its port is closed, or it was stopped from here.
const confirmed = new Set(), stopped = new Set();
async function liveTabs() {
  const live = listSessions(root);
  const keys = new Set(live.map((e) => `${e.session}|${e.pid}|${e.port}`));
  for (const k of confirmed) if (!keys.has(k)) confirmed.delete(k);
  for (const k of stopped) if (!keys.has(k)) stopped.delete(k);
  for (const k of statuses.keys()) if (!live.some((e) => `${e.session}|${e.pid}` === k)) statuses.delete(k);
  const rows = await Promise.all(live.map(async (e) => {
    const port = Number(e.port), key = `${e.session}|${e.pid}|${e.port}`;
    if (!Number.isInteger(port) || port < 1024 || port > 65535 || stopped.has(key)) return null;
    if (!confirmed.has(key)) {
      try {
        const j = await within(getJson(port, "/api/root", 2500), 3000, null);
        if (!j || j.service !== "product-review" || j.pid !== e.pid || String(j.session || "") !== String(e.session || "")) return null;
        confirmed.add(key);
      } catch { return null; }
    } else if (await within(portClosed(port), 1000, false)) { confirmed.delete(key); return null; }
    const project = projectOf(e, live), project_name = project ? projectNameOf(project) : "";
    const t = { session: e.session || "", label: `#${e.stt || "?"} ${project_name || e.session || "mặc định"}`, stt: e.stt || 0, port, pid: e.pid, project, project_name, profile_label: e.profile_label || "", running: !!e.running };
    pollStatus(t, `${t.session}|${t.pid}`);
    const st = statuses.get(`${t.session}|${t.pid}`);
    return { ...t, state: st?.state || (t.running ? "running" : "idle"), status_line: st?.line || "" };
  }));
  return rows.filter(Boolean).sort((a, b) => (a.stt - b.stt) || a.label.localeCompare(b.label));
}

// The projects "+" can open: every folder of workspace/projects with a project.json, and which live session holds it (its window or
// tab, or a run lock). A project is locked to ONE live session: a held one is focused, never opened twice.
function projectChoices(tabs) {
  let names = []; try { names = readdirSync(projectsDir); } catch { return []; }
  return names.filter(projectExists).map((id) => {
    const info = projectInfo(id);
    const tab = tabs.find((t) => t.project === id) || tabs.find((t) => t.session === id);
    let holder = tab ? tab.session : null;
    if (holder === null) { const b = projectBusyBy(root, id, "\u0000", -1); if (b) holder = b.session; }
    return { id, name: info.name || id, site: info.site || "", holder, holder_label: tab ? tab.label : holder !== null ? (holder || "mặc định") : "" };
  }).sort((a, b) => a.name.localeCompare(b.name));
}

// A session that has its own window (core/launch.ps1, title "Product Review · #<stt> · ..."): stopping its server from here would leave
// that window blank, so the shell does not stop it. Read from the window titles of the launcher processes.
function hasOwnWindow(t) {
  return new Promise((ok) => execFile("tasklist", ["/v", "/fo", "csv", "/nh", "/fi", "imagename eq powershell.exe"], { windowsHide: true, timeout: 8000 }, (err, out) => {
    if (err) return ok(true); // unknown: be safe, do not stop
    const titles = String(out).split(/\r?\n/).map((l) => (l.match(/"([^"]*)"\s*$/) || [])[1] || "");
    // tasklist writes in the console code page, so "·" may arrive garbled: match it as any non-word run
    const re = new RegExp(`^Product Review\\W+(#${Number(t.stt)}\\W|${t.session.replace(/[^a-z0-9-]/g, "")}$)`);
    ok(titles.some((x) => re.test(x)));
  }));
}
// The session's own /api/quit, sent from here (no Origin header), as its window does when it closes.
const quitSession = (port) => new Promise((ok) => {
  const r = httpRequest({ host: "127.0.0.1", port, path: "/api/quit", method: "POST", timeout: 3000 }, (res) => { res.resume(); ok(res.statusCode === 200); });
  r.on("error", () => ok(false)); r.on("timeout", () => { r.destroy(); ok(false); }); r.end();
});

let focusNext = null; // a session whose tab should be selected as soon as it is listed (null = none)
const starting = new Map(); // project -> time "+" started it (one start per project at a time)

const server = createServer(async (req, res) => {
  if (!allowed(req)) { res.writeHead(403); return res.end(); }
  // The shell is never framed itself; it may frame only loopback pages (the session servers).
  res.setHeader("content-security-policy", "default-src 'self'; img-src 'self' data:; frame-src http://127.0.0.1:* http://*.localhost:*; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader("x-content-type-options", "nosniff");
  const path = new URL(req.url, "http://localhost").pathname;
  try {
    if (path === "/api/shell") return send(res, 200, { service: SERVICE, root, pid: process.pid, port: PORT });
    if (path === "/api/tabs" && req.method === "GET") {
      const tabs = await liveTabs();
      let focus = null;
      if (focusNext !== null && tabs.some((t) => t.session === focusNext)) { focus = focusNext; focusNext = null; }
      return send(res, 200, { tabs, focus, starting: [...starting.keys()], settings: readTabsSettings(root) });
    }
    if (path === "/api/projects" && req.method === "GET") return send(res, 200, { projects: projectChoices(await liveTabs()) });
    if (path === "/api/settings" && req.method === "POST") { const b = await readBody(req); saveTabsSettings(root, { openInTabs: b.openInTabs === true }); return send(res, 200, readTabsSettings(root)); }
    if (path === "/api/focus" && req.method === "POST") {
      const s = String((await readBody(req)).session ?? "").toLowerCase();
      if (s && !SESSION_RE.test(s)) return send(res, 400, { error: "Tên phiên không hợp lệ." });
      focusNext = s; return send(res, 200, { ok: true });
    }
    // "+": open a project's session as a tab (no window). Held by a live session = select that tab instead.
    if (path === "/api/open" && req.method === "POST") {
      const id = String((await readBody(req)).project || "").toLowerCase();
      if (!projectExists(id)) return send(res, 400, { error: "Chọn một dự án có sẵn." });
      if (process.platform !== "win32") return send(res, 400, { error: "Mở phiên trong tab chỉ có trên Windows." });
      const p = projectChoices(await liveTabs()).find((x) => x.id === id);
      if (p && p.holder !== null) { focusNext = p.holder; return send(res, 200, { ok: true, focus: p.holder }); }
      if (Date.now() - (starting.get(id) || 0) < 30000) return send(res, 200, { ok: true, starting: id });
      starting.set(id, Date.now()); setTimeout(() => starting.delete(id), 30000);
      startHeadlessSession(root, id, id);
      focusNext = id;
      return send(res, 200, { ok: true, starting: id });
    }
    // "Dừng phiên" of the close-tab dialog: only an idle, windowless, non-default session; checked again here, live, right before.
    if (path === "/api/stop" && req.method === "POST") {
      const b = await readBody(req);
      const t = (await liveTabs()).find((x) => x.session === String(b.session ?? "") && x.pid === Number(b.pid));
      if (!t) return send(res, 200, { ok: true, gone: true });
      if (!t.session) return send(res, 409, { error: "Phiên mặc định không dừng từ cửa sổ tab." });
      const st = await readStatus(t);
      if (!st || st.active) return send(res, 409, { error: st ? "Phiên đang chạy: bấm Dừng trong tab trước." : "Không đọc được trạng thái phiên, nên chưa dừng." });
      if (await hasOwnWindow(t)) return send(res, 409, { error: "Phiên này có cửa sổ riêng: đóng cửa sổ đó để dừng phiên." });
      if (!(await quitSession(t.port))) return send(res, 500, { error: "Phiên không nhận lệnh dừng." });
      stopped.add(`${t.session}|${t.pid}|${t.port}`); confirmed.delete(`${t.session}|${t.pid}|${t.port}`);
      return send(res, 200, { ok: true });
    }
    if (path === "/api/quit" && req.method === "POST") { send(res, 200, { ok: true }); setTimeout(() => process.exit(0), 100); return; }
    const f = FILES[path];
    if (!f || req.method !== "GET") { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": `${f[1]}; charset=utf-8`, "cache-control": "no-store" });
    res.end(readFileSync(join(here, f[0])));
  } catch (e) { send(res, 500, { error: String(e.message || e) }); }
});
server.once("error", async (e) => {
  // Already running for this install: nothing to do (the launcher shows its window). Anything else on the port: exit 2, the launcher says so.
  if (e.code === "EADDRINUSE") {
    try { const j = await (await fetch(`${shellBase(root)}/api/shell`, { signal: AbortSignal.timeout(1500) })).json(); if (j.service === SERVICE && j.root === root) process.exit(0); } catch {}
    console.error(`Cổng ${PORT} đang bị chương trình khác dùng.`);
    process.exit(2);
  }
  throw e;
});
server.listen(PORT, "127.0.0.1", () => console.log(`Product Review tabs: ${ORIGIN}/`));
