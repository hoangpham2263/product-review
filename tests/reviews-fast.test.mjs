// scripts/reviews-parsers.mjs: the numbers of the fast review count (Loox, JSON-LD, Judge.me badge) are read exactly, never guessed.
//   node --test tests/reviews-fast.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findLooxWidgetId, parseLooxRatings, parseLooxReviewsData, parseJsonLd, parseJudgeMeBadge, parseHtmlCount, parseShopifyProducts, productIdFromHtml, productHandle, parseCsv } from "../scripts/reviews-parsers.mjs";
import { parseArgs } from "../scripts/reviews-fast.mjs";

const fx = (n) => readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "reviews", n), "utf8");
const json = (n) => JSON.parse(fx(n));

test("Loox batch ratings: count = raters, average to one decimal, zero raters kept, bad rows skipped", () => {
  const m = parseLooxRatings(json("loox-ratings.json"));
  assert.deepEqual(m.get("1001"), { count: 5, rating: "4.8" });
  assert.deepEqual(m.get("1002"), { count: 1, rating: "4" });
  assert.deepEqual(m.get("1003"), { count: 0, rating: "" });
  assert.equal(m.has("1004"), false);
  assert.equal(m.has("9999"), false, "a product Loox does not list is absent, never a zero");
  assert.equal(parseLooxRatings(json("loox-ratings-fail.json")), null);
  assert.equal(parseLooxRatings(null), null);
});

test("Loox reviews-data: bottomline count; a store sample never counts as the product's reviews", () => {
  assert.deepEqual(parseLooxReviewsData(json("loox-reviews-data.json")), { count: 1, rating: "4" });
  assert.deepEqual(parseLooxReviewsData(json("loox-reviews-data-zero.json")), { count: 0, rating: "" });
  assert.deepEqual(parseLooxReviewsData(json("loox-reviews-data-store-sample.json")), { count: 212, rating: "4.9", store: true });
  assert.equal(parseLooxReviewsData({}), null);
  assert.equal(parseLooxReviewsData({ bottomline: { count: "many" } }), null);
});

test("JSON-LD aggregateRating (also inside @graph, with a thousands comma); no rating = null", () => {
  assert.deepEqual(parseJsonLd(fx("product-jsonld.html")), { count: 1, rating: "4" });
  assert.deepEqual(parseJsonLd(fx("product-jsonld-graph.html")), { count: 1234, rating: "4.5" });
  assert.equal(parseJsonLd(fx("product-no-rating.html")), null);
  assert.equal(parseJsonLd(""), null);
});

test("Judge.me badge and the combined HTML reader", () => {
  assert.deepEqual(parseJudgeMeBadge(fx("judgeme-badge.html")), { count: 3, rating: "4.7" });
  assert.equal(parseHtmlCount(fx("judgeme-badge.html")).source, "Judge.me badge");
  assert.equal(parseHtmlCount(fx("product-jsonld.html")).source, "JSON-LD aggregateRating");
  assert.equal(parseHtmlCount("<html></html>"), null);
});

test("Loox widget id, Shopify product id and handle", () => {
  assert.equal(findLooxWidgetId(fx("product-jsonld.html")), "AbCdEf1234");
  assert.equal(findLooxWidgetId("<html></html>"), "");
  assert.equal(productIdFromHtml(fx("product-jsonld.html")), "10010010");
  assert.equal(productHandle("https://shop.example/products/Sample-One?variant=1"), "sample-one");
  assert.equal(productHandle("https://shop.example/collections/all"), "");
  const m = parseShopifyProducts(json("shopify-products.json"));
  assert.equal(m.get("sample-one"), "1001"); assert.equal(m.size, 2);
});

test("products.csv: BOM, quoted commas and doubled quotes", () => {
  const rows = parseCsv(fx("products.csv"));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, "Sample, One"); assert.equal(rows[1].title, 'Say "hi"');
  assert.equal(rows[0].reviews_checked_at, "2026-11-27T15:16:48"); assert.equal(rows[1].reviews_checked_at, "");
});

test("command line options", () => {
  assert.deepEqual(parseArgs(["--project", "x-com", "--dry-run", "--max-age-hours", "6", "--limit", "5"]), { project: "x-com", dry: true, recon: false, bench: false, maxAge: 6, limit: 5 });
});
