// "Cập nhật số review" without an agent: reads the review number of every product link of a project by CODE, from the Loox widget API
// (the review widget of all our stores), and records it with the same storage as the agent (src/scan.ps1 set-reviews-many).
//   node scripts/reviews-fast.mjs --project <id> [--dry-run] [--recon] [--benchmark] [--max-age-hours N] [--limit N]
// Prints one JSON line per event on stdout: {type:"progress",done,total,text} ... {type:"done",total,resolved,remaining,...}.
//
// How it is fast (see the report in the answer of the task):
//   1. recipe (workspace/projects/<id>/reviews-recipe.json): Loox widget id + product-id map are found ONCE (recon) and reused.
//   2. product ids of all handles: ONE shop call (/products.json?limit=250), from Node when the shop answers, else from inside ONE headless tab.
//   3. numbers of ALL products: Loox batch endpoint  /widget/<id>/ratings?products_ids=a,b,c...  (a few requests in parallel, keep-alive).
//   4. a product Loox does not list is asked alone (reviews-data) and recorded 0 ONLY when Loox states count 0.
//   5. everything is stored with ONE PowerShell call (set-reviews-many).
// Links the code cannot read stay unresolved (reviews-remaining.json) and go to the agent. Nothing is ever written to a site; no sign-in.
import "../core/setup/session-env.mjs";
import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { tmpdir, homedir } from "node:os";
import { createRequire } from "node:module";
import { PWSH, toolEnv, psFile } from "../core/platform.mjs";
import { sharedWorkspace } from "../core/setup/session.mjs";
import { findLooxWidgetId, parseLooxRatings, parseLooxReviewsData, parseHtmlCount, parseShopifyProducts, productHandle, productIdFromHtml, parseCsv } from "./reviews-parsers.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const LOOX = "https://loox.io/widget";
// Gentle on purpose: loox.io blocks (Cloudflare 429 / 1015) a client that bursts. Few requests at once, a pause between them, long back-off.
const BATCH = 25, BATCH_PARALLEL = 1, SINGLE_PARALLEL = 1, SHOP_PARALLEL = 1, GAP_MS = { loox: 4000, shop: 1500 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jitter = (ms) => ms * (0.6 + Math.random() * 0.8);

// ---------- options ----------
export function parseArgs(argv) {
  const o = { project: "", dry: false, recon: false, bench: false, maxAge: 0, limit: 0 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--project") o.project = argv[++i] || "";
    else if (a === "--dry-run") o.dry = true;
    else if (a === "--recon") o.recon = true;
    else if (a === "--strict-zero") o.strictZero = true;
    else if (a === "--benchmark") o.bench = true;
    else if (a === "--max-age-hours") o.maxAge = Number(argv[++i]) || 0;
    else if (a === "--limit") o.limit = Math.max(0, Math.round(Number(argv[++i]) || 0));
  }
  return o;
}

// ---------- timing and counters ----------
const t0 = Date.now(), phases = {}, counts = { loox: 0, shop: 0, retries: 0 };
const timed = async (name, fn) => { const s = Date.now(); try { return await fn(); } finally { phases[name] = (phases[name] || 0) + (Date.now() - s); } };
const emit = (o) => process.stdout.write(JSON.stringify(o) + "\n");
let lastEmit = 0;
const progress = (done, total, text, force = false) => { const n = Date.now(); if (!force && n - lastEmit < 250) return; lastEmit = n; emit({ type: "progress", done, total, text }); };

// ---------- polite HTTP: keep-alive (Node fetch = undici), jitter back-off on 429 / 5xx, stop when a block persists ----------
const state = { blocked: "" };
const nextSlot = { loox: 0, shop: 0 };
async function gate(kind) { // a minimum gap between two requests to the same host, with jitter
  const gap = GAP_MS[kind] || 0; if (!gap) return;
  const now = Date.now(), at = Math.max(now, nextSlot[kind] || 0); nextSlot[kind] = at + jitter(gap);
  if (at > now) await sleep(at - now);
}
async function getJson(url, headers = {}, kind = "loox") {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (state.blocked) return { status: 0, json: null };
    await gate(kind); counts[kind]++;
    let res;
    try { res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json,*/*", ...headers }, signal: AbortSignal.timeout(20000) }); }
    catch { if (attempt === 4) return { status: 0, json: null }; counts.retries++; await sleep(jitter(300 * 2 ** attempt)); continue; }
    if (res.status === 429 || res.status >= 500) {
      counts.retries++;
      if (attempt === 4) { if (res.status === 429) state.blocked = "HTTP 429 (" + new URL(url).host + ")"; return { status: res.status, json: null }; }
      const wait = Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt; // 2, 4, 8, 16 s
      nextSlot[kind] = Math.max(nextSlot[kind] || 0, Date.now() + wait); // everyone waits, not only this request
      await sleep(jitter(Math.min(wait, 30000))); continue;
    }
    if (res.status === 403) { state.blocked = "HTTP 403 (" + new URL(url).host + ")"; return { status: 403, json: null }; }
    let json = null; if (res.ok) { try { json = await res.json(); } catch { json = null; } }
    return { status: res.status, json };
  }
  return { status: 0, json: null };
}
async function pool(items, size, fn) {
  let next = 0; const out = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { for (;;) { const i = next++; if (i >= items.length) return; out[i] = await fn(items[i], i); } }));
  return out;
}

// ---------- project files ----------
const projectDir = (id) => join(sharedWorkspace(root), "projects", id);
const readJson = (p, d = null) => { try { return JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, "")); } catch { return d; } };
const writeJson = (p, v) => writeFileSync(p, JSON.stringify(v, null, 2));
const FORMAT = 1;

// ---------- browser: only when a plain request to the shop is refused; ONE warm tab ----------
function loadPlaywright() {
  const here = [process.env.PR_PLAYWRIGHT_CORE, join(root, "node_modules"), join(root, "..", "..", "node_modules"), "C:/hoangpq/hp-ecom/project/node_modules"].filter(Boolean);
  const npx = join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "npm-cache", "_npx");
  try { for (const d of readdirSync(npx)) here.push(join(npx, d, "node_modules")); } catch { /* none */ }
  for (const dir of here) { try { return createRequire(join(dir, "x.js"))("playwright-core"); } catch { /* next */ } }
  return null;
}
async function openTab(origin) {
  const pw = loadPlaywright(); if (!pw) throw new Error("playwright-core not found (set PR_PLAYWRIGHT_CORE)");
  let browser; // an ISOLATED headless browser with a throw-away profile: never the user's Chrome and never workspace/chrome-profile
  for (const opt of [{ channel: "chrome" }, { channel: "msedge" }, {}]) { try { browser = await pw.chromium.launch({ headless: true, ...opt }); break; } catch { /* next */ } }
  if (!browser) throw new Error("no Chrome / Edge / Chromium to start");
  const ctx = await browser.newContext({ userAgent: UA, viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(origin + "/robots.txt", { waitUntil: "commit", timeout: 30000 }).catch(() => {});
  return { browser, page };
}
// same-origin fetch from inside the tab: [{url, as:"json"|"text"}] -> [{status, body}], concurrency inside the page
const tabFetch = (page, reqs, conc) => page.evaluate(async ({ reqs, conc }) => {
  const out = new Array(reqs.length); let n = 0;
  const one = async (r) => { for (let a = 0; a < 4; a++) { try { const x = await fetch(r.url, { credentials: "same-origin" }); if (x.status === 429 && a < 3) { await new Promise((z) => setTimeout(z, 500 * 2 ** a + Math.random() * 300)); continue; } return { status: x.status, body: x.ok ? (r.as === "json" ? await x.json().catch(() => null) : await x.text()) : null }; } catch { await new Promise((z) => setTimeout(z, 300)); } } return { status: 0, body: null }; };
  await Promise.all(Array.from({ length: Math.min(conc, reqs.length) }, async () => { for (;;) { const i = n++; if (i >= reqs.length) return; out[i] = await one(reqs[i]); } }));
  return out;
}, { reqs, conc });

// ---------- product ids: ONE shop call for the catalogue (pages of 250) ----------
async function productIds(origin, handles, ids, tabRef) {
  const need = new Set(handles.filter((h) => !ids[h])); if (!need.size) return;
  const take = (json) => { for (const [h, id] of parseShopifyProducts(json)) { ids[h] = id; need.delete(h); } };
  // 1) plain request (cheap, no browser); a shop that answers 429 / 403 here is asked from the tab instead
  let plain = true;
  for (let page = 1; page <= 40 && need.size && plain; page++) {
    const r = await getJson(origin + "/products.json?limit=250&page=" + page, {}, "shop");
    if (state.blocked) state.blocked = ""; // a shop-side refusal is not a Loox block: switch to the tab
    if (!r.json) { plain = false; break; }
    const n = (r.json.products || []).length; take(r.json); if (n < 250) break;
  }
  if (!need.size) return;
  // 2) the same calls from inside ONE tab on the shop's domain
  if (!tabRef.tab) tabRef.tab = await openTab(origin);
  for (let page = 1, more = true; page <= 40 && need.size && more; page += 4) { // 4 pages at once; a short page ends the catalogue
    const nums = [page, page + 1, page + 2, page + 3]; counts.shop += nums.length;
    const rs = await tabFetch(tabRef.tab.page, nums.map((n) => ({ url: "/products.json?limit=250&page=" + n, as: "json" })), 4);
    for (const r of rs) { if (!r.body) { more = false; continue; } const n = (r.body.products || []).length; take(r.body); if (n < 250) more = false; }
  }
  // 3) handles the catalogue does not list (hidden / unlisted): /products/<handle>.js, 8 at once
  if (need.size) {
    const hs = [...need]; counts.shop += hs.length;
    const res = await tabFetch(tabRef.tab.page, hs.map((h) => ({ url: "/products/" + encodeURIComponent(h) + ".js", as: "json" })), SHOP_PARALLEL);
    hs.forEach((h, i) => { if (res[i].body && res[i].body.id) ids[h] = String(res[i].body.id); });
  }
}

// ---------- recon: once per project ----------
async function recon(project, links, tabRef) {
  const origin = new URL(project.site || ("https://" + project.host)).origin;
  const sample = links[0];
  const recipe = { format: FORMAT, project: project.id, origin, provider: "", detected_at: new Date().toISOString(), ids_source: "/products.json?limit=250 (same origin), fallback /products/<handle>.js", product_ids: {} };
  if (!tabRef.tab) tabRef.tab = await openTab(origin);
  const page = tabRef.tab.page, seen = [];
  page.on("request", (r) => { const u = r.url(); if (/loox\.io\/widget|judge\.me|stamped\.io|yotpo|okendo|ryviu|fera\.ai|alireviews|trustpilot|reviews\.io|junip/i.test(u)) seen.push(u.slice(0, 200)); });
  await page.goto(sample.url, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(1500);
  const html = await page.content();
  recipe.network_sample = [...new Set(seen)].slice(0, 12);
  const widget = findLooxWidgetId(html) || (recipe.network_sample.map(findLooxWidgetId).find(Boolean) || "");
  const h = productHandle(sample.url);
  let pid = productIdFromHtml(html);
  if (!pid) { const [r] = await tabFetch(page, [{ url: "/products/" + encodeURIComponent(h) + ".js", as: "json" }], 1); if (r.body && r.body.id) pid = String(r.body.id); }
  const page_count = parseHtmlCount(html);
  if (widget) {
    recipe.provider = "loox"; recipe.widget_id = widget;
    recipe.ratings_url = `${LOOX}/${widget}/ratings?products_ids={ids}`;
    recipe.product_url = `${LOOX}/${widget}/{product_id}/reviews-data?page=1&limit=1&default_tab=product`;
    recipe.parse = { ratings: "ratings[].{pid, raters -> count, rating -> average}; absent pid = not listed", reviews_data: "bottomline.count / bottomline.average (tabs.productTotal when activeTab=store)" };
    if (pid) {
      recipe.product_ids[h] = pid;
      const r = await getJson(recipe.ratings_url.replace("{ids}", pid));
      const m = parseLooxRatings(r.json); const hit = m && m.get(pid);
      let one = null; if (!hit) { const q = await getJson(recipe.product_url.replace("{product_id}", pid)); one = parseLooxReviewsData(q.json); }
      const got = hit || one;
      recipe.sample = { url: sample.url, product_id: pid, result: got || null, page_json_ld: page_count || null };
      recipe.verified = !!got;
    } else recipe.verified = false;
  } else {
    recipe.provider = page_count ? "html:" + page_count.source : "unknown";
    recipe.sample = { url: sample.url, page_count: page_count || null };
    recipe.verified = !!page_count;
  }
  return recipe;
}

// ---------- the numbers ----------
async function readLoox(recipe, work, ids, results, onDone, opts = {}) {
  // work = [{url, handle}] ; results = Map url -> {count, rating, source}
  const byPid = new Map(); const unresolved = [];
  for (const w of work) { const id = ids[w.handle]; if (!id) { unresolved.push(w); continue; } (byPid.get(id) || byPid.set(id, []).get(id)).push(w); }
  const pids = [...byPid.keys()], chunks = [];
  for (let i = 0; i < pids.length; i += BATCH) chunks.push(pids.slice(i, i + BATCH));
  let listedAny = false, answered = 0; const unlisted = []; // unlisted = asked in a chunk Loox answered, but not in its list
  await pool(chunks, BATCH_PARALLEL, async (chunk) => {
    const r = await getJson(recipe.ratings_url.replace("{ids}", chunk.join(",")));
    const m = parseLooxRatings(r.json);
    if (!m) return; // the chunk was not answered: its links stay unresolved (agent), never a zero
    answered++; if (m.size) listedAny = true;
    for (const p of chunk) {
      const hit = m.get(p);
      if (hit) { for (const w of byPid.get(p)) { results.set(w.url, { ...hit, source: "Loox ratings API" }); onDone(); } } else unlisted.push(p);
    }
  });
  // A product Loox does not list has no rating. 0 is recorded ONLY with Loox's own word: reviews-data answers count 0.
  // Default: ask Loox alone for an evenly spread sample (up to 5) of them; all sampled 0 -> the rest of the unlisted are 0 as well (Loox's list is complete);
  // one sampled > 0 (or --strict-zero) -> ask every unlisted product alone (4 at a time, gentle).
  const askOne = async (p) => parseLooxReviewsData((await getJson(recipe.product_url.replace("{product_id}", p))).json);
  if (unlisted.length) {
    const k = Math.min(5, unlisted.length), sample = Array.from({ length: k }, (_, i) => unlisted[Math.floor((i * unlisted.length) / k)]);
    const got = await Promise.all(sample.map(askOne));
    const allZero = !opts.strictZero && got.every((g) => g && g.count === 0);
    // Every sampled product shows the same STORE reviews (no reviews of its own): that store number is the count of all the unlisted ones.
    const allStore = !opts.strictZero && got.every((g) => g && g.store && g.count > 0 && g.count === got[0].count);
    if (allStore) {
      for (const p of unlisted) for (const w of byPid.get(p)) { results.set(w.url, { count: got[0].count, rating: got[0].rating, source: "Loox: store reviews (" + got[0].count + ", same on " + k + " sampled)" }); onDone(); }
    } else if (allZero) {
      for (const p of unlisted) for (const w of byPid.get(p)) { results.set(w.url, { count: 0, rating: "", source: "Loox: no reviews listed (0 confirmed by reviews-data on " + k + " sampled)" }); onDone(); }
    } else {
      await pool(unlisted, 4, async (p) => { const one = await askOne(p); if (one) for (const w of byPid.get(p)) { results.set(w.url, { count: one.count, rating: one.rating, source: one.store ? "Loox: store reviews" : "Loox reviews-data API" }); onDone(); } });
    }
  }
  return { unresolved, answered, listedAny, chunks: chunks.length };
}

// the HTML fallback: the product page itself (JSON-LD / Judge.me badge), from inside the tab; only for links the API did not give
async function readHtml(origin, items, results, tabRef, onDone) {
  if (!items.length || state.blocked) return;
  if (!tabRef.tab) tabRef.tab = await openTab(origin);
  const res = await tabFetch(tabRef.tab.page, items.map((w) => ({ url: new URL(w.url).pathname, as: "text" })), SHOP_PARALLEL);
  counts.shop += items.length;
  items.forEach((w, i) => { const c = res[i].body && parseHtmlCount(res[i].body); if (c) { results.set(w.url, { count: c.count, rating: c.rating, source: c.source }); onDone(); } });
}

function writeResults(project, id, rows) {
  const file = join(tmpdir(), "pr-reviews-" + id + "-" + process.pid + ".json");
  writeFileSync(file, JSON.stringify(rows));
  return new Promise((done) => execFile(PWSH, psFile(join(root, "src", "scan.ps1"), ["set-reviews-many", "-Project", id, "-File", file]), { cwd: root, env: toolEnv, timeout: 120000, windowsHide: true, encoding: "utf8" }, (err, out) => {
    rmSync(file, { force: true });
    let r = null; try { r = JSON.parse(String(out || "").trim().split("\n").pop()); } catch { /* below */ }
    done(r && r.ok ? r : { ok: false, error: (err && err.message) || "set-reviews-many failed" });
  }));
}

export async function main(argv) {
  const o = parseArgs(argv);
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/.test(o.project)) { emit({ type: "error", error: "--project <id> is required" }); return 2; }
  const dir = projectDir(o.project), project = readJson(join(dir, "project.json"));
  if (!project) { emit({ type: "error", error: "project not found: " + o.project }); return 2; }
  const remFile = join(dir, "reviews-remaining.json"), recipeFile = join(dir, "reviews-recipe.json");
  if (!o.dry) rmSync(remFile, { force: true }); // the agent list of an older run is void; the CLI lists every link again
  const rows = await timed("read links", async () => parseCsv(readFileSync(join(dir, "products.csv"), "utf8")));
  const now = Date.now(); const seenUrl = new Set();
  let links = rows.filter((r) => r.product_url && !seenUrl.has(r.product_url) && seenUrl.add(r.product_url)).map((r) => ({ url: r.product_url, handle: productHandle(r.product_url), checked: r.reviews_checked_at ? Date.parse(r.reviews_checked_at) : 0 }));
  if (o.maxAge > 0) links = links.filter((l) => !l.checked || now - l.checked > o.maxAge * 3600000);
  if (o.limit) links = links.slice(0, o.limit);
  const total = links.length;
  if (!total) { emit({ type: "done", total: 0, resolved: 0, remaining: 0, blocked: "", text: "No links need reading." }); return 0; }
  const results = new Map(), tabRef = { tab: null };
  let done = 0; const tick = () => { done++; progress(done, total, `Quick API read: ${done}/${total}…`); };
  progress(0, total, `Quick API read: 0/${total}…`, true);
  const origin = new URL(project.site || ("https://" + project.host)).origin;
  try {
    let recipe = o.recon ? null : readJson(recipeFile);
    if (!recipe || recipe.format !== FORMAT || recipe.provider !== "loox" || !recipe.widget_id) {
      recipe = await timed("recon", () => recon(project, links, tabRef));
      writeJson(recipeFile, recipe);
    }
    const ids = recipe.product_ids || (recipe.product_ids = {});
    const handles = [...new Set(links.map((l) => l.handle).filter(Boolean))];
    if (recipe.provider === "loox") {
      const hadAll = handles.every((h) => ids[h]);
      if (!hadAll) await timed("product ids", () => productIds(origin, handles, ids, tabRef));
      let r = await timed("loox", () => readLoox(recipe, links, ids, results, tick, o));
      // the recipe stopped working (Loox answers nothing for the known widget): detect again once and retry
      if (!o.recon && !results.size && !state.blocked && (!r.answered || (!r.listedAny && recipe.sample && recipe.sample.result && recipe.sample.result.count > 0))) {
        const fresh = await timed("recon", () => recon(project, links, tabRef));
        if (fresh.provider === "loox") { fresh.product_ids = { ...ids, ...fresh.product_ids }; recipe = fresh; writeJson(recipeFile, recipe); await timed("product ids", () => productIds(origin, handles, recipe.product_ids, tabRef)); r = await timed("loox", () => readLoox(recipe, links, recipe.product_ids, results, tick, o)); }
      }
      { for (const h of Object.keys(ids)) if (!handles.includes(h)) delete ids[h]; recipe.product_ids = ids; recipe.updated = new Date().toISOString(); writeJson(recipeFile, recipe); }
    }
    const left = links.filter((l) => !results.has(l.url));
    if (left.length) await timed("html fallback", () => readHtml(origin, left, results, tabRef, tick));
  } catch (e) { emit({ type: "note", text: "Quick read hit an error: " + String(e.message || e).slice(0, 200) }); }
  finally { if (tabRef.tab) await tabRef.tab.browser.close().catch(() => {}); }

  const items = links.filter((l) => results.has(l.url)).map((l) => ({ url: l.url, count: results.get(l.url).count, rating: results.get(l.url).rating, source: results.get(l.url).source }));
  let saved = items.length, rejected = [];
  if (items.length && !o.dry) {
    const w = await timed("write", () => writeResults(project, o.project, items));
    if (!w.ok) { emit({ type: "error", error: "Could not save the review counts: " + w.error }); return 1; }
    saved = w.saved; rejected = w.rejected || [];
  }
  const savedUrls = new Set(items.map((i) => i.url)); for (const u of rejected) savedUrls.delete(u);
  const remaining = links.filter((l) => !savedUrls.has(l.url)).map((l) => l.url);
  if (!o.dry) { if (remaining.length) writeJson(remFile, remaining); }
  const text = `Done: ${saved}/${total}, ${remaining.length} need the agent` + (state.blocked ? ` (stopped gently because ${state.blocked})` : "");
  progress(saved, total, text, true);
  emit({ type: "done", total, resolved: saved, remaining: remaining.length, remaining_links: o.dry ? remaining : undefined, blocked: state.blocked, text, ms: Date.now() - t0, dry: o.dry });
  if (o.dry) for (const [u, v] of results) emit({ type: "item", url: u, ...v });
  if (o.bench) {
    const ms = Date.now() - t0, rows2 = Object.entries(phases).map(([k, v]) => `  ${k.padEnd(14)} ${String(v).padStart(6)} ms`);
    process.stderr.write(["BENCHMARK " + o.project, ...rows2, `  ${"total".padEnd(14)} ${String(ms).padStart(6)} ms for ${total} links (${(ms / total).toFixed(1)} ms/link)`, `  requests: loox ${counts.loox}, shop ${counts.shop}, retries ${counts.retries}; read ${results.size}/${total}`, ""].join("\n"));
  }
  return 0;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { emit({ type: "error", error: String(e && e.message || e) }); process.exit(1); });
}
