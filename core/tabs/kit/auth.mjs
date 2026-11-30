// Access control for Regen Image. The UI and every API route ALWAYS need a login (localhost and LAN alike).
// Default bind 127.0.0.1; LAN mode (REGEN_HOST=0.0.0.0 or `--lan`) only changes the bind address, never the login rule.
// Secrets (session key + scrypt password hash) live in workspace/secrets/auth.json (gitignored). Nothing here logs a secret.
// First run seeds the file with the documented default password; only its salted scrypt hash is kept in source (never the plain text).
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";

export const COOKIE = "regen_session";
const SESSION_MS = 12 * 3600 * 1000;
const DEFAULT_SALT = "567bb58a1087b34aab1942cfa510556b", DEFAULT_HASH = "d46cd1a0e0c9a5ebc48e806779951a01074b413a8e3389dd0b4bb90ed09d9bfc";

export function createAuth(workspace, env = process.env, argv = process.argv) {
  const file = join(workspace, "secrets", "auth.json");
  const read = () => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return {}; } };
  const write = (v) => { mkdirSync(dirname(file), { recursive: true }); const t = `${file}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(v), { mode: 0o600 }); renameSync(t, file); };
  if (!read().hash) write({ hash: DEFAULT_HASH, salt: DEFAULT_SALT, key: randomBytes(32).toString("hex"), isDefault: true });

  const lan = env.REGEN_HOST ? !["127.0.0.1", "localhost", "::1"].includes(env.REGEN_HOST) : argv.includes("--lan");
  const host = env.REGEN_HOST || (lan ? "0.0.0.0" : "127.0.0.1");
  const hash = (pw, salt) => scryptSync(String(pw), Buffer.from(salt, "hex"), 32);
  const checkPassword = (pw) => { const a = read(); if (!a.hash) return false; const got = hash(pw, a.salt), want = Buffer.from(a.hash, "hex"); return got.length === want.length && timingSafeEqual(got, want); };
  function setPassword(pw) {
    if (String(pw).length < 8) throw new Error("Password must be at least 8 characters.");
    const salt = randomBytes(16).toString("hex");
    write({ hash: hash(pw, salt).toString("hex"), salt, key: randomBytes(32).toString("hex") }); // new key = every old session ends
  }
  const usingDefault = () => !!read().isDefault;
  const sign = (p) => createHmac("sha256", read().key || "").update(p).digest("base64url");
  const makeCookie = () => { const p = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_MS })).toString("base64url"); return `${p}.${sign(p)}`; };
  const validCookie = (c) => {
    if (!c) return false;
    const [p, s] = String(c).split("."); if (!p || !s) return false;
    const want = sign(p); if (s.length !== want.length || !timingSafeEqual(Buffer.from(s), Buffer.from(want))) return false;
    try { return JSON.parse(Buffer.from(p, "base64url").toString()).exp > Date.now(); } catch { return false; }
  };
  const cookieHeader = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
  // 5 attempts per minute per client address (login and change-password share it).
  const hits = new Map();
  const throttled = (ip) => { const now = Date.now(), list = (hits.get(ip) || []).filter((t) => now - t < 60000); list.push(now); hits.set(ip, list); return list.length > 5; };
  return { lan, host, checkPassword, setPassword, usingDefault, makeCookie, validCookie, cookieHeader, throttled, file };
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
