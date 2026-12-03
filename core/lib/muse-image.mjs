// Muse (experimental) image engine for Product Review: one image per call, the same request every other engine gets
// (prompt + the review photo and the product photo). Used by core/ai/providers/muse.ps1; also importable for tests.
//   node muse-image.mjs --secrets <file> --prompt-file <file> --out <png> [--ref <image>]...
// Prints one JSON line {ok,width,height,ms,warning?} or {ok:false,error}. The key is never printed.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { museConfig, museImage, museDownload } from "./muse.mjs";

export const MIN_SIDE = 1000;

// ----- image sizes (PNG / JPEG / WEBP headers) -----
export function imageSize(buf) {
  if (buf.length > 24 && buf.toString("latin1", 1, 4) === "PNG") return { format: "png", width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let p = 2;
    while (p + 9 < buf.length) {
      if (buf[p] !== 0xff) { p++; continue; }
      const m = buf[p + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { format: "jpeg", width: buf.readUInt16BE(p + 7), height: buf.readUInt16BE(p + 5) };
      p += 2 + buf.readUInt16BE(p + 2);
    }
  }
  if (buf.length > 30 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") {
    const t = buf.toString("latin1", 12, 16);
    if (t === "VP8 ") return { format: "webp", width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (t === "VP8L") { const b = buf.readUInt32LE(21); return { format: "webp", width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 }; }
    if (t === "VP8X") return { format: "webp", width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
  }
  return null;
}

// The warning the item carries into Review results; empty when the picture is big enough. Never upscales.
export function lowResWarning(width, height) {
  return Math.min(width, height) < MIN_SIDE ? `Muse output is low resolution (${width}x${height})` : "";
}

// Aspect ratio of the first reference (Muse's `size` only sets the ratio).
export function sizeFor(refSize) {
  if (!refSize) return "1024x1024";
  const r = refSize.width / refSize.height;
  return r < 0.85 ? "1024x1792" : r > 1.18 ? "1792x1024" : "1024x1024";
}

// ----- webp -> png: sharp when it is installed, else Windows (WIC) or macOS (sips); otherwise a clear error -----
export async function webpToPng(webpFile, pngFile) {
  try {
    const sharp = (await import("sharp")).default;
    await sharp(webpFile).png().toFile(pngFile);
    return;
  } catch { /* no sharp */ }
  if (process.platform === "win32") {
    const ps = `Add-Type -AssemblyName PresentationCore; $s=[IO.File]::OpenRead($env:MUSE_IN); try{ $d=[Windows.Media.Imaging.BitmapDecoder]::Create($s,'PreservePixelFormat','OnLoad'); $e=New-Object Windows.Media.Imaging.PngBitmapEncoder; $e.Frames.Add($d.Frames[0]); $o=[IO.File]::Create($env:MUSE_OUT); $e.Save($o); $o.Close() } finally { $s.Close() }`;
    spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], { env: { ...process.env, MUSE_IN: webpFile, MUSE_OUT: pngFile }, windowsHide: true, timeout: 60000 });
  } else if (process.platform === "darwin") {
    spawnSync("sips", ["-s", "format", "png", webpFile, "--out", pngFile], { timeout: 60000 });
  }
  if (!fs.existsSync(pngFile) || !fs.statSync(pngFile).size) throw new Error("Muse returned WEBP and this computer cannot convert it to PNG (install the Windows WebP Image Extension, or the npm package sharp).");
}

const dataUrl = (file) => {
  const b = fs.readFileSync(file), s = imageSize(b);
  return `data:image/${s?.format === "jpeg" ? "jpeg" : s?.format || "png"};base64,` + b.toString("base64");
};

// One image: returns { width, height, ms, warning, bytes }.
export async function generate({ secrets, prompt, refs = [], out }) {
  const cfg = museConfig(secrets);
  if (!cfg.ok) throw Object.assign(new Error("Muse key not found (workspace/secrets/muse-router.json)."), { code: "not_configured" });
  const t0 = Date.now();
  const size = sizeFor(refs.length ? imageSize(fs.readFileSync(refs[0])) : null);
  const list = await museImage(cfg, { prompt, n: 1, size, reference: refs.map(dataUrl), timeoutMs: 240000 });
  if (!list.length) throw new Error("Muse returned no image.");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const raw = out + ".muse.tmp";
  if (list[0].url) await museDownload(cfg, list[0].url, raw); else fs.writeFileSync(raw, Buffer.from(list[0].b64, "base64"));
  try {
    const head = fs.readFileSync(raw);
    if (imageSize(head)?.format === "png") fs.copyFileSync(raw, out); else await webpToPng(raw, out);
  } finally { fs.rmSync(raw, { force: true }); }
  const bytes = fs.readFileSync(out), s = imageSize(bytes);
  if (!s || s.format !== "png") throw new Error("Muse picture could not be saved as PNG.");
  return { width: s.width, height: s.height, bytes: bytes.length, ms: Date.now() - t0, warning: lowResWarning(s.width, s.height) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const a = process.argv.slice(2), get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : ""; };
  const refs = a.flatMap((v, i) => (v === "--ref" ? [a[i + 1]] : []));
  try {
    const r = await generate({ secrets: get("--secrets"), prompt: fs.readFileSync(get("--prompt-file"), "utf8"), refs, out: get("--out") });
    console.log(JSON.stringify({ ok: true, ...r }));
  } catch (e) {
    console.log(JSON.stringify({ ok: false, error: String(e.message || e).replace(/Bearer\s+\S+/g, "Bearer ***"), code: /từ chối|content policy|refus|moderat/i.test(String(e.message)) ? "content_refused" : (e.code || "") }));
    process.exitCode = 1;
  }
}
