// Product Review as a web app: ONE fixed port (core/tabs/shell-port.mjs, 46119 for this install; PR_SHELL_PORT only for a test shell) is the
// single entry. It holds the login (core/tabs/kit/auth.mjs, always required), serves the UI (src/web), lists the live sessions as tabs, and
// reverse-proxies each session's API under /s/<session>/ (default session = /s/_default/). Session servers (src/mac/server.mjs) are not touched:
// they stay on their own loopback ports (47000-48019) and keep answering the agents, flow-pace.mjs, agent.ps1, launch.ps1 ... directly, no login.
// Default (2026-11-30): LAN mode ON, the server listens on 0.0.0.0 and the Host/Origin checks accept this machine's own IPv4 addresses plus
// 127.0.0.1 / localhost; the login always applies. `--local` (or PR_LOCAL=1) restricts it to loopback; `--lan` is accepted (the default).
// See RUNBOOK.md "Web app".
import { createServer, request as httpRequest } from "node:http";
import { connect } from "node:net";
import { execFile } from "node:child_process";
import { createSocket } from "node:dgram";
import { readFileSync, readdirSync, existsSync, statSync, writeFileSync, mkdirSync, createReadStream } from "node:fs";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { listSessions, sessionWorkspace, projectBusyBy, readJsonFile, SESSION_RE } from "../setup/session.mjs";
import { shellPort, shellBase, readTabsSettings, saveTabsSettings, startHeadlessSession } from "./shell-port.mjs";
import { COOKIE, clientIp, createAuth, lanIps, lanUrls, parseCookies, viaProxy } from "./kit/auth.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");
const web = join(root, "src", "web");
const workspace = join(root, "workspace");
const PORT = shellPort(root);
const SERVICE = "product-review-tabs"; // the name the session servers and launchers already look for (shellRunning in shell-port.mjs)
// The kit auth decides the mode: network ON by default, `--local` or PR_LOCAL=1 = loopback only, `--lan` accepted (no-op).
const auth = createAuth(workspace);
const isPrivate = (a) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a);
// Primary address = the private IPv4 of the interface that routes to the outside (a UDP connect sends nothing); else the first private one; else none.
async function primaryIp() {
  const all = lanIps();
  const routed = await new Promise((ok) => {
    let s; try { s = createSocket("udp4"); } catch { return ok(""); }
    const done = (v) => { try { s.close(); } catch {} ok(v); };
    s.once("error", () => done("")); setTimeout(() => done(""), 800);
    try { s.connect(9, "203.0.113.1", () => { try { done(s.address().address); } catch { done(""); } }); } catch { done(""); }
  });
  return [routed, ...all].find((a) => a && all.includes(a) && isPrivate(a)) || "";
}
async function addressSet() {
  if (!auth.lan) return { primary: "", urls: [], local: `http://127.0.0.1:${PORT}/` };
  const p = await primaryIp(), others = lanUrls(PORT).filter((u) => new URL(u).hostname !== p);
  return { primary: p ? `http://${p}:${PORT}/` : "", urls: [...(p ? [`http://${p}:${PORT}/`] : []), ...others], local: `http://127.0.0.1:${PORT}/` };
}
// Test only: PR_ONLY_SESSIONS="zz-verify,zz-verify2" lists and proxies just those sessions (a verification shell never touches the live ones).
const ONLY = process.env.PR_ONLY_SESSIONS ? new Set(process.env.PR_ONLY_SESSIONS.split(",")) : null;
const listLive = () => listSessions(root).filter((e) => !ONLY || ONLY.has(String(e.session || "")));

// ---------- who may talk to this server ----------
// auth.hostAllowed (kit): 127.0.0.1 / localhost always; in network mode also this machine's own IPv4 addresses (PR_ALLOWED_HOSTS = extra names).

// ---------- static files ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json; charset=utf-8", ".ico": "image/x-icon" };
// url prefix -> folder under src/web
const MOUNTS = [["/css/", "assets/css"], ["/js/", "assets/js"], ["/fonts/", "assets/fonts"], ["/vendor/", "assets/vendor"], ["/app/", "session"], ["/shell/", "shell"]];
const PUBLIC_FILES = new Set(["/login", "/icon.svg", "/star.svg", "/favicon.ico", "/icon.png", "/icon-32.png", "/icon-16.png", "/shell/login.js", "/app/ui.js"]);
const ICON_FILES = new Set(["icon.svg", "icon.png", "icon-32.png", "icon-16.png", "favicon.ico"]);
const isPublicStatic = (p) => PUBLIC_FILES.has(p) || p.startsWith("/css/") || p.startsWith("/js/") || p.startsWith("/fonts/") || p.startsWith("/vendor/");
function staticFile(p) {
  if (p === "/login") return join(web, "shell", "login.html");
  if (p === "/icon.svg") return join(web, "assets", "icon.svg");
  if (p === "/star.svg") return join(web, "assets", "icon.svg"); // old name, same icon
  if (p === "/favicon.ico" || p === "/icon.png" || p === "/icon-32.png" || p === "/icon-16.png") return join(web, "assets", p.slice(1));
  if (p === "/") return join(web, "shell", "shell.html");
  for (const [prefix, dir] of MOUNTS) if (p.startsWith(prefix)) { const base = join(web, dir), f = resolve(base, decodeURIComponent(p.slice(prefix.length))); return f.startsWith(base + sep) ? f : null; }
  return null;
}
const SEC = {
  "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "cache-control": "no-store",
  "content-security-policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
  "x-frame-options": "SAMEORIGIN",
};
const send = (res, status, data, extra = {}) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...SEC, ...extra }); res.end(JSON.stringify(data)); };
const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const readBody = (req, max = 4096) => new Promise((ok, no) => { let b = ""; req.on("data", (c) => { b += c; if (b.length > max) { no(bad("Body too large", 413)); req.destroy(); } }); req.on("end", () => { try { ok(JSON.parse(b || "{}")); } catch { no(bad("Invalid JSON")); } }); });
const api = async (res, fn) => { try { send(res, 200, await fn()); } catch (e) { send(res, e.status || 500, { error: String(e.message || e) }); } };

// ---------- projects and sessions (same data as the old tabs shell) ----------
const PROJECT_RE = /^[a-z0-9][a-z0-9-]{1,60}$/;
const projectsDir = join(root, "workspace", "projects");
const projectExists = (id) => PROJECT_RE.test(id) && existsSync(join(projectsDir, id, "project.json"));
function projectInfo(id) { try { return JSON.parse(readFileSync(join(projectsDir, id, "project.json"), "utf8").replace(/^﻿/, "")); } catch { return {}; } }
const projectNameOf = (id) => projectInfo(id).name || id;
function projectOf(e, live) {
  if (PROJECT_RE.test(e.project || "") && projectExists(e.project)) return e.project;
  if (e.session) return "";
  const last = String(readJsonFile(join(sessionWorkspace(root, "", {}), "config", "run-settings.json"), {}).lastProject || "");
  return projectExists(last) && !live.some((x) => x !== e && (x.project === last || x.session === last)) ? last : "";
}
const getJson = async (port, path, ms = 1500) => (await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(ms) })).json();
const portClosed = (port) => new Promise((ok) => {
  let s = null, settled = false;
  const done = (v) => { if (settled) return; settled = true; clearTimeout(timer); try { s?.destroy(); } catch {} ok(v); };
  const timer = setTimeout(() => done(false), 800);
  try { s = connect({ host: "127.0.0.1", port, family: 4 }); } catch { return done(false); }
  s.once("connect", () => done(false)); s.once("error", (e) => done(e.code === "ECONNREFUSED"));
});
const within = (promise, ms, fallback) => Promise.race([promise, new Promise((ok) => setTimeout(() => ok(fallback), ms))]);

const statuses = new Map();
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
  statuses.set(key, { ...(cur || { line: "", at: 0 }), busy: true });
  readStatus(t).then((s) => statuses.set(key, s ? { ...s, busy: false } : { ...(statuses.get(key) || {}), at: Date.now(), busy: false }));
}
const confirmed = new Set(), stopped = new Set();
async function liveTabs() {
  const live = listLive();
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
    return { ...t, state: st?.state || (t.running ? "running" : "idle"), status_line: st?.line || "", path: pathOf(t.session) };
  }));
  return rows.filter(Boolean).sort((a, b) => (a.stt - b.stt) || a.label.localeCompare(b.label));
}
const pathOf = (session) => `/s/${session || "_default"}/`;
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
function hasOwnWindow(t) {
  return new Promise((ok) => execFile("tasklist", ["/v", "/fo", "csv", "/nh", "/fi", "imagename eq powershell.exe"], { windowsHide: true, timeout: 8000 }, (err, out) => {
    if (err) return ok(true);
    const titles = String(out).split(/\r?\n/).map((l) => (l.match(/"([^"]*)"\s*$/) || [])[1] || "");
    const re = new RegExp(`^Product Review\\W+(#${Number(t.stt)}\\W|${t.session.replace(/[^a-z0-9-]/g, "")}$)`);
    ok(titles.some((x) => re.test(x)));
  }));
}
const quitSession = (port) => new Promise((ok) => {
  const r = httpRequest({ host: "127.0.0.1", port, path: "/api/quit", method: "POST", timeout: 3000 }, (res) => { res.resume(); ok(res.statusCode === 200); });
  r.on("error", () => ok(false)); r.on("timeout", () => { r.destroy(); ok(false); }); r.end();
});
// The tab list is built in the background (a busy session can take seconds to answer /api/root) and served from the last snapshot, so the
// page never waits on a session and never holds one of the browser's few connections to this host while it does.
let snapshot = null, snapshotBusy = false;
async function refreshSnapshot() {
  if (snapshotBusy) return; snapshotBusy = true;
  try { snapshot = { tabs: await liveTabs(), at: Date.now() }; } catch { /* keep the last one */ } finally { snapshotBusy = false; }
}
async function snapshotTabs() { if (!snapshot) await within(refreshSnapshot().then(() => null), 6000, null); return snapshot ? snapshot.tabs : []; }
setInterval(refreshSnapshot, 2500).unref(); refreshSnapshot();
let focusNext = null;
const starting = new Map();

// ---------- reverse proxy: /s/<session>/<rest> -> http://127.0.0.1:<session port>/<rest> ----------
let regCache = { at: 0, list: [] };
const liveEntry = (session) => {
  if (Date.now() - regCache.at > 1500) regCache = { at: Date.now(), list: listLive() };
  const e = regCache.list.find((x) => String(x.session || "") === session);
  const port = Number(e?.port);
  return e && Number.isInteger(port) && port >= 1024 && port <= 65535 ? { ...e, port } : null;
};
// Headers that must not cross: the shell's cookie, the browser's Origin/Referer (the session sees a local tool, as today), hop-by-hop ones.
const DROP_REQ = new Set(["host", "cookie", "origin", "referer", "connection", "keep-alive", "proxy-connection", "upgrade", "x-forwarded-for", "x-forwarded-host", "forwarded", "sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest"]);
const DROP_RES = new Set(["content-security-policy", "x-frame-options", "set-cookie", "connection", "keep-alive", "transfer-encoding"]);
const BLOCKED_THROUGH_PROXY = new Set(["/api/quit"]); // a browser tab never stops a session server; "Dừng phiên" / stop-app do it with their own checks
function proxy(req, res, session, rest, search) {
  const e = liveEntry(session);
  if (!e) return send(res, 502, { error: "Phiên này không còn chạy." });
  if (BLOCKED_THROUGH_PROXY.has(rest)) return send(res, 403, { error: "Không dùng được qua trình duyệt." });
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQ.has(k)) headers[k] = v;
  headers.host = `127.0.0.1:${e.port}`;
  const up = httpRequest({ host: "127.0.0.1", port: e.port, path: rest + search, method: req.method, headers }, (r) => {
    const out = {};
    for (const [k, v] of Object.entries(r.headers)) if (!DROP_RES.has(k)) out[k] = v;
    Object.assign(out, { "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "content-security-policy": SEC["content-security-policy"], "x-frame-options": "SAMEORIGIN" });
    res.writeHead(r.statusCode || 502, out);
    r.pipe(res);
  });
  up.on("error", () => { if (!res.headersSent) send(res, 502, { error: "Phiên không trả lời." }); else res.destroy(); });
  res.on("close", () => { if (!res.writableEnded) up.destroy(); });
  req.pipe(up);
}

// ---------- the server ----------
const server = createServer(async (req, res) => {
  const hostHeader = String(req.headers.host || "").toLowerCase();
  if (!auth.hostAllowed(hostHeader)) { res.writeHead(403, { "content-type": "application/json" }); return res.end('{"error":"Host not allowed"}'); }
  const url = new URL(req.url, "http://localhost"), path = url.pathname;
  const ip = clientIp(req), loopback = ip === "::1" || ip.startsWith("127."), origin = req.headers.origin;
  const unsafe = req.method !== "GET" && req.method !== "HEAD";
  // Same-origin on every state-changing request. No Origin = a local tool (launcher, PowerShell, Node) on loopback, never a browser, never behind a proxy.
  let localTool = false;
  if (unsafe) {
    if (origin) { let ok = false; try { ok = new URL(origin).host.toLowerCase() === hostHeader; } catch { /* refused below */ } if (!ok) return send(res, 403, { error: "Cross-origin refused" }); }
    else { localTool = loopback && !req.headers["sec-fetch-site"] && !viaProxy(req); if (!localTool) return send(res, 403, { error: "Cross-origin refused" }); }
  }
  const authed = auth.validCookie(parseCookies(req.headers.cookie)[COOKIE]);
  try {
    // ----- local plumbing (no login, loopback and no Origin only; the launchers and the sessions use these) -----
    if (path === "/api/shell" && req.method === "GET" && loopback && !viaProxy(req)) return send(res, 200, { service: SERVICE, root, pid: process.pid, port: PORT, ui: "web", lan: auth.lan });
    if (path === "/api/focus" && req.method === "POST" && localTool) { const s = String((await readBody(req)).session ?? "").toLowerCase(); if (s && !SESSION_RE.test(s)) return send(res, 400, { error: "Tên phiên không hợp lệ." }); focusNext = s; return send(res, 200, { ok: true }); }
    if ((path === "/api/quit" || path === "/shell/api/quit") && req.method === "POST" && localTool) { send(res, 200, { ok: true }); setTimeout(() => process.exit(0), 100); return; }
    if (path === "/shell/api/quit-all" && req.method === "POST" && localTool) return quitAll(res);

    // ----- login -----
    if (path === "/shell/api/state" && req.method === "GET") return send(res, 200, { lan: auth.lan, authed, defaultPassword: authed && auth.usingDefault() });
    if (path === "/shell/api/login" && req.method === "POST") return api(res, async () => {
      if (auth.throttled("login", ip)) throw bad("Too many attempts. Wait a minute.", 429);
      const b = await readBody(req);
      if (!auth.checkPassword(b.password ?? "")) { auth.recordFailure("login", ip); throw bad("Wrong password.", 401); }
      res.setHeader("Set-Cookie", auth.cookieHeader(auth.makeCookie(), 12 * 3600));
      return { ok: true };
    });
    if (path === "/shell/api/logout" && req.method === "POST") { if (authed) auth.invalidateSessions(); res.setHeader("Set-Cookie", auth.cookieHeader("", 0)); return send(res, 200, { ok: true }); }
    if (!authed) {
      if (path.startsWith("/shell/api/") || path.startsWith("/s/") || path.startsWith("/api/")) return send(res, 401, { error: "Login required" });
      if (!(req.method === "GET" && isPublicStatic(path))) { const next = path === "/" || path === "/login.html" ? "" : `?next=${encodeURIComponent(path + url.search)}`; res.writeHead(302, { location: "/login" + next, ...SEC }); return res.end(); }
    }
    // /login.html is the old address of /login; a signed-in user does not need the login page.
    if (req.method === "GET" && path === "/login.html") { res.writeHead(301, { location: "/login" + url.search, ...SEC }); return res.end(); }
    if (req.method === "GET" && path === "/login" && authed) { res.writeHead(302, { location: "/", ...SEC }); return res.end(); }

    // ----- shell APIs -----
    if (path === "/shell/api/password" && req.method === "POST") return api(res, async () => {
      if (auth.throttled("password", ip)) throw bad("Too many attempts. Wait a minute.", 429);
      const b = await readBody(req);
      if (!auth.checkPassword(b.current ?? "")) { auth.recordFailure("password", ip); throw bad("Current password is wrong.", 401); }
      try { auth.setPassword(b.next ?? ""); } catch (e) { throw bad(e.message); }
      res.setHeader("Set-Cookie", auth.cookieHeader(auth.makeCookie(), 12 * 3600));
      return { ok: true };
    });
    if (path === "/shell/api/network" && req.method === "GET") return send(res, 200, { lan: auth.lan, host: auth.host, port: PORT, defaultPassword: auth.usingDefault(), ...(await addressSet()) });
    if (path === "/shell/api/tabs" && req.method === "GET") {
      const tabs = await snapshotTabs();
      let focus = null;
      if (focusNext !== null && tabs.some((t) => t.session === focusNext)) { focus = focusNext; focusNext = null; }
      return send(res, 200, { tabs, focus, starting: [...starting.keys()], settings: readTabsSettings(root) });
    }
    if (path === "/shell/api/projects" && req.method === "GET") return send(res, 200, { projects: projectChoices(await liveTabs()) });
    if (path === "/shell/api/settings" && req.method === "POST") { const b = await readBody(req); saveTabsSettings(root, { openInTabs: b.openInTabs === true }); return send(res, 200, readTabsSettings(root)); }
    if (path === "/shell/api/focus" && req.method === "POST") {
      const s = String((await readBody(req)).session ?? "").toLowerCase();
      if (s && !SESSION_RE.test(s)) return send(res, 400, { error: "Tên phiên không hợp lệ." });
      focusNext = s; return send(res, 200, { ok: true });
    }
    if (path === "/shell/api/open" && req.method === "POST") {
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
    if (path === "/shell/api/stop" && req.method === "POST") {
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

    // ----- one session: its pages and its API -----
    const m = /^\/s\/([^/]+)(\/.*)?$/.exec(path);
    if (m) {
      const name = decodeURIComponent(m[1]), session = name === "_default" ? "" : name;
      if (session && !SESSION_RE.test(session)) return send(res, 404, { error: "Phiên không hợp lệ." });
      if (m[2] === undefined) { res.writeHead(302, { location: `/s/${m[1]}/${url.search}`, ...SEC }); return res.end(); }
      const rest = m[2];
      if (req.method === "GET" && rest === "/") return sendFile(res, join(web, "session", "index.html"));
      if (req.method === "GET" && rest === "/setup") return sendFile(res, join(web, "session", "setup.html"));
      return proxy(req, res, session, rest, url.search);
    }

    // ----- static -----
    if (req.method === "GET") {
      const f = staticFile(path);
      if (f && existsSync(f) && statSync(f).isFile()) return sendFile(res, f);
    }
    send(res, 404, { error: "Not found" });
  } catch (e) { send(res, e.status || 500, { error: String(e.message || e) }); }
});
function sendFile(res, file) {
  const type = TYPES[extname(file).toLowerCase()];
  if (!type) return send(res, 404, { error: "Not found" });
  res.writeHead(200, { "content-type": type, ...SEC, ...(extname(file) === ".woff2" || ICON_FILES.has(basename(file)) ? { "cache-control": "public, max-age=86400" } : {}) });
  createReadStream(file).pipe(res);
}

// stop-app.cmd: stop the sessions that run without a window of their own, then this server. Refused while any session runs.
async function quitAll(res) {
  const tabs = await liveTabs();
  const states = await Promise.all(tabs.map(async (t) => ({ t, st: await readStatus(t) })));
  const busy = states.filter((x) => !x.st || x.st.active).map((x) => x.t.label + (x.st ? " (đang chạy)" : " (không đọc được trạng thái)"));
  if (busy.length) return send(res, 409, { error: "Chưa dừng: " + busy.join(", ") + ". Dừng lượt chạy trước, hoặc dừng phiên trong tab." });
  const stoppedList = [], kept = [];
  for (const { t } of states) {
    if (await hasOwnWindow(t)) { kept.push(t.label); continue; }
    if (await quitSession(t.port)) stoppedList.push(t.label); else kept.push(t.label);
  }
  send(res, 200, { ok: true, stopped: stoppedList, kept });
  setTimeout(() => process.exit(0), 200);
}

server.once("error", async (e) => {
  // Fixed port, no fallback. This install's own shell already there = nothing to do; anything else on the port = say so and exit 2.
  if (e.code === "EADDRINUSE") {
    try { const j = await (await fetch(`${shellBase(root)}/api/shell`, { signal: AbortSignal.timeout(1500) })).json(); if (j.service === SERVICE && j.root === root) { console.log(`Product Review đã chạy trên cổng ${PORT}.`); process.exit(0); } } catch {}
    console.error(`Cổng ${PORT} (cổng cố định của Product Review) đang bị chương trình khác dùng. Đóng chương trình đó rồi mở lại start-app.cmd.`);
    process.exit(2);
  }
  throw e;
});
server.listen(PORT, auth.host, async () => {
  const a = await addressSet();
  try {
    mkdirSync(workspace, { recursive: true });
    const f = join(workspace, "shell-address.json"); let old = {}; try { old = JSON.parse(readFileSync(f, "utf8")); } catch {}
    writeFileSync(f, JSON.stringify({ ...old, service: SERVICE, port: PORT, root, lan: auth.lan, urls: [...a.urls, a.local] }));
  } catch {}
  console.log(`Product Review: ${a.primary || a.local}${auth.lan ? "  (LAN mode, login required)" : "  (--local, loopback only)"}`);
  for (const u of [...a.urls, a.local]) console.log(`  ${u}`);
});
