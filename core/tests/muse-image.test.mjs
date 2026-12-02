// Mocked Muse tests: key missing, low-resolution warning, aspect ratio, webp header size. No network, no key.
import test from "node:test";
import assert from "node:assert/strict";
import { generate, lowResWarning, sizeFor, imageSize, MIN_SIDE } from "../lib/muse-image.mjs";
import { museConfig } from "../lib/muse.mjs";

test("config missing: no key file, no env", async () => {
  const saved = { b: process.env.MUSE_ROUTER_BASE, k: process.env.MUSE_ROUTER_KEY };
  delete process.env.MUSE_ROUTER_BASE; delete process.env.MUSE_ROUTER_KEY;
  try {
    assert.equal(museConfig("C:/no/such/muse-router.json").ok, false);
    await assert.rejects(generate({ secrets: "C:/no/such/muse-router.json", prompt: "x", refs: [], out: "C:/no/out.png" }), (e) => e.code === "not_configured" && /key not found/i.test(e.message));
  } finally { if (saved.b) process.env.MUSE_ROUTER_BASE = saved.b; if (saved.k) process.env.MUSE_ROUTER_KEY = saved.k; }
});

test("low resolution warning under 1000 px on the short side, none above", () => {
  assert.equal(MIN_SIDE, 1000);
  assert.equal(lowResWarning(498, 886), "Muse output is low resolution (498x886)");
  assert.equal(lowResWarning(1792, 999), "Muse output is low resolution (1792x999)");
  assert.equal(lowResWarning(1000, 1000), "");
});

test("aspect ratio follows the first reference; webp header size", () => {
  assert.equal(sizeFor({ width: 800, height: 1200 }), "1024x1792");
  assert.equal(sizeFor({ width: 1600, height: 900 }), "1792x1024");
  assert.equal(sizeFor({ width: 900, height: 900 }), "1024x1024");
  assert.equal(sizeFor(null), "1024x1024");
  const webp = Buffer.alloc(40); webp.write("RIFF", 0, "latin1"); webp.write("WEBP", 8, "latin1"); webp.write("VP8X", 12, "latin1");
  webp.writeUIntLE(497, 24, 3); webp.writeUIntLE(885, 27, 3);
  assert.deepEqual(imageSize(webp), { format: "webp", width: 498, height: 886 });
});
