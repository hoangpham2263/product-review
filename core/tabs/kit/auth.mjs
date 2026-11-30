// Access control. The UI and every API route ALWAYS need a login (localhost and LAN alike).
// Default bind 0.0.0.0 (local network ON); `--local` (or localEnv=1) restricts to 127.0.0.1; <hostEnv> overrides the bind; `--lan` is accepted and does nothing.
// The login rule never changes. In network mode the Host header must be one of this machine's own IPv4 addresses, localhost, or an extra name in <allowedHostsEnv>.
// Secrets (session key + scrypt password hash) live in <workspace>/<secretsDir>/<authFile> (gitignored). Nothing here logs a secret.
// First run seeds the file with the documented default password; only its salted scrypt hash is kept in source (never the plain text).
// PORTABLE: everything specific to one tool is in the APP block below. A copy in another tool edits only that block.
const APP = {
  cookie: "pr_session",           // session cookie name
  hostEnv: "PR_HOST",            // env var that sets the bind address (overrides everything)
  localFlag: "--local",          // command-line flag: loopback only
  localEnv: "PR_LOCAL",           // env var: 1 = loopback only
  lanFlag: "--lan",              // accepted, no-op (network is the default)
  allowedHostsEnv: "PR_ALLOWED_HOSTS", // optional comma list of extra Host names (tunnel / Tailscale name)
  secretsDir: "secrets",         // folder inside the workspace
  authFile: "auth.json",
  sessionHours: 12,
  defaultSalt: "567bb58a1087b34aab1942cfa510556b",  // first-run password (documented in the README), salted scrypt hash only
  defaultHash: "d46cd1a0e0c9a5ebc48e806779951a01074b413a8e3389dd0b4bb90ed09d9bfc",
};
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";

export const COOKIE = APP.cookie;
const SESSION_MS = APP.sessionHours * 3600 * 1000;

export function createAuth(workspace, env = process.env, argv = process.argv) {
  const file = join(workspace, APP.secretsDir, APP.authFile);
  const read = () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; } };
  const write = (v) => { mkdirSync(dirname(file), { recursive: true }); const t = `${file}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(v), { mode: 0o600 }); renameSync(t, file); };
  if (!read().hash) write({ hash: APP.defaultHash, salt: APP.defaultSalt, key: randomBytes(32).toString("hex"), isDefault: true });

  const bindEnv = env[APP.hostEnv], isLoop = (h) => ["127.0.0.1", "localhost", "::1"].includes(h);
  const localOnly = bindEnv ? isLoop(bindEnv) : (argv.includes(APP.localFlag) || ["1", "true", "yes"].includes(String(env[APP.localEnv] || "").toLowerCase()));
  const lan = !localOnly, host = bindEnv || (lan ? "0.0.0.0" : "127.0.0.1");
  const extraHosts = String(env[APP.allowedHostsEnv] || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  // Host header allowlist (DNS-rebinding guard). Computed per request so an address that appears later (VPN, new Wi-Fi) works.
  const hostAllowed = (hostHeader) => {
    const m = String(hostHeader || "").toLowerCase().match(/^(\[[^\]]+\]|[^:]+)(?::\d+)?$/); if (!m) return false;
    const name = m[1];
    if (name === "127.0.0.1" || name === "localhost" || name === "[::1]") return true;
    if (!lan) return false;
    return lanIps().includes(name) || extraHosts.includes(name);
  };
  const hash = (pw, salt) => scryptSync(String(pw), Buffer.from(salt, "hex"), 32);
  const checkPassword = (pw) => { const a = read(); if (!a.hash) return false; const got = hash(pw, a.salt), want = Buffer.from(a.hash, "hex"); return got.length === want.length && timingSafeEqual(got, want); };
  function setPassword(pw) {
    if (String(pw).length < 8) throw new Error("Password must be at least 8 characters.");
    const salt = randomBytes(16).toString("hex");
    write({ hash: hash(pw, salt).toString("hex"), salt, key: randomBytes(32).toString("hex"), ver: version() + 1 }); // new key + bumped version = every old session ends
  }
  const version = () => Number(read().ver) || 0;
  // Logout: bump the server-side session version so every cookie issued before it stops working (a copied cookie is dead too).
  const invalidateSessions = () => { const a = read(); write({ ...a, ver: version() + 1 }); };
  const usingDefault = () => !!read().isDefault;
  const sign = (p) => createHmac("sha256", read().key || "").update(p).digest("base64url");
  const makeCookie = () => { const p = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_MS, v: version() })).toString("base64url"); return `${p}.${sign(p)}`; };
  const validCookie = (c) => {
    if (!c) return false;
    const [p, s] = String(c).split("."); if (!p || !s) return false;
    const want = sign(p); if (s.length !== want.length || !timingSafeEqual(Buffer.from(s), Buffer.from(want))) return false;
    try { const j = JSON.parse(Buffer.from(p, "base64url").toString()); return j.exp > Date.now() && j.v === version(); } catch { return false; }
  };
  const cookieHeader = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
  // Brute-force guard: 5 FAILED attempts per minute per client address, separate buckets for "login" and "password".
  // Successful attempts are never counted, so the owner can sign in as often as needed.
  const fails = new Map();
  const recent = (bucket, ip) => { const k = bucket + "|" + ip, now = Date.now(), list = (fails.get(k) || []).filter((t) => now - t < 60000); fails.set(k, list); return list; };
  const throttled = (bucket, ip) => recent(bucket, ip).length >= 5;
  const recordFailure = (bucket, ip) => { recent(bucket, ip).push(Date.now()); };
  return { lan, local: !lan, host, hostAllowed, checkPassword, setPassword, usingDefault, makeCookie, validCookie, cookieHeader, throttled, recordFailure, invalidateSessions, file };
}

export const parseCookies = (h) => Object.fromEntries(String(h || "").split(";").map((p) => p.trim().split(/=(.*)/s).slice(0, 2)).filter((p) => p[0]));
export const clientIp = (req) => String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
// A reverse proxy or tunnel connects from loopback but carries the real client in these headers.
export const viaProxy = (req) => ["x-forwarded-for", "forwarded", "cf-connecting-ip", "x-real-ip", "cf-ray", "x-forwarded-host"].some((h) => req.headers[h]);
// This machine's IPv4 addresses (non-loopback), the likely primary first: private ranges 192.168 > 10 > 172.16-31, real adapters before virtual ones (VMware, Hyper-V, WSL, Docker, VirtualBox).
export function lanIps() {
  const virt = /vethernet|vmware|virtualbox|hyper-v|wsl|docker|vbox|tailscale|loopback|bluetooth/i;
  const rank = (ip) => (/^192\.168\./.test(ip) ? 0 : /^10\./.test(ip) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  const all = [];
  for (const [name, list] of Object.entries(networkInterfaces())) for (const n of list || []) if (n.family === "IPv4" && !n.internal) all.push({ ip: n.address, v: virt.test(name) ? 1 : 0, r: rank(n.address) });
  return all.sort((x, y) => x.v - y.v || x.r - y.r).map((x) => x.ip);
}
export const lanUrls = (port) => lanIps().map((ip) => `http://${ip}:${port}/`);
