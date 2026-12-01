// Safe files for several processes and agents on one workspace: strict JSON reads (a corrupt file THROWS, it is never read as a
// default and then overwritten), atomic writes (temp file in the same folder + fsync + rename with retries for Windows EPERM/EBUSY),
// and lock files (<target>.lock with pid/host/start/token; refreshed while held; broken when the owner is dead or the lock is too old;
// a waiter FAILS after its timeout instead of going on without the lock; a holder whose lock was broken gets ELOCKLOST instead of
// writing on: atomic writes check the call chain's locks first). update(file, fn) = lock + strict read + fn + atomic write.
// Locks are held for a few file operations only, never across image processing or a CLI run.
// Lock map (docs/MAP.md): workspace/<project>/.data.lock (manifest + backups, logo-pick.json, pipeline.json, generate-all.json,
// checks.json), workspace/projects.json.lock, rules/marks/<type>/.lock, rules/core/.lock, rules/projects/<id>/.lock, workspace/<project>/exports/.lock.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { closeSync, copyFileSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeSync } from "node:fs";
import { hostname } from "node:os";
import { basename, dirname, join } from "node:path";

const HOST = hostname();
const RETRY_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sleepSync = (ms) => { try { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); } catch { /* best effort */ } };
const stampNow = () => new Date().toISOString().replace(/[:.]/g, "-");
const rand = () => randomBytes(4).toString("hex");
export const err = (msg, status = 500, extra = {}) => Object.assign(new Error(msg), { status, ...extra });

// ---- process liveness (pid on this machine) ----
export function pidAlive(pid) {
  pid = Number(pid);
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (pid === process.pid) return true;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
// owner = { pid, host, seen?/at?/started? }: alive when it is this machine's live pid. An owner on another host cannot be checked: it
// counts as alive only while its newest time (seen, at or started) is younger than FOREIGN_TTL_MS (REGEN_FOREIGN_TTL_MS, default
// 30 min), so a renamed host or a synced workspace never blocks a project for ever. An owner without any time keeps the old rule (alive).
export const FOREIGN_TTL_MS = () => Number(process.env.REGEN_FOREIGN_TTL_MS) || 30 * 60000;
function foreignAlive(o) {
  const times = [o.seen, o.at, o.started].map((v) => Date.parse(v || "")).filter(Number.isFinite);
  return !times.length || Date.now() - Math.max(...times) < FOREIGN_TTL_MS();
}
export const ownerAlive = (o) => !!o && (o.host && o.host !== HOST ? foreignAlive(o) : pidAlive(o.pid));
export const me = () => ({ pid: process.pid, host: HOST, session: process.env.REGEN_SESSION || "" });

// ---- retries for Windows file sharing errors (antivirus, indexer, a reader with the file open) ----
function retrySync(fn, tries = 20, wait = [30, 40]) {
  for (let i = 0; ; i++) {
    try { return fn(); } catch (e) { if (!RETRY_CODES.has(e.code) || i >= tries - 1) throw e; sleepSync(wait[0] + Math.floor(Math.random() * wait[1])); }
  }
}
// Windows refuses to rename over a file another process has open (a reader): many short tries, about 4 s in all.
export const renameWithRetry = (from, to) => retrySync(() => renameSync(from, to), 300, [4, 16]);

// ---- strict JSON ----
const corruptSeen = new Set();
// Missing file: the fallback when one is given (else throws ENOENT). Present but not valid JSON: throws (status 500) after keeping a
// copy as <file>.corrupt-<time> (once per file version), so no caller ever overwrites it with a default.
export function readJsonStrict(file, fallback) {
  let text;
  try { text = retrySync(() => readFileSync(file, "utf8")); }
  catch (e) { if (e.code === "ENOENT" && fallback !== undefined) return fallback; throw e; }
  try { return JSON.parse(text.replace(/^﻿/, "")); }
  catch (e) {
    let copy = "";
    try { const st = statSync(file), key = `${file}|${st.size}|${st.mtimeMs}`; if (!corruptSeen.has(key)) { corruptSeen.add(key); copy = `${file}.corrupt-${stampNow()}`; copyFileSync(file, copy); } } catch { copy = ""; }
    throw err(`${basename(file)} is not valid JSON (${e.message}). It was NOT changed${copy ? `; a copy is in ${basename(copy)}` : ""}. Fix or restore it, then try again.`, 500, { code: "ECORRUPT", file });
  }
}

// ---- atomic write: temp file in the same folder, fsync, rename (retried) ----
export function writeFileAtomic(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.${rand()}.tmp`);
  try {
    const fd = openSync(tmp, "w");
    try { const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8"); let off = 0; while (off < buf.length) off += writeSync(fd, buf, off, buf.length - off); fsyncSync(fd); } finally { closeSync(fd); }
    assertLocksHeld(); // a holder that lost its lock (broken as stale) never commits a write
    renameWithRetry(tmp, file);
  } catch (e) { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } throw e; }
}
export const writeJsonAtomic = (file, value) => writeFileAtomic(file, JSON.stringify(value, null, 2) + "\n");
// A temp path next to `file` for a tool that writes the file itself (sharp toFile, a child script): write there, then commitTemp().
export const tempFor = (file, ext = "") => join(dirname(file), `.${basename(file)}.${process.pid}.${rand()}.tmp${ext}`);
export function commitTemp(tmp, file) { try { assertLocksHeld(); renameWithRetry(tmp, file); } catch (e) { try { rmSync(tmp, { force: true }); } catch { /* ignore */ } throw e; } }

// ---- lock files ----
const held = new AsyncLocalStorage(); // [{lock, active, token, state}] held by the current async call chain (re-entrant inside it; flipped off on release)
const queues = new Map(); // lock path -> tail promise: callers in this process take a lock in FIFO order
const DEFAULTS = { timeoutMs: Number(process.env.REGEN_LOCK_TIMEOUT_MS) || 15000, staleMs: Number(process.env.REGEN_LOCK_STALE_MS) || 30000 };
const tokenIn = (lock) => { try { return String(JSON.parse(readFileSync(lock, "utf8")).token || ""); } catch { return ""; } };
const lostError = (lock) => err(`Lost the lock ${basename(dirname(lock))}/${basename(lock)} (it was broken as stale while this process held it). Nothing more was written; try again.`, 409, { code: "ELOCKLOST", lock });
// Every lock the current call chain holds must still be ours (same token in the lock file). Throws ELOCKLOST otherwise.
export function assertLocksHeld() {
  for (const t of held.getStore() || []) {
    if (!t.active || !t.token) continue;
    if (t.state.lost || tokenIn(t.lock) !== t.token) { t.state.lost = true; throw lostError(t.lock); }
  }
}

export const lockPathFor = (file) => (file.endsWith(".lock") ? file : `${file}.lock`);
export function lockHolder(lock) {
  try { const st = statSync(lock); let info = {}; try { info = JSON.parse(readFileSync(lock, "utf8")); } catch { /* being written */ } return { ...info, ageMs: Date.now() - st.mtimeMs }; } catch { return null; }
}
// Stale = the owner died (pid on this host), or the lock was not refreshed for too long. A LIVE owner on this host is broken by age only
// after 4 x staleMs (its event loop hung for minutes); it then finds out by itself (heartbeat / assertLocksHeld) and aborts.
function isStale(h, staleMs) {
  if (!h) return false;
  if (h.pid && h.host === HOST) return !pidAlive(h.pid) || h.ageMs > staleMs * 4;
  return h.ageMs > staleMs; // other host, or a creator that never finished writing
}
// Break a stale lock, compare-and-delete style: re-read it right before (same token as the one judged stale), rename it away (only one
// breaker wins the rename), then check the moved file is still that stale one. If it is not (a new owner took the lock in between), it is
// linked back; when even that fails (a third process created a lock meanwhile) the owner of the moved file has lost its lock and finds
// out on its next heartbeat or write (assertLocksHeld) or when its critical section ends (ELOCKLOST), never silently.
function breakLock(lock, h) {
  if (tokenIn(lock) !== String(h.token || "")) return; // changed since it was judged stale: look again
  const aside = `${lock}.stale.${process.pid}.${rand()}`;
  try { renameSync(lock, aside); } catch { return; }
  let got = null; try { got = JSON.parse(readFileSync(aside, "utf8")); } catch { /* empty */ }
  if ((got?.token || "") !== (h.token || "")) { try { linkSync(aside, lock); } catch { /* a newer lock exists: the moved owner lost it */ } }
  try { unlinkSync(aside); } catch { /* ignore */ }
}
function tryAcquire(lock, info) {
  let fd;
  try { fd = openSync(lock, "wx"); } catch (e) { if (e.code === "EEXIST" || RETRY_CODES.has(e.code)) return false; if (e.code === "ENOENT") { mkdirSync(dirname(lock), { recursive: true }); return false; } throw e; }
  try { writeSync(fd, JSON.stringify(info)); } finally { closeSync(fd); }
  return true;
}

async function acquire(lock, { timeoutMs, staleMs, purpose }) {
  const info = { ...me(), at: new Date().toISOString(), purpose: String(purpose || ""), token: rand() + rand() }, t0 = Date.now();
  mkdirSync(dirname(lock), { recursive: true });
  for (let n = 0; ; n++) {
    if (tryAcquire(lock, info)) break;
    const h = lockHolder(lock);
    if (h && isStale(h, staleMs)) { breakLock(lock, h); continue; }
    if (Date.now() - t0 > timeoutMs) {
      const who = h ? `pid ${h.pid || "?"}${h.session ? ` (session ${h.session})` : ""}${h.purpose ? `, ${h.purpose}` : ""}, since ${h.at || "?"}` : "another process";
      throw err(`Busy: ${basename(dirname(lock))}/${basename(lock)} is locked by ${who}. Try again in a moment.`, 423, { code: "ELOCKED", lock, holder: h });
    }
    await sleep(Math.min(200, 15 + n * 5) + Math.floor(Math.random() * 25));
  }
  const state = { token: info.token, lost: false };
  // Heartbeat: refresh the lock while it is still ours; gone or another token = lost (someone else's lock is never refreshed).
  const beat = setInterval(() => {
    if (tokenIn(lock) !== info.token) { state.lost = true; clearInterval(beat); return; }
    try { const t = new Date(); utimesSync(lock, t, t); } catch { /* checked again on the next beat */ }
  }, Math.max(500, Math.floor(staleMs / 3)));
  beat.unref?.();
  state.release = () => {
    clearInterval(beat);
    if (tokenIn(lock) !== info.token) { state.lost = true; return; } // gone or someone else's now: never deleted, reported by withLock
    try { retrySync(() => unlinkSync(lock), 10); } catch { /* left for the stale check */ }
  };
  return state;
}

// Run fn while holding `lock` (a path; use lockPathFor(file) for a per-file lock). Same process: FIFO; same call chain: re-entrant.
export async function withLock(lock, fn, opts = {}) {
  const o = { ...DEFAULTS, ...opts }, cur = (held.getStore() || []).filter((t) => t.active);
  if (cur.some((t) => t.lock === lock)) return fn();
  const prev = queues.get(lock) || Promise.resolve();
  let done; const mine = new Promise((r) => (done = r));
  const tail = prev.then(() => mine); queues.set(lock, tail);
  await prev;
  try {
    const st = await acquire(lock, o);
    const tok = { lock, active: true, token: st.token, state: st };
    let out;
    try { out = await held.run([...cur, tok], fn); } finally { tok.active = false; st.release(); }
    // The critical section ran while the lock was taken from us: say so instead of returning as if it had been exclusive.
    if (st.lost) throw lostError(lock);
    return out;
  } finally { done(); if (queues.get(lock) === tail) queues.delete(lock); }
}
export const withFileLock = (file, fn, opts) => withLock(lockPathFor(file), fn, opts);

// Read-modify-write of one JSON file. fn(value) may change value in place or return a new one; returning undefined keeps value.
// opts.default = the value of a missing file (no default: a missing file throws). opts.lock = a shared lock (e.g. the project's
// .data.lock) instead of <file>.lock. opts.backup(file) is called under the lock before the write. Returns the written value.
export async function update(file, fn, opts = {}) {
  const lock = opts.lock || lockPathFor(file);
  return withLock(lock, async () => {
    const cur = readJsonStrict(file, opts.default === undefined ? undefined : structuredClone(opts.default));
    const r = await fn(cur), next = r === undefined ? cur : r;
    if (opts.backup && existsSync(file)) opts.backup(file);
    writeJsonAtomic(file, next);
    return next;
  }, opts);
}

// Project data lock: one per project folder.
export const projectLock = (projectDir) => join(projectDir, ".data.lock");
