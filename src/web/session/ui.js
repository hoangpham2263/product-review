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
