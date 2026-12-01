// Stops the web app, the same on macOS and Windows (stop-app.cmd / stop-app.command): the idle sessions, then the entry.
// Refused (nothing stopped) while any session runs.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { shellBase } from "./shell-port.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
try {
  const res = await fetch(`${shellBase(root)}/shell/api/quit-all`, { method: "POST", signal: AbortSignal.timeout(60000) });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) { console.log(r.error || `Error ${res.status}`); process.exit(1); }
  console.log("Stopped: " + (r.stopped?.length ? r.stopped.join(", ") : "(no sessions)"));
  if (r.kept?.length) console.log("Kept as is (could not be stopped): " + r.kept.join(", "));
  console.log("Product Review is shut down.");
} catch (e) {
  console.log(/fetch failed|ECONNREFUSED|connect/i.test(String(e.message) + String(e.cause?.code)) ? "Product Review is not running." : e.message);
}
