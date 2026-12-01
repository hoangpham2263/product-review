// Pure parsers of the review fast path (scripts/reviews-fast.mjs): no network, no files. Tested with tests/fixtures/reviews/.
// A parser answers { count, rating } or null; it never guesses: a number is returned only when the source states it.

const whole = (v) => { const n = typeof v === "string" ? Number(v.trim().replace(/,/g, "")) : v; return Number.isInteger(n) && n >= 0 ? n : null; };
const avg = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n <= 5 ? String(Math.round(n * 10) / 10) : ""; };

// ---------- Loox (https://loox.io/widget/<widget id>/...) ----------
export const LOOX_ID_RE = /loox\.io\/widget\/([A-Za-z0-9_-]{6,40})\//;
export const findLooxWidgetId = (html) => { const m = LOOX_ID_RE.exec(String(html || "")); return m ? m[1] : ""; };

// Batch endpoint  GET /widget/<id>/ratings?products_ids=1,2,3  ->  {"success":true,"ratings":[{"rating":4.8,"raters":5,"sum_of_ratings":24,"pid":"123"}]}
// A product without any review is NOT listed: absence is not a zero (the caller asks reviews-data for an explicit 0).
export function parseLooxRatings(json) {
  const out = new Map();
  if (!json || json.success !== true || !Array.isArray(json.ratings)) return null;
  for (const r of json.ratings) {
    const count = whole(r && r.raters);
    if (count === null || r.pid === undefined || r.pid === null) continue;
    out.set(String(r.pid), { count, rating: count ? avg(r.rating) : "" });
  }
  return out;
}

// Per product endpoint  GET /widget/<id>/<product id>/reviews-data?limit=1  ->  {"bottomline":{"average":4,"count":1},"tabs":{"productTotal":1,...}}
export function parseLooxReviewsData(json) {
  if (!json || typeof json !== "object" || !json.bottomline) return null;
  const tabs = json.tabs || {};
  // A product without reviews of its own shows the STORE's reviews (activeTab "store"): the shop wants that number (bottomline.count = storeTotal), flagged as store.
  const store = json.activeTab === "store" || tabs.isStoreReviewSample === true;
  const count = whole(json.bottomline.count);
  if (count === null) return null;
  const out = { count, rating: count ? avg(json.bottomline.average) : "" };
  return store ? { ...out, store: true } : out;
}

// ---------- JSON-LD / Judge.me badge in the product HTML (fallbacks) ----------
function* ldNodes(value) {
  if (Array.isArray(value)) { for (const v of value) yield* ldNodes(v); return; }
  if (!value || typeof value !== "object") return;
  yield value;
  if (value["@graph"]) yield* ldNodes(value["@graph"]);
}
export function parseJsonLd(html) {
  for (const m of String(html || "").matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data; try { data = JSON.parse(m[1]); } catch { continue; }
    for (const n of ldNodes(data)) {
      const ar = n.aggregateRating; if (!ar || typeof ar !== "object") continue;
      const count = whole(ar.reviewCount ?? ar.ratingCount);
      if (count !== null) return { count, rating: count ? avg(ar.ratingValue) : "" };
    }
  }
  return null;
}
export function parseJudgeMeBadge(html) {
  const tag = /<[^>]*class=["'][^"']*jdgm-prev-badge[^"']*["'][^>]*>/i.exec(String(html || ""));
  if (!tag) return null;
  const n = /data-number-of-reviews=["'](\d+)["']/i.exec(tag[0]);
  if (!n) return null;
  const a = /data-average-rating=["']([\d.]+)["']/i.exec(tag[0]);
  const count = Number(n[1]);
  return { count, rating: count && a ? avg(a[1]) : "" };
}
export const parseHtmlCount = (html) => { const a = parseJsonLd(html); if (a) return { ...a, source: "JSON-LD aggregateRating" }; const b = parseJudgeMeBadge(html); return b ? { ...b, source: "Judge.me badge" } : null; };

// ---------- Shopify ----------
export const productHandle = (url) => { try { const m = /\/products\/([^/?#]+)/.exec(new URL(url).pathname); return m ? decodeURIComponent(m[1]).toLowerCase() : ""; } catch { return ""; } };
export const parseShopifyProducts = (json) => new Map(((json && json.products) || []).filter((p) => p && p.handle && p.id).map((p) => [String(p.handle).toLowerCase(), String(p.id)]));
export function productIdFromHtml(html) {
  const s = String(html || "");
  const m = /"product"\s*:\s*\{[^{}]*?"id"\s*:\s*(\d{6,})/.exec(s) || /ShopifyAnalytics\.meta\.product\s*=\s*\{[^}]*?"id"\s*:\s*(\d{6,})/.exec(s) || /"productId"\s*:\s*"?(\d{6,})/.exec(s);
  return m ? m[1] : "";
}

// ---------- products.csv (BOM, quoted fields, "" escapes) ----------
export function parseCsv(text) {
  const rows = []; let row = [], cur = "", q = false;
  const s = String(text || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (c !== "\r") cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  const head = rows.shift() || [];
  return rows.filter((r) => r.length > 1 || r[0]).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}
