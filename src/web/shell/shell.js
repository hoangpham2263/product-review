// The web app's frame: sidebar with one entry per live session (GET /shell/api/tabs every 3 s), a topbar, and the session pages in iframes
// (/s/<session>/, served and proxied by core/tabs/shell-web.mjs). An iframe is created once and kept: switching only shows / hides it, so a run
// panel keeps its state. Same behaviour as the old tab window: hide a tab (the session keeps running), "Dừng phiên" for an idle windowless session,
// "Mở dự án" opens a project as a session, the choice of tab is remembered.
import { $, esc, icon, post, toast } from "/app/ui.js";
import { renderNetworkCards } from "/app/net-settings.js";
import { ICONS } from "/js/icons.js";
ICONS.monitor ||= "<rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\" /> <line x1=\"8\" x2=\"16\" y1=\"21\" y2=\"21\" /> <line x1=\"12\" x2=\"12\" y1=\"17\" y2=\"21\" />"; // Lucide monitor (the kit icons.js has no System icon)

const THEMES = ["light", "dark", "system"], THEME_VI = { light: "Sáng", dark: "Tối", system: "Theo máy" };
const themeNow = () => { const m = document.cookie.match(/(?:^|; )hp-theme=([^;]*)/); return THEMES.includes(m?.[1]) ? m[1] : "system"; };
const themeIcon = () => icon({ light: "sun", dark: "moon", system: "monitor" }[themeNow()]); // the icon shows the CHOSEN mode, like theme-switch.tsx
const applyTheme = (v) => { document.cookie = `hp-theme=${v}; Path=/; Max-Age=31536000; SameSite=Lax`; document.documentElement.classList.toggle("dark", v === "dark" || (v === "system" && matchMedia("(prefers-color-scheme: dark)").matches)); };
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

const theme = themeNow();
$("#root").innerHTML = `
<div class="shell">
  <aside class="hp-sidebar" id="sidebar">
    <div class="brandwrap"><a class="brand" href="/" aria-label="Product Review"><span class="brand-tile" aria-hidden="true">${icon("images")}</span><span class="brand-text"><strong class="brand-name">Product Review</strong><small class="brand-sub">Review ảnh sản phẩm</small></span></a></div>
    <nav aria-label="Các phiên">
      <div><p class="nav-label">Các phiên</p><div class="nav-list" id="tabs" role="tablist" aria-label="Các phiên"></div></div>
      <div><p class="nav-label">Dự án</p><div class="nav-list"><button class="nav-link" type="button" id="plus" title="Mở dự án trong tab">${icon("plus", "nav-icon")}<span class="nav-text truncate">Mở dự án</span></button></div></div>
      <div><p class="nav-label">Hệ thống</p><div class="nav-list">
        <button class="nav-link" type="button" id="navsetup" title="Cấu hình AI, Chrome, model của phiên đang chọn">${icon("settings", "nav-icon")}<span class="nav-text truncate">Cấu hình</span></button>
        <button class="nav-link" type="button" id="navnet" title="Truy cập mạng và mật khẩu">${icon("wifi", "nav-icon")}<span class="nav-text truncate">Mạng &amp; mật khẩu</span></button>
      </div></div>
    </nav>
  </aside>
  <div class="scrim mob-only" id="scrim" hidden></div>
  <div class="main-col">
    <header class="topbar">
      <button class="hc mob-only" id="menu" type="button" aria-label="Mở menu">${icon("menu")}</button>
      <button class="hc desk-only" id="collapse" type="button" aria-label="Thu gọn menu" title="Thu gọn menu">${icon("panelLeftClose")}</button>
      <nav class="crumbs" id="crumbs" aria-label="Vị trí"></nav>
      <div class="controls">
        <button class="hc t-theme" id="theme" type="button" title="Giao diện: ${THEME_VI[theme]}" aria-label="Giao diện">${themeIcon()}</button>
        <div class="dropdown-menu" id="usermenu">
          <button class="hc t-primary round" type="button" id="usermenu-trigger" aria-haspopup="menu" aria-controls="usermenu-menu" aria-expanded="false" aria-label="Tài khoản">${icon("user")}</button>
          <div id="usermenu-popover" data-popover aria-hidden="true"><div role="menu" id="usermenu-menu" aria-labelledby="usermenu-trigger">
            <div role="heading" class="menu-head"><b>Product Review</b><span>Tài khoản</span></div><hr role="separator">
            <button type="button" role="menuitem" id="logout">${icon("logOut")}Đăng xuất</button>
          </div></div>
        </div>
      </div>
    </header>
    <main class="stage" id="stage">
      <div class="stage-empty" id="empty" hidden><div class="hp-empty"><span class="chip tint-slate">${icon("layers")}</span><p>Chưa có phiên nào đang mở. Bấm Mở dự án để bắt đầu.</p></div></div>
      <div class="page stage-view" id="netview" hidden><div class="stack" id="netbody"></div></div>
    </main>
  </div>
</div>`;

const tabsEl = $("#tabs"), stage = $("#stage"), empty = $("#empty"), netview = $("#netview");
const tabs = new Map(); // key = session -> { link, dot, name, frame, row, missing }
let current = "", picked = false, settings = { openInTabs: true }, starting = [], refreshes = 0, view = "tabs";
const keyOf = (t) => `${t.session}`;
const remembered = () => store.get("pr.tabs.current");
const hidden = new Set((() => { try { return JSON.parse(store.get("pr.tabs.hidden") || "[]"); } catch { return []; } })());
const saveHidden = () => store.set("pr.tabs.hidden", JSON.stringify([...hidden]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// ----- frame chrome: drawer, collapse, theme, user menu -----
const closeDrawer = () => { document.documentElement.dataset.drawer = ""; $("#scrim").hidden = true; };
$("#menu").onclick = () => { const o = document.documentElement.dataset.drawer === "open"; document.documentElement.dataset.drawer = o ? "" : "open"; $("#scrim").hidden = o; };
$("#scrim").onclick = closeDrawer;
addEventListener("keydown", (e) => { if (e.key === "Escape" && document.documentElement.dataset.drawer === "open" && !stack.length) { closeDrawer(); $("#menu")?.focus(); } });
matchMedia("(min-width: 64rem)").addEventListener("change", (e) => { if (e.matches) closeDrawer(); });
$("#collapse").onclick = () => { const c = document.documentElement.dataset.nav === "collapsed"; document.documentElement.dataset.nav = c ? "" : "collapsed"; store.set("regen.nav", c ? "" : "collapsed"); };
$("#theme").onclick = () => { const next = THEMES[(THEMES.indexOf(themeNow()) + 1) % 3]; applyTheme(next); $("#theme").innerHTML = themeIcon(); $("#theme").title = `Giao diện: ${THEME_VI[next]}`; };
$("#logout").onclick = async () => { await post("/shell/api/logout"); location.href = "/login"; };

function crumbs() {
  const t = tabs.get(current);
  const items = [{ label: "Product Review", root: true }, { label: view === "net" ? "Mạng & mật khẩu" : t ? t.row.label : "Các phiên" }];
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
  crumbs();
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
const describe = (t) => [t.status_line, `Phiên: ${t.session || "mặc định"}`, t.project ? `Dự án: ${t.project_name || t.project}` : "", t.profile_label ? `Chrome: ${t.profile_label}` : "", `Cổng ${t.port}`].filter(Boolean).join("\n");
function add(t) {
  const key = keyOf(t);
  const link = el("a", "nav-link"); link.href = "#"; link.setAttribute("role", "tab");
  const ico = el("span", "nav-icon"), dot = el("span", "sdot"), name = el("span", "nav-text truncate"), x = el("span", "tab-x");
  x.innerHTML = icon("x"); x.title = "Đóng tab"; x.setAttribute("role", "button"); x.setAttribute("aria-label", "Đóng tab");
  ico.append(dot); link.append(ico, name, x);
  link.onclick = (e) => { e.preventDefault(); if (x.contains(e.target)) closeTab(key); else select(key, true); };
  link.addEventListener("auxclick", (e) => { if (e.button === 1) closeTab(key); });
  const frame = el("iframe", "sframe"); frame.dataset.src = t.path; // loaded when its tab is first shown (the browser allows few connections per host)
  stage.append(frame);
  const entry = { link, dot, name, frame, row: t, missing: 0 };
  link.hidden = hidden.has(key);
  tabs.set(key, entry);
  update(entry, t);
}
function update(entry, t) {
  entry.row = t;
  entry.name.textContent = t.label;
  entry.dot.className = "sdot " + (t.state || "idle");
  entry.link.title = describe(t);
  entry.frame.title = t.label;
}
function remove(key) { const t = tabs.get(key); if (!t) return; t.link.remove(); t.frame.remove(); tabs.delete(key); if (hidden.delete(key)) saveHidden(); }
async function refresh() {
  let data;
  try { data = await (await fetch("/shell/api/tabs", { cache: "no-store" })).json(); } catch { return; } // keep the tabs as they are on a hiccup
  if (data.error) return;
  const list = data.tabs || [];
  settings = data.settings || settings; starting = data.starting || [];
  const want = new Set(list.map(keyOf));
  let pruned = false;
  if (++refreshes > 3) for (const k of [...hidden]) if (!want.has(k) && !tabs.has(k)) { hidden.delete(k); pruned = true; }
  if (pruned) saveHidden();
  // a tab goes after two lists in a row without it (a registry read caught mid-write never drops a live session's iframe)
  for (const [k, t] of [...tabs]) { if (want.has(k)) t.missing = 0; else if (++t.missing >= 2) remove(k); }
  for (const t of list) { const e = tabs.get(keyOf(t)); if (e) update(e, t); else add(t); }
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

// ----- dialogs (the same classes as the app's own: .prm-*) -----
const stack = [];
function openWindow(title, width = 440) {
  const overlay = el("div", "prm-overlay"), win = el("div", "prm-window"), head = el("div", "prm-head"), close = el("button", "btn"); close.type = "button"; close.dataset.variant = "ghost"; close.dataset.size = "icon-sm"; close.innerHTML = icon("x"); close.setAttribute("aria-label", "Đóng");
  head.append(el("h2", "", title), close);
  const body = el("div", "prm-body");
  win.classList.toggle("long", width > 480 && width <= 820); win.classList.toggle("wide", width > 820); win.setAttribute("role", "dialog"); win.setAttribute("aria-modal", "true"); win.setAttribute("aria-label", title);
  win.append(head, body); overlay.append(win); document.body.append(overlay);
  const v = { body, win, closed: false, onClose: null };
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
    const bar = el("div", "prm-foot");
    buttons.forEach((label, i) => { const b = btn(label, i === 0 ? "default" : "outline"); b.onclick = () => { answer = i; v.close(); }; bar.append(b); });
    v.body.append(el("p", "prm-text", text), bar);
    v.onClose = () => resolve(answer);
    bar.firstChild.focus();
  });
}
async function closeTab(key) {
  const t = tabs.get(key); if (!t) return;
  const r = t.row, name = r.label;
  const hide = () => { hidden.add(key); saveHidden(); t.link.hidden = true; if (current === key) selectFallback(); paint(); };
  if (r.state === "running") {
    const a = await messageBox(`${name} đang chạy. Ẩn tab thì lượt chạy vẫn tiếp tục, mở lại tab từ nút Mở dự án.\n\nMuốn dừng lượt chạy thì bấm Dừng trong tab.`, "Đóng tab", ["Chỉ ẩn tab (vẫn chạy)", "Huỷ"]);
    if (a === 0) hide();
    return;
  }
  if (!r.session) {
    const a = await messageBox(`Phiên mặc định không dừng từ đây. Ẩn tab ${name}? Mở lại tab từ nút Mở dự án.`, "Đóng tab", ["Chỉ ẩn tab", "Huỷ"]);
    if (a === 0) hide();
    return;
  }
  const a = await messageBox(`Đóng tab và dừng phiên ${name}?`, "Đóng tab", ["Dừng phiên", "Chỉ ẩn tab", "Huỷ"]);
  if (a === 1) return hide();
  if (a !== 0) return;
  const res = await post("/shell/api/stop", { session: r.session, pid: r.pid }).catch((e) => ({ error: e.message }));
  if (res.error) return messageBox(res.error, "Dừng phiên", ["OK"]);
  remove(key);
  if (current === key || !tabs.has(current)) selectFallback();
  paint();
}

// ----- "Mở dự án": a project as a session tab -----
async function openPicker() {
  if (stack.length) return;
  const v = openWindow("Mở dự án trong tab", 480);
  const note = el("p", "muted", "Đang đọc danh sách dự án…");
  const list = el("div", "pick-list"); list.setAttribute("role", "listbox");
  const opt = el("label", "check"), box = el("input"); box.type = "checkbox"; box.checked = !!settings.openInTabs; opt.append(box, el("span", "", "Mở phiên mới trong tab, không mở cửa sổ riêng"));
  opt.title = "Bật (mặc định): nút Mở phiên trong Các phiên của mỗi tab mở phiên mới thành một tab ở đây. Tắt: mở cửa sổ riêng như trước. start-app.cmd --window luôn mở cửa sổ riêng.";
  const go = btn("Mở trong tab", "default"), shut = btn("Đóng", "outline");
  const foot = el("div", "prm-foot"); foot.append(shut, go);
  v.body.append(el("span", "field-label", "Dự án"), list, note, opt, foot);
  shut.onclick = () => v.close();
  box.onchange = async () => {
    const r = await post("/shell/api/settings", { openInTabs: box.checked }).catch(() => null);
    if (r) settings = r; else box.checked = !!settings.openInTabs;
  };
  const data = await fetch("/shell/api/projects", { cache: "no-store" }).then((x) => x.json()).catch(() => ({ projects: [] }));
  if (v.closed) return;
  const tabOf = (session) => [...tabs].find(([, t]) => t.row.session === session);
  const rows = [], named = new Set();
  for (const p of data.projects || []) {
    const tab = p.holder !== null ? tabOf(p.holder) : null;
    if (tab) named.add(tab[0]);
    const isHidden = !!tab && tab[1].link.hidden;
    const state = tab ? (isHidden ? "tab đã ẩn" : "đang mở " + tab[1].row.label) : p.holder !== null ? "đang dùng ở phiên " + (p.holder || "mặc định") : starting.includes(p.id) ? "đang mở…" : "";
    rows.push({ text: p.name + (state ? " · " + state : ""), held: p.holder !== null, action: tab ? (isHidden ? "Hiện lại tab" : "Chuyển tới tab") : p.holder !== null ? "Chuyển tới tab" : "Mở trong tab", run: async () => {
      if (tab) return show(tab[0]);
      if (p.holder !== null) { await post("/shell/api/focus", { session: p.holder }).catch(() => {}); return refresh(); }
      const r = await post("/shell/api/open", { project: p.id }).catch((e) => ({ error: e.message }));
      if (r.error) return messageBox(r.error, "Mở dự án", ["OK"]);
      if (r.focus !== undefined) return refresh();
    } });
  }
  for (const [k, t] of tabs) if (t.link.hidden && !named.has(k)) rows.push({ text: t.row.label + " · tab đã ẩn", held: true, action: "Hiện lại tab", run: () => show(k) });
  let sel = -1;
  const choose = (i) => { sel = i; [...list.children].forEach((d, j) => d.classList.toggle("on", j === i)); go.firstChild.textContent = rows[i] ? rows[i].action : "Mở trong tab"; go.disabled = !rows[i]; };
  const act = async () => { const r = rows[sel]; if (!r) return; v.close(); await r.run(); };
  rows.forEach((r, i) => { const d = el("button", "pick" + (r.held ? " held" : ""), r.text); d.type = "button"; d.title = r.text; d.setAttribute("role", "option"); d.onclick = () => choose(i); d.ondblclick = act; list.append(d); });
  go.onclick = act;
  note.textContent = rows.length ? "Dự án đang mở ở một phiên chỉ chuyển tới tab đó, không mở lần hai." : "Chưa có dự án nào. Tạo dự án bằng Quét web trong một tab.";
  choose(rows.findIndex((r) => !r.held));
}
$("#plus").onclick = () => { closeDrawer(); openPicker(); };

// Cấu hình of the selected session: its own page, in its tab (the page's "Quay lại" comes back to the session page).
$("#navsetup").onclick = () => {
  const t = tabs.get(current); closeDrawer();
  if (!t) return toast("Chưa có phiên nào đang mở.", true);
  view = "tabs"; paint(); t.frame.src = `${t.row.path}setup?back=${encodeURIComponent(t.row.path)}`;
};
$("#navnet").onclick = async () => { closeDrawer(); view = "net"; paint(); try { await renderNetworkCards($("#netbody")); } catch (e) { toast(e.message, true); } };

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
