// Small DOM helpers shared by the shell pages (modules): escaping, icons, fetch, toasts.
import { ICONS } from "/js/icons.js";
import { ICONS_PR } from "/js/icons-pr.js";

export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const icon = (name, cls = "") => `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS_PR[name] || ""}</svg>`;
export const api = async (p, opt) => {
  const r = await fetch(p, opt);
  if (r.status === 401 && !p.startsWith("/shell/api/login") && !p.startsWith("/shell/api/password")) { (window.top || window).location.href = "/login"; throw new Error("Login required"); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
};
export const post = (p, b) => api(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b ?? {}) });
export function toast(msg, isErr = false) {
  let box = $(".toasts"); if (!box) { box = document.createElement("div"); box.className = "toasts"; document.body.append(box); }
  const d = document.createElement("div"); d.textContent = msg; if (isErr) d.className = "err"; box.append(d); setTimeout(() => d.remove(), 4000);
}

// ===== Kit helpers (copied from regen-image ui/js/ui.js: empty state, mm:ss, numbox + its one delegated click handler) =====
export const empty = (iconName, text, action = "") => `<div class="hp-empty"><span class="chip tint-slate">${icon(iconName)}</span><p>${esc(text)}</p>${action}</div>`;
export const mmss = (sec) => { const s = Math.max(0, Math.round(sec) || 0); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };

// ---- numbox (kit, from Product Review): a number field with its own up / down buttons instead of the browser spinner. ONE pattern for every
// number input (counts, slots, coordinates). <span class="numbox"><input class="input" type="number" …><span class="nbspin"><button class="up">
// <button class="down"></span></span>; the buttons step the input (min / max / step respected) and fire input + change like typing does.
export const numbox = ({ id = "", value = "", min, max, step, label = "", attrs = "", cls = "" } = {}) => `<span class="numbox${cls ? " " + cls : ""}"><input class="input" type="number" inputmode="numeric"${id ? ` id="${esc(id)}"` : ""} value="${esc(value)}"${min !== undefined ? ` min="${esc(min)}"` : ""}${max !== undefined ? ` max="${esc(max)}"` : ""}${step !== undefined ? ` step="${esc(step)}"` : ""}${label ? ` aria-label="${esc(label)}"` : ""}${attrs ? " " + attrs : ""}><span class="nbspin"><button type="button" class="up" tabindex="-1" aria-label="+1">${icon("chevronUp")}</button><button type="button" class="down" tabindex="-1" aria-label="-1">${icon("chevronDown")}</button></span></span>`;
if (typeof document !== "undefined" && document.addEventListener) document.addEventListener("click", (e) => {
  const b = e.target.closest?.(".numbox .nbspin button"); if (!b || b.disabled) return;
  const i = b.closest(".numbox").querySelector("input"); if (!i || i.disabled || i.readOnly) return;
  if (b.classList.contains("up")) i.stepUp(); else i.stepDown();
  i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true }));
});

// ===== Preview panel (same names as the kit's preview panel: .preview-panel .pp-head .pp-body .pp-media .pp-details .pp-dl .pp-actions; delete this block and its pr.css part when hp.css has it) =====
// The ONE large preview of the app: an in-page panel that fills the page area it is opened in (here the session iframe under the shell's topbar, so never the menu) with a small gap.
// Sticky header: title, Trước / n/N / Sau (when items.length > 1), Đóng. Body: the media column and the details column (each scrolls on its own from 64rem, stacked under it);
// the actions stick to the bottom of the details column. The page behind is inert (no focus, no scroll, aria-hidden). Esc closes (topmost panel only), ← → step, onKey(e, handle)
// gets the other keys (never while typing).
//   openPreviewPanel({ title, items, index, renderMedia(item, h), renderDetails(item, h), actions(item, h), onClose, onKey, wide, single })
//   title: text or (item) => text; render*/actions return a Node, an array of Nodes or nothing. Without render functions the caller fills h.media / h.content / h.actions itself
//   (pickers, editors: items = [null]). wide: the media column gets the larger share; single: media only. Returns the handle { close, go(i), step(d), setItems(items), media, content, actions, ... }.
export function openPreviewPanel({ title = "", items = [null], index = 0, renderMedia = null, renderDetails = null, actions = null, onClose = null, onKey = null, wide = false, single = false } = {}) {
  const root = document.createElement("div");
  root.className = "preview-panel" + (wide ? " wide-media" : "") + (single ? " single" : "");
  root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true");
  root.innerHTML = `<header class="pp-head"><h2></h2><div class="pp-nav"><button class="btn pp-prev" type="button" data-variant="outline" data-size="sm">${icon("chevronLeft")}Previous</button><span class="pp-count"></span><button class="btn pp-next" type="button" data-variant="outline" data-size="sm">Next${icon("chevronRight")}</button><button class="btn pp-close" type="button" data-variant="ghost" data-size="icon-sm" aria-label="Close" title="Close">${icon("x")}</button></div></header><div class="pp-body"><div class="pp-media"></div><div class="pp-details"><div class="pp-content"></div><div class="pp-actions"></div></div></div>`;
  const q = (s) => root.querySelector(s);
  if (single) q(".pp-details").remove();
  const h = { root, items, index, closed: false, onClose, media: q(".pp-media"), content: q(".pp-content"), actions: q(".pp-actions"), cancel: null };
  const fill = (box, v) => { if (v !== undefined && v !== null) box.replaceChildren(...[].concat(v)); };
  h.title = (t) => { q("h2").textContent = t; root.setAttribute("aria-label", t); };
  h.redraw = () => {
    const item = h.items[h.index], many = h.items.length > 1;
    q(".pp-prev").hidden = q(".pp-next").hidden = q(".pp-count").hidden = !many;
    q(".pp-count").textContent = `${h.index + 1}/${h.items.length}`;
    h.title(typeof title === "function" ? title(item, h) : title);
    if (renderMedia) fill(h.media, renderMedia(item, h));
    if (renderDetails) fill(h.content, renderDetails(item, h));
    if (actions) fill(h.actions, actions(item, h));
    if (renderMedia || renderDetails) for (const s of [h.media, q(".pp-details")]) if (s) s.scrollTop = 0;
  };
  h.go = (i) => { h.index = i; h.redraw(); };
  h.step = (d) => { if (h.items.length > 1) h.go((h.index + d + h.items.length) % h.items.length); };
  h.setItems = (list2) => { h.items = list2; if (h.index >= list2.length) h.index = Math.max(0, list2.length - 1); h.redraw(); };
  const top = () => { const all = document.querySelectorAll(".preview-panel, .dialog-overlay"); return all[all.length - 1] === root; };
  const keys = (e) => {
    if (!top()) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); (h.cancel || h.close)(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select")) return;
    if (e.key === "ArrowLeft" && h.items.length > 1) { e.preventDefault(); h.step(-1); }
    else if (e.key === "ArrowRight" && h.items.length > 1) { e.preventDefault(); h.step(1); }
    else onKey?.(e, h);
  };
  // the page behind stays inert while the panel is open
  const behind = [...document.body.children].filter((n) => !n.inert && !/^(SCRIPT|STYLE|LINK)$/.test(n.tagName));
  h.close = () => {
    if (h.closed) return;
    h.closed = true; removeEventListener("keydown", keys, true); root.remove();
    for (const n of behind) { n.inert = false; n.removeAttribute("aria-hidden"); }
    if (!document.querySelector(".preview-panel, .dialog-overlay")) document.body.style.overflow = "";
    h.onClose?.();
  };
  q(".pp-prev").onclick = () => h.step(-1); q(".pp-next").onclick = () => h.step(1); q(".pp-close").onclick = () => (h.cancel || h.close)();
  for (const n of behind) { n.inert = true; n.setAttribute("aria-hidden", "true"); }
  document.body.append(root); document.body.style.overflow = "hidden";
  addEventListener("keydown", keys, true);
  h.redraw();
  q(".pp-close").focus();
  return h;
}
// ===== end of the preview panel =====
