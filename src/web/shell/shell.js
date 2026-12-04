// The web app's frame: sidebar with one entry per live session (GET /shell/api/tabs every 3 s), a topbar, and the session pages in iframes
// (/s/<session>/, served and proxied by core/tabs/shell-web.mjs). An iframe is created once and kept: switching only shows / hides it, so a run
// panel keeps its state. Same behaviour as the old tab window: hide a tab (the session keeps running), "Dừng phiên" for an idle windowless session,
// "Mở dự án" opens a project as a session, the choice of tab is remembered.
import { $, esc, icon, post, toast, empty as emptyState, mmss } from "/app/ui.js";
import { renderNetworkCards } from "/app/net-settings.js";

const THEMES = ["light", "dark", "system"], THEME_VI = { light: "Light", dark: "Dark", system: "System" };
// Theme logic lives in boot.js (window.applyTheme / themeMode, live OS + cross-document sync). The button only mirrors the chosen mode.
const themeNow = () => window.themeMode();
const themeIcon = (m = themeNow()) => icon({ light: "sun", dark: "moon", system: "monitor" }[m]); // the icon shows the CHOSEN mode, like theme-switch.tsx
const paintThemeButton = (m) => { const b = document.getElementById("theme"); if (!b) return; b.innerHTML = themeIcon(m); b.title = `Theme: ${THEME_VI[m]}`; };
document.addEventListener("hp-theme-change", (e) => paintThemeButton(e.detail.mode));
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

const theme = themeNow();
$("#root").innerHTML = `
<div class="shell">
  <aside class="hp-sidebar" id="sidebar">
    <div class="brandwrap"><a class="brand" href="/" aria-label="Product Review"><span class="brand-tile" aria-hidden="true"><img src="/icon.svg" alt="" width="40" height="40"></span><span class="brand-text"><strong class="brand-name">Product Review</strong><small class="brand-sub">Vani Prod Review</small></span></a></div>
    <nav aria-label="Sessions">
      <div><p class="nav-label">Sessions</p><div class="nav-list" id="tabs" role="tablist" aria-label="Sessions"></div></div>
      <div><p class="nav-label">Projects</p><div class="nav-list"><button class="nav-link" type="button" id="plus" title="Open a project in a tab">${icon("plus", "nav-icon")}<span class="nav-text truncate">Open project</span></button></div></div>
      <div><p class="nav-label">System</p><div class="nav-list">
        <button class="nav-link" type="button" id="navnet" title="Network access and password">${icon("wifi", "nav-icon")}<span class="nav-text truncate">Network &amp; password</span></button>
      </div></div>
    </nav>
  </aside>
  <div class="scrim mob-only" id="scrim" hidden></div>
  <div class="main-col">
    <header class="topbar">
      <button class="hc mob-only" id="menu" type="button" aria-label="Open menu">${icon("menu")}</button>
      <button class="hc desk-only" id="collapse" type="button" aria-label="Collapse menu" title="Collapse menu">${icon("panelLeftClose")}</button>
      <nav class="crumbs" id="crumbs" aria-label="Location"></nav>
      <div class="controls">
        <button class="hc run-chip" id="runind" type="button" hidden aria-haspopup="dialog" aria-expanded="false" aria-controls="runpanel"><span class="run-dot" aria-hidden="true"></span><span class="run-chip-t"></span></button>
        <button class="hc has-text" id="update" type="button" hidden>${icon("download")}<span class="lbl">Update</span></button>
        <button class="hc t-theme" id="theme" type="button" title="Theme: ${THEME_VI[theme]}" aria-label="Theme">${themeIcon()}</button>
        <div class="dropdown-menu" id="usermenu">
          <button class="hc t-primary round" type="button" id="usermenu-trigger" aria-haspopup="menu" aria-controls="usermenu-menu" aria-expanded="false" aria-label="Account">${icon("user")}</button>
          <div id="usermenu-popover" data-popover aria-hidden="true"><div role="menu" id="usermenu-menu" aria-labelledby="usermenu-trigger">
            <div role="heading" class="menu-head"><b>admin</b><span>Product Review</span></div><hr role="separator">
            <button type="button" role="menuitem" id="logout">${icon("logOut")}Sign out</button>
          </div></div>
        </div>
      </div>
    </header>
    <div class="snav" id="snav" hidden>
      <nav class="snav-tabs" id="snavtabs" aria-label="Session pages"></nav>
      <div class="snav-end"><button class="hc has-text t-emerald" id="reload" type="button">${icon("refresh")}<span class="lbl">Reload</span></button></div>
    </div>
    <div class="runpanel" id="runpanel" role="dialog" aria-label="Sessions" hidden><div class="runpanel-list" id="runlist"></div></div>
    <main class="stage" id="stage">
      <div class="stage-empty" id="empty" hidden>${emptyState("layers", "No project open. Choose one:", `<button class="btn" type="button" id="emptyopen" data-variant="default">${icon("plus")}Open project</button>`)}</div>
      <div class="page stage-view" id="netview" hidden><div class="stack" id="netbody"></div></div>
    </main>
  </div>
</div>`;

const tabsEl = $("#tabs"), stage = $("#stage"), empty = $("#empty"), netview = $("#netview");
const tabs = new Map(); // key = session -> { link, dot, name, frame, row, missing }
let current = "", picked = false, starting = [], refreshes = 0, view = "tabs";
const keyOf = (t) => `${t.session}`;
// The address keeps the place: ?s=<session>&p=<page> (page: review | setup) or ?v=net. A reload or a shared link comes back to the same page.
const qs0 = new URLSearchParams(location.search), PAGES = ["review", "setup"];
const NAV = [["", "Overview", "layoutDashboard"], ["review", "Review results", "circleCheck"], ["setup", "Settings", "settings"]], PAGE_LABEL = { review: "Review results", setup: "Settings" };
if (qs0.has("s")) store.set("pr.tabs.current", qs0.get("s") === "_default" ? "" : qs0.get("s"));
const startPage = PAGES.includes(qs0.get("p")) ? qs0.get("p") : "", startSec = /^[a-z]{1,12}$/.test(qs0.get("sec") || "") ? qs0.get("sec") : "";
let startNet = qs0.get("v") === "net";
const remembered = () => store.get("pr.tabs.current");
function syncUrl() {
  const q = new URLSearchParams();
  if (view === "net") q.set("v", "net");
  else { const t = tabs.get(current); if (t) { q.set("s", t.row.session || "_default"); if (t.page) q.set("p", t.page); if (t.page === "setup" && t.sec) q.set("sec", t.sec); } }
  const s = q.toString(); history.replaceState(null, "", location.pathname + (s ? "?" + s : ""));
}
// The Cấu hình page tells the shell which section it shows (?sec=), so a reload of the shell comes back to it.
addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data || e.data.pr !== "sec" || !/^[a-z]{1,12}$/.test(e.data.sec)) return;
  const entry = [...tabs.values()].find((t) => t.frame.contentWindow === e.source);
  if (entry) { entry.sec = e.data.sec; if (tabs.get(current) === entry) syncUrl(); }
});
const hidden = new Set((() => { try { return JSON.parse(store.get("pr.tabs.hidden") || "[]"); } catch { return []; } })());
const saveHidden = () => store.set("pr.tabs.hidden", JSON.stringify([...hidden]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// ----- frame chrome: drawer, collapse, theme, user menu -----
const closeDrawer = () => { document.documentElement.dataset.drawer = ""; $("#scrim").hidden = true; };
$("#menu").onclick = () => { const o = document.documentElement.dataset.drawer === "open"; document.documentElement.dataset.drawer = o ? "" : "open"; $("#scrim").hidden = o; };
$("#scrim").onclick = closeDrawer;
addEventListener("keydown", (e) => { if (e.key === "Escape" && document.documentElement.dataset.drawer === "open" && !stack.length) { closeDrawer(); $("#menu")?.focus(); } });
matchMedia("(min-width: 64rem)").addEventListener("change", (e) => { if (e.matches) closeDrawer(); });
$("#collapse").onclick = () => { const c = document.documentElement.dataset.nav === "collapsed"; document.documentElement.dataset.nav = c ? "" : "collapsed"; store.set(window.__navKey, c ? "" : "collapsed"); };
$("#theme").onclick = () => { const next = THEMES[(THEMES.indexOf(themeNow()) + 1) % 3]; window.applyTheme(next); };
$("#logout").onclick = async () => { await post("/shell/api/logout"); location.href = "/login"; };

function crumbs() {
  const t = tabs.get(current);
  const items = [{ label: "Product Review", root: true }];
  if (view === "net") items.push({ label: "Network & password" });
  else if (t) { items.push({ label: t.row.label }); if (t.page) items.push({ label: PAGE_LABEL[t.page] }); }
  else items.push({ label: "Sessions" });
  $("#crumbs").innerHTML = `<ol>${items.map((c, i) => `${i ? `<li class="sep" aria-hidden="true">/</li>` : ""}<li class="${c.root ? "root" : ""}">${i === items.length - 1 ? `<span aria-current="page">${esc(c.label)}</span>` : `<span class="muted">${esc(c.label)}</span>`}</li>`).join("")}</ol>`;
}

// ----- tabs -----
const visible = () => [...tabs].filter(([, t]) => !t.link.hidden);
function paint() {
  for (const [k, t] of tabs) {
    const on = view === "tabs" && k === current;
    if (on) t.link.setAttribute("aria-current", "page"); else t.link.removeAttribute("aria-current");
    t.link.setAttribute("aria-selected", String(on));
    t.frame.classList.toggle("on", on);
    if (on && !t.frame.getAttribute("src")) t.frame.src = t.frame.dataset.src;
  }
  netview.hidden = view !== "net";
  empty.hidden = view !== "tabs" || visible().length > 0;
  if (view === "net") $("#navnet").setAttribute("aria-current", "page"); else $("#navnet").removeAttribute("aria-current");
  crumbs(); paintNav(); syncUrl();
  const cur = tabs.get(current); if (view === "tabs" && cur && !cur.link.hidden && !(Date.now() - (cur.checked || 0) < 6 * 3600e3)) { cur.checked = Date.now(); setTimeout(() => checkUpdate(cur), 3000); }
}
function select(key, byPerson = false) {
  if (!tabs.has(key)) return;
  current = key; view = "tabs";
  if (byPerson) { picked = true; store.set("pr.tabs.current", tabs.get(key).row.session); closeDrawer(); }
  paint();
}
function show(key) { if (hidden.delete(key)) saveHidden(); const t = tabs.get(key); if (t) t.link.hidden = false; select(key, true); }
function selectFallback() {
  const want = remembered() ?? "", list = visible();
  const pick = list.find(([, t]) => t.row.session === want) || list[0];
  if (pick) select(pick[0]); else { current = ""; paint(); }
}
const describe = (t) => [t.status_line, `Session: ${t.session || "default"}`, t.project ? `Project: ${t.project_name || t.project}` : "", t.profile_label ? `Chrome: ${t.profile_label}` : "", `Port ${t.port}`].filter(Boolean).join("\n");
function add(t) {
  const key = keyOf(t);
  const link = el("a", "nav-link"); link.href = "#"; link.setAttribute("role", "tab");
  const ico = el("span", "nav-icon"), dot = el("span", "sdot"), name = el("span", "truncate"), body = el("span", "nav-text nav-body"), prog = el("span", "nav-prog"), pbar = el("span", "progress"), pfill = el("span"), ptxt = el("small", "nav-prog-t"), x = el("span", "tab-x");
  pbar.append(pfill); prog.append(pbar, ptxt); prog.hidden = true; body.append(name, prog);
  x.innerHTML = icon("x"); x.title = "Close tab"; x.setAttribute("role", "button"); x.setAttribute("aria-label", "Close tab");
  ico.append(dot); link.append(ico, body, x);
  link.onclick = (e) => { e.preventDefault(); if (x.contains(e.target)) closeTab(key); else select(key, true); };
  link.addEventListener("auxclick", (e) => { if (e.button === 1) closeTab(key); });
  const frame = el("iframe", "sframe"); const page0 = (t.session || "_default") === qs0.get("s") ? startPage : "";
  frame.dataset.src = t.path + (page0 ? page0 + (page0 === "setup" && startSec ? "?sec=" + startSec : "") : ""); // loaded when its tab is first shown (the browser allows few connections per host)
  const entry = { link, dot, name, prog, pbar, pfill, ptxt, frame, row: t, missing: 0, page: page0, sec: page0 === "setup" ? startSec : "" };
  // A session that is still starting or busy answers the proxy with a JSON error (502) instead of the page: that would stay a blank frame. Load again until the page's #client exists.
  let tries = 0;
  frame.addEventListener("load", () => {
    let ok = true, page = "";
    try { const d = frame.contentDocument; ok = /html/.test(d.contentType || "") ; page = PAGES.find((p) => frame.contentWindow.location.pathname.endsWith("/" + p)) || ""; } catch {}
    if (ok && entry.page !== page) { entry.page = page; if (page !== "setup") entry.sec = ""; if (tabs.get(current) === entry) { syncUrl(); crumbs(); paintNav(); } }
    if (!ok && frame.getAttribute("src") && tries++ < 12) setTimeout(() => { if (frame.isConnected) frame.src = frame.dataset.src; }, 1500);
  });
  stage.append(frame);
  link.hidden = hidden.has(key);
  tabs.set(key, entry);
  update(entry, t);
}
// ----- run indicator (fixed top bar): what runs, on what, progress, time, per session; read from each session's own status endpoints (every ~4 s) -----
const IND_KIND = { flow: "Images & reviews", scan: "Scan website", reviews: "Update review counts", queue: "Add to queue", prep: "Prepare ahead", index: "Tag image library" };
async function probe(e) {
  if (e.probing || Date.now() - (e.probeAt || 0) < 3500) return;
  e.probing = true; e.probeAt = Date.now();
  try {
    const get = (p) => fetch(e.row.path + p, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [a, l] = await Promise.all([get("api/agent/status"), get("api/light/status")]);
    const r = a && a.active ? a : l && l.active ? l : null;
    const p = r && r.progress && r.progress.total > 0 ? r.progress : null;
    e.job = r ? { kind: IND_KIND[r.mode] || "Running", mode: r.mode || "", light: r === l, prog: p ? `${p.done}/${p.total}` : "", done: p ? p.done : 0, total: p ? p.total : 0, nums: (r.progress && r.progress.nums) || null, label: (r.progress && r.progress.label) || "", eta: p && p.eta_min ? p.eta_min : 0, text: String(r.last_text || "").replace(/\s+/g, " ").trim(), err: String(r.error || ""), t0: Date.now() - (r.elapsed_s || 0) * 1000 } : null;
    e.err = !r && a && a.status === "failed" ? String(a.error || a.last_text || "").replace(/\s+/g, " ").trim().slice(0, 160) : "";
  } finally { e.probing = false; }
  paintInd(); paintSide(e); if (tabs.get(current) === e) paintNav();
}
// The one-line phase of a running job: "Writing reviews 7/20", "Generating images 12/20", ...; the other run types use their own label's first part.
function phaseOf(j) {
  const n = j.nums;
  if (j.mode === "flow" && n && n.n) {
    if (n.ctx < n.n) return `Reading products ${n.ctx}/${n.n}`;
    if (n.img < n.n) return `Generating images ${n.img}/${n.n}`;
    if (n.rev < n.n) return `Writing reviews ${n.rev}/${n.n}`;
    return `Finishing ${n.fin}/${n.n}`;
  }
  const first = j.label.split(" · ").filter((x) => !/^\d+:\d\d(:\d\d)?$/.test(x) && !/min left$/.test(x))[0] || "";
  return first || j.text.slice(0, 80) || j.kind;
}
const STOP_URL = { flow: "api/agent/stop", scan: "api/scan/stop", reviews: "api/project/reviews/stop", queue: "api/project/queue/stop", prep: "api/project/prep/stop", index: "api/library/index/stop" };
const pct = (j) => (j.total > 0 ? Math.max(0, Math.min(100, Math.round((100 * j.done) / j.total))) : 0);
const setT = (node, text) => { if (node.textContent !== text) node.textContent = text; };
// Sidebar: a running session shows a thin bar and n/m under its name; an idle one shows nothing extra.
function paintSide(e) {
  const j = e.job; e.prog.hidden = !j;
  if (!j) return;
  e.pbar.classList.toggle("marquee", !(j.total > 0));
  e.pfill.style.width = j.total > 0 ? pct(j) + "%" : "";
  setT(e.ptxt, j.total > 0 ? j.prog : "");
}
// Topbar chip: short ("2 running" + one dot per session); the panel lists every session.
const panel = $("#runpanel"), plist = $("#runlist"), chip = $("#runind");
function paintInd() {
  const running = [...tabs].filter(([, e]) => e.job);
  chip.hidden = !running.length;
  if (!running.length) { closePanel(); return; }
  const one = running.length === 1 ? running[0][1].job : null;
  const text = one ? `1 running${one.prog ? " · " + one.prog : ""}` : `${running.length} running`;
  const t = chip.querySelector(".run-chip-t"), sig = text + "|" + running.map(([k]) => k).join(",");
  if (t.dataset.sig !== sig) {
    t.dataset.sig = sig; t.textContent = text;
    const dots = el("span", "run-dots"); dots.setAttribute("aria-hidden", "true");
    if (running.length > 1) for (let i = 0; i < Math.min(running.length, 6); i++) dots.append(el("i"));
    t.append(dots);
    chip.setAttribute("aria-label", text + ". Show every session.");
  }
  chip.title = "Show every session";
  for (const [, e] of tabs) paintSide(e);
  paintPanel();
}
function rowOf(k, e) {
  if (e.pr) return e.pr;
  const r = el("div", "rp-row"), head = el("div", "rp-head"), dot = el("span", "sdot"), name = el("span", "rp-name truncate"), st = el("span", "rp-state");
  head.append(dot, name, st);
  const phase = el("div", "rp-phase"), bar = el("div", "progress"), fill = el("span"); bar.append(fill);
  const meta = el("div", "rp-meta"), err = el("div", "rp-err"), acts = el("div", "rp-acts");
  const open = btn("Open", "outline"), stop = btn("Stop", "outline"); stop.classList.add("rp-stop");
  open.onclick = () => { closePanel(); show(k); goPage(""); };
  stop.onclick = async () => {
    const j = e.job; if (!j) return;
    const a = await messageBox(`Stop the run in ${e.row.label}? Work already done is kept.`, "Stop run", ["Stop run", "Cancel"]);
    if (a !== 0) return;
    const res = await fetch(e.row.path + (STOP_URL[j.mode] || STOP_URL.flow), { method: "POST" }).catch(() => null);
    if (!res || !res.ok) { const b = res ? await res.json().catch(() => ({})) : {}; messageBox(b.error || "Could not stop the run. Open the session and click Stop there.", "Stop run", ["OK"]); }
    e.probeAt = 0; probe(e);
  };
  acts.append(open, stop); r.append(head, phase, bar, meta, err, acts);
  e.pr = { r, dot, name, st, phase, bar, fill, meta, err, stop };
  return e.pr;
}
// Updates the rows in place (text / width only), so an open panel keeps its scroll, focus and hover while the data refreshes.
function paintPanel() {
  if (panel.hidden) return;
  const all = [...tabs];
  all.forEach(([k, e], i) => {
    const x = rowOf(k, e), j = e.job, st = e.row.state || "idle";
    x.dot.className = "sdot " + (j ? "running" : e.err ? "error" : st);
    setT(x.name, e.row.label);
    setT(x.st, j ? "Running" : e.err || st === "error" ? "Error" : st === "done" ? "Done" : st === "stopped" ? "Stopped" : "Idle");
    x.r.classList.toggle("on", k === current && view === "tabs");
    x.bar.hidden = !j; x.meta.hidden = !j; x.stop.hidden = !j;
    if (j) {
      x.bar.classList.toggle("marquee", !(j.total > 0)); x.fill.style.width = j.total > 0 ? pct(j) + "%" : "";
      setT(x.phase, phaseOf(j)); x.phase.title = j.label || j.text;
      setT(x.meta, [j.kind, j.total > 0 ? `${j.done}/${j.total} (${pct(j)}%)` : "", j.eta ? `about ${j.eta} min left` : "", mmss((Date.now() - j.t0) / 1000)].filter(Boolean).join(" · "));
    } else { setT(x.phase, e.row.status_line || ""); x.phase.title = ""; }
    x.phase.hidden = !x.phase.textContent;
    const msg = j ? j.err : e.err;
    setT(x.err, msg ? "Error: " + msg.slice(0, 160) : ""); x.err.hidden = !msg;
    if (plist.children[i] !== x.r) plist.insertBefore(x.r, plist.children[i] || null);
  });
  for (const r of [...plist.children]) if (!all.some(([, e]) => e.pr && e.pr.r === r)) r.remove();
}
function openPanel() { panel.hidden = false; chip.setAttribute("aria-expanded", "true"); paintPanel(); }
function closePanel() { if (panel.hidden) return; panel.hidden = true; chip.setAttribute("aria-expanded", "false"); }
chip.onclick = () => (panel.hidden ? openPanel() : closePanel());
document.addEventListener("mousedown", (e) => { if (!panel.hidden && !panel.contains(e.target) && !chip.contains(e.target) && !stack.length) closePanel(); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden && !stack.length) { closePanel(); chip.focus(); } });
setInterval(() => { if ([...tabs.values()].some((e) => e.job)) paintInd(); }, 1000);
function update(entry, t) {
  entry.row = t;
  entry.name.textContent = t.label;
  entry.dot.className = "sdot " + (t.state || "idle");
  entry.link.title = describe(t);
  entry.frame.title = t.label;
}
function remove(key) { const t = tabs.get(key); if (!t) return; t.pr?.r.remove(); t.link.remove(); t.frame.remove(); tabs.delete(key); if (hidden.delete(key)) saveHidden(); }
async function refresh() {
  let data;
  try { data = await (await fetch("/shell/api/tabs", { cache: "no-store" })).json(); } catch { return; } // keep the tabs as they are on a hiccup
  if (data.error) return;
  const list = data.tabs || [];
  starting = data.starting || [];
  const want = new Set(list.map(keyOf));
  let pruned = false;
  if (++refreshes > 3) for (const k of [...hidden]) if (!want.has(k) && !tabs.has(k)) { hidden.delete(k); pruned = true; }
  if (pruned) saveHidden();
  // a tab goes after two lists in a row without it (a registry read caught mid-write never drops a live session's iframe)
  for (const [k, t] of [...tabs]) { if (want.has(k)) t.missing = 0; else if (++t.missing >= 2) remove(k); }
  for (const t of list) { const e = tabs.get(keyOf(t)); if (e) update(e, t); else add(t); }
  if (!document.hidden) for (const e of tabs.values()) probe(e);
  paintInd();
  const order = list.map((t) => tabs.get(keyOf(t)).link);
  if (order.some((b, i) => tabsEl.children[i] !== b)) for (const b of order) tabsEl.append(b);
  if (data.focus !== null && data.focus !== undefined) { const f = list.find((t) => t.session === data.focus); if (f) { show(keyOf(f)); return; } }
  if (!tabs.has(current) || tabs.get(current).link.hidden) picked = false;
  if (!picked) {
    const want2 = remembered() ?? "", pick = visible().find(([, t]) => t.row.session === want2);
    if (pick) { if (current !== pick[0] && view === "tabs") select(pick[0]); } else if (!tabs.has(current) || tabs.get(current).link.hidden) selectFallback();
  }
  paint();
}

// ----- session navigation bar (under the topbar): the pages of the active session, Tải lại, its run state -----
const snav = $("#snav"), snavTabs = $("#snavtabs");
NAV.forEach(([page, text, ico]) => {
  const a = el("a", "snav-tab"); a.href = "#"; a.dataset.page = page; a.innerHTML = icon(ico) + "<span></span>"; a.lastChild.textContent = text;
  a.onclick = (e) => { e.preventDefault(); goPage(page); };
  snavTabs.append(a);
});
function goPage(page) {
  const t = tabs.get(current); if (!t || view !== "tabs" || t.page === page) return;
  t.page = page; t.sec = "";
  t.frame.src = t.row.path + page; // the session keeps running; only its page changes
  crumbs(); paintNav(); syncUrl();
}
function paintNav() {
  const t = tabs.get(current), on = view === "tabs" && !!t && !t.link.hidden;
  snav.hidden = !on; $("#update").hidden = !on;
  if (!on) return;
  for (const a of snavTabs.children) { const cur = a.dataset.page === (t.page || ""); if (cur) { a.setAttribute("aria-current", "page"); a.scrollIntoView?.({ block: "nearest", inline: "nearest" }); } else a.removeAttribute("aria-current"); }
  const st = t.row.state || "idle", busy = st === "running" || !!t.job;
  const rel = $("#reload");
  rel.disabled = busy || reloading; rel.title = busy ? "Running: Reload restarts the app and stops the current run. Wait for it to finish or click Stop." : "Restart this session's app";
  const upd = $("#update");
  upd.disabled = busy; upd.title = busy ? "Running: Update replaces the code and reopens the app, which breaks the current run. Wait for it to finish or click Stop." : "Update the app";
  upd.classList.toggle("t-primary", !!t.next);
  $("#update .lbl").textContent = t.next ? `Update ${t.next}` : "Update";
}

// ----- app-wide actions (the same for every session, so they live here, once): Tải lại, Cập nhật -----
let reloading = false;
const rpc = (t, cmd, args = {}) => fetch(t.row.path + "api/rpc", { method: "POST", body: JSON.stringify({ cmd, args }) });
const whenBack = (t, ok, ms = 500) => { const wait = () => rpc(t, "state").then((x) => (x.ok ? ok() : setTimeout(wait, ms))).catch(() => setTimeout(wait, ms)); setTimeout(wait, ms + 300); };
const reloadFrame = (t) => { try { t.frame.contentWindow.location.reload(); } catch { t.frame.src = t.frame.src; } };
$("#reload").onclick = async () => {
  const t = tabs.get(current); if (!t || reloading) return;
  if (t.row.state === "running" || t.job) return messageBox("A run is in progress. Stop it or wait for it to finish, then reload.", "Reload", ["OK"]);
  reloading = true; $("#reload .lbl").textContent = "Reloading…"; paintNav();
  const done = () => { reloading = false; $("#reload .lbl").textContent = "Reload"; reloadFrame(t); paintNav(); };
  const r = await fetch(t.row.path + "api/reload", { method: "POST" }).catch(() => null);
  if (!r || !r.ok) return done();
  whenBack(t, done, 400);
};
async function checkUpdate(t) {
  try { const r = await rpc(t, "updateCheck"), b = await r.json(); if (!r.ok) return; t.next = b.result || ""; } catch { return; }
  if (tabs.get(current) === t) paintNav();
}
setInterval(() => { const t = tabs.get(current); if (t) checkUpdate(t); }, 6 * 3600e3);
function showUpdateDialog() {
  const t = tabs.get(current); if (!t || stack.length) return;
  if (t.row.state === "running" || t.job) return messageBox("Products are being processed. Wait for the run to finish, then update.", "Update", ["OK"]);
  const v = openWindow("Update", 440), status = el("p", "prm-text"), bar = el("div", "progress marquee"); bar.append(el("span"));
  const go = btn("Update", "default"), close = btn("Close", "outline"), foot = el("footer", "dlg-foot"); go.hidden = true; foot.append(go, close);
  v.body.append(status, bar); v.setFoot(foot);
  close.onclick = () => { if (!close.disabled) v.close(); };
  let next = "", ver = "current version";
  const check = async () => {
    status.textContent = "Checking for a new version…"; bar.hidden = false; go.hidden = true;
    try {
      ver = (await (await fetch(t.row.path + "api/root")).json()).version || ver;
      const r = await rpc(t, "updateCheck"), b = await r.json(); if (!r.ok) throw new Error(b.error); next = b.result || "";
    } catch { bar.hidden = true; status.textContent = "Could not check for a new version. Check your network and try again."; return; }
    bar.hidden = true; t.next = next; paintNav();
    if (!next) { status.textContent = `You are on the latest version (${ver}).`; return; }
    status.textContent = `New version ${next} available (current ${ver}).`; go.hidden = false; go.focus();
  };
  // The server replaces the files, restarts on them, and the session page reloads once it answers again.
  go.onclick = async () => {
    status.textContent = `Downloading and installing version ${next}…`; bar.hidden = false; go.hidden = true; close.disabled = true;
    const r = await fetch(t.row.path + "api/update", { method: "POST" }).catch(() => null);
    if (!r || !r.ok) { bar.hidden = true; close.disabled = false; go.firstChild.textContent = "Retry"; go.hidden = false; status.textContent = "Could not update. Check your network and try again."; return; }
    status.textContent = "Updated. Reopening the app…";
    whenBack(t, () => { v.close(); t.next = ""; reloadFrame(t); paintNav(); }, 500);
  };
  check();
}
$("#update").onclick = showUpdateDialog;

// ----- dialogs (the kit's .dialog-overlay > .dialog-box, as in the app) -----
const stack = [];
function openWindow(title, width = 440) {
  const overlay = el("div", "dialog-overlay"), win = el("div", "dialog-box prm"), head = el("header"), close = el("button", "btn"); close.type = "button"; close.dataset.variant = "ghost"; close.dataset.size = "icon-sm"; close.innerHTML = icon("x"); close.setAttribute("aria-label", "Close");
  head.append(el("h2", "", title), close);
  const body = el("section", "dlg-body");
  win.classList.toggle("long", width > 480 && width <= 820); win.classList.toggle("wide", width > 820); win.setAttribute("role", "dialog"); win.setAttribute("aria-modal", "true"); win.setAttribute("aria-label", title);
  win.append(head, body); overlay.append(win); document.body.append(overlay);
  const v = { body, win, setFoot: (f) => win.append(f), closed: false, onClose: null };
  v.close = () => { if (v.closed) return; v.closed = true; overlay.remove(); stack.splice(stack.indexOf(v), 1); v.onClose?.(); };
  close.onclick = () => v.close();
  overlay.addEventListener("mousedown", (e) => { if (e.target === overlay) v.close(); });
  stack.push(v);
  return v;
}
addEventListener("keydown", (e) => { const top = stack.at(-1); if (e.key === "Escape" && top) { e.preventDefault(); top.close(); } });
const btn = (label, variant) => { const b = el("button", "btn"); b.type = "button"; b.dataset.variant = variant; b.append(el("span", "", label)); return b; };
function messageBox(text, title, buttons) {
  return new Promise((resolve) => {
    const v = openWindow(title || "Product Review", 420);
    let answer = -1;
    const bar = el("footer", "dlg-foot");
    buttons.forEach((label, i) => { const b = btn(label, i === 0 ? "default" : "outline"); b.onclick = () => { answer = i; v.close(); }; bar.append(b); });
    v.body.append(el("p", "prm-text", text)); v.setFoot(bar);
    v.onClose = () => resolve(answer);
    bar.firstChild.focus();
  });
}
async function closeTab(key) {
  const t = tabs.get(key); if (!t) return;
  const r = t.row, name = r.label;
  const hide = () => { hidden.add(key); saveHidden(); t.link.hidden = true; if (current === key) selectFallback(); paint(); };
  if (r.state === "running") {
    const a = await messageBox(`${name} is running. Hiding the tab keeps the run going; reopen the tab from Open project.\n\nTo stop the run, click Stop inside the tab.`, "Close tab", ["Hide tab only (keeps running)", "Cancel"]);
    if (a === 0) hide();
    return;
  }
  if (!r.session) {
    const a = await messageBox(`The default session cannot be stopped from here. Hide the ${name} tab? Reopen it from Open project.`, "Close tab", ["Hide tab only", "Cancel"]);
    if (a === 0) hide();
    return;
  }
  const a = await messageBox(`Close the tab and stop session ${name}?`, "Close tab", ["Stop session", "Hide tab only", "Cancel"]);
  if (a === 1) return hide();
  if (a !== 0) return;
  const res = await post("/shell/api/stop", { session: r.session, pid: r.pid }).catch((e) => ({ error: e.message }));
  if (res.error) return messageBox(res.error, "Stop session", ["OK"]);
  remove(key);
  if (current === key || !tabs.has(current)) selectFallback();
  paint();
}

// ----- "Mở dự án": a project as a session tab -----
async function openPicker() {
  if (stack.length) return;
  const v = openWindow("Open a project in a tab", 480);
  const note = el("p", "muted", "Reading the project list…");
  const list = el("div", "pick-list"); list.setAttribute("role", "listbox");
  const go = btn("Open in tab", "default"), shut = btn("Close", "outline");
  const foot = el("footer", "dlg-foot"); foot.append(shut, go);
  const addWeb = btn("Add website", "outline");
  addWeb.title = "Scan a new website into a project (opens the Scan website dialog in the selected session)";
  addWeb.onclick = () => {
    const key = tabs.has(current) && !tabs.get(current).link.hidden ? current : visible()[0]?.[0];
    if (!key) return messageBox("No session is open: open a project first, then click Add website.", "Add website", ["OK"]);
    v.close(); show(key);
    try { tabs.get(key).frame.contentWindow.showScanDialog(); } catch { messageBox("The session has not finished loading: try again in a few seconds.", "Add website", ["OK"]); }
  };
  v.body.append(addWeb, el("span", "field-label", "Project"), list, note); v.setFoot(foot);
  shut.onclick = () => v.close();
  const data = await fetch("/shell/api/projects", { cache: "no-store" }).then((x) => x.json()).catch(() => ({ projects: [] }));
  if (v.closed) return;
  const tabOf = (session) => [...tabs].find(([, t]) => t.row.session === session);
  const rows = [], named = new Set();
  for (const p of data.projects || []) {
    const tab = p.holder !== null ? tabOf(p.holder) : null;
    if (tab) named.add(tab[0]);
    const isHidden = !!tab && tab[1].link.hidden;
    const state = tab ? (isHidden ? "tab hidden" : "open as " + tab[1].row.label) : p.holder !== null ? "in use by session " + (p.holder || "default") : starting.includes(p.id) ? "opening…" : "";
    rows.push({ text: p.name + (state ? " · " + state : ""), held: p.holder !== null, action: tab ? (isHidden ? "Show tab" : "Switch to tab") : p.holder !== null ? "Switch to tab" : "Open in tab", run: async () => {
      if (tab) return show(tab[0]);
      if (p.holder !== null) { await post("/shell/api/focus", { session: p.holder }).catch(() => {}); return refresh(); }
      const r = await post("/shell/api/open", { project: p.id }).catch((e) => ({ error: e.message }));
      if (r.error) return messageBox(r.error, "Open project", ["OK"]);
      if (r.focus !== undefined) return refresh();
    } });
  }
  for (const [k, t] of tabs) if (t.link.hidden && !named.has(k)) rows.push({ text: t.row.label + " · tab hidden", held: true, action: "Show tab", run: () => show(k) });
  let sel = -1;
  const choose = (i) => { sel = i; [...list.children].forEach((d, j) => d.classList.toggle("on", j === i)); go.firstChild.textContent = rows[i] ? rows[i].action : "Open in tab"; go.disabled = !rows[i]; };
  const act = async () => { const r = rows[sel]; if (!r) return; v.close(); await r.run(); };
  rows.forEach((r, i) => { const d = el("button", "pick" + (r.held ? " held" : ""), r.text); d.type = "button"; d.title = r.text; d.setAttribute("role", "option"); d.onclick = () => choose(i); d.ondblclick = act; list.append(d); });
  go.onclick = act;
  note.textContent = rows.length ? "A project open in a session just switches to that tab; it is not opened twice." : "No projects yet. Click Add website to scan your first website.";
  choose(rows.findIndex((r) => !r.held));
}
$("#plus").onclick = () => { closeDrawer(); openPicker(); };
$("#emptyopen").onclick = () => openPicker();

// Cấu hình belongs to a session, so it is NOT in this menu: it opens from the "Cấu hình" button in the header of the session's own page.
const openNet = async () => { closeDrawer(); view = "net"; paint(); try { await renderNetworkCards($("#netbody")); } catch (e) { toast(e.message, true); } };
$("#navnet").onclick = openNet;
if (startNet) { startNet = false; openNet(); }

// Arrow keys move between tabs (tablist pattern).
tabsEl.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  const keys = [...tabsEl.children].map((b) => [...tabs].find(([, t]) => t.link === b && !b.hidden)?.[0]).filter(Boolean);
  const i = keys.indexOf(current); if (i < 0) return;
  const next = keys[(i + (e.key === "ArrowDown" ? 1 : keys.length - 1)) % keys.length];
  select(next, true); tabs.get(next).link.focus(); e.preventDefault();
});
crumbs();
refresh();
setInterval(refresh, 3000);
