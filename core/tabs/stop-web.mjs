// Stops the web app, the same on macOS and Windows (stop-app.cmd / stop-app.command): the idle sessions, then the entry.
// Refused (nothing stopped) while any session runs.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { shellBase } from "./shell-port.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
try {
  const res = await fetch(`${shellBase(root)}/shell/api/quit-all`, { method: "POST", signal: AbortSignal.timeout(60000) });
  const r = await res.json().catch(() => ({}));
  if (!res.ok) { console.log(r.error || `Lỗi ${res.status}`); process.exit(1); }
  console.log("Đã dừng: " + (r.stopped?.length ? r.stopped.join(", ") : "(không có phiên nào)"));
  if (r.kept?.length) console.log("Giữ nguyên (không dừng được): " + r.kept.join(", "));
  console.log("Product Review đã tắt.");
} catch (e) {
  console.log(/fetch failed|ECONNREFUSED|connect/i.test(String(e.message) + String(e.cause?.code)) ? "Product Review không chạy." : e.message);
}
