// Access control. The UI and every API route ALWAYS need a login (localhost and LAN alike).
// Default bind 0.0.0.0 (local network ON); `--local` (or localEnv=1) restricts to 127.0.0.1; <hostEnv> overrides the bind; `--lan` is accepted and does nothing.
// The login rule never changes. In network mode the Host header must be one of this machine's own IPv4 addresses, localhost, or an extra name in <allowedHostsEnv>.
// Secrets (session key + scrypt password hash) live in <workspace>/<secretsDir>/<authFile> (gitignored). Nothing here logs a secret.
// First run seeds the file with the documented default password; only its salted scrypt hash is kept in source (never the plain text).
// PORTABLE: everything specific to one tool is in the APP block below. A copy in another tool edits only that block.
const APP = {
  cookie: "pr_session",       // session cookie name
  hostEnv: "PR_HOST",         // env var that sets the bind address (overrides everything)
  localFlag: "--local",          // command-line flag: loopback only
  localEnv: "PR_LOCAL",       // env var: 1 = loopback only
  lanFlag: "--lan",              // accepted, no-op (network is the default)
  allowedHostsEnv: "PR_ALLOWED_HOSTS", // optional comma list of extra Host names (tunnel / Tailscale name)
  secretsDir: "secrets",         // folder inside the workspace
  authFile: "auth.json",
  sessionHours: 12,
  defaultSalt: "567bb58a1087b34aab1942cfa510556b",  // first-run password (documented in the README), salted scrypt hash only
  defaultHash: "d46cd1a0e0c9a5ebc48e806779951a01074b413a8e3389dd0b4bb90ed09d9bfc",
};
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { chmodSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { readJsonStrict, writeFileAtomic } from "./fsafe.mjs"; // safe read (strict) + atomic write (temp + fsync + rename)

const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* best effort */ } };

export const COOKIE = APP.cookie;
const SESSION_MS = APP.sessionHours * 3600 * 1000;

// io (tests only): { readJson(file, fallback) } = core/lib/fsafe.mjs readJsonStrict by default (missing file -> fallback, broken JSON ->
// throws ECORRUPT after keeping a .corrupt-<time> copy, any other read error -> throws).
export function createAuth(workspace, env = process.env, argv = process.argv, io = {}) {
  const file = join(workspace, APP.secretsDir, APP.authFile), readJson = io.readJson || readJsonStrict;
  // strict read: null = the file does not exist; throws on any other failure (callers that WRITE use this, so a failed read never
  // turns into an overwrite of the stored hash)
  const readStrict = () => readJson(file, null);
  // fail-closed read for the checks (login, cookie): an unreadable file = no hash, no key = nothing is accepted
  const read = () => { try { return readStrict() || {}; } catch { return {}; } };
  const write = (v) => { writeFileAtomic(file, JSON.stringify(v)); try { chmodSync(file, 0o600); } catch { /* best effort (Windows) */ } };
  seedDefault();
  // The first-run default password is written ONLY when auth.json does not exist (ENOENT), or is still empty / not valid JSON / without a
  // hash after a retry (fsafe keeps a .corrupt-<time> copy of a broken file). A transient read error (EBUSY, EPERM, EIO ... still failing
  // after the retries) never replaces an existing hash: it throws, so the server does not start rather than reset the password.
  function seedDefault() {
    let last = null;
    for (let i = 0; i < 4; i++) {
      if (i) sleepSync(60 * i);
      let a;
      try { a = readStrict(); } catch (e) { last = e; continue; }
      if (a === null) return write(defaults()); // ENOENT: first run
      if (a && typeof a === "object" && a.hash) return; // an existing hash: never touched
      last = Object.assign(new Error("auth.json has no password hash"), { code: "ECORRUPT" });
    }
    if (last?.code === "ECORRUPT") return write(defaults()); // empty / invalid / no hash after a retry
    throw Object.assign(new Error(`Could not read ${APP.secretsDir}/${APP.authFile} (${last?.code || last?.message}); it was NOT replaced. Try again.`), { code: last?.code, cause: last });
  }
  function defaults() { return { hash: APP.defaultHash, salt: APP.defaultSalt, key: randomBytes(32).toString("hex"), isDefault: true }; }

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
    const salt = randomBytes(16).toString("hex"), ver = Number(readStrict()?.ver) || 0; // strict: an unreadable file throws, nothing is written
    write({ hash: hash(pw, salt).toString("hex"), salt, key: randomBytes(32).toString("hex"), ver: ver + 1 }); // new key + bumped version = every old session ends
  }
  const version = () => Number(read().ver) || 0;
  // Logout: bump the server-side session version so every cookie issued before it stops working (a copied cookie is dead too).
  // Strict read: a transient read error throws instead of writing a file without the hash.
  const invalidateSessions = () => { const a = readStrict(); if (!a?.hash) throw new Error(`${APP.authFile} has no password hash; nothing was changed.`); write({ ...a, ver: (Number(a.ver) || 0) + 1 }); };
  const usingDefault = () => !!read().isDefault;
  const sign = (p, key) => createHmac("sha256", key).update(p).digest("base64url");
  const makeCookie = () => { const a = readStrict(); if (!a?.key) throw new Error("No session key: try again."); const p = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_MS, v: Number(a.ver) || 0 })).toString("base64url"); return `${p}.${sign(p, a.key)}`; };
  const validCookie = (c) => {
    if (!c) return false;
    const [p, s] = String(c).split("."); if (!p || !s) return false;
    const a = read(); if (!a.key) return false; // unreadable file = no key = no cookie is valid (never signed with an empty key)
    const want = sign(p, a.key); if (s.length !== want.length || !timingSafeEqual(Buffer.from(s), Buffer.from(want))) return false;
    try { const j = JSON.parse(Buffer.from(p, "base64url").toString()); return j.exp > Date.now() && j.v === (Number(a.ver) || 0); } catch { return false; }
  };
  const cookieHeader = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
  // Brute-force guard: 5 FAILED attempts per minute per client address, separate buckets for "login" and "password".
  // Successful attempts are never counted, so the owner can sign in as often as needed.
  const fails = new Map();
  // Keys without a failure in the last minute are dropped (on every look-up of that key, and all of them once the map passes 500 keys),
  // so the map never grows with each distinct client address.
  const recent = (bucket, ip) => {
    const k = bucket + "|" + ip, now = Date.now(), list = (fails.get(k) || []).filter((t) => now - t < 60000);
    if (fails.size > 500) for (const [key, l] of fails) if (!l.some((t) => now - t < 60000)) fails.delete(key);
    if (list.length) fails.set(k, list); else fails.delete(k);
    return list;
  };
  const recordFailure = (bucket, ip) => { const k = bucket + "|" + ip; fails.set(k, [...recent(bucket, ip), Date.now()]); };
  const throttled = (bucket, ip) => recent(bucket, ip).length >= 5;
  return { lan, local: !lan, host, hostAllowed, checkPassword, setPassword, usingDefault, makeCookie, validCookie, cookieHeader, throttled, recordFailure, invalidateSessions, file, failKeys: () => fails.size };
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
