// Muse Router text call (muse-chat) for the AI core: one prompt in, the reply text out. Text only: muse-chat does not see images.
// CLI: node muse-chat.mjs --secrets <file> --prompt-file <file> --out <file>  ->  one JSON line { ok, text, ms } or { ok:false, error, code }.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { museConfig, museChat } from "./muse.mjs";

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ""; };
  try {
    const cfg = museConfig(get("--secrets"));
    if (!cfg.ok) throw Object.assign(new Error("Muse key not found (workspace/secrets/muse-router.json)."), { code: "not_configured" });
    const t0 = Date.now();
    const text = String(await museChat(cfg, [{ role: "user", content: fs.readFileSync(get("--prompt-file"), "utf8") }])).trim();
    if (!text) throw Object.assign(new Error("Muse returned an empty reply."), { code: "empty" });
    fs.writeFileSync(get("--out"), text, "utf8");
    console.log(JSON.stringify({ ok: true, text, ms: Date.now() - t0 }));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: String(e.message || e).replace(/Bearer\s+\S+/g, "Bearer ***"), code: e.code || "" }));
    process.exitCode = 1;
  }
}
