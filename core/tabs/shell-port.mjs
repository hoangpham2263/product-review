// The "one window with tabs" shell (core/tabs/shell.mjs): what the shell and the session servers (src/mac/server.mjs) share.
// - ONE fixed loopback port per install, from its folder, so every session server knows the single origin allowed to frame it and to send it
//   state-changing requests, without reading any file. Range 46000-46999: never one of the session ports (47000-48019).
//   core/tabs/launch-tabs.ps1 computes the same number (46000 + sha1(root + '|tabs')).
// - The shell's settings (workspace/config/tabs-shell.json, shared): openInTabs = "Mở phiên mới trong tab, không mở cửa sổ riêng", ON unless
//   it was turned off (the app opens as tabs; start-app.cmd --window is the separate-window path).
// - Starting a session WITHOUT a window (core/launch.ps1 -Headless): the same start code as a window, minus the window.
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { readJsonFile, updateJsonLocked } from "../setup/session.mjs";

// PR_SHELL_PORT: test override only (a verification shell next to the real one); the real entry stays on the fixed number below.
export const shellPort = (root) => (/^[0-9]{4,5}$/.test(process.env.PR_SHELL_PORT || "") ? Number(process.env.PR_SHELL_PORT) : 46000 + (parseInt(createHash("sha1").update(root + "|tabs").digest("hex").slice(0, 6), 16) % 1000));
// The shell page is served as http://localhost:<port> and each session page in it as http://<session>.localhost:<port> (core/tabs/shell.js):
// Chromium allows only 6 connections per host name, and all sessions on 127.0.0.1 in one window would share them (a busy tab stalled the
// others and the tab list). Names under .localhost always mean this machine (never looked up in DNS). Node calls use 127.0.0.1 (shellBase).
export const shellOrigin = (root) => `http://localhost:${shellPort(root)}`;
export const shellBase = (root) => `http://127.0.0.1:${shellPort(root)}`;

const settingsFile = (root) => join(root, "workspace", "config", "tabs-shell.json");
export const readTabsSettings = (root) => ({ openInTabs: readJsonFile(settingsFile(root), {}).openInTabs !== false });
export const saveTabsSettings = (root, patch) => updateJsonLocked(settingsFile(root), (cur) => ({ ...cur, openInTabs: patch.openInTabs === true }), {});

// The shell of THIS install answers on its port (another program on the port, or the shell of another copy, does not count).
export async function shellRunning(root) {
  try { const j = await (await fetch(`${shellBase(root)}/api/shell`, { signal: AbortSignal.timeout(1000) })).json(); return j.service === "product-review-tabs" && j.root === root; }
  catch { return false; }
}
// Ask the shell to select a session's tab as soon as it is listed (best effort).
export async function focusInShell(root, session) {
  try { await fetch(`${shellBase(root)}/api/focus`, { method: "POST", body: JSON.stringify({ session }), signal: AbortSignal.timeout(1000) }); } catch {}
}

// Windows only (the shell is Windows only). powershell.exe is a normal hidden child here (no `cmd /c start`: no window is wanted); the
// server it starts (Start-Process) lives on after the launcher returns.
export function startHeadlessSession(root, session, project = "") {
  const child = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", join(root, "core", "launch.ps1"), "-Session", session, "-Project", project, "-Headless"],
    { cwd: root, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
}
// The shell window is closed: open it the way start-app.cmd does (core/tabs/launch-tabs.ps1 -StartSession: the session starts without a
// window, the tab window opens and selects its tab). Through `cmd /c start`, as openSessionWindow in src/mac/server.mjs: a window is wanted.
export function openShellWithSession(root, session, project = "") {
  const args = ["/c", "start", "", "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", join(root, "core", "tabs", "launch-tabs.ps1"), "-StartSession"];
  if (session) args.push("-Session", session);
  if (project) args.push("-Project", project);
  const child = spawn("cmd.exe", args, { cwd: root, stdio: "ignore", windowsHide: true });
  child.on("error", () => {});
  child.unref();
}
