// Access control. The UI and every API route ALWAYS need a login (localhost and LAN alike).
// Default bind 127.0.0.1; LAN mode (<hostEnv> or `--lan`) only changes the bind address, never the login rule.
// Secrets (session key + scrypt password hash) live in <workspace>/<secretsDir>/<authFile> (gitignored). Nothing here logs a secret.
// First run seeds the file with the documented default password; only its salted scrypt hash is kept in source (never the plain text).
// PORTABLE: everything specific to one tool is in the APP block below. A copy in another tool edits only that block.
const APP = {
  cookie: "pr_session",           // session cookie name
  hostEnv: "PR_HOST",            // env var that sets the bind address (0.0.0.0 = LAN mode)
  lanFlag: "--lan",              // command-line flag for LAN mode
  secretsDir: "secrets",         // folder inside the workspace (workspace/secrets)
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

  const bindEnv = env[APP.hostEnv], lan = bindEnv ? !["127.0.0.1", "localhost", "::1"].includes(bindEnv) : argv.includes(APP.lanFlag);
  const host = bindEnv || (lan ? "0.0.0.0" : "127.0.0.1");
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
  return { lan, host, checkPassword, setPassword, usingDefault, makeCookie, validCookie, cookieHeader, throttled, recordFailure, invalidateSessions, file };
}

export const parseCookies = (h) => Object.fromEntries(String(h || "").split(";").map((p) => p.trim().split(/=(.*)/s).slice(0, 2)).filter((p) => p[0]));
export const clientIp = (req) => String(req.socket.remoteAddress || "").replace(/^::ffff:/, "");
// A reverse proxy or tunnel connects from loopback but carries the real client in these headers.
export const viaProxy = (req) => ["x-forwarded-for", "forwarded", "cf-connecting-ip", "x-real-ip", "cf-ray", "x-forwarded-host"].some((h) => req.headers[h]);
export function lanUrls(port) {
  const out = [];
  for (const list of Object.values(networkInterfaces())) for (const n of list || []) if (n.family === "IPv4" && !n.internal) out.push(`http://${n.address}:${port}/`);
  return out;
}
