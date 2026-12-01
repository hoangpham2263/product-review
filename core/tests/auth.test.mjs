// Auth secrets file (core/tabs/kit/auth.mjs): the default password is written only for a missing / empty / broken auth.json, never over an
// existing hash because a read failed for a moment (security note 2026-12-01).
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createAuth } from "../tabs/kit/auth.mjs";
import { readJsonStrict } from "../tabs/kit/fsafe.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const tempDir = (p) => mkdtempSync(join(tmpdir(), p + "-"));
const cleanup = (d) => rmSync(d, { recursive: true, force: true });

const fileOf = (ws) => join(ws, "secrets", "auth.json");
const busy = () => Object.assign(new Error("EBUSY: resource busy or locked"), { code: "EBUSY" });
// a reader that fails `n` times (a transient error), then reads the real file
const flaky = (n) => { let left = n; const calls = { n: 0 }; return { calls, readJson: (f, fb) => { calls.n++; if (left-- > 0) throw busy(); return readJsonStrict(f, fb); } }; };

test("auth: a missing auth.json gets the default password", () => {
  const ws = tempDir("auth-new");
  try {
    const a = createAuth(ws, {}, []);
    const j = JSON.parse(readFileSync(fileOf(ws), "utf8"));
    assert.equal(j.isDefault, true); assert.ok(j.hash && j.key);
    assert.equal(a.usingDefault(), true); assert.equal(a.checkPassword("admin123"), true);
  } finally { cleanup(ws); }
});

test("auth: a transient read failure never overwrites an existing hash", () => {
  const ws = tempDir("auth-busy");
  try {
    createAuth(ws, {}, []).setPassword("a-real-password");
    const before = readFileSync(fileOf(ws), "utf8");
    // fails twice, then reads: the hash is kept, nothing written
    const r = flaky(2), a = createAuth(ws, {}, [], { readJson: r.readJson });
    assert.equal(readFileSync(fileOf(ws), "utf8"), before, "auth.json unchanged");
    assert.ok(r.calls.n >= 3, "retried");
    assert.equal(a.checkPassword("a-real-password"), true); assert.equal(a.checkPassword("admin123"), false);
    // fails every time: refuses to start, file unchanged (never the default)
    const r2 = flaky(1000);
    assert.throws(() => createAuth(ws, {}, [], { readJson: r2.readJson }), (e) => e.code === "EBUSY" && /NOT replaced/.test(e.message));
    assert.equal(readFileSync(fileOf(ws), "utf8"), before, "auth.json unchanged after a persistent read error");
  } finally { cleanup(ws); }
});

test("auth: read failures at run time fail closed and never write a file without the hash", () => {
  const ws = tempDir("auth-run");
  try {
    let fail = false;
    const io = { readJson: (f, fb) => { if (fail) throw busy(); return readJsonStrict(f, fb); } };
    const a = createAuth(ws, {}, [], io); a.setPassword("a-real-password");
    const cookie = a.makeCookie(), before = readFileSync(fileOf(ws), "utf8");
    assert.equal(a.validCookie(cookie), true);
    fail = true;
    assert.equal(a.checkPassword("a-real-password"), false, "unreadable = refused");
    assert.equal(a.validCookie(cookie), false, "unreadable = no key = no valid cookie");
    assert.throws(() => a.invalidateSessions(), /EBUSY/);
    assert.throws(() => a.setPassword("another-password"), /EBUSY/);
    assert.throws(() => a.makeCookie(), /EBUSY/);
    assert.equal(readFileSync(fileOf(ws), "utf8"), before, "auth.json unchanged");
    fail = false;
    assert.equal(a.validCookie(cookie), true); assert.equal(a.checkPassword("a-real-password"), true);
  } finally { cleanup(ws); }
});

test("auth: an empty or broken auth.json gets the default after a retry (a copy of the broken file is kept)", () => {
  for (const text of ["", "{not json", "{}"]) {
    const ws = tempDir("auth-bad");
    try {
      mkdirSync(join(ws, "secrets"), { recursive: true }); writeFileSync(fileOf(ws), text);
      const r = flaky(0), a = createAuth(ws, {}, [], { readJson: r.readJson });
      assert.ok(r.calls.n >= 2, "read again before replacing");
      assert.equal(a.usingDefault(), true); assert.equal(a.checkPassword("admin123"), true);
      if (text && text !== "{}") assert.ok(readdirSync(join(ws, "secrets")).some((n) => n.startsWith("auth.json.corrupt-")), "broken file kept");
      assert.equal(existsSync(fileOf(ws)), true);
    } finally { cleanup(ws); }
  }
});
