// What the entry (core/tabs/shell-web.mjs) and the session servers (src/mac/server.mjs) share, the same on macOS and Windows.
// - ONE fixed port per install, from its folder, so every session server knows the single origin allowed to frame it and to send it
//   state-changing requests, without reading any file. Range 46000-46999: never one of the session ports (47000-48019).
// - Starting a session WITHOUT a window (core/launch-session.mjs) and opening the entry in the browser (core/tabs/launch-web.mjs).
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { ensureSession } from "../launch-session.mjs";

// PR_SHELL_PORT: test override only (a verification entry next to the real one); the real entry stays on the fixed number below.
export const shellPort = (root) => (/^[0-9]{4,5}$/.test(process.env.PR_SHELL_PORT || "") ? Number(process.env.PR_SHELL_PORT) : 46000 + (parseInt(createHash("sha1").update(root + "|tabs").digest("hex").slice(0, 6), 16) % 1000));
// The entry page is served as http://localhost:<port> and each session page in it as http://<session>.localhost:<port>
// (names under .localhost always mean this machine, never looked up in DNS). Node calls use 127.0.0.1 (shellBase).
export const shellOrigin = (root) => `http://localhost:${shellPort(root)}`;
export const shellBase = (root) => `http://127.0.0.1:${shellPort(root)}`;

// The entry of THIS install answers on its port (another program on the port, or the entry of another copy, does not count).
export async function shellRunning(root) {
  try { const j = await (await fetch(`${shellBase(root)}/api/shell`, { signal: AbortSignal.timeout(1000) })).json(); return j.service === "product-review-tabs" && j.root === root; }
  catch { return false; }
}
// Ask the entry to select a session's tab as soon as it is listed (best effort).
export async function focusInShell(root, session) {
  try { await fetch(`${shellBase(root)}/api/focus`, { method: "POST", body: JSON.stringify({ session }), signal: AbortSignal.timeout(1000) }); } catch {}
}

// Start (or reuse) a session's server without a window. In this process: the server it starts is detached and lives on.
export function startHeadlessSession(root, session, project = "") {
  ensureSession(root, { session, project }).catch(() => {});
}
// The entry is not running (it was stopped while a session stayed up): start it the way start-app does and open the browser on it.
export function openShellWithSession(root, session, project = "") {
  const args = [join(root, "core", "tabs", "launch-web.mjs")];
  if (session) args.push(session);
  if (project) args.push(project);
  const child = spawn(process.execPath, args, { cwd: root, detached: true, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
}
