// Product Review's page (served and proxied by core/tabs/shell-web.mjs under /s/<session>/): flex / grid layout in the regen-image look.
// The logic is the classic window's (src/mac/ui/app.js); the work itself runs in PowerShell through src/mac/server.mjs.
"use strict";

// ---------- helpers ----------
const modelInfo = { claude: {}, codex: "" };
// Tạo ảnh values: codex | agent (Claude (Flow)) | agent-agy (Antigravity, pictures made by itself) | agent-agy-flow (Antigravity (Flow): Antigravity drives Google Flow)
const isFlow = (v) => v === "agent" || v === "agent-agy" || v === "agent-agy-flow"; // all three are the agent image run (Chạy tiếp, usage lines)
const usesFlow = (v) => v === "agent" || v === "agent-agy-flow"; // the ones that need Chrome, a Google account and Flow signed in
const api = async (cmd, args = {}) => {
  const r = await fetch("/api/rpc", { method: "POST", body: JSON.stringify({ cmd, args }) });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  if (body.warning) appendLog(body.warning); // e.g. queueSave kept the links the active run works on
  return body.result;
};
// PowerShell unrolls one-item arrays; lists always come back as arrays here.
const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
const fileUrl = (p) => PR.url(`/file?path=${encodeURIComponent(p)}&t=${Date.now()}`);

function el(tag, cls = "", props = {}) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") e.textContent = v;
    else if (k === "style") Object.assign(e.style, v);
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e[k] = v;
  }
  return e;
}
// Layout is real flex / grid (hp.css + pr.css); nothing is positioned by pixel.
const label = (text, cls = "") => el("div", "label " + cls, { text });
// Icons: Lucide (kit set + icons-pr.js) through icon() of ui.js, handed over by icons-bridge.js (this file is a classic script). 16px, stroke 2, currentColor (pr.css .ic).
const ico = (name, cls = "") => (window.PRI ? window.PRI(name, cls) : "");
// Text marks of the status strings (the check, cross, warning, spinner and dot glyphs, and the chevron separator) are drawn as icons: tone() calls markify().
const MARK_TEST = /[✔✓✖⚠⟳◔◑●›]/, MARK_ALL = new RegExp(MARK_TEST.source, "g");
const MARK_ICON = { "✔": "circleCheck", "✓": "circleCheck", "✖": "circleX", "⚠": "triangleAlert", "⟳": "loaderCircle", "◔": "loaderCircle", "◑": "circleDashed", "›": "chevronRight" };
function markify(node, color) {
  if (node.querySelector(":scope > svg")) return;
  const text = node.textContent;
  if (!text || !MARK_TEST.test(text)) { delete node.dataset.raw; return; }
  const ok = String(color || "").includes("--emerald");
  node.dataset.raw = text;
  node.innerHTML = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(MARK_ALL, (g) => { const name = MARK_ICON[g] || (ok ? "circleCheck" : "circleAlert"); return ico(name, "ic ic-mark" + (name === "loaderCircle" ? " ic-spin" : "")); });
}
// mm:ss of a number of seconds (run clocks)
const mmss = (sec) => String(Math.floor(sec / 60)).padStart(2, "0") + ":" + String(sec % 60).padStart(2, "0");
const since = (t0) => mmss(Math.max(0, Math.floor((Date.now() - t0) / 1000)));
// Status colour through the kit's .status-text[data-state]: the colour token picks the state; no colour = plain text (kit has no neutral state).
const TONES = [["--primary", "running"], ["--emerald", "ok"], ["--destructive", "error"], ["--amber", "waiting"], ["--muted", "idle"]];
function tone(node, color) {
  const state = TONES.find(([k]) => String(color || "").includes(k));
  node.classList.toggle("status-text", !!state);
  if (state) node.dataset.state = state[1]; else delete node.dataset.state;
  markify(node, color);
}
const button = (text, primary = false) => {
  const b = el("button", "btn", { text, type: "button" });
  b.dataset.variant = primary ? "default" : "outline";
  return b;
};
const small = (b) => { b.dataset.size = "sm"; return b; };
// Header control of the kit (hp.css .hc.has-text): icon + label; the label hides at <= 520px (the button is then a 32px square), so aria-label keeps the name.
const hcButton = (iconName, text, toneCls = "") => {
  const b = el("button", ("hc has-text " + toneCls).trim(), { type: "button" });
  b.setAttribute("aria-label", text);
  b.innerHTML = ico(iconName) + '<span class="lbl"></span>';
  b.lbl = b.querySelector(".lbl");
  b.lbl.textContent = text;
  return b;
};
const hcText = (b, text) => { b.lbl.textContent = text; b.setAttribute("aria-label", text); };
// Secondary emphasis (soft tint): used where an action matters but must not compete with THE primary button of the view.
const accent = (b) => { b.classList.add("accent"); return b; };
function picture(cls = "") {
  const p = el("div", "pic " + cls);
  const img = el("img");
  img.hidden = true;
  p.append(img);
  p.set = (path, emptyText = "") => {
    p.querySelector(".empty")?.remove();
    p.classList.toggle("has", !!path);
    img.hidden = !path;
    if (path) { img.src = fileUrl(path); img.onerror = () => { img.hidden = true; }; }
    else if (emptyText) p.append(el("div", "empty", { text: emptyText }));
  };
  // A small × on hover removes the shown image (Add-RemoveOverlay).
  p.onRemove = (fn) => { const x = el("button", "x", { type: "button", title: "Xóa ảnh" }); x.setAttribute("aria-label", "Xóa ảnh"); x.innerHTML = ico("x"); x.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); p.append(x); };
  return p;
}
function numeric(min, max, value) {
  const box = el("div", "numbox");
  const input = el("input", "", { value: String(value) });
  const spin = el("div", "spin");
  const up = el("button", "up", { type: "button" }), down = el("button", "down", { type: "button" });
  up.setAttribute("aria-label", "+"); down.setAttribute("aria-label", "-"); up.innerHTML = ico("chevronUp"); down.innerHTML = ico("chevronDown");
  spin.append(up, down);
  box.append(input, spin);
  const clamp = (v) => Math.max(box.min, Math.min(box.max, Number.isFinite(v) ? Math.round(v) : box.min));
  Object.assign(box, { min, max });
  Object.defineProperty(box, "value", { get: () => clamp(Number(input.value)), set: (v) => { input.value = String(clamp(v)); } });
  Object.defineProperty(box, "enabled", { set: (on) => { input.disabled = !on; up.disabled = !on; down.disabled = !on; box.classList.toggle("disabled", !on); } });
  up.onclick = () => { box.value = box.value + 1; box.onchange?.(); };
  down.onclick = () => { box.value = box.value - 1; box.onchange?.(); };
  input.onchange = () => { box.value = box.value; box.onchange?.(); };
  input.onblur = () => { box.value = Number(input.value); };
  return box;
}
function combo(items = []) {
  const s = el("select", "select combo");
  s.setItems = (values, labels = values) => { s.replaceChildren(...values.map((v, i) => new Option(labels[i], v))); };
  s.setItems(items);
  return s;
}
function checkbox(text) {
  const wrap = el("label", "check");
  const input = el("input", "", { type: "checkbox" });
  wrap.append(input, document.createTextNode(text));
  wrap.input = input;
  return wrap;
}
// A labelled field: small label above the control (the same rule everywhere).
const field = (text, control, cls = "") => { const f = el("div", "field " + cls); f.append(label(text, "muted"), control); return f; };
const rowOf = (...kids) => { const r = el("div", "row"); r.append(...kids); return r; };
const gridOf = (cls, ...kids) => { const r = el("div", cls); r.append(...kids); return r; };
// Pick image files from disk; each one is uploaded so PowerShell gets a real file path.
async function upload(file) {
  const r = await fetch(`/api/upload?name=${encodeURIComponent(file.name || "clipboard.png")}`, { method: "POST", body: file });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error);
  return body.path;
}
const imageFiles = (items) => [...items].filter((f) => /^image\/(png|jpeg)$/.test(f.type));

// Errors in this window are logged on the Mac side (workspace/logs/app-errors.log).
const reportError = (message, stack) => fetch("/api/client-error", { method: "POST", body: JSON.stringify({ message: String(message || ""), stack: String(stack || "") }) }).catch(() => {});
addEventListener("error", (e) => reportError(e.message, e.error?.stack || `${e.filename}:${e.lineno}:${e.colno}`));
addEventListener("unhandledrejection", (e) => reportError(e.reason?.message || e.reason, e.reason?.stack));

// A product link as the list shows it, short and readable (Format-ShortProductUrl on Windows).
function shortUrl(link) {
  let u;
  try { u = new URL(link.trim()); } catch { return link.trim(); }
  if (u.hostname === "local.invalid") return "Sản phẩm tự thêm (không có link)";
  const site = u.hostname.replace(/^www\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  if (!parts.length) return site;
  let name = decodeURIComponent(parts.at(-1)).replace(/\.(html?|php|aspx?)$/, "");
  if (name.length > 32) name = name.slice(0, 31) + "…";
  return `${site} › ${name}`;
}

// ---------- child windows ----------
// A dialog is an overlay with one window: head (title + close), a body that scrolls inside the window when it is taller than the page, and its
// own buttons in the body. Width is a maximum (w px), never a fixed size: it shrinks to the page, so every control stays reachable at 320 px.
const stack = [];
function openWindow(title, w, h, { white = false } = {}) {
  const modal = el("div", "dialog-overlay");
  const win = el("div", "dialog-box prm");
  const bar = el("header");
  const close = el("button", "btn", { type: "button" });
  close.dataset.variant = "ghost"; close.dataset.size = "icon-sm"; close.setAttribute("aria-label", "Đóng"); close.title = "Đóng";
  close.innerHTML = ico("x");
  bar.append(el("h2", "", { text: title }), close);
  const body = el("section", "dlg-body");
  // Three widths only (hp-ecom): forms 36rem, long forms 42rem, wide previews 64rem (see pr.css .dialog-box.prm).
  win.classList.toggle("long", w > 480 && w <= 820); win.classList.toggle("wide", w > 820);
  win.setAttribute("role", "dialog"); win.setAttribute("aria-modal", "true"); win.setAttribute("aria-label", title);
  win.append(bar, body);
  modal.append(win);
  document.body.append(modal);
  const view = { body, win, setFoot: (f) => win.append(f), onClose: null, closed: false, cancel: null };
  view.close = () => {
    if (view.closed) return;
    view.closed = true;
    modal.remove();
    stack.splice(stack.indexOf(view), 1);
    updateActionAvailability();
    view.onClose?.();
  };
  close.onclick = () => (view.cancel || view.close)();
  stack.push(view);
  updateActionAvailability();
  return view;
}
addEventListener("keydown", (e) => {
  const top = stack.at(-1);
  if (e.key === "Escape" && top) { e.preventDefault(); (top.cancel || top.close)(); }
});
// Menu shown under a button: [{ text, disabled, onClick }]; a click elsewhere closes it.
function dropMenu(anchor, items) {
  const menu = el("div", "menu");
  const done = () => { menu.remove(); removeEventListener("mousedown", outside, true); removeEventListener("keydown", escape, true); };
  const outside = (e) => { if (!menu.contains(e.target)) done(); };
  const escape = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); done(); } };
  for (const item of items) {
    const row = el("div", item.disabled ? "off" : "", { text: item.text });
    if (!item.disabled) row.onclick = () => { done(); item.onClick(); };
    menu.append(row);
  }
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.top = Math.min(r.bottom + 4, Math.max(0, innerHeight - menu.offsetHeight - 8)) + "px";
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + "px";
  addEventListener("mousedown", outside, true);
  addEventListener("keydown", escape, true);
}
// MessageBox.Show: resolves "OK", "Yes" or "No".
function messageBox(text, title = "", buttons = ["OK"], labels = {}) {
  return new Promise((resolve) => {
    const view = openWindow(title || "Product Review", 440);
    const bar = el("footer", "dlg-foot");
    const names = { OK: "OK", Yes: "Yes", No: "No", ...labels };
    let answer = buttons.includes("No") ? "No" : "OK";
    buttons.forEach((b, i) => {
      const btn = el("button", "btn", { text: names[b], type: "button" });
      btn.dataset.variant = i === 0 ? "default" : "outline";
      btn.onclick = () => { answer = b; view.close(); };
      bar.append(btn);
    });
    view.body.append(el("p", "prm-text", { text })); view.setFoot(bar);
    view.onClose = () => resolve(answer);
    bar.firstChild.focus();
  });
}

// ---------- main window ----------
const ui = { client: document.getElementById("client") };
const state = { rows: [], fallback: false, library: "remote", group: "Áo", version: "", output: "", codex: false };
const run = { active: false, since: 0, total: 0, done: 0, index: 0, stages: new Map(), jobRows: [], stage: "", stopped: false, failure: false, started: 0, resultFolder: "", anim: 0 };

// What the next run uses, read from the server (run-settings.json + flow-browser); edited in Cấu hình.
const TEXT_NAMES = { auto: "Tự động", codex: "Codex", antigravity: "Antigravity CLI", claude: "Claude" };
const IMAGE_NAMES = { codex: "Codex", agent: "Claude (Flow)", "agent-agy": "Antigravity", "agent-agy-flow": "Antigravity (Flow)" };
const cfg = { reviewAi: "auto", text: "codex", image: "codex", threads: 1, account: "" };
async function loadCfg() {
  try {
    const saved = await (await fetch("/api/run-settings")).json();
    modelInfo.claude = saved;
    // Viết review: auto = the image agent writes them (agent runs) / Codex (Codex run); an explicit AI writes them after the images (by the app)
    cfg.reviewAi = ["auto", "codex", "antigravity", "claude"].includes(saved.reviewAi) ? saved.reviewAi : "auto";
    cfg.text = cfg.reviewAi === "auto" ? "codex" : cfg.reviewAi;
    cfg.image = saved.imageBackend === "agent" ? (saved.agentBackend === "antigravity" ? (saved.agyImages === "flow" ? "agent-agy-flow" : "agent-agy") : "agent") : "codex";
    // the server answers the effective Luồng (saved, else 1); the Codex run keeps its old default 2 until a value is saved (codexThreads)
    cfg.threads = Number.isInteger(Number(saved.threads)) && saved.threads >= 1 && saved.threads <= 4 ? Number(saved.threads) : 1;
    if (cfg.image === "codex" && Number.isInteger(Number(saved.codexThreads))) cfg.threads = Number(saved.codexThreads);
    cfg.account = String(saved.flowAccount || "").toLowerCase();
  } catch {}
  try {
    const j = await (await fetch("/api/flow-browser")).json();
    ui.flowBrowserProfiles = j.profiles || [];
    ui.flowBrowserSaved = j.mode === "own" ? "own" : j.profile || "";
  } catch {}
  applyFlowBrowserMode(); updateUsage(); updateAgentControls(); updateModelLine(); refreshModelInfo();
}
// A kit stat tile (.stat.no-foot): label, icon chip, big number. Returns { el, num } (num = the element holding the number).
function statTile(text, iconPath) { // iconPath = icon name
  const s = el("div", "stat no-foot");
  s.innerHTML = `<div class="row1"><span class="lbl"></span><span class="chipi">${ico(iconPath)}</span></div><div class="num">0</div>`;
  s.querySelector(".lbl").textContent = text;
  return { el: s, num: s.querySelector(".num") };
}
function buildMain() {
  const c = ui.client;
  c.className = "page stack pr-app";
  // Page header: title + the window-level buttons (Tải lại, Cấu hình, Cập nhật). Tải về máy progress shows under it.
  const head = el("section", "page-header");
  const titleBox = el("div"); titleBox.append(el("h1", "", { text: "Product Review" }));
  const actions = el("div", "actions");
  ui.btnUpdate = hcButton("download", "Cập nhật");
  // Cấu hình (core/setup page), next to Cập nhật.
  ui.btnSetup = hcButton("settings", "Cấu hình");
  // Tải về máy runs in the background (src/sync-source.ps1); its progress shows here, in the header, so work goes on.
  ui.syncLabel = label("", "muted");
  ui.syncBar = el("div", "progress");
  ui.syncBar.append(el("span"));
  ui.syncLabel.hidden = ui.syncBar.hidden = true;
  const sync = el("div", "pr-sync"); sync.append(ui.syncLabel, ui.syncBar);
  // Tải lại: this tool's server starts again on the files as they are now and the page loads afresh.
  ui.btnReload = hcButton("refresh", "Tải lại", "t-emerald");
  actions.append(ui.btnReload, ui.btnSetup, ui.btnUpdate); // Tab follows the visual left-to-right order
  head.append(titleBox, actions);

  // Stat cards: queue size, progress of the run, state (read from what the page already knows; they change nothing).
  const stat = (key, text, iconPath) => { const t = statTile(text, iconPath); ui["stat" + key] = t.num; return t.el; };
  const stats = el("div", "cardgrid c3");
  stats.append(
    stat("Queue", "Link trong hàng chờ", "link"),
    stat("Progress", "Ảnh đã xong", "circleCheck"),
    stat("State", "Trạng thái", "clock"),
  );

  // Link sản phẩm & ảnh (full width). Every setting lives in Cấu hình; this window only holds what is needed to RUN.
  const cardList = el("div", "card");
  const listHead = el("header"); listHead.append(el("h2", "", { text: "Link sản phẩm & ảnh" }));
  const listActions = el("div", "card-actions");
  ui.btnAdd = accent(small(button("Thêm sản phẩm"))); ui.btnAdd.insertAdjacentHTML("afterbegin", ico("plus"));
  ui.btnBulk = small(button("Nhập hàng loạt"));
  ui.btnClear = small(button("Xóa tất cả"));
  listActions.append(ui.btnAdd, ui.btnBulk, ui.btnClear);
  listHead.append(listActions);
  ui.flow = el("div", "qlist");
  const listBody = el("section", "flush"); listBody.append(ui.flow);
  cardList.append(listHead, listBody);

  // Run card: row 1 = Bắt đầu / Chạy tiếp / Dừng + status, row 2 = the four result and support buttons, then ONE read-only summary of what the
  // next run uses (click = Cấu hình) and the Codex token / quota lines (Codex only).
  const cardRun = el("div", "card");
  const runHead = el("header"); runHead.append(el("h2", "", { text: "Chạy" }));
  const runBody = el("section", "pad");
  ui.btnRun = button("Bắt đầu", true);
  // Chạy tiếp: continues the last stopped / unfinished Flow run (Claude or Antigravity) with its own items, context and sign wording.
  ui.btnResume = button("Chạy tiếp");
  ui.btnResume.disabled = true;
  ui.btnStop = button("Dừng");
  ui.btnStop.disabled = true;
  ui.lblStatus = label("", "muted grow-10");
  const row1 = rowOf(ui.btnRun, ui.btnResume, ui.btnStop, ui.lblStatus);
  // In the order they are used: review the results, open them, then support. Cấu hình is in the header.
  ui.btnReview = button("Duyệt & xuất file"); ui.btnOut = button("Mở kết quả"); ui.btnClearLog = button("Xóa thông báo");
  const row2 = rowOf(ui.btnReview, ui.btnOut, ui.btnClearLog);
  // What the next run uses (read-only; everything is chosen in Cấu hình): one compact line.
  ui.lblModel = label("");
  // Luồng, Viết review, Tạo ảnh, Chrome profile, Tài khoản Flow, token: workspace/config/run-settings.json + flow-browser (the server), edited in Cấu hình.
  // Re-read here whenever this window is shown again, so a change made in Cấu hình is used by the next run without a reload.
  loadCfg().then(resumeAgent);
  addEventListener("focus", () => loadCfg());
  addEventListener("pageshow", (e) => { if (e.persisted) loadCfg(); });
  // Tokens this run has used (added up from each Codex call) and the quota left, refreshed in the background (Codex only).
  ui.lblTokens = label("", "muted"); ui.lblQuota = label("", "muted");
  const usageRow = rowOf(ui.lblTokens, ui.lblQuota); usageRow.classList.add("gap-wide");
  runBody.append(row1, row2, ui.lblModel, usageRow);
  cardRun.append(runHead, runBody);

  // Tiến trình & thông báo.
  const cardLog = el("div", "card");
  const logHead = el("header"); logHead.append(el("h2", "", { text: "Tiến trình & thông báo" }));
  ui.btnDetail = small(button("Chi tiết"));
  ui.btnDetail.title = "Hiện tất cả dòng chi tiết của lượt chạy";
  const logActions = el("div", "card-actions"); logActions.append(ui.btnDetail); logHead.append(logActions);
  const logBody = el("section", "pad");
  // always-visible run line: which feature runs (or ran last), for which project, since when, last step
  ui.runLine = label("", "muted");
  // ONE result line when a run ends (green done, amber partial / stopped, red failed): coloured left border, stays until the next run starts or Xóa thông báo
  ui.resultBox = el("div", "result"); ui.resultBox.hidden = true;
  setTimeout(refreshRunLine, 500);
  ui.bar = el("div", "progress");
  ui.bar.append(el("span"));
  ui.lblProgress = label("Thêm sản phẩm và ảnh đi kèm để bắt đầu.");
  // the log shows only meaningful events (coloured status words / icons); the raw lines, nothing lost, are behind "Chi tiết"
  ui.logView = el("div", "logview");
  ui.txtLog = el("textarea", "text lograw", { readOnly: true });
  ui.txtLog.hidden = true;
  ui.btnDetail.onclick = () => { ui.showDetail = !ui.showDetail; ui.txtLog.hidden = !ui.showDetail; ui.logView.hidden = !!ui.showDetail; ui.btnDetail.textContent = ui.showDetail ? "Gọn" : "Chi tiết"; };
  logBody.append(ui.runLine, ui.resultBox, ui.bar, ui.lblProgress, ui.logView, ui.txtLog);
  cardLog.append(logHead, logBody);

  const project = buildProjectCard(); ui.loadProject = project.load;
  c.append(head, sync, stats, cardList, project.card, cardRun, cardLog);
}

// ----- log: clean view + raw details, and the result line -----
const NOISE = /Đọc dữ liệu của lượt chạy|Chạy lệnh của công cụ|Xem ảnh sản phẩm|Xem tấm ảnh ghép|Xem ảnh để lập|Kiểm tra bảng dự án|Ghi file tạm|^Đang xử lý:|Kiểm tra tab trình duyệt|Đọc nội dung trang|Chờ trang tải|Mở trang Google Flow|Mở trang web|Bấm (nút )?trên|Nhập (nội dung )?(vào )?(Flow|trang)|Nhấn phím|Chờ Flow xử lý|Thao tác trên|Chụp (màn hình|ảnh trang)|Đọc trạng thái trang|Tải ảnh tham chiếu|Chờ nhịp rồi gửi|Khóa \/ mở khóa tải|Chuẩn bị nội dung gửi|Lưu ngữ cảnh sản phẩm|Lấy (lô|danh sách|ảnh)|Xem danh sách ảnh|Antigravity (đã xử lý xong các bước|tạo ảnh$)|(Claude|Antigravity) đã xử lý xong các bước|Lượt chạy kết thúc|Lượt chạy dừng vì lỗi|Lượt chạy: /;
const KEEP = /⚠|✖|Lỗi|lỗi|Bắt đầu|Model đang dùng|Mục \d|Hoàn tất|thử lại|Chi tiết lỗi|Ngữ cảnh|Review|Chia việc/;
const isNoise = (line) => {
  const msg = line.replace(/^\S+\s+(\[[^\]]*\]\s*)?/, "");
  if (/^(Claude|Antigravity): /.test(msg)) return msg.length > 140 || /^(Claude|Antigravity): ([#*|>-]|\d+\.|-)/.test(msg); // the agent's long markdown summary stays under Chi tiết
  if (KEEP.test(msg) && !/Mục \d+ · (Chờ nhịp|Chuẩn bị nội dung|Lưu ngữ cảnh)/.test(msg)) return false;
  return NOISE.test(msg) || /\(×\d+\)\s*$/.test(msg);
};
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
function paintLine(line) {
  const m = line.match(/^(\S+\s+(?:\[[^\]]*\]\s*)?)([\s\S]*)$/), head = m ? m[1] : "", body = m ? m[2] : line;
  const html = esc(head) + esc(body).replace(/(✔|Xong|Hoàn tất)/g, (m) => '<b class="ok">' + (m === "✔" ? ico("circleCheck", "ic ic-mark") : m) + '</b>').replace(/(⚠|Đã dừng|Xong một phần|thử lại)/g, (m) => '<b class="warn">' + (m === "⚠" ? ico("triangleAlert", "ic ic-mark") : m) + '</b>').replace(/(✖|Lỗi|lỗi|Chi tiết lỗi)/g, (m) => '<b class="bad">' + (m === "✖" ? ico("circleX", "ic ic-mark") : m) + '</b>').replace(/(Bắt đầu|Model đang dùng)/g, '<b class="info">$1</b>');
  return '<div>' + html + '</div>';
}
function setLog(lines) {
  // ui.logSkip: the lines Xóa thông báo cleared during a Claude / Antigravity run (its log mirrors the run's last lines); only newer lines come back.
  const list = (lines || []).filter((l) => l && !(ui.logSkip && ui.logSkip.has(l)));
  ui.txtLog.value = list.join("\n"); ui.txtLog.scrollTop = ui.txtLog.scrollHeight;
  ui.logView.innerHTML = list.filter((l) => !isNoise(l)).map(paintLine).join("");
  ui.logView.scrollTop = ui.logView.scrollHeight;
}
function clearLogs() { ui.logSkip = null; ui.txtLog.value = ""; ui.logView.innerHTML = ""; }
function appendLog(text) { if (text) { ui.txtLog.value += text + "\n"; ui.txtLog.scrollTop = ui.txtLog.scrollHeight; ui.logView.insertAdjacentHTML("beforeend", paintLine(text)); ui.logView.scrollTop = ui.logView.scrollHeight; } }
function showResult(r) {
  ui.resultBox.className = "result " + r.level;
  ui.resultBox.textContent = (r.where ? r.where + " · " : "") + r.text;
  ui.resultBox.title = (r.name ? r.name + ": " : "") + r.text; ui.resultBox.hidden = false; ui.resultKey = r.key || "";
}
function hideResult() { if (ui.resultBox.hidden) return; ui.resultBox.hidden = true; }
// The result of the last finished run (any type, also one started from the Dự án card); gone while something runs.
function syncResult(rs) {
  if (run.active || (rs.running && rs.running.length)) { hideResult(); ui.resultDismissed = ""; return; }
  const r = rs.last && rs.last.result;
  if (!r || ui.resultDismissed === r.key || ui.resultKey === r.key) return;
  showResult(r);
}
function setStatus(text, color) { ui.lblStatus.textContent = text; tone(ui.lblStatus, color || "var(--muted-foreground)"); }
function countUrls() { return new Set(state.rows.map((r) => r.url.trim()).filter(Boolean)).size; }
function updateStatus() { if (!run.active) setStatus(`Sẵn sàng • ${countUrls()} sản phẩm`); updateStats(); }
function updateStats() {
  if (!ui.statQueue) return;
  ui.statQueue.textContent = String(countUrls());
  ui.statProgress.textContent = run.total ? `${run.done}/${run.total}` : "0";
  ui.statState.textContent = run.active ? (run.stopped ? "Đang dừng" : "Đang chạy") : "Sẵn sàng";
}
setInterval(updateStats, 1000);
function setBar(value, max, marquee = false, fail = false, state = "") {
  ui.bar.classList.toggle("marquee", marquee);
  ui.bar.classList.toggle("fail", fail);
  ui.bar.classList.toggle("done", state === "done");
  ui.bar.classList.toggle("warn", state === "warn");
  ui.bar.firstChild.style.width = marquee ? "" : `${Math.min(100, (value / Math.max(1, max)) * 100)}%`;
}

// ----- queue rows (Add-ProductQueueRow / Update-ProductQueueRow) -----
// Link info from PowerShell: products[] (each with scenes[]) plus all scenes flattened.
function normInfo(info) {
  if (!info) return null;
  return { ...info, products: list(info.products).map((p) => ({ ...p, scenes: list(p.scenes) })), scenes: list(info.scenes) };
}
function rowStatus(row) {
  const products = row.info?.products || [], scenes = row.info?.scenes || [];
  const image = products.find((p) => p.ok)?.file || scenes.find((s) => s.ok)?.file || "";
  if (scenes.some((s) => !s.ok) || products.some((p) => p.file && !p.ok)) return { text: "Không đọc được ảnh, hãy gắn lại.", color: "var(--destructive)", image };
  if (products.some((p) => !p.scenes.length)) return { text: "● Có ảnh gốc chưa có review", color: "var(--amber-700)", image };
  if (scenes.length) return { text: (products.length > 1 ? `● ${products.length} mẫu · ${scenes.length} ảnh` : scenes.length > 1 ? `● ${scenes.length} ảnh` : "● Đã có ảnh"), color: "var(--emerald-700)", image };
  return row.url.trim() ? { text: "● Chưa có ảnh", color: "var(--amber-700)", image: "" } : { text: "Chưa có link", color: "var(--muted-foreground)", image: "" };
}
// Each row's status label, so a run can update it without rebuilding the row (a rebuild reloads every thumbnail).
let statusOf = new WeakMap();
// State of every queue link in the newest agent run (Flow / Antigravity / Claude runs keep their links in the queue): done, running, partial, failed.
const normLink = (u) => String(u || "").trim().replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
function linkStage(l) {
  if (!l || l.state === "todo") return null;
  if (l.state === "done") return { text: `✔ Xong · ${l.img} ảnh · ${l.rev} review`, color: "var(--emerald-700)", link: true };
  if (l.state === "running") return { text: `◔ Đang làm · ${l.img}/${l.total} ảnh · ${l.rev}/${l.total} review`, color: "var(--primary)", link: true };
  if (l.state === "failed") return { text: `✖ Thiếu ${l.fail}/${l.total} ảnh · ${l.img} ảnh`, color: "var(--destructive)", link: true };
  return { text: `◑ Chưa xong · ${l.img}/${l.total} ảnh · ${l.rev}/${l.total} review`, color: "var(--amber-700)", link: true };
}
async function refreshLinkStates() {
  if (run.active || document.hidden) return;
  let res = null;
  try { res = await (await fetch("/api/runs/links")).json(); } catch { return; }
  if (!res || !res.links) return;
  let changed = false;
  for (const row of state.rows) {
    if (row.stage && !row.stage.link) continue;
    const next = linkStage(res.links[normLink(row.url)]);
    if ((next && next.text) !== (row.stage && row.stage.text)) { row.stage = next; changed = true; }
  }
  if (!changed) return;
  for (const row of state.rows) {
    const status = statusOf.get(row);
    if (!status || !status.isConnected) return renderRows();
    const st = row.stage || rowStatus(row);
    if ((status.dataset.raw ?? status.textContent) !== st.text) status.textContent = st.text;
    tone(status, st.color);
  }
}
setInterval(refreshLinkStates, 4000);
// While a run goes ONLY the rows of the links it works on are locked (GET /api/run/active-links: the run's own copy of its links); every other row can be
// opened, edited or removed. keys = null while a run goes and the list is not known yet: every row waits until it is.
const runLinks = { keys: null, sig: "", run: "" };
const ROW_WHY = "Đang chạy — sản phẩm này đang được lượt chạy dùng: chờ xong hoặc bấm Dừng để sửa / xóa.";
const rowLocked = (row) => run.active && (!runLinks.keys || runLinks.keys.has(normLink(row.url)));
async function refreshRunLinks() {
  if (!run.active) return;
  const res = await fetch("/api/run/active-links").catch(() => null);
  // A server started before this page's code has no such route (404): it keeps the old full lock until the next Tải lại (it has no guards for the rest).
  if (res && res.status === 404 && !runLinks.legacy) { runLinks.legacy = true; updateActionAvailability(); }
  const r = res && res.ok ? await res.json().catch(() => null) : null;
  if (!r || !run.active) return;
  const keys = r.active ? new Set(list(r.links).map(normLink)) : null, sig = keys ? [...keys].sort().join("|") : "";
  runLinks.run = r.active ? r.run || "" : "";
  if (keys && sig === runLinks.sig && runLinks.keys) return;
  runLinks.keys = keys; runLinks.sig = sig;
  renderRows();
}
setInterval(() => { if (run.active && !document.hidden) refreshRunLinks(); }, 3000);
function renderRows() {
  statusOf = new WeakMap();
  if (!state.rows.length) { ui.flow.replaceChildren(el("div", "qempty", { text: "Chưa có sản phẩm. Bấm + Thêm sản phẩm hoặc Nhập hàng loạt." })); return; }
  ui.flow.replaceChildren(...state.rows.map((row, i) => {
    const card = el("div", "qrow");
    const st = row.stage ? { text: row.stage.text, color: row.stage.color } : rowStatus(row);
    const pic = picture("sm qpic");
    pic.set(rowStatus(row).image);
    // Wide enough for the longest stage ("◔ Đang tạo ảnh, lượt gửi 1/3").
    const status = label(st.text, "qstatus");
    tone(status, st.color);
    statusOf.set(row, status);
    const open = small(button("Xem / sửa")); open.insertAdjacentHTML("afterbegin", ico("pencil"));
    const remove = el("button", "btn", { type: "button" }); remove.dataset.variant = "outline"; remove.dataset.size = "icon-sm"; remove.setAttribute("aria-label", "Xóa sản phẩm"); remove.innerHTML = ico("x");
    remove.title = "Xóa sản phẩm";
    // Shown short ("shop.com › product-name"); the full link on hover.
    const url = el("div", "qurl nowrap", { text: shortUrl(row.url) }); markify(url);
    url.title = row.url.trim();
    const act = el("div", "qact"); act.append(open, remove);
    card.append(label("#" + (i + 1), "muted qn"), url, status, pic, act);
    // A link the running run works on keeps its row closed (its images and its place in the queue belong to that run); every other row stays usable.
    if (rowLocked(row)) { open.disabled = remove.disabled = true; open.title = remove.title = card.title = ROW_WHY; }
    card.onclick = (e) => { if (!rowLocked(row) && !remove.contains(e.target)) showProductDialog(row); };
    remove.onclick = (e) => { e.stopPropagation(); if (rowLocked(row)) return; state.rows.splice(state.rows.indexOf(row), 1); renderRows(); updateStatus(); persist(); };
    // Drop images straight onto the row thumbnail.
    pic.addEventListener("dragover", (e) => e.preventDefault());
    pic.addEventListener("drop", async (e) => {
      e.preventDefault(); e.stopPropagation();
      if (rowLocked(row)) return messageBox(ROW_WHY, "Đang chạy");
      try {
        const files = imageFiles(e.dataTransfer.files);
        if (!files.length) return;
        const root = await api("draftOpen");
        await api("draftAttach", { root, url: row.url.trim(), paths: await Promise.all(files.map(upload)) });
        row.info = normInfo(await api("draftSave", { root, url: row.url.trim(), others: [], group: state.group }));
        renderRows();
      } catch (err) { row.stage = { text: err.message, color: "var(--destructive)" }; renderRows(); row.stage = null; }
    });
    return card;
  }));
}

// ----- The run status line (every window and the Dự án card): what runs now, else the last finished run -----
const hhmm = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
function runLines(rs) {
  if (!rs) return [];
  if (rs.running && rs.running.length) return rs.running.map((r) => "Đang chạy: " + r.feature + (r.project ? " · " + r.project : "") + " · " + mmss(r.elapsed_s || 0) + (r.last_text ? " · " + r.last_text.replace(/\s+/g, " ").slice(0, 140) : ""));
  const l = rs.last;
  if (!l) return ["Đang rảnh: không có lượt nào đang chạy"];
  const what = l.feature + (l.project ? " · " + l.project : ""), at = " lúc " + hhmm(l.updated || l.started);
  const result = l.status === "done" ? "đã xong" : l.status === "stopped" ? "đã dừng" : "dừng vì lỗi";
  return ["Đang rảnh · Lượt trước: " + what + " · " + result + at + (l.status !== "done" && l.status !== "stopped" && l.error ? " (" + l.error.slice(0, 120) + ")" : "")];
}
// Same bar and line for every other run type (Quét web, Cập nhật số review, Thêm vào hàng chờ, Chuẩn bị trước, Gắn nhãn): the first running one with counts.
// The image run of this window draws its own (pollAgent).
function showOtherProgress(rs) {
  if (!ui.bar || run.active) return;
  const live = (rs.running || []).find((x) => x.mode !== "flow" && x.kind !== "codex");
  if (live) {
    ui.extProgress = true; const pr = live.progress;
    // no counts (e.g. after a server restart): a neutral moving bar with the status word and the elapsed time, never the previous run's numbers
    if (pr && pr.total > 0) setBar(pr.done, pr.total, false); else setBar(0, 1, true);
    ui.lblProgress.textContent = pr && pr.label ? pr.label : (live.feature || "Đang chạy") + ": đang chạy · " + mmss(live.elapsed_s || 0);
    return;
  }
  if (ui.extProgress && rs.last && rs.last.mode !== "flow" && rs.last.kind !== "codex") {
    const pr = rs.last.progress || { total: 0, done: 0, label: (rs.last.feature || "") + ": " + mmss(rs.last.elapsed_s || 0) }, ok = rs.last.status === "done";
    ui.extProgress = false;
    setBar(ok ? 1 : pr.total > 0 ? pr.done : 0, ok || !(pr.total > 0) ? 1 : pr.total, false, rs.last.status === "failed", ok ? "done" : rs.last.status === "stopped" ? "warn" : "");
    ui.lblProgress.textContent = (pr.label || "").replace(/ · \d\d:\d\d.*$/, "") + (ok ? " • xong" : rs.last.status === "stopped" ? " • đã dừng" : " • chưa hoàn tất");
  }
}
async function refreshRunLine() {
  const rs = await fetch("/api/runs/status").then((x) => x.json()).catch(() => null);
  if (!rs || !ui.runLine) return rs;
  const lines = runLines(rs);
  ui.runLine.textContent = lines.join("  |  ");
  ui.runLine.title = lines.join("\n");
  showOtherProgress(rs);
  syncResult(rs);
  tone(ui.runLine, rs.running && rs.running.length ? "var(--primary)" : !rs.last ? "var(--muted-foreground)" : rs.last.status === "done" ? "var(--emerald-700)" : rs.last.status === "stopped" ? "var(--muted-foreground)" : "var(--destructive)");
  return rs;
}
setInterval(refreshRunLine, 3000);
// ----- Session: badge and window title -----
let sessionState = {};
async function refreshSessionBadge() {
  const j = await fetch("/api/session").then((r) => r.json()).catch(() => null);
  if (!j || j.error) return;
  sessionState = j;
  document.title = j.title + (ui.titleSuffix || ""); // the window title bar: Product Review · #stt · phiên · profile (shown once, nowhere else)
}
setInterval(refreshSessionBadge, 5000);

async function loadState() {
  await refreshSessionBadge();
  Object.assign(state, await api("state"));
  state.rows = list(state.rows).map((info) => ({ url: info.url, info: normInfo(info) }));
  state.base = state.rows.map((r) => r.url);
  document.title = sessionState.title || ("Product Review " + (state.version || "")).trim();
  renderRows();
  updateStatus();
}

// The list saves itself on every change; Bắt đầu checks that every link is ready.
function persist() { saveQueue(false).catch(() => {}); }
async function saveQueue(requireReady = false) {
  // base = the links of the last sync with urls.txt: the server keeps links added meanwhile (Thêm vào hàng chờ) and does not write back links the run finished.
  const urls = state.rows.map((r) => r.url);
  const n = await api("queueSave", { urls, base: state.base || null, requireReady });
  state.base = urls;
  return n;
}
// After Thêm vào hàng chờ wrote to the queue: without a run, reload the list; DURING a run, only append the new links at the END (rows keep their place, the run's own rows and
// stages stay as they are; the new ones wait for the next run).
async function reloadQueueRows() {
  if (!run.active) return loadState();
  const fresh = list((await api("state")).rows);
  const known = new Set(state.rows.map((r) => r.url.trim()));
  const added = fresh.filter((info) => info.url && !known.has(info.url.trim()));
  if (!added.length) return;
  for (const info of added) state.rows.push({ url: info.url, info: normInfo(info) });
  state.base = [...new Set([...(state.base || []), ...added.map((i) => i.url)])];
  renderRows(); updateStatus();
}

async function updateReviewButton() {
  const pending = run.resultFolder ? await api("pending", { batch: run.resultFolder }).catch(() => 0) : 0;
  ui.btnReview.textContent = pending > 0 ? `Duyệt & xuất file (${pending})` : "Duyệt & xuất file";
  ui.btnReview.classList.toggle("accent", pending > 0);
}

// ----- product dialog: one row per product image, its review images beside it -----
// Small thumbnails only; clicking one opens it large. Each pair becomes one generated image.
function showImagePreview(path, title) {
  const view = openWindow(title, 760, 560);
  const pic = picture("fit h-60");
  pic.set(path);
  const close = button("Đóng");
  close.onclick = view.close;
  const foot = el("footer", "dlg-foot"); foot.append(close);
  view.body.append(pic); view.setFoot(foot);
  close.focus();
}

// Native macOS file dialog opened at a folder; returns the picked files' real paths.
async function chooseImages(folder, table = false) {
  const r = await fetch("/api/choose-images", { method: "POST", body: JSON.stringify({ folder, table }) }).then((x) => x.json()).catch(() => ({ paths: [] }));
  return list(r.paths);
}

// "Từ kho ảnh": nothing loads until a danh mục is chosen, so the window opens at once. Thêm uses the picked
// images directly (downloading only those not on this machine yet); Tải về máy brings the chosen danh mục, or
// every danh mục, over in one go. Either way nothing is fetched twice.
function showLibraryPicker() {
  return new Promise((resolve) => {
    const view = openWindow("Chọn ảnh review từ kho ảnh", 820, 540);
    // One toolbar row: danh mục, Mặc định, Tải về máy and the count.
    const groups = combo(); groups.classList.add("grow-12");
    // Mặc định: the picker opens on this danh mục next time (and loads it at once).
    const isDefault = checkbox("Mặc định");
    isDefault.input.disabled = true;
    const sync = button("Tải về máy");
    sync.insertAdjacentHTML("beforeend", ico("chevronDown"));
    const count = label("", "muted grow-14");
    const note = label("");
    tone(note, "var(--destructive)");
    // Background loading shows on a thin bar along the top of the grid: running while the library listing loads,
    // then filling as the thumbnails arrive.
    const loadBar = el("div", "progress");
    loadBar.append(el("span"));
    loadBar.hidden = true;
    const grid = el("div", "box flowgrid h-52");
    const add = button("Thêm", true), cancel = button("Hủy");
    add.disabled = true;
    const foot = el("footer", "dlg-foot"); foot.append(add, cancel);
    view.body.append(rowOf(groups, isDefault, sync, count), loadBar, grid, note); view.setFoot(foot);
    let files = [], shown = 0, result = [], all = [], syncing = false, loads = 0, listing = false, summary = "";
    const picked = new Map();
    view.onClose = () => resolve(result);
    view.cancel = () => { if (!syncing) view.close(); };
    cancel.onclick = view.cancel;
    const busy = (on) => { syncing = on; sync.disabled = on || !all.length; groups.disabled = on; cancel.disabled = on; add.disabled = on || !picked.size; };
    // Thumbnails load top to bottom, six at a time, so a big danh mục never loads all at once.
    const thumbs = { queue: [], active: 0, round: 0, total: 0, done: 0 };
    const refreshCount = () => {
      const loading = thumbs.done < thumbs.total, percent = thumbs.total ? Math.round((thumbs.done / thumbs.total) * 100) : 0;
      loadBar.hidden = !groups.value || !(listing || loading);
      loadBar.classList.toggle("marquee", listing && !loading);
      loadBar.firstChild.style.width = listing && !loading ? "" : `${percent}%`;
      if (syncing) return;
      if (!groups.value) { count.textContent = "Chọn danh mục để xem ảnh."; add.disabled = true; return; }
      add.disabled = !picked.size;
      if (loading) { count.textContent = `${picked.size ? `Đã chọn ${picked.size} · ` : ""}Đang tải ảnh ${thumbs.done}/${thumbs.total} (${percent}%)`; return; }
      if (listing) { count.textContent = files.length ? `${files.length} ảnh có trên máy · đang tải danh sách kho ảnh…` : "Đang tải danh sách…"; return; }
      if (summary) { count.textContent = summary; return; }
      const local = files.filter((f) => f.local).length;
      count.textContent = files.length ? `Đã chọn ${picked.size} / ${files.length} ảnh · ${local} ảnh có trên máy` : "Danh mục này chưa có ảnh.";
    };
    const pump = () => {
      while (thumbs.active < 6 && thumbs.queue.length) {
        const [img, src] = thumbs.queue.shift();
        const round = thumbs.round;
        thumbs.active++;
        img.onload = img.onerror = () => { if (round === thumbs.round) { thumbs.active--; thumbs.done++; refreshCount(); pump(); } };
        img.src = src;
      }
    };
    const clearGrid = () => { Object.assign(thumbs, { queue: [], active: 0, total: 0, done: 0 }); thumbs.round++; grid.replaceChildren(); shown = 0; };
    const showMore = () => {
      grid.querySelector(".more")?.remove();
      for (const f of files.slice(shown, shown + 120)) {
        const tile = el("div", "ptile" + (picked.has(f.name) ? " on" : ""));
        const img = el("img", "", { decoding: "async" });
        tile.append(img);
        thumbs.queue.push([img, f.local ? `/file?path=${encodeURIComponent(f.local)}` : f.url]);
        tile.onclick = () => {
          summary = "";
          if (picked.has(f.name)) { picked.delete(f.name); tile.classList.remove("on"); }
          else { picked.set(f.name, f); tile.classList.add("on"); }
          refreshCount();
        };
        grid.append(tile);
      }
      thumbs.total += Math.min(files.length, shown + 120) - shown;
      shown = Math.min(files.length, shown + 120);
      if (shown < files.length) {
        const more = el("button", "btn more", { text: "Xem thêm", type: "button" });
        more.onclick = showMore;
        grid.append(more);
      }
      pump(); refreshCount();
    };
    // A danh mục shows its local copies at once; the library listing loads in the background and, when it brings
    // more (or the local copies are out of date), the grid is redrawn from it, keeping what was picked.
    const load = async () => {
      const token = ++loads;
      clearGrid(); picked.clear(); files = []; listing = false; summary = "";
      tone(note, "var(--destructive)");
      note.textContent = "";
      if (!groups.value) return refreshCount();
      const group = groups.value;
      listing = true; refreshCount();
      files = list(await api("sourceIndexedFiles", { group }).catch(() => []));
      if (token !== loads) return;
      showMore(); refreshCount();
      const next = await api("sourceFiles", { group }).catch(() => ({ Files: files, Error: "Không kết nối được kho ảnh (mạng). Đang hiện ảnh có trên máy." }));
      if (token !== loads) return;
      listing = false;
      tone(note, "var(--destructive)");
      note.textContent = next.Error || "";
      const nextFiles = list(next.Files);
      if (nextFiles.length !== files.length || nextFiles.some((f) => !f.local)) {
        const keep = new Set(picked.keys());
        picked.clear();
        for (const f of nextFiles) if (keep.has(f.name)) picked.set(f.name, f);
        clearGrid(); files = nextFiles; showMore();
      }
      refreshCount();
    };
    // Tải về máy runs in the background of the main window (progress in its header); this window stays usable.
    const runSync = async (names) => {
      if (!names.length) return;
      tone(note, "var(--muted-foreground)");
      note.textContent = (await startSync(names)) ? "Đang tải ngầm, xem tiến độ ở thanh trên cùng. Vẫn làm việc bình thường." : "Đang có một lượt tải về máy, đợi xong rồi bấm lại.";
    };
    sync.onclick = () => dropMenu(sync, [
      { text: "Danh mục đang chọn", disabled: !groups.value, onClick: () => runSync([groups.value]) },
      { text: `Tất cả danh mục (${all.length})`, onClick: () => runSync(all) },
    ]);
    let defaultGroup = "";
    const showDefault = () => { isDefault.input.disabled = !groups.value; isDefault.input.checked = !!groups.value && groups.value === defaultGroup; };
    groups.onchange = () => { showDefault(); load(); };
    isDefault.input.onchange = () => {
      defaultGroup = isDefault.input.checked ? groups.value : "";
      api("sourceDefaultSet", { group: defaultGroup }).catch(() => {});
    };
    add.onclick = async () => {
      const chosen = [...picked.values()];
      const missing = chosen.filter((f) => !f.local);
      busy(true); count.textContent = missing.length ? `Đang tải ${missing.length} ảnh đã chọn…` : "Đang thêm…";
      try {
        const fetched = missing.length ? list(await api("sourcePick", { group: groups.value, files: missing.map(({ name, md5, url }) => ({ name, md5, url })) })) : [];
        result = [...chosen.filter((f) => f.local).map((f) => f.local), ...fetched];
        state.group = groups.value;
        busy(false);
        view.close();
      } catch { count.textContent = "Chưa tải được ảnh đã chọn. Kiểm tra mạng rồi thử lại."; busy(false); }
    };
    Promise.all([api("groups", { local: false }), api("sourceDefault").catch(() => "")]).then(([g, saved]) => {
      all = list(g);
      defaultGroup = saved || "";
      groups.setItems(["", ...all], ["Chọn danh mục…", ...all]);
      groups.value = all.includes(defaultGroup) ? defaultGroup : "";
      showDefault();
      load();
      if (!all.length) { count.textContent = "Chưa có danh mục nào đang bật."; sync.disabled = true; }
    }).catch(() => { count.textContent = "Chưa tải được danh sách danh mục."; });
  });
}

// ----- Quét web: Claude opens a shop website, reads its menu and takes the products with their main image into the web's PROJECT
// (workspace/projects/<id>/products.csv, docs/scan-prompt.md, /api/scan/*): a web already scanned only gets its new products;
// "Nhập vào danh sách" opens Nhập hàng loạt on that table -----
function showScanDialog() {
  const view = openWindow("Quét web", 760, 480);
  const hint = label("AI mở web trong Chrome riêng của app, đọc menu, lấy sản phẩm và ảnh chính từng danh mục, rồi lưu vào dự án của web đó (products.csv cho Nhập hàng loạt, cột used = F, chạy xong link nào tự đổi thành T). Quét lại web đã có chỉ thêm sản phẩm mới.");
  const siteBox = el("input", "text", { value: "", placeholder: "https://ten-shop.com" });
  const projectBox = combo(["", ]);
  const maxBox = el("input", "text", { type: "number", value: "20", min: "1", max: "200" });
  const log = el("textarea", "text mono");
  log.readOnly = true; log.wrap = "off"; log.rows = 10;
  const status = label("", "pre");
  const openDir = button("Mở thư mục");
  const toImport = button("Nhập vào danh sách");
  const start = button("Bắt đầu quét", true);
  const stop = button("Dừng");
  const close = button("Đóng");
  const form = gridOf("scan-form", field("Link trang chủ của web", siteBox), field("Hoặc chọn dự án có sẵn", projectBox), field("Tối đa", maxBox));
  const foot = el("footer", "dlg-foot"); start.style.order = "2"; stop.style.order = "2"; close.style.order = "2";
  const gap = el("span"); gap.style.flex = "1 1 auto"; gap.style.order = "1";
  foot.append(openDir, toImport, gap, start, stop, close);
  view.body.append(hint, form, log, status); view.setFoot(foot);
  openDir.hidden = toImport.hidden = true; stop.disabled = true;
  let timer = null, scan = null, startedAt = 0;
  const say = (text, color = "") => { tone(status, color); status.textContent = text; };
  // Quét web uses the main runner (one run per window, the server refuses it during Bắt đầu): the button says so instead of failing on click.
  const setBusy = (on) => { start.disabled = on || run.active; start.title = !on && run.active ? "Đang chạy — Quét web dùng bộ chạy chính (một lượt một lần): chờ lượt tạo ảnh xong hoặc bấm Dừng." : ""; stop.disabled = !on; siteBox.readOnly = maxBox.readOnly = on; projectBox.disabled = on; };
  setBusy(false);
  // The link, "Tối đa" and the project picked last time come back (saved per window); a scan that is running shows its own link.
  let known = [];
  const rememberScan = () => fetch("/api/run-settings", { method: "POST", body: JSON.stringify({ scanSite: siteBox.value.trim(), scanMax: Number(maxBox.value) || 20, scanProject: projectBox.value }) }).catch(() => {});
  const savedScan = fetch("/api/run-settings").then((x) => x.json()).then((s) => { if (s.scanSite) siteBox.value = s.scanSite; if (s.scanMax) maxBox.value = s.scanMax; return s.scanProject || ""; }).catch(() => "");
  api("projects").then(async (all) => {
    known = list(all);
    projectBox.setItems(["", ...known.map((p) => p.id)], ["Chọn dự án…", ...known.map((p) => `${p.name || p.id} (${p.products} sản phẩm)`)]);
    const wantProject = await savedScan;
    if (wantProject && known.some((p) => p.id === wantProject)) projectBox.value = wantProject;
  }).catch(() => {});
  projectBox.onchange = () => {
    const p = known.find((x) => x.id === projectBox.value);
    if (p) { siteBox.value = p.site; maxBox.value = p.max_per_collection || 20; }
    rememberScan();
  };
  siteBox.onchange = maxBox.onchange = rememberScan;
  const poll = async () => {
    const st = await fetch("/api/scan/status").then((x) => x.json()).catch(() => null);
    if (!st) return;
    if (st.other_active) { setBusy(false); start.disabled = true; say("Đang có một lượt AI khác chạy (tạo ảnh). Chờ xong rồi quét.", "var(--amber-700)"); return; }
    if (!st.scan_run) return;
    if (!startedAt) startedAt = Date.now() - (st.elapsed_s || 0) * 1000;
    scan = st.scan || scan;
    log.value = list(st.tail).join("\n"); log.scrollTop = log.scrollHeight;
    const rows = scan?.rows ?? 0;
    if (st.active) { setBusy(true); say(`Đang quét… ${since(startedAt)} · đã lưu ${rows} sản phẩm\n${st.last_text || ""}`.trim(), "var(--primary)"); return; }
    clearInterval(timer); timer = null; setBusy(false);
    const ok = st.status === "done";
    if (rows) { openDir.hidden = toImport.hidden = false; }
    const merge = scan && scan.added !== undefined ? ` (mới ${scan.added}, đã có ${scan.already_known})` : "";
    say(ok ? `Quét xong: ${rows} sản phẩm trong dự án${merge}.\n${scan?.csv || ""}` : `Lượt quét dừng${st.error ? ": " + st.error : ""}. Dự án có ${rows} sản phẩm${merge}.${scan?.csv ? "\n" + scan.csv : ""}`, ok ? "var(--emerald-700)" : "var(--destructive)");
  };
  const watch = () => { if (!timer) timer = setInterval(poll, 1500); poll(); };
  start.onclick = async () => {
    if (run.active) return say("Đang có một lượt chạy trong cửa sổ chính. Chờ xong rồi quét.", "var(--amber-700)");
    const site = siteBox.value.trim();
    if (!site) return say("Dán link trang chủ của web cần quét.", "var(--destructive)");
    openDir.hidden = toImport.hidden = true; log.value = ""; scan = null; startedAt = Date.now();
    const r = await fetch("/api/scan/run", { method: "POST", body: JSON.stringify({ site, max: Number(maxBox.value) || 20 }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) return say(body.error || "Chưa bắt đầu quét được.", "var(--destructive)");
    setBusy(true); say("Đang bắt đầu…", "var(--primary)"); watch();
  };
  // Quét web dialog: Dừng stops this scan (the Dự án card has its own Dừng buttons for the light and main runs)
  stop.onclick = async () => { stop.disabled = true; say("Đang dừng…", "var(--primary)"); await fetch("/api/scan/stop", { method: "POST" }).catch(() => {}); };
  openDir.onclick = () => scan?.dir && api("openPath", { path: scan.dir });
  toImport.onclick = () => { if (!scan?.csv) return; view.close(); showBulkDialog({ csv: scan.csv }); };
  // Closing the dialog leaves a running scan running; opening it again picks it up.
  view.onClose = () => { if (timer) { clearInterval(timer); timer = null; } };
  view.cancel = close.onclick = () => view.close();
  fetch("/api/scan/status").then((x) => x.json()).then((st) => { if (st?.scan_run && st.active) { siteBox.value = st.scan?.site || ""; maxBox.value = st.scan?.max || 20; watch(); } else if (st?.other_active) poll(); }).catch(() => {});
  siteBox.focus();
}

// ----- Dự án (a card of the session page): the project this session was opened for (menu "Mở dự án" opens it, nothing else switches it): its menu,
// product links, images, the used flag and the review number last
// seen on each product page. "Quét cập nhật" only adds new products (/api/scan/*); "Cập nhật số review" has Claude read the number every
// product page shows (READ ONLY, docs/reviews-count-prompt.md, /api/project/reviews/*); "Nhập vào danh sách" imports the used = F rows -----
function buildProjectCard() {
  const card = el("div", "card"), cardHead = el("header"), body = el("section", "pad"), foot = el("footer", "stack");
  const content = el("div", "stack"); // everything below the title: shown only when the session has a project
  const title = el("h2", "", { text: "Dự án" }), tools = el("div", "card-actions");
  const fmtStamp = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11, 16)}` : "chưa có");
  const projectLine = label("", "muted"); // only the hint "no project in this session"; the project itself is the card title
  // "Thêm web mới" (showScanDialog) is opened from the sidebar menu "Mở dự án" only
  const catLabel = label("Danh mục");
  const catBox = combo();
  const unusedOnly = checkbox("Chỉ chưa dùng");
  // Default ON (user 2026-11-21): the table, Thêm vào hàng chờ and Chuẩn bị trước start with only the unused products; untick to see all.
  unusedOnly.input.checked = true;
  const countLabel = label("", "muted push");
  const tbody = el("tbody"), tableBox = el("div", "tablewrap ptable");
  { const table = el("table", "table"), thead = el("thead"), tr = el("tr");
    tr.append(...["Sản phẩm", "Danh mục", "Dùng", "Review", "Kiểm tra"].map((t, i) => el("th", i === 3 ? "r" : "", { text: t })));
    thead.append(tr); table.append(thead, tbody); tableBox.append(table); }
  const status = label("", "pre"); status.hidden = true; // the card footer line (.status-text[data-state] through tone()); shown while it has a message
  const stats = {};
  const tiles = el("div", "cardgrid c4");
  for (const [key, text, icon] of [["products", "Sản phẩm", "package"], ["used", "Đã dùng", "circleCheck"], ["reviewed", "Đã kiểm tra review", "star"], ["queued", "Trong hàng chờ", "link"]]) { const t = statTile(text, icon); stats[key] = t.num; tiles.append(t.el); }
  const prepLine = label("", "muted small"); // "Chuẩn bị trước: X sẵn sàng · Y chưa chuẩn bị · Z đã ở hàng chờ"
  // Luồng for the next action of this card (Thêm vào hàng chờ, Chuẩn bị trước, Gắn nhãn kho ảnh: that many runs at once; Quét cập nhật, Cập nhật số review: that many tabs
  // at once). Remembered per window (projectThreads), first value = Luồng of Cấu hình.
  const runThreads = numeric(1, 4, cfg.threads || 1);
  runThreads.title = "Số lượt chạy cùng lúc cho Thêm vào hàng chờ, Chuẩn bị trước, Gắn nhãn kho ảnh (nhiều lượt một lúc) và số tab cho Quét cập nhật, Cập nhật số review, 1-4. Mặc định = Luồng của Cấu hình.";
  const thr = () => Math.min(4, Math.max(1, Math.round(Number(runThreads.value)) || 1));
  // Two SEPARATE groups, each with its own numbers (remembered per session) and its own button; labels above the boxes.
  const queueCount = numeric(1, 200, 10);
  queueCount.title = "Số sản phẩm đưa vào hàng chờ (theo danh mục và ô Chỉ chưa dùng đang chọn), 1-200";
  const sceneCount = numeric(1, 4, 2);
  sceneCount.title = "Số ảnh ngữ cảnh khác nhau cho mỗi sản phẩm khi thêm vào hàng chờ, 1-4. Lấy trước từ kho đã chuẩn bị (dòng có ít nhất số ảnh này), phần thiếu AI chọn.";
  const queueBtn = button("Thêm vào hàng chờ");
  queueBtn.title = "Ưu tiên sản phẩm ít review trước (chưa kiểm tra số review = 0).";
  const randomOnly = checkbox("Bốc ngẫu nhiên, không AI");
  randomOnly.title = "Bỏ AI: mỗi sản phẩm lấy ngẫu nhiên ảnh từ nhóm kho ảnh hợp với nó, không trùng ảnh đã dùng. Xong trong vài giây, không tốn hạn mức. Áp dụng cho Thêm vào hàng chờ và Chuẩn bị trước. Bỏ chọn để AI xem và chọn ảnh hợp nhất.";
  // retry the products skipped earlier because no scene fitted (their skipped row is replaced); off by default, remembered per session
  const retrySkipped = checkbox("Thử lại sản phẩm đã bỏ qua");
  retrySkipped.title = "Chuẩn bị lại cả các sản phẩm lần trước AI bỏ qua vì không có ảnh bối cảnh hợp (dòng bỏ qua được thay bằng dòng mới).";
  const prepCount = numeric(0, 500, 50);
  prepCount.title = "Số sản phẩm AI chuẩn bị trước lần này, 0 = tất cả sản phẩm còn lại (theo danh mục và ô Chỉ chưa dùng)";
  const prepScenes = numeric(1, 4, 4);
  prepScenes.title = "Số ảnh ngữ cảnh chuẩn bị cho mỗi sản phẩm, 1-4. Nên để 4: Thêm vào hàng chờ dùng được mọi số ảnh từ 1 đến 4 từ cùng một dòng.";
  const prepBtn = button("Chuẩn bị trước");
  prepBtn.title = "Chọn sẵn ảnh bối cảnh cho các sản phẩm chưa chuẩn bị của dự án (theo danh mục và ô Chỉ chưa dùng) và lưu vào kho đã chuẩn bị, sản phẩm ít review trước; không đụng hàng chờ. Lần sau Thêm vào hàng chờ lấy ngay từ kho này.";
  const scanBtn = button("Quét cập nhật");
  const reviewsBtn = button("Cập nhật số review");
  const openDir = button("Mở thư mục");
  const stop = button("Dừng");
  for (const b of [openDir, scanBtn, reviewsBtn, stop]) small(b);
  const stopMain = small(button("Dừng")); stopMain.hidden = true;
  const runBox = label("", "muted small pre");
  // the scene library tag index (shared by every project): state line + its own button on the last row
  const indexLine = label("", "muted small nowrap"); indexLine.hidden = true;
  const indexBtn = button("Gắn nhãn kho ảnh"); indexBtn.hidden = true; // dormant: no tagging step in the flow
  indexBtn.title = "AI xem mỗi ảnh trong kho MỘT lần (trên tấm ảnh ghép) và gắn nhãn: nơi chốn, có người, ánh sáng, chỗ tường trống, hợp loại sản phẩm nào. Chuẩn bị trước và Thêm vào hàng chờ dùng nhãn này để chỉ xem ít ảnh hợp nhất. Chỉ gắn ảnh chưa có nhãn; chạy được khi Bắt đầu đang chạy.";
  const toolbar = rowOf(catLabel, catBox, unusedOnly, countLabel);
  // two equal cards: fields in ONE row, the option switch, the action at the card footer
  const subCard = (name, fields, option, action) => { const c = el("div", "card"), h = el("header"), b = el("section", "pad"), ft = el("footer", "row"); h.append(el("h2", "", { text: name })); const fr = rowOf(...fields); fr.classList.add("fields"); b.append(fr, option); ft.append(action); c.append(h, b, ft); return c; };
  const queueCard = subCard("Thêm vào hàng chờ", [field("Số sản phẩm", queueCount), field("Ảnh ngữ cảnh / sản phẩm", sceneCount)], randomOnly, queueBtn);
  const prepCard = subCard("Chuẩn bị trước", [field("Số sản phẩm (0 = tất cả)", prepCount), field("Ảnh ngữ cảnh / sản phẩm", prepScenes)], retrySkipped, prepBtn);
  const toolbar2 = rowOf(field("Luồng", runThreads));
  tools.append(openDir, scanBtn, reviewsBtn, stop, stopMain);
  cardHead.append(title, tools);
  content.append(tiles, prepLine, toolbar, tableBox, toolbar2, gridOf("cardgrid c2", queueCard, prepCard));
  foot.append(status, runBox, rowOf(indexLine, indexBtn));
  body.append(projectLine, content); card.append(cardHead, body, foot);
  // each pair is remembered separately (this session's run-settings); the buttons read only their own boxes
  // the window's saved picks: project, its category, "Chỉ chưa dùng" (default on) come back when the card loads; choose waits for them
  let savedPick = { category: "" };
  const settingsReady = fetch("/api/run-settings").then((x) => x.json()).then((s) => {
    savedPick = { category: s.lastCategory || "" };
    unusedOnly.input.checked = s.unusedOnly !== false;
    runThreads.value = s.projectThreads || s.threads || 1;
    if (s.queueCount) queueCount.value = s.queueCount; if (s.queueScenes) sceneCount.value = s.queueScenes;
    if (s.prepCount !== undefined) prepCount.value = s.prepCount; if (s.prepScenes) prepScenes.value = s.prepScenes;
    retrySkipped.input.checked = s.prepRetrySkipped === true;
    refreshPrepared();
  }).catch(() => {});
  const remember = () => fetch("/api/run-settings", { method: "POST", body: JSON.stringify({ queueCount: queueCount.value, queueScenes: sceneCount.value, prepCount: prepCount.value, prepScenes: prepScenes.value, prepRetrySkipped: retrySkipped.input.checked, projectThreads: thr(), unusedOnly: unusedOnly.input.checked, lastProject: current, lastCategory: catBox.value }) }).catch(() => {});
  runThreads.onchange = remember;
  queueCount.onchange = remember; prepCount.onchange = remember; prepScenes.onchange = remember; retrySkipped.input.onchange = remember;
  sceneCount.onchange = () => { remember(); refreshPrepared(); }; // the footer counts the prepared rows the queue can use with THIS number of scenes

  // Two kinds of run can go at once: the main runner (scan / review count / the Flow run of Bắt đầu) and the LIGHT runner (queue, prep: no browser).
  let current = "", data = null, timer = null, runningMain = "", runningLight = "", startedAt = 0, lightStarted = 0, ticks = 0, otherActive = false, otherLight = false, prepText = "", fastNote = "", orderActive = false, orderWasActive = false;
  const say = (text, color = "") => { tone(status, color); status.textContent = text; status.hidden = !text; };
  const KIND = { scan: "Đang quét cập nhật", reviews: "Đang đọc số review trên các trang sản phẩm", queue: "Đang thêm sản phẩm vào hàng chờ (chọn ảnh bối cảnh cho từng sản phẩm)", prep: "Đang chuẩn bị trước ảnh bối cảnh cho các sản phẩm", index: "Đang gắn nhãn kho ảnh (AI xem ảnh ghép, mỗi ảnh một lần)" };
  const refreshButtons = () => {
    const has = !!data, mainBusy = !!runningMain, lightBusy = !!runningLight;
    const WHY_MAIN = "Đang có lượt chạy khác trên bộ chạy chính (một lượt một lần, cùng trình duyệt): chờ xong hoặc bấm Dừng.", WHY_LIGHT = "Đang có lượt chạy nhẹ khác (hàng chờ / chuẩn bị / gắn nhãn / worker của lượt tạo ảnh): chờ xong hoặc bấm Dừng.";
    const tip = (b, why, extra = "") => { if (b._t0 === undefined) b._t0 = b.title || ""; b.title = b.disabled ? why : b._t0 + extra; };
    const sharing = " (đang chạy cùng một lượt khác: dùng chung hạn mức AI)";
    // run.active: the main window's Bắt đầu (Codex too) holds the main runner; the server refuses scan / review count meanwhile
    scanBtn.disabled = mainBusy || otherActive || run.active || !has;
    reviewsBtn.disabled = mainBusy || otherActive || run.active || !has || !data.rows.length;
    tip(scanBtn, WHY_MAIN); tip(reviewsBtn, WHY_MAIN);
    // queue / prep need no browser: only another LIGHT run blocks them, never the main Bắt đầu run
    queueBtn.disabled = orderActive || (lightBusy && runningLight === "queue") || !has || !data.rows.length;
    prepBtn.disabled = lightBusy || otherLight || !has || !data.rows.length;
    indexBtn.disabled = lightBusy || otherLight || orderActive;
    tip(queueBtn, "Đang có lệnh thêm vào hàng chờ khác.");
    tip(prepBtn, WHY_LIGHT, run.active || otherActive ? sharing : ""); tip(indexBtn, WHY_LIGHT, run.active || otherActive ? sharing : "");
    runThreads.enabled = !lightBusy; queueCount.enabled = !lightBusy; sceneCount.enabled = !lightBusy; prepCount.enabled = !lightBusy; prepScenes.enabled = !lightBusy;
    openDir.disabled = !has;
    stop.disabled = !(mainBusy || lightBusy || orderActive);
    // each Dừng says what it stops; with two runs at once (main + light) there are two buttons
    const FEAT = { scan: "Quét web", reviews: "Cập nhật số review", queue: "Thêm vào hàng chờ", prep: "Chuẩn bị trước", index: "Gắn nhãn kho ảnh" };
    stop.textContent = "Dừng" + (runningLight ? " " + FEAT[runningLight] : orderActive ? " Thêm vào hàng chờ" : mainBusy ? " " + FEAT[runningMain] : "");
    stopMain.hidden = !(mainBusy && (lightBusy || orderActive));
    stopMain.textContent = mainBusy ? "Dừng " + FEAT[runningMain] : "Dừng";
  };
  const idleText = () => "";
  let inQueue = 0;
  const paintStats = () => {
    stats.products.textContent = data ? data.project.products : 0; stats.used.textContent = data ? data.project.used : 0;
    stats.reviewed.textContent = data ? data.project.with_reviews : 0; stats.queued.textContent = inQueue;
    prepLine.textContent = prepText; prepLine.hidden = !prepText;
  };
  // "Đã chuẩn bị: X sẵn sàng / Y sản phẩm" for the selected project and the category / only-unused filter.
  const refreshPrepared = async () => {
    if (!current) { prepText = ""; return; }
    const q = new URLSearchParams({ project: current, category: catBox.value, unused_only: unusedOnly.input.checked ? "1" : "0", scenes: String(sceneCount.value) });
    const r = await fetch("/api/project/prepared?" + q).then((x) => x.json()).catch(() => null);
    prepText = r && !r.error ? `Chuẩn bị trước: ${r.ready_usable} sẵn sàng (≥ ${sceneCount.value} ảnh)${r.ready > r.ready_usable ? ` + ${r.ready - r.ready_usable} ít ảnh hơn` : ""} · ${r.to_prepare} chưa chuẩn bị${r.skipped ? ` · ${r.skipped} đã bỏ qua` : ""} · ${r.in_queue} đã ở hàng chờ (${r.in_filter} sản phẩm${unusedOnly.input.checked ? " chưa dùng" : ""}${catBox.value ? " của danh mục" : ""})` : "";
    inQueue = r && !r.error ? r.in_queue : 0; paintStats();
    if (!runningMain && !runningLight && !otherActive && !otherLight && data) say(idleText(), "");
  };
  // "Kho ảnh: N ảnh · M đã gắn nhãn" (src/scan.ps1 scene-index-status through /api/library/index)
  const refreshIndex = async () => {
    const r = await fetch("/api/library/index").then((x) => x.json()).catch(() => null);
    if (!r || r.error) { indexLine.textContent = "Kho ảnh: chưa đọc được số ảnh" + (r && r.error ? " (" + r.error + ")" : ""); return; }
    const left = Math.max(0, (r.photos || 0) - (r.indexed || 0));
    indexLine.textContent = r.offline ? `Kho ảnh: ${r.indexed} ảnh đã gắn nhãn (không kết nối được kho để đếm tổng)` : `Kho ảnh: ${r.photos} ảnh · ${r.indexed} đã gắn nhãn` + (left ? ` · ${left} chưa gắn nhãn` : " · đã gắn nhãn hết");
  };



  const renderTable = () => {
    if (!data) { tbody.replaceChildren(); countLabel.textContent = ""; return; }
    const cat = catBox.value, only = unusedOnly.input.checked;
    const rows = data.rows.filter((r) => (!cat || r.collection === cat) && (!only || !r.used));
    countLabel.textContent = `${rows.length}/${data.rows.length} sản phẩm`;
    tbody.replaceChildren(...rows.map((r) => {
      const line = el("tr");
      const name = el("td", "", { text: r.title || r.url, title: r.url });
      const group = el("td", "dim", { text: r.collection, title: r.collection });
      const used = el("button", "tf" + (r.used ? " on" : ""), { type: "button", text: r.used ? "T" : "F", title: r.used ? "Đã dùng: bấm để đổi về F" : "Chưa dùng: bấm để đổi thành T" });
      used.onclick = async () => {
        // T/F works during a run too: the run marks its products under the same project lock (Set-ProjectUsed), so a change here is never lost or torn.
        try { await api("projectSetUsed", { id: current, url: r.url, used: !r.used }); r.used = !r.used; renderTable(); refreshButtons(); choose(current, true); }
        catch (e) { say(e.message, "var(--destructive)"); }
      };
      const count = el("td", "r", { text: r.reviews_checked_at ? r.reviews_count : "—", title: r.reviews_checked_at ? "" : "Chưa kiểm tra" });
      const when = el("td", "dim", { text: r.reviews_checked_at ? fmtStamp(r.reviews_checked_at) : "" });
      const usedCell = el("td"); usedCell.append(used);
      line.append(name, group, usedCell, count, when);
      return line;
    }));
  };

  // The category list: every category of the menu, then any that only appear in the table.
  const fillCategories = () => {
    const keep = catBox.value || savedPick.category; // the saved category, only if it still exists (below)
    const names = [], seen = new Set();
    for (const m of list(data?.menu)) { if (m.name && !seen.has(m.name)) { seen.add(m.name); names.push(m.name); } }
    for (const r of data?.rows || []) { if (r.collection && !seen.has(r.collection)) { seen.add(r.collection); names.push(r.collection); } }
    const count = (n) => (data?.rows || []).filter((r) => r.collection === n).length;
    catBox.setItems(["", ...names], ["Tất cả danh mục", ...names.map((n) => `${n} (${count(n)})`)]);
    catBox.value = names.includes(keep) ? keep : "";
  };

  const choose = async (id, quiet = false) => {
    current = id;
    try {
      data = id ? await api("projectRows", { id }) : null;
      if (data) { data.rows = list(data.rows); data.menu = list(data.menu); try { const c = await fetch("/api/project/counts?project=" + encodeURIComponent(id)).then((x) => x.json()); if (!c.error) { data.project.products = c.products; data.project.used = c.used; } } catch {} }
    } catch (e) { data = null; say(e.message, "var(--destructive)"); }
    title.textContent = data ? `${data.project.name} · ${data.project.site}` : "Dự án";
    projectLine.textContent = data ? "" : id ? "Chưa đọc được dự án." : "Phiên này chưa có dự án: mở dự án từ menu Mở dự án.";
    projectLine.hidden = !!data; content.hidden = !data; tools.hidden = !data; foot.hidden = !data; paintStats();
    fillCategories(); renderTable(); refreshButtons();
    if (data) { if (!quiet && !runningMain && !runningLight) say(idleText(), ""); refreshPrepared(); }
  };

  // One poll for the two runners: /api/agent/status (scan, review count, the Flow run) and /api/light/status (queue, prep).
  const poll = async () => {
    const [st, lt, od] = await Promise.all([fetch("/api/agent/status").then((x) => x.json()).catch(() => null), fetch("/api/light/status").then((x) => x.json()).catch(() => null), fetch("/api/project/queue/order").then((x) => x.json()).catch(() => null)]);
    if (!st || !lt) return;
    orderActive = !!(od && od.active);
    { const rs = await refreshRunLine(); runBox.textContent = runLines(rs).join("\n"); }
    const lightNow = lt.active && (lt.mode === "queue" || lt.mode === "prep" || lt.mode === "index");
    const mainNow = st.active && (st.mode === "scan" || st.mode === "reviews");
    const jobWorkers = !!lt.active && (lt.mode === "ctx" || lt.mode === "rev"); // the workers of the image run use the light slots too
    otherLight = (!!lightNow && !runningLight) || jobWorkers; otherActive = !!st.active && !mainNow && !runningMain;
    // --- the light runner started here (or still running from an earlier page load)
    if (lightNow) {
      if (!runningLight) { runningLight = lt.mode; otherLight = false; lightStarted = Date.now() - (lt.elapsed_s || 0) * 1000; }
    } else if (runningLight) {
      const kind = runningLight; runningLight = "";
      let ok = lt.status === "done";
      let text = ok ? "Xong." : `Lượt chạy dừng${lt.error ? ": " + lt.error : ""}.`;
      const tag = "[" + (kind === "queue" ? "Thêm vào hàng chờ" : kind === "index" ? "Gắn nhãn kho ảnh" : "Chuẩn bị trước") + (data && kind !== "index" ? " · " + data.project.name : "") + "] ";
      if (kind === "queue") {
        // the session's own numbers: the order (links of this project in THIS window's urls.txt) and the run's own last text
        await reloadQueueRows().catch(() => {});
        const od2 = await fetch("/api/project/queue/order").then((x) => x.json()).catch(() => null);
        if (od2 && od2.line) { text = od2.line + (od2.message ? "\n" + od2.message : ""); ok = od2.state === "done" || (!od2.active && lt.status === "done" && od2.added >= od2.total); }
        else text = (lt.status === "done" ? "Lượt thêm vào hàng chờ đã xong." : "Lượt thêm vào hàng chờ dừng" + (lt.error ? ": " + lt.error : ".")) + (lt.last_text ? "\n" + lt.last_text : "");
      } else if (kind === "index") { await refreshIndex(); text = (ok ? "Gắn nhãn xong. " : `Gắn nhãn dừng${lt.error ? ": " + lt.error : ""}. Ảnh đã gắn vẫn được giữ. `) + indexLine.textContent;
      } else { text = (ok ? "Chuẩn bị xong." : `Chuẩn bị dừng${lt.error ? ": " + lt.error : ""}. Phần đã chuẩn bị vẫn nằm trong kho.`); }
      text = tag + text;
      fastNote = "";
      await refreshPrepared();
      say((kind === "prep" ? text + (prepText ? "\n" + prepText : "") : text), ok ? "var(--emerald-700)" : "var(--destructive)");
      refreshButtons();
    }
    // --- the main runner (scan / review count); a Flow run only blocks scan and review count
    if (mainNow) {
      if (!runningMain) { runningMain = st.mode; startedAt = Date.now() - (st.elapsed_s || 0) * 1000; otherActive = false; }
    } else if (runningMain) {
      const kind = runningMain; runningMain = "";
      const ok = st.status === "done";
      let text = ok ? "Xong." : `Lượt chạy dừng${st.error ? ": " + st.error : ""}.`;
      if (kind === "scan") {
        const ss = await fetch("/api/scan/status").then((x) => x.json()).catch(() => null);
        const sc = ss?.scan;
        if (sc) text = `${ok ? "Quét xong" : "Quét dừng"}: ${sc.rows} sản phẩm trong dự án (mới ${sc.added ?? 0}, đã có ${sc.already_known ?? 0}).${ok ? "" : st.error ? " " + st.error : ""}`;
      } else if (ok) text = "Đã cập nhật số review.";
      await choose(current, true);
      if (!runningLight) say(text, ok ? "var(--emerald-700)" : "var(--destructive)");
    }
    // --- what the status area shows while something runs
    if (runningLight) {
      say(`${KIND[runningLight]}… ${since(lightStarted)}\n${(runningLight === "prep" ? prepText : lt.last_text) || ""}`.trim(), "var(--primary)");
      if (++ticks % 3 === 0) { if (runningLight === "prep") refreshPrepared(); else if (runningLight === "index") refreshIndex(); else choose(current, true); }
    } else if (runningMain) {
      say(`${KIND[runningMain]}… ${since(startedAt)}\n${st.last_text || ""}`.trim(), "var(--primary)");
      if (++ticks % 4 === 0) choose(current, true);
    } else if (st.active && !mainNow) say("Đang có một lượt AI khác chạy (tạo ảnh). Quét và cập nhật review chờ xong; Chuẩn bị trước và Thêm vào hàng chờ vẫn dùng được.", "var(--amber-700)");
    // Thêm vào hàng chờ order: its live line wins over the run text; when it ends, the main list is reloaded and the result shown once
    if (od && od.active) { say(od.line + (runningLight ? "\n" + (lt.last_text || "") : ""), "var(--primary)"); orderWasActive = true; }
    else if (orderWasActive && od) { orderWasActive = false; await reloadQueueRows().catch(() => {}); refreshPrepared(); say((od.line || "") + (od.message ? "\n" + od.message : ""), od.state === "done" ? "var(--emerald-700)" : "var(--amber-700)"); }
    refreshButtons();
    if (!st.active && !lt.active && !runningMain && !runningLight && !orderActive && timer) { clearInterval(timer); timer = null; }
  };
  const watch = () => { if (!timer) timer = setInterval(poll, 2000); poll(); };
  const begin = async (url, body, kind, failText) => {
    const isLight = kind === "queue" || kind === "prep" || kind === "index";
    if (!isLight && run.active) return say("Đang có một lượt chạy trong cửa sổ chính. Chờ xong rồi chạy.", "var(--amber-700)");
    const r = await fetch(url, { method: "POST", body: JSON.stringify({ ...body, random: randomOnly.input.checked, threads: thr() }) });
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) return say(answer.error || failText, "var(--destructive)");
    if (answer.finished) { await reloadQueueRows().catch(() => {}); refreshPrepared(); refreshButtons(); return say(answer.message || "Xong.", "var(--emerald-700)"); }
    ticks = 0;
    if (isLight) { runningLight = kind; lightStarted = Date.now(); } else { runningMain = kind; startedAt = Date.now(); }
    refreshButtons(); say("Đang bắt đầu…", "var(--primary)"); watch();
  };

  scanBtn.onclick = () => { if (data) begin("/api/scan/run", { site: data.project.site, max: data.project.max_per_collection || 20 }, "scan", "Chưa bắt đầu quét được."); };
  reviewsBtn.onclick = () => { if (data) begin("/api/project/reviews/run", { project: current }, "reviews", "Chưa bắt đầu cập nhật số review được."); };
  // Thêm vào hàng chờ: first the READY products of the prepared store go into the queue instantly (no agent); Claude only picks scenes for the shortfall.
  // It never starts image creation and writes no review text.
  queueBtn.onclick = async () => {
    if (!data) return;
    if (sceneCount.value === 0) {
      // No scenes wanted: add the first N products of the table (same filters) straight into the queue, no Claude run. The queue writes are mutex-guarded,
      // so this is safe while Bắt đầu runs.
      queueBtn.disabled = true; say("Đang thêm vào hàng chờ…", "var(--primary)");
      const r = await fetch("/api/project/queue/direct", { method: "POST", body: JSON.stringify({ project: current, category: catBox.value, unused_only: unusedOnly.input.checked, count: queueCount.value }) });
      const answer = await r.json().catch(() => ({}));
      refreshButtons();
      if (!r.ok) return say(answer.error || "Chưa thêm vào hàng chờ được.", "var(--destructive)");
      await reloadQueueRows().catch(() => {});
      return say(`Đã thêm ${answer.added} sản phẩm (không ảnh bối cảnh). Xem danh sách ở cửa sổ chính.`, "var(--emerald-700)");
    }
    queueBtn.disabled = prepBtn.disabled = true; say("Đang lấy từ kho đã chuẩn bị…", "var(--primary)");
    const r = await fetch("/api/project/queue/run", { method: "POST", body: JSON.stringify({ project: current, category: catBox.value, unused_only: unusedOnly.input.checked, count: queueCount.value, scenes: sceneCount.value, random: randomOnly.input.checked, threads: thr() }) });
    const a = await r.json().catch(() => ({}));
    if (!r.ok) { refreshButtons(); say(a.error || "Chưa thêm vào hàng chờ được.", "var(--destructive)"); return; }
    await reloadQueueRows().catch(() => {});
    const got = a.from_prepared || 0, need = a.needs_claude || 0, dropNote = (a.dropped || []).length ? ` (${a.dropped.length} dòng đã chuẩn bị không còn hợp lệ, đã trả về "chưa chuẩn bị")` : "";
    fastNote = `Đã lấy ${got} từ kho đã chuẩn bị, ${need} cần ${taskAi("queueAgent")} chọn thêm${dropNote}.`;
    refreshPrepared();
    if (need <= 0 || a.finished) { refreshButtons(); say(a.message ? (got ? `Đã lấy ${got} sản phẩm từ kho đã chuẩn bị${dropNote}. ` : "") + a.message : `Đã lấy ${got} sản phẩm từ kho đã chuẩn bị, không cần ${taskAi("queueAgent")}${dropNote}. Xem danh sách ở cửa sổ chính.`, got ? "var(--emerald-700)" : "var(--amber-700)"); return; }
    // the rest is an order of this window: it fills from the stock while Chuẩn bị trước runs, then Claude picks the remainder by itself
    orderActive = true; orderWasActive = true; ticks = 0; refreshButtons(); say((a.order && a.order.line) || fastNote, "var(--primary)"); watch();
  };
  // Chuẩn bị trước: Claude picks the scenes of the not-yet-prepared products and stores them (prepared.csv); the queue is not touched.
  prepBtn.onclick = () => { if (data) begin("/api/project/prep/run", { project: current, category: catBox.value, unused_only: unusedOnly.input.checked, limit: prepCount.value, scenes: prepScenes.value, retry_skipped: retrySkipped.input.checked }, "prep", "Chưa bắt đầu chuẩn bị được."); };
  const stopMainRun = () => fetch(runningMain === "reviews" ? "/api/project/reviews/stop" : "/api/scan/stop", { method: "POST" }).catch(() => {});
  // Dừng stops the light run (index / prep / queue) or the queue order when there is one, else the main run; the second button stops the main run when both run
  stop.onclick = async () => {
    stop.disabled = true; say("Đang dừng " + stop.textContent.replace(/^Dừng ?/, "") + "…", "var(--primary)");
    if (runningLight === "index") await fetch("/api/library/index/stop", { method: "POST" }).catch(() => {});
    else if (runningLight || orderActive) await fetch("/api/project/queue/stop", { method: "POST" }).catch(() => {});
    else if (runningMain) await stopMainRun();
  };
  stopMain.onclick = async () => { stopMain.disabled = true; say("Đang dừng " + stopMain.textContent.replace(/^Dừng ?/, "") + "…", "var(--primary)"); await stopMainRun(); stopMain.disabled = false; };
  // Gắn nhãn kho ảnh: Claude tags the untagged library photos once (light runner, no browser; Bắt đầu keeps running). The index is shared by every project.
  indexBtn.onclick = () => begin("/api/library/index/run", {}, "index", "Chưa bắt đầu gắn nhãn kho ảnh được.");
  openDir.onclick = () => data && api("openPath", { path: data.project.dir });
  catBox.onchange = () => { savedPick.category = catBox.value; remember(); renderTable(); refreshPrepared(); };
  unusedOnly.input.onchange = () => { remember(); renderTable(); refreshPrepared(); };
  refreshButtons();
  ui.refreshProjectButtons = refreshButtons; // a run that starts or ends elsewhere in the page changes what these buttons may do
  // read once the session is known (loadState); a scan or review update already running is picked up by watch()
  const load = () => settingsReady.then(() => choose(sessionState.project || "")).then(() => watch());
  return { card, load };
}

async function showProductDialog(target = null) {
  let root;
  try { root = await api("draftOpen"); } catch (e) { return appendLog(e.message); }
  const view = openWindow("Ảnh sản phẩm gốc & ảnh review", 760, 430, { white: true });
  const b = view.body;
  let saved = false;
  view.onClose = () => { document.removeEventListener("paste", onPaste); if (!saved) api("draftDiscard", { root }).catch(() => {}); };
  const urlBox = el("input", "text", { value: target ? target.url : "" });
  const rowsBox = el("div", "box");
  Object.assign(rowsBox.style, { border: "1px solid var(--border)" });
  const status = label("");
  status.style.lineHeight = "26px";
  const save = button("Lưu sản phẩm");
  const cancel = button("Hủy");
  const headRow = rowOf(label("Ảnh gốc", "muted"), label("Ảnh review của ảnh gốc đó", "muted")); headRow.style.gap = "1.5rem";
  rowsBox.style.height = "min(40vh, 22rem)";
  status.style.flex = "1 1 12rem";
  const foot = el("footer", "dlg-foot"); foot.append(status, save, cancel);
  b.append(field("Link sản phẩm", urlBox), headRow, rowsBox); view.setFoot(foot);
  view.cancel = view.close;
  cancel.onclick = view.close;
  const fail = (e) => { status.textContent = e.message; tone(status, "var(--destructive)"); };


  // Paste and drop go to the row last used; -1 means "a new product image".
  let products = [], active = -1;
  const attach = async (files, productIndex, asProduct = false) => {
    files = imageFiles(files);
    if (!files.length) return;
    try { await attachPaths(await Promise.all(files.map(upload)), productIndex, asProduct); } catch (e) { fail(e); }
  };
  // asProduct: the picture becomes the product image of row productIndex (replacing it; the row's review images stay).
  const attachPaths = async (paths, productIndex, asProduct = false) => {
    try {
      if (!paths.length) return;
      const role = productIndex < 0 || asProduct ? "Product" : "Scene";
      const url = await api("draftAttach", { root, url: urlBox.value.trim(), paths, role, productIndex });
      if (url !== urlBox.value.trim()) urlBox.value = url;
      if (role === "Product" && !asProduct) active = Number.MAX_SAFE_INTEGER;
      await refresh();
    } catch (e) { fail(e); }
  };
  const thumb = (path, ok, onRemove, title) => {
    const t = picture();
    Object.assign(t.style, { position: "relative", width: "56px", height: "56px", flex: "none", border: "1px solid var(--border)", background: "var(--muted)", cursor: "pointer" });
    t.set(ok ? path : "");
    t.title = title;
    t.onclick = () => ok && showImagePreview(path, title);
    t.onRemove(onRemove);
    return t;
  };
  const addTile = (text, onPick) => {
    const tile = el("button", "btn", { type: "button" });
    const word = text.replace(/^[+] */, "");
    if (text.startsWith("+")) tile.insertAdjacentHTML("afterbegin", ico("plus"));
    if (word) tile.append(word); else tile.setAttribute("aria-label", "Thêm ảnh");
    Object.assign(tile.style, { position: "static", width: "56px", height: "56px", flex: "none", flexDirection: "column", gap: "0.25rem", fontSize: "var(--fs-s)", color: "var(--muted-foreground)", borderStyle: "dashed", padding: "0", whiteSpace: "normal" });
    tile.onclick = onPick;
    return tile;
  };
  const refresh = async () => {
    const url = urlBox.value.trim();
    try {
      const info = await api("draftInfo", { root, url });
      products = list(info.products).map((p) => ({ ...p, scenes: list(p.scenes) }));
    } catch { products = []; }
    if (active >= products.length) active = products.length - 1;
    const rows = products.map((p, i) => {
      // Product image, arrow, then its reviews; many reviews wrap onto more lines so the add tiles stay visible.
      const row = el("div", "", { style: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: "6px", padding: "6px", borderBottom: "1px solid var(--border)" } });
      if (i === active) row.style.background = "var(--accent)";
      // X on the product image clears ONLY that image (its review images stay); the empty slot then offers + / Dán to put a new one in.
      const product = p.file
        ? thumb(p.file, p.ok, async () => { await api("draftClearProduct", { root, url, productIndex: i }).catch(fail); refresh(); }, `Ảnh gốc #${i + 1}`)
        : el("div", "", { style: { position: "static", display: "flex", gap: "6px", flex: "none" } });
      if (!p.file) {
        product.title = "Thêm ảnh gốc cho dòng này (ảnh review giữ nguyên)";
        product.append(addTile("+", async () => { active = i; attachPaths(await chooseImages(""), i, true); }), addTile("Dán", () => { active = i; pasteButton(i, true); }));
      }
      const arrow = el("div", "label muted", { style: { position: "static", width: "16px", height: "56px", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" } }); arrow.innerHTML = ico("arrowRight", "ic");
      product.style.flex = "none";
      const reviews = el("div", "", { style: { display: "flex", flexWrap: "wrap", gap: "6px", flex: "1", minWidth: "0" } });
      row.append(product, arrow, reviews);
      reviews.append(...p.scenes.map((s, k) => thumb(s.file, s.ok, async () => {
        await api("draftRemoveScene", { root, url, productIndex: i, index: k }).catch(fail); refresh();
      }, `Ảnh review ${k + 1} · ảnh gốc #${i + 1}`)), addTile("+ Máy", async () => { active = i; attachPaths(await chooseImages(await api("reviewFolder", { group: state.group }).catch(() => "")), i); }),
        addTile("+ Kho ảnh", async () => { active = i; attachPaths(await showLibraryPicker(), i); }),
        addTile("Dán", () => { active = i; pasteButton(i); }));
      // The row under the pointer receives pasted images.
      const select = () => { if (active !== i) { active = i; for (const [n, r] of [...rowsBox.children].entries()) r.style.background = n === i ? "var(--accent)" : ""; } };
      row.addEventListener("click", select);
      row.addEventListener("mouseenter", select);
      row.addEventListener("dragover", (e) => e.preventDefault());
      row.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); active = i; attach(e.dataTransfer.files, i); });
      return row;
    });
    const addRow = el("div", "", { style: { display: "flex", alignItems: "center", gap: "8px", padding: "6px" } });
    addRow.append(addTile("+", async () => attachPaths(await chooseImages(""), -1)), addTile("Dán", () => pasteButton(-1)), el("div", "label muted", { text: "Thêm ảnh gốc", style: { position: "static" } }));
    addRow.addEventListener("mouseenter", () => { active = -1; for (const r of rowsBox.children) r.style.background = ""; });
    addRow.addEventListener("dragover", (e) => e.preventDefault());
    addRow.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); attach(e.dataTransfer.files, -1); });
    rowsBox.replaceChildren(...rows, addRow);
    const reviews = products.reduce((n, p) => n + p.scenes.length, 0);
    const missing = products.filter((p) => !p.scenes.length).length;
    if (!url) { status.textContent = "Chưa có link"; tone(status, "var(--muted-foreground)"); }
    else if (!products.length) { status.textContent = "● Chưa có ảnh"; tone(status, "var(--amber-700)"); }
    else if (missing) { status.textContent = `● ${missing} ảnh gốc chưa có ảnh review`; tone(status, "var(--amber-700)"); }
    else { status.textContent = `● ${products.length} ảnh gốc · ${reviews} ảnh review → ${reviews} ảnh kết quả`; tone(status, "var(--emerald-700)"); }
  };
  // Clipboard: an image goes to the active row (or becomes a product image when none); text in the link box stays text.
  // Nút Dán: images from the clipboard (the browser asks once for clipboard access).
  const pasteButton = async (productIndex, asProduct = false) => {
    const files = [];
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => /^image\/(png|jpeg)$/.test(t));
        if (type) files.push(new File([await item.getType(type)], type === "image/png" ? "clipboard.png" : "clipboard.jpg", { type }));
      }
    } catch {}
    if (files.length) return attach(files, productIndex, asProduct);
    // WebView2 often sees no image: let Windows read the clipboard (picture or copied image files).
    const paths = list(await api("clipboardImages").catch(() => []));
    if (!paths.length) return fail(new Error("Clipboard chưa có ảnh (copy ảnh hoặc file ảnh rồi bấm Dán lại)."));
    attachPaths(paths, productIndex, asProduct);
  };
  // Cmd/Ctrl+V anywhere while this popup is on top, even before anything in it has focus.
  const onPaste = (e) => {
    if (stack.at(-1) !== view) return;
    const files = imageFiles(e.clipboardData?.files || []);
    if (!files.length) return;
    e.preventDefault();
    attach(files, products.length && active >= 0 ? Math.min(active, products.length - 1) : -1);
  };
  document.addEventListener("paste", onPaste);
  rowsBox.addEventListener("dragover", (e) => e.preventDefault());
  rowsBox.addEventListener("drop", (e) => { e.preventDefault(); attach(e.dataTransfer.files, -1); });
  urlBox.oninput = () => { active = -1; refresh(); };
  save.onclick = async () => {
    try {
      const url = urlBox.value.trim();
      const others = state.rows.filter((r) => r !== target).map((r) => r.url.trim());
      const entry = normInfo(await api("draftSave", { root, url, others, group: state.group }));
      saved = true;
      if (target) Object.assign(target, { url, info: entry });
      else state.rows.push({ url, info: entry });
      view.close();
      renderRows();
      updateStatus();
      persist();
      if (!target) ui.flow.scrollTop = ui.flow.scrollHeight;
    } catch (e) { fail(e); }
  };
  await refresh();
  urlBox.focus();
}

// ----- Nhập hàng loạt (Show-ProductQueueBulkDialog): plain links join the list at once; a table (products.csv with images/)
// runs src/import-batch.ps1 in the background, which downloads and attaches the images -----
async function addLinks(urls) {
  const added = [];
  for (const url of urls) {
    const known = state.rows.find((r) => r.url.trim() === url);
    if (known) { added.push(known); continue; }
    const empty = state.rows.find((r) => !r.url.trim());
    if (empty) { empty.url = url; added.push(empty); } else { const row = { url, info: null }; state.rows.push(row); added.push(row); }
  }
  const infos = list(await api("rows", { urls: added.map((r) => r.url) }));
  added.forEach((r, i) => { r.info = normInfo(infos[i]); });
  renderRows();
  persist();
  updateStatus();
}
function showBulkDialog(preset = null) {
  const view = openWindow("Nhập hàng loạt", 760, 480);
  const hint = label("Dán link (mỗi dòng một link), hoặc kéo thả thư mục product-import hay file nén của nó (hoặc bấm Chọn file… và chọn products.csv) để app gắn ảnh.");
  hint.style.whiteSpace = "normal";
  const pick = button("Chọn file…");
  const text = el("textarea", "text mono");
  text.wrap = "off";
  const bar = el("div", "progress marquee");
  bar.append(el("span"));
  bar.hidden = true;
  const status = label("");
  status.style.whiteSpace = "pre-line";
  const save = button("Nhập", true);
  const cancel = button("Hủy");
  text.rows = 14;
  const foot = el("footer", "dlg-foot"); foot.append(save, cancel);
  view.body.append(hint, rowOf(pick), text, bar, status); view.setFoot(foot);
  let timer = null, folder = "";
  const fail = (message) => { tone(status, "var(--destructive)"); status.textContent = message; };
  const busy = (on) => { text.readOnly = on; save.disabled = on; pick.disabled = on; bar.hidden = !on; };
  pick.onclick = async () => {
    try {
      const [path] = await chooseImages("", true);
      if (!path) return;
      if (/\.(zip|rar|7z)$/i.test(path)) {
        const r = await api("importArchive", { path });
        text.value = r.text; folder = r.folder;
      } else {
        text.value = await api("importFile", { path });
        folder = path.slice(0, path.lastIndexOf("/"));
      }
      tone(status, ""); status.textContent = "";
    } catch (err) { fail(err.message); }
  };
  // Kéo thả the product-import folder: products.csv is read here, the images/ files are copied for the import.
  const entries = (dir) => new Promise((done) => { const all = [], r = dir.createReader(); const next = () => r.readEntries((b) => b.length ? (all.push(...b), next()) : done(all)); next(); });
  const fileOf = (entry) => new Promise((done, failed) => entry.file(done, failed));
  view.body.addEventListener("dragover", (e) => { e.preventDefault(); view.body.classList.add("dropping"); });
  view.body.addEventListener("dragleave", (e) => { if (!view.body.contains(e.relatedTarget)) view.body.classList.remove("dropping"); });
  view.body.addEventListener("drop", async (e) => {
    e.preventDefault(); view.body.classList.remove("dropping");
    if (save.disabled) return;
    const dropped = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.());
    const zip = dropped.find((x) => x?.isFile && /\.(zip|rar|7z)$/i.test(x.name));
    if (zip) {
      // A packed product-import folder (.zip like the sample, .rar, .7z): unpacked by the app, then read like the folder.
      try {
        tone(status, ""); status.textContent = "Đang giải nén…";
        const up = await fetch(`/api/upload?import=${Date.now().toString(36)}&name=${encodeURIComponent(zip.name)}`, { method: "POST", body: await fileOf(zip) }).then((x) => x.json());
        if (!up.path) throw new Error(up.error || "Chưa nhận được file nén.");
        const r = await api("importArchive", { path: up.path });
        text.value = r.text; folder = r.folder;
        status.textContent = `Đã nhận ${zip.name}. Bấm Nhập.`;
      } catch (err) { fail(err.message); }
      return;
    }
    const root = dropped.find((x) => x?.isDirectory);
    if (!root) return fail("Kéo thư mục (có products.csv và images/) hoặc file nén (.zip, .rar, .7z) của nó vào đây.");
    try {
      const top = await entries(root);
      const csv = top.find((x) => x.isFile && /\.csv$/i.test(x.name));
      if (!csv) throw new Error("Thư mục chưa có products.csv.");
      const images = top.find((x) => x.isDirectory && x.name === "images");
      const files = images ? (await entries(images)).filter((x) => x.isFile && /\.(jpe?g|png)$/i.test(x.name)) : [];
      if (!files.length) throw new Error("Thư mục images/ chưa có ảnh JPG/PNG.");
      const id = Date.now().toString(36);
      tone(status, ""); folder = "";
      for (let i = 0; i < files.length; i++) {
        status.textContent = `Đang chép ảnh ${i + 1}/${files.length}…`;
        const r = await fetch(`/api/upload?import=${id}&name=${encodeURIComponent(files[i].name)}`, { method: "POST", body: await fileOf(files[i]) }).then((x) => x.json());
        folder = r.folder;
      }
      text.value = await (await fileOf(csv)).text();
      status.textContent = `Đã nhận ${root.name}: ${files.length} ảnh. Bấm Nhập.`;
    } catch (err) { fail(err.message); }
  });
  const finish = async (s) => {
    clearInterval(timer); timer = null; busy(false); cancel.textContent = "Đóng";
    if (!s) return fail("Chưa nhập được. Thử lại.");
    if (s.errors?.length) return fail(s.errors.slice(0, 3).join("\n"));
    await addLinks(list(s.links));
    const summary = `Đã nhập ${list(s.links).length} link, ${s.products} ảnh gốc, ${s.reviews} ảnh review.` + (s.skipped ? ` Bỏ qua ${s.skipped} dòng đã dùng.` : "");
    const failed = list(s.failed);
    if (!failed.length) { view.close(); return; }
    fail(`${summary} Lỗi ${failed.length} ảnh:\n` + failed.slice(0, 2).map((f) => `Dòng ${f.line}: ${f.reason}`).join("; "));
    text.value = ["# Ảnh chưa nhập được (sửa rồi nhập lại các dòng này):", ...failed.map((f) => `# Dòng ${f.line}: ${f.image} - ${f.reason}`)].join("\n");
  };
  save.onclick = async () => {
    tone(status, ""); status.textContent = "";
    try {
      if (!text.value.trim()) throw new Error("Dán link hoặc bảng nhập trước.");
      const parsed = await api("importParse", { text: text.value, folder });
      if (list(parsed.errors).length) throw new Error(list(parsed.errors).slice(0, 3).join("\n"));
      if (!parsed.images) { await addLinks(list(parsed.links)); view.close(); return; }
      const r = await fetch("/api/import", { method: "POST", body: JSON.stringify({ text: text.value, folder }) });
      if (!r.ok) throw new Error((await r.json()).error);
      busy(true);
      bar.classList.add("marquee");
      const skipNote = parsed.skipped ? ` (bỏ qua ${parsed.skipped} dòng đã dùng)` : "";
      status.textContent = "Đang gắn ảnh…" + skipNote;
      timer = setInterval(async () => {
        const { running, status: s } = await (await fetch("/api/import")).json();
        if (s?.total) { bar.classList.remove("marquee"); bar.firstChild.style.width = `${Math.round((100 * s.done) / s.total)}%`; status.textContent = `Đang gắn ảnh ${s.done}/${s.total}…` + skipNote; }
        if (!running && timer) finish(s);
      }, 600);
    } catch (e) { fail(e.message); }
  };
  // Hủy while importing stops it; images already attached stay on their links.
  view.cancel = cancel.onclick = async () => {
    if (timer) { await fetch("/api/import", { method: "DELETE" }); clearInterval(timer); timer = null; }
    view.close();
  };
  // Opened from Quét web: the scan's products.csv is loaded, its images/ folder sits next to it.
  if (preset?.csv) {
    (async () => {
      try {
        text.value = await api("importFile", { path: preset.csv });
        folder = preset.csv.slice(0, preset.csv.lastIndexOf("/"));
        tone(status, ""); status.textContent = "Đã nạp bảng quét. Dòng used = T được bỏ qua. Bấm Nhập.";
      } catch (err) { fail(err.message); }
    })();
  }
  text.focus();
}

// ----- Duyệt kết quả (New-BatchReviewDialog) -----
async function showReviewDialog() {
  const view = openWindow("Duyệt kết quả", 924, 721);
  const b = view.body;
  const heading = label("Chọn các lần chạy cần duyệt. Tích nhiều ô để duyệt chung một danh sách và xuất một file Loox.", "muted");
  heading.style.flex = "1 1 16rem";
  const pickAll = small(button("Chọn hết"));
  const pickNone = small(button("Bỏ chọn"));
  const runsBox = el("div", "runs"); runsBox.style.height = "116px";
  // Drag the bar under the run list to give it more or less room; the review list below follows.
  const grip = el("div", "grip");
  grip.title = "Kéo lên xuống để đổi chiều cao danh sách lần chạy";
  const setRunsHeight = (h, save = false) => {
    const max = Math.max(116, (b.clientHeight || 600) - 330), v = Math.max(60, Math.min(max, Math.round(h)));
    runsBox.style.height = v + "px";
    if (save) { try { localStorage.setItem("pr.reviewRunsHeight", String(v)); } catch {} }
  };
  grip.onpointerdown = (e) => {
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = runsBox.offsetHeight;
    grip.onpointermove = (m) => setRunsHeight(h0 + m.clientY - y0);
    grip.onpointerup = (u) => { grip.onpointermove = null; grip.onpointerup = null; setRunsHeight(h0 + u.clientY - y0, true); };
  };
  const hint = label("Mỗi dòng một đánh giá. Bấm ảnh để xem lớn; Giữ cả ảnh, chỉ lấy nội dung hoặc bỏ từng dòng.", "muted");
  const flow = el("div", "box pad list"); flow.style.height = "min(42vh, 24rem)"; flow.style.alignContent = "start";
  const status = label(""); status.style.flex = "1 1 14rem";
  const exportBtn = button("Xuất file Loox", true);
  exportBtn.disabled = true;
  // Export never opens anything by itself; this opens the folder of the Loox files (the same as Mở kết quả on the main screen).
  const openBtn = button("Mở thư mục xuất");
  openBtn.onclick = () => api("openPath", { path: state.exports });
  const foot = el("footer", "dlg-foot"); foot.append(status, openBtn, exportBtn);
  b.append(rowOf(heading, pickAll, pickNone), runsBox, grip, hint, flow); view.setFoot(foot);
  try { const h = Number(localStorage.getItem("pr.reviewRunsHeight")); if (Number.isFinite(h) && h >= 60) setRunsHeight(h); else localStorage.removeItem("pr.reviewRunsHeight"); } catch {}
  let items = [], runs = [];
  const chosen = () => runs.filter((r) => r.input.checked).map((r) => r.path);
  const refresh = () => {
    const done = items.filter((i) => i.decision).length, good = items.filter((i) => ["ok", "text"].includes(i.decision)).length;
    if (!chosen().length) { status.textContent = "Tích chọn ít nhất một lần chạy ở trên để duyệt."; exportBtn.disabled = true; return; }
    status.textContent = `Đã chọn ${chosen().length} lần chạy • Đã duyệt ${done}/${items.length} đánh giá • Giữ ${good} • Bỏ ${done - good}`;
    exportBtn.disabled = !(items.length > 0 && done === items.length && good > 0);
  };
  const decideFor = (item, paint) => async (value, toggle = true) => {
    const next = toggle && item.decision === value ? "" : value; // the row buttons toggle; the preview window always sets what was clicked
    await api("reviewDecide", { batch: item.batch, id: item.id, decision: next, reason: "" });
    item.decision = next;
    paint();
    refresh();
  };
  const showRun = (path) => { const n = items.findIndex((i) => i.batch === path); if (n >= 0 && flow.children[n]) flow.children[n].scrollIntoView({ block: "start" }); };
  const load = async () => {
    const picked = chosen();
    items = picked.length ? list(await api("reviewItemsMany", { batches: picked })) : [];
    const width = 0; // rows are grid cells now
    flow.replaceChildren(...items.map((item, n) => {
      const row = el("div", "rrow");
      const thumb = picture("rpic"); thumb.style.width = thumb.style.height = "3rem";
      thumb.style.background = "var(--muted)";
      thumb.style.cursor = "pointer";
      thumb.set(item.image);
      const title = label(`#${n + 1} · ${item.run.slice(11)} · ${item.handle}${item.review_only ? " · review không ảnh" : ""}`);
      const bodyText = label(item.body, "muted");
      const ok = button("Giữ"), textOnly = button("Chỉ lấy nội dung"), bad = button("Bỏ");
      const paint = () => {
        ok.setAttribute("aria-pressed", String(item.decision === "ok"));
        textOnly.setAttribute("aria-pressed", String(item.decision === "text"));
        bad.dataset.variant = item.decision === "bad" ? "destructive" : "outline";
        row.classList.toggle("ok", ["ok", "text"].includes(item.decision));
        row.classList.toggle("bad", item.decision === "bad");
      };
      const decide = decideFor(item, paint);
      ok.onclick = () => decide("ok");
      textOnly.onclick = () => decide("text");
      bad.onclick = () => decide("bad");
      thumb.onclick = () => showReviewPreview(item, decide);
      paint();
      const rtext = el("div", "rtext"); rtext.append(title, bodyText); const ract = el("div", "ract"); ract.append(ok, textOnly, bad);
      row.append(thumb, rtext, ract);
      return row;
    }));
    refresh();
  };
  // One checkbox per run (newest first); none is chosen when Duyệt opens; the ones already chosen stay chosen when the list is drawn again.
  let labels = {};
  const loadLabels = async () => { labels = (await fetch("/api/runs/labels").then((r) => r.json()).catch(() => ({}))).runs || {}; };
  const dayText = (day) => { if (!day) return "Không rõ ngày"; const d = new Date(day + "T00:00:00"), t = new Date(); t.setHours(0, 0, 0, 0); const diff = Math.round((t - d) / 86400000); return diff === 0 ? "Hôm nay" : diff === 1 ? "Hôm qua" : String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0"); };
  let activeRun = "";
  // the run going now in this window (Codex or agent; /api/run/active-links), else the agent status as before
  const loadActive = async () => {
    const a = await fetch("/api/run/active-links").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (a && typeof a.active === "boolean") { activeRun = a.active ? String(a.run || "") : ""; return; }
    const st = await fetch("/api/agent/status").then((r) => r.json()).catch(() => null); activeRun = st && st.active && st.mode === "flow" ? String(st.run_id || "") : "";
  };
  const drawRuns = (all, keep) => {
    // A run with no picture has nothing to review or export: it is not listed. Newest first, grouped by day, each row named by its site / time / size (the raw id is the grey tail).
    runs = all.filter((x) => x.images > 0).map((x) => {
      const row = el("div", "check runrow");
      const input = el("input", "", { type: "checkbox" });
      input.checked = !!keep && keep.has(x.path) && x.name !== activeRun;
      input.disabled = x.name === activeRun; // a run that is still going is reviewed and exported once it has finished
      input.onchange = load;
      const info = labels[x.name] || {};
      const main = info.site || info.short || x.name; // the site, else "Lượt cũ lan-N", else the folder name; the raw id is only a dim tail when nothing nicer exists
      const idTail = el("span", "runid", { text: (info.site || main === x.name ? "" : "  " + x.name) + (x.name === activeRun ? "  đang chạy, duyệt khi xong" : "") });
      const status = x.exported ? ["đã xuất", "ok"] : x.pending ? ["chưa duyệt " + x.pending, "warn"] : ["đã duyệt hết", "info"];
      const nameCell = el("span", "runtext rc-name"); nameCell.append(document.createTextNode(main), idTail);
      const text = nameCell;
      const whenCell = el("span", "rc-when", { text: info.when || "" }), sizeCell = el("span", "rc-size", { text: `${info.items || x.images} mục · ${x.images} ảnh` }), stateCell = el("span", "rc-state " + status[1], { text: status[0] });
      row.title = [main, info.when, `${info.items || x.images} mục · ${x.images} ảnh`, status[0]].filter(Boolean).join(" · ") + String.fromCharCode(10) + x.name;
      text.style.cursor = "pointer";
      // Click the text = look at this run: it gets selected if it was not (never unselected) and the list jumps to its first review. Only the checkbox itself toggles.
      text.onclick = async () => { if (!input.checked) { input.checked = true; await load(); } showRun(x.path); runs.forEach((r) => r.row.classList.toggle("active", r.path === x.path)); };
      row.append(input, nameCell, whenCell, sizeCell, stateCell);
      row.title += (info.handles && info.handles.length ? String.fromCharCode(10) + "Sản phẩm đầu: " + info.handles.join(", ") : "");
      return { path: x.path, input, row, day: info.day || "", started: info.started || "" };
    });
    runs.sort((a, b) => String(b.started).localeCompare(String(a.started)));
    const kids = []; let lastDay = null;
    for (const r of runs) { if (r.day !== lastDay) { lastDay = r.day; kids.push(el("div", "runday", { text: dayText(r.day) })); } kids.push(r.row); }
    runsBox.replaceChildren(...kids);
  };
  pickAll.onclick = () => { runs.forEach((r) => { r.input.checked = true; }); load(); };
  pickNone.onclick = () => { runs.forEach((r) => { r.input.checked = false; }); load(); };
  // Export shows its progress on the button itself; no extra message windows. One file for every chosen run.
  exportBtn.onclick = async () => {
    exportBtn.disabled = true; exportBtn.textContent = "Đang xuất…";
    try {
      const picked = chosen();
      const file = await api("reviewExportAll", { batches: picked });
      exportBtn.replaceChildren(); exportBtn.insertAdjacentHTML("beforeend", ico("check")); exportBtn.append("Đã xuất");
      hint.textContent = "Đã xuất 1 file: " + file;
      await loadLabels();
      drawRuns(list(await api("reviewBatches")), new Set(picked));
      setTimeout(() => { exportBtn.textContent = "Xuất file Loox"; refresh(); }, 2000);
    } catch (e) { status.textContent = e.message; exportBtn.textContent = "Xuất file Loox"; refresh(); }
  };
  await loadLabels(); await loadActive();
  const all = list(await api("reviewBatches"));
  drawRuns(all);
  if (!all.some((x) => x.images > 0)) status.textContent = "Chưa có lần chạy nào để duyệt. Lần chạy tạo ra ảnh sẽ hiện ở đây.";
  else await load();
  return new Promise((resolve) => { view.onClose = resolve; });
}

function showReviewPreview(item, decide) {
  const view = openWindow("Xem ảnh đánh giá", 1080, 720);
  const b = view.body;
  // Left: the product photo above the review photo the image was made from; right: the result.
  const original = label("Ảnh sản phẩm gốc");
  const product = picture();
  const sceneLabel = label("Ảnh review ban đầu");
  const scene = picture();
  const result = picture();
  for (const p of [product, scene, result]) p.style.background = "var(--muted)";
  product.set(item.product);
  scene.set(item.scene);
  // Review-only item: no generated image, the result pane stays empty (the original review photo is in the pane on the left).
  result.set(item.review_only ? "" : item.image, item.review_only ? "Chỉ review, không có ảnh" : "");
  if (!item.product) original.textContent = "Ảnh sản phẩm gốc · không có";
  if (!item.scene) sceneLabel.textContent = "Ảnh review ban đầu · không có";
  const body = el("textarea", "text", { readOnly: true, value: item.body });
  const state_ = label("");
  // Giữ or Bỏ decides and closes the window, so there is no separate Đóng; Esc closes without deciding.
  const keep = button("Giữ cả ảnh"), textOnly = button("Chỉ lấy nội dung"), skip = button("Bỏ đánh giá");
  state_.textContent = { ok: "Đang giữ đánh giá và ảnh", text: "Chỉ giữ nội dung, CSV không có ảnh", bad: "Đang bỏ đánh giá này khỏi CSV" }[item.decision] || "Chưa chọn giữ hoặc bỏ";
  keep.onclick = async () => { await decide("ok", false); view.close(); };
  textOnly.onclick = async () => { await decide("text", false); view.close(); };
  skip.onclick = async () => { await decide("bad", false); view.close(); };
  const resultLabel = label(item.review_only ? "Chỉ review · không có ảnh kết quả" : "Ảnh kết quả");
  result.classList.add("tall"); body.rows = 3;
  const left = el("div", "col"); left.append(original, product, sceneLabel, scene);
  const right = el("div", "col"); right.append(resultLabel, result);
  state_.style.flex = "1 1 12rem";
  const foot = el("footer", "dlg-foot"); foot.append(state_, keep, textOnly, skip);
  b.append(gridOf("review-pics", left, right), body); view.setFoot(foot);
}

// ----- Cấu hình: core/setup/page.html; "← Quay lại" comes back here -----
function showSetupDialog() { location.href = PR.url(`/setup?back=${encodeURIComponent(location.pathname + location.search)}`); }

// ----- Cập nhật (Show-UpdateDialog): check, then download and install with a running bar -----
function showUpdateDialog() {
  const view = openWindow("Cập nhật", 440, 168);
  const status = label("");
  status.style.whiteSpace = "normal";
  const bar = el("div", "progress marquee");
  bar.append(el("span"));
  const go = button("Cập nhật", true), close = button("Đóng");
  go.hidden = true;
  close.onclick = () => { if (!close.disabled) view.close(); };
  view.cancel = close.onclick;
  const foot = el("footer", "dlg-foot"); foot.append(go, close);
  view.body.append(status, bar); view.setFoot(foot);
  const current = state.version || "bản hiện tại";
  let next = "";
  const check = async () => {
    status.textContent = "Đang kiểm tra bản mới…";
    bar.hidden = false; go.hidden = true;
    try { next = await api("updateCheck"); }
    catch { bar.hidden = true; status.textContent = "Không kiểm tra được bản mới. Kiểm tra mạng rồi thử lại."; return; }
    bar.hidden = true;
    if (!next) { status.textContent = `Đang dùng bản mới nhất (${current}).`; return; }
    status.textContent = `Có phiên bản mới ${next} (đang dùng ${current}).`;
    go.hidden = false; go.focus();
  };
  // The server replaces the files, restarts on them, and the page reloads once it answers again.
  go.onclick = async () => {
    status.textContent = `Đang tải và cài phiên bản ${next}…`;
    bar.hidden = false; go.hidden = true; close.disabled = true;
    const r = await fetch("/api/update", { method: "POST" }).catch(() => null);
    if (!r || !r.ok) {
      bar.hidden = true; close.disabled = false; go.textContent = "Thử lại"; go.hidden = false;
      status.textContent = "Chưa cập nhật được. Kiểm tra mạng rồi thử lại.";
      return;
    }
    status.textContent = "Đã cập nhật. Đang mở lại app…";
    const wait = () => fetch("/api/rpc", { method: "POST", body: JSON.stringify({ cmd: "state", args: {} }) })
      .then((x) => (x.ok ? location.reload() : setTimeout(wait, 500))).catch(() => setTimeout(wait, 500));
    setTimeout(wait, 800);
  };
  check();
}

// ----- run (Start-GuiBatch, timer ticks) -----
const actionLocks = new Set();
function updateActionAvailability() {
  // While a run goes only what would break it stays closed: Bắt đầu / Chạy tiếp (a second run in this window), Cập nhật and Tải lại (they restart the app under the run)
  // and the rows of the links the run works on (renderRows, rowLocked). Thêm sản phẩm, Nhập hàng loạt, Xóa tất cả (keeps the run's links), every other row, the Dự án card,
  // Duyệt & xuất file (the other runs), Mở kết quả, Xóa thông báo and Cấu hình stay usable; the server refuses only the part that touches the run.
  // An open popup or a running action still closes everything, as before. Each closed control says why.
  const runBusy = run.active, modal = actionLocks.size > 0 || stack.length > 0, busy = runBusy || modal;
  const RUN_WHY = "Đang chạy — mỗi cửa sổ chạy một lượt: chờ xong hoặc bấm Dừng.", MODAL_WHY = "Đang mở một cửa sổ khác: đóng nó trước.";
  const setBtn = (b, off, why) => { if (b._t0 === undefined) b._t0 = b.title || ""; b.disabled = off; b.title = off && why ? why : b._t0; };
  setBtn(ui.btnRun, busy, runBusy ? RUN_WHY : MODAL_WHY);
  setBtn(ui.btnUpdate, busy, runBusy ? "Đang chạy — Cập nhật thay mã và mở lại app, lượt đang chạy sẽ hỏng: chờ xong hoặc bấm Dừng." : MODAL_WHY);
  if (ui.btnReload && ui.btnReload.lbl.textContent !== "Đang tải…") setBtn(ui.btnReload, runBusy, "Đang chạy — Tải lại khởi động lại app, lượt đang chạy sẽ dừng: chờ xong hoặc bấm Dừng.");
  for (const b of [ui.btnSetup, ui.btnOut, ui.btnClearLog]) setBtn(b, modal, MODAL_WHY);
  // runLinks.legacy: the server still runs older code without the run guards (until Tải lại when idle): these stay closed during a run as before.
  const legacy = runBusy && runLinks.legacy, LEGACY_WHY = "Đang chạy — app đang chạy bản cũ: bấm Tải lại khi không có lượt chạy để dùng nút này trong lúc chạy.";
  for (const b of [ui.btnAdd, ui.btnBulk, ui.btnClear, ui.btnReview]) setBtn(b, modal || legacy, legacy && !modal ? LEGACY_WHY : MODAL_WHY);
  if (!modal && !legacy && runBusy) ui.btnClear.title = "Đang chạy: chỉ xóa các link không thuộc lượt đang chạy (link của lượt chạy được giữ lại).";
  // Claude (Flow) cannot start until its own Chrome is signed in to Google Flow.
  if (usesFlow(cfg.image) && !flowExtensionMode() && flowLogin.state !== "logged_in") setBtn(ui.btnRun, true, "Chưa đăng nhập Google Flow: mở Cấu hình để đăng nhập.");
  ui.btnStop.disabled = !run.active;
  // Chạy tiếp continues a Claude (Flow) run, so it is only offered when Tạo ảnh = Claude (Flow); with Codex, Bắt đầu already continues (finished links leave the queue).
  if (ui.btnResume) { ui.btnResume.disabled = busy || !ui.resumeRun || ui.btnRun.disabled || !isFlow(cfg.image); if (ui.btnResume._t0 === undefined) ui.btnResume._t0 = ui.btnResume.title || ""; ui.btnResume.title = busy ? (runBusy ? RUN_WHY : MODAL_WHY) : ui.btnResume._t0; }
  ui.flow.style.pointerEvents = modal ? "none" : "";
  ui.refreshProjectButtons?.();
}
function setActionBusy(reason, on) {
  if (on) actionLocks.add(reason); else actionLocks.delete(reason);
  updateActionAvailability();
}
function setRunning(on) {
  const was = run.active;
  run.active = on;
  runLinks.keys = null; runLinks.sig = ""; runLinks.run = "";
  updateActionAvailability();
  if (was !== on) renderRows(); // rows lock (every one until the run's links are known) / unlock
  if (on) refreshRunLinks();
}
function updateRunDisplay() {
  if (!run.active) return;
  const elapsed = Math.floor((Date.now() - run.started) / 1000);
  const time = `${String(Math.floor(elapsed / 60)).padStart(2, "0")}:${String(elapsed % 60).padStart(2, "0")}`;
  let activity = [...run.stages].filter(([, v]) => !["Đã xong", "Chưa hoàn tất"].includes(v)).sort((a, b) => a[0] - b[0]).map(([k, v]) => `SP ${k}: ${v}`);
  if (run.stage === "Đang lưu kết quả" || !activity.length) activity = [run.stage];
  ui.lblProgress.textContent = `${run.done}/${run.total} ảnh đã xong  •  ${activity.join("  |  ")}  •  ${time}  •  ${run.ai}`;
  // Each job's live stage on its queue row (a link with several images runs several jobs).
  for (const [key, value] of run.stages) {
    const i = run.jobRows.length >= key ? run.jobRows[key - 1] - 1 : key - 1;
    const row = state.rows[i];
    if (!row) continue;
    const done = value === "Đã xong";
    row.stage = { text: done ? "✔ Đã xong" : `◔ ${value}`, color: done ? "var(--emerald-700)" : "var(--primary)" };
  }
  // Only the status labels change during a run; a row drawn before the run started is rebuilt once.
  if (state.rows.some((row) => !statusOf.get(row)?.isConnected)) return renderRows();
  for (const row of state.rows) {
    const status = statusOf.get(row), st = row.stage || rowStatus(row);
    if ((status.dataset.raw ?? status.textContent) !== st.text) status.textContent = st.text;
    tone(status, st.color);
  }
}
const usage = { quota: "Hạn mức: đang lấy…", at: 0, reading: false };
const formatCount = (n) => Number(n).toLocaleString("vi-VN");
// Antigravity and Claude report no tokens here: each finished call is counted instead ([AI-CALL]), and its limit is
// the Google account's own, shown on its site. Codex's tokens and quota only show when Codex is used.
const CALL_NAMES = { antigravity: ["Antigravity", "lượt"], claude: ["Claude", "lượt"] };
const LIMIT_NAMES = { antigravity: "hạn mức Antigravity", claude: "hạn mức Claude" };
// The model line of the run card: Claude (exact version id from Cấu hình) and/or Codex, for the selected backends.
function claudeLabel(id) {
  id = id || "claude-sonnet-4-6";
  for (const g of (modelInfo.claude.claudeModelGroups || [])) { const m = g.models.find((x) => x.id === id); if (m) return [m.label.split(" · ")[0], id]; }
  return [id, id];
}
// The Agent (Cấu hình, mục Agent) that drives the browser for Tạo ảnh (Flow) and the other agent runs: Claude or Antigravity.
// The AI of a task as chosen in Cấu hình (scanAgent / reviewsAgent / queueAgent) and of a run (status.agent): never a hard-coded Claude.
const taskAi = (key) => (modelInfo.claude[key] === "antigravity" ? "Antigravity" : "Claude");
const runAi = (st) => (st?.label_ai === "antigravity-flow" ? "Antigravity (Flow)" : st?.agent === "antigravity" ? "Antigravity" : st?.agent === "claude" ? "Claude" : agentName());
const agentName = () => (modelInfo.claude.agentBackend === "antigravity" ? "Antigravity" : "Claude");
function agyLabel(id) {
  if (!id) return "model mặc định";
  for (const g of (modelInfo.claude.agyModelGroups || [])) { const m = g.models.find((x) => x.id === id); if (m) return m.label.split(" · ")[0] === id ? id : m.label.split(" · ")[0] + " (" + id + ")"; }
  return id;
}
function updateModelLine() {
  if (!ui.lblModel) return;
  const text = cfg.text, image = cfg.image, parts = [], flowRun = isFlow(image);
  if (image === "agent-agy" || image === "agent-agy-flow") {
    const effort = { low: "thấp", medium: "vừa", high: "cao", xhigh: "rất cao", max: "tối đa" }[modelInfo.claude.agyEffort] || "mặc định";
    parts.push(`Antigravity ${agyLabel(modelInfo.claude.agyModel)} · mức: ${effort}` + (run.active && run.modelInUse ? ` · đang chạy: ${run.modelInUse}` : ""));
  }
  if (image === "agent" || cfg.reviewAi === "claude") {
    const [name, id] = claudeLabel(modelInfo.claude.claudeModel);
    const effort = { low: "thấp", medium: "vừa", high: "cao", xhigh: "rất cao", max: "tối đa" }[modelInfo.claude.claudeEffort] || "mặc định";
    parts.push(`Claude ${name === id ? id : name + " (" + id + ")"} · mức: ${effort}` + (run.active && run.modelInUse ? ` · đang chạy: ${run.modelInUse}` : ""));
  }
  if (image === "codex" || cfg.reviewAi === "codex") parts.push(`Codex ${modelInfo.codex || "model mặc định"}`);
  if (cfg.reviewAi === "antigravity" && image !== "agent-agy" && image !== "agent-agy-flow") parts.push("Antigravity CLI");
  const warn = usesFlow(image) && !flowExtensionMode() && flowLogin.state === "logged_out" ? "  ·  ⚠ chưa đăng nhập Flow (mở Cấu hình)" : "";
  const engine = modelInfo.claude?.browserEngine === "devtools" ? " · Trình duyệt: Chrome DevTools" : "";
  ui.lblModel.textContent = `Review: ${cfg.reviewAi !== "auto" ? TEXT_NAMES[cfg.reviewAi] : flowRun ? IMAGE_NAMES[image] : "Codex"} · Ảnh: ${IMAGE_NAMES[image]} · Luồng ${cfg.threads} · ${parts.join("  |  ")}${engine}${warn}`;
  ui.lblModel.title = ui.lblModel.textContent + "\nĐổi trong Cấu hình";
  tone(ui.lblModel, warn ? "var(--amber-700)" : "var(--muted-foreground)");
}
async function refreshModelInfo() {
  try { const r = await (await fetch("/api/run-settings")).json(); modelInfo.claude = r; } catch {}
  try { modelInfo.codex = String(await api("aiSummary")).replace(/ ((chọn trong Cấu hình|mặc định của Codex))/, ""); } catch {}
  updateModelLine();
}
window.addEventListener("focus", refreshModelInfo);
function updateUsage() {
  updateModelLine();
  if (!ui.lblTokens) return;
  const t = run.tokens || { in: 0, cached: 0, out: 0 };
  const [text, image] = run.active ? [run.text, run.image] : [cfg.text, cfg.image];
  const usesCodex = text === "codex" || image === "codex";
  const parts = Object.entries(run.calls || {}).map(([k, n]) => `${(CALL_NAMES[k] || [k])[0]}: ${formatCount(n)} ${(CALL_NAMES[k] || [, "lượt"])[1]}`);
  if (t.in || t.out) parts.unshift(`Token: ${formatCount(t.in + t.out)} · vào ${formatCount(t.in)} · ra ${formatCount(t.out)}`);
  ui.lblTokens.textContent = parts.length ? parts.join(" · ") : usesCodex ? "Token: chưa chạy" : "Lượt AI: chưa chạy";
  const web = [...new Set([text, image])].filter((k) => LIMIT_NAMES[k]).map((k) => LIMIT_NAMES[k]);
  const webText = web.length ? `${web.join(", ")} theo tài khoản của AI` : "";
  ui.lblQuota.textContent = !usesCodex ? `Hạn mức: ${webText}, xem trên trang của AI` : web.length ? `${usage.quota} · ${webText}` : usage.quota;
  // Cut with … in a narrow window: the whole line shows on hover.
  for (const l of [ui.lblTokens, ui.lblQuota]) l.title = l.textContent;
}
// Quota beside the run, kept current: read when the window opens, every minute, after each run and, while a run
// goes, after calls that used tokens.
async function refreshQuota() {
  if (usage.reading) return;
  usage.reading = true;
  const text = await api("quotaSummary").catch(() => "");
  Object.assign(usage, { reading: false, at: Date.now() });
  if (text) { usage.quota = text; updateUsage(); }
}

function receive(event) {
  switch (event.Kind) {
    case "Start": run.total = event.Total; break;
    case "Output": run.resultFolder = event.Path; break;
    case "Rows": run.jobRows = list(event.Rows); break;
    case "Item": run.index = event.Index; run.stages.set(event.Index, event.Stage); break;
    case "Stage": run.stages.set(event.Index, event.Stage); run.stage = event.Stage; break;
    case "Retry": run.stages.set(event.Index, event.Stage); break;
    case "Saving": run.stage = event.Stage; break;
    case "Completed": if (run.stages.get(event.Index) !== "Đã xong") run.done++; run.stages.set(event.Index, event.Stage); break;
    case "Failed": run.stages.set(event.Index, event.Stage); run.failure = true; break;
    case "Warning": run.failure = true; break;
    case "Call": run.calls[event.Backend] = (run.calls[event.Backend] || 0) + 1; updateUsage(); break;
    case "Tokens":
      run.tokens.in += event.TokensIn; run.tokens.cached += event.TokensCached; run.tokens.out += event.TokensOut; updateUsage();
      // Quota follows the run: re-read it after a call used tokens, at most every 15 seconds.
      if (!usage.reading && Date.now() - usage.at >= 15000) refreshQuota();
      break;
  }
  if (event.Text) appendLog(event.Text);
}
async function startBatch() {
  if (run.active) return;
  // Use the selected image provider for either run mode.
  if (isFlow(cfg.image)) return startAgent();
  try { await saveQueue(true); } catch (e) { return appendLog(e.message); }
  if (!countUrls()) return messageBox("Vui lòng thêm ít nhất một link sản phẩm.");
  if (!state.codex) return messageBox('Chưa có công cụ xử lý. Bấm "Cấu hình" để xem hướng dẫn.');
  clearLogs();
  Object.assign(run, { since: 0, total: countUrls(), done: 0, index: 0, stages: new Map(), jobRows: [], stage: "Đang chuẩn bị", stopped: false, failure: false, started: Date.now(), resultFolder: "", tokens: { in: 0, cached: 0, out: 0 }, calls: {} });
  updateUsage();
  for (const r of state.rows) r.stage = null;
  await updateReviewButton();
  // The AIs chosen are the only ones used: nothing falls back to Codex without asking (finish()).
  Object.assign(run, { text: cfg.text, image: cfg.image });
  // Shown on the progress line for the whole run: which AI writes, which one draws.
  run.ai = `Viết review: ${TEXT_NAMES[cfg.text]} · ` + `Tạo ảnh: ${IMAGE_NAMES[cfg.image]}`;
  const r = await fetch("/api/run", { method: "POST", body: JSON.stringify({ threads: cfg.threads, backend: run.image, text: run.text }) });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    return appendLog("Chưa khởi động được lượt xử lý: " + (body.error || r.status));
  }
  setRunning(true);
  setStatus("Đang chạy", "var(--primary)");
  setBar(0, 1, true);
  updateRunDisplay();
  poll();
}
// ----- Claude (Google Flow): Claude Code drives Flow and writes the reviews (/api/agent/*); the images then wait in Duyệt -----
const flowLogin = { state: "", checking: false };
// Everyday-Chrome (extension) mode: the own profile is never probed, so the sign-in dot and "Kiểm tra lại" do not apply.
// Browser engine Chrome DevTools (Cấu hình, Trình duyệt) on its default own profile drives the tool's own Chrome whatever the profile picker says.
const devtoolsOwn = () => modelInfo.claude?.browserEngine === "devtools" && (modelInfo.claude.devtoolsConnect || "own") === "own";
const flowExtensionMode = () => !devtoolsOwn() && !!ui.flowBrowserSaved && ui.flowBrowserSaved !== "own";
// The chosen everyday-Chrome profile ({ folder, email, accounts, ... } from /api/flow-browser), or null in own-Chrome mode.
const flowProfile = () => (flowExtensionMode() && ui.flowBrowserProfiles?.find((x) => x.folder === ui.flowBrowserSaved)) || null;
// The Flow profile / account rule is shared with Cấu hình (core/setup/flow-check.js, window.FlowCheck): one source.
const flowAccountCheck = () => window.FlowCheck.flowAccountCheck(flowProfile(), cfg.account);
// Before Bắt đầu / Chạy tiếp with Claude (Flow): re-read the saved settings and profiles (accounts, extension, token), stop on a wrong account
// (the server refuses it too), ask on a warning. Antigravity makes the images itself, so it has no browser to check.
async function flowPreflight() {
  if (!usesFlow(cfg.image)) return true;
  await loadCfg();
  const c = flowAccountCheck();
  if (c.block) { await messageBox(c.block, "Tài khoản Flow"); return false; }
  if (c.warn) return (await messageBox(c.warn + "\n\nVẫn chạy với profile này?", "Kiểm tra profile Chrome", ["Yes", "No"], { Yes: "Vẫn chạy", No: "Huỷ" })) === "Yes";
  return true;
}
function applyFlowBrowserMode() {
  if (flowExtensionMode()) { flowLogin.state = "extension"; updateActionAvailability(); }
  else { flowLogin.state = ""; if (usesFlow(cfg.image)) checkFlowLogin(); }
}
function showFlowLogin(state) {
  flowLogin.state = state;
  updateModelLine();
  updateActionAvailability();
}
async function checkFlowLogin(fresh = false) {
  if (flowLogin.checking) return;
  flowLogin.checking = true; showFlowLogin("checking");
  const r = await fetch("/api/flow-login/status" + (fresh ? "?fresh=1" : "")).then((x) => x.json()).catch(() => null);
  flowLogin.checking = false;
  showFlowLogin(r?.state || "error");
}
// Only the sign-in state and the choice of image engine are used here; the Chrome profile, account, token and "Mở Chrome" live in Cấu hình.
function updateAgentControls() {
  const on = isFlow(cfg.image);
  if (usesFlow(cfg.image) && !flowLogin.state && !flowLogin.checking && !flowExtensionMode()) checkFlowLogin();
  updateActionAvailability();
  ui.lblTokens.style.display = ui.lblQuota.style.display = on ? "none" : "";
}
async function startAgent() {
  try { await saveQueue(true); } catch (e) { return appendLog(e.message); }
  if (!countUrls()) return messageBox("Vui lòng thêm ít nhất một link sản phẩm.");
  if (!(await flowPreflight())) return;
  clearLogs();
  const r = await fetch("/api/agent/run", { method: "POST", body: JSON.stringify({ text: cfg.text }) });
  if (!r.ok) { const body = await r.json().catch(() => ({})); return appendLog("Chưa khởi động được " + agentName() + ": " + (body.error || r.status)); }
  attachAgent(Date.now());
}
// Chạy tiếp: which run can be continued (GET /api/agent/resumable), refreshed on load and after every run.
async function refreshResumable() {
  const r = await fetch("/api/agent/resumable").then((x) => x.json()).catch(() => null);
  ui.resumeRun = r?.resumable ? r.run : "";
  if (ui.btnResume) ui.btnResume.title = ui.resumeRun ? `Chạy tiếp lượt ${r.run}: còn ${r.left}/${r.items} ảnh, ${r.left_reviews || 0} review, ${r.left_finish || 0} mục chưa hoàn tất (giữ mô tả và chữ đã chọn).` : "Không có lượt dở dang để chạy tiếp.";
  updateActionAvailability();
}
async function resumeRun() {
  if (!ui.resumeRun) return;
  if (!isFlow(cfg.image)) return appendLog("Chạy tiếp chỉ dùng khi Tạo ảnh = Claude (Flow), Antigravity hoặc Antigravity (Flow) (chọn trong Cấu hình). Với Codex, bấm Bắt đầu: các link đã xong tự rời hàng chờ.");
  if (!(await flowPreflight())) return;
  clearLogs();
  const r = await fetch("/api/agent/run", { method: "POST", body: JSON.stringify({ run: ui.resumeRun }) });
  if (!r.ok) { const body = await r.json().catch(() => ({})); return appendLog("Chưa chạy tiếp được: " + (body.error || r.status)); }
  ui.resumeRun = "";
  attachAgent(Date.now());
}
function attachAgent(started) {
  Object.assign(run, { lastProgress: null, agent: true, since: 0, total: countUrls(), done: 0, stopped: false, failure: false, started, resultFolder: "", ai: cfg.image === "agent-agy" ? "Antigravity (tạo ảnh)" : cfg.image === "agent-agy-flow" ? "Antigravity (Google Flow)" : "Claude (Google Flow)" });
  setRunning(true);
  setStatus("Đang chạy", "var(--primary)");
  setBar(0, 1, true);
  pollAgent();
}
async function resumeAgent() {
  const st = await fetch("/api/agent/status").then((x) => x.json()).catch(() => null);
  // A Quét web or Cập nhật số review run is shown by the Dự án card or its own dialog, not as a Claude (Flow) run.
  if (st?.active && st.mode !== "scan" && st.mode !== "reviews") attachAgent(Date.now() - st.elapsed_s * 1000);
}
async function pollAgent() {
  if (!run.active || !run.agent) return;
  try {
    const st = await (await fetch("/api/agent/status")).json();
    if (st.result_folder) run.resultFolder = st.result_folder;
    if (st.model_in_use && st.model_in_use !== run.modelInUse) { run.modelInUse = st.model_in_use; updateModelLine(); }
    const elapsed = Math.floor((Date.now() - run.started) / 1000);
    const time = String(Math.floor(elapsed / 60)).padStart(2, "0") + ":" + String(elapsed % 60).padStart(2, "0");
    // Counts come from the server (facts on disk): the bar fills with them; until the first count exists it keeps moving and says it is preparing.
    run.lastProgress = st.progress || run.lastProgress;
    if (st.progress && st.progress.total > 0) { setBar(st.progress.done, st.progress.total); ui.lblProgress.textContent = st.progress.label; }
    else { setBar(0, 1, true); ui.lblProgress.textContent = st.progress && st.progress.label ? st.progress.label : `${runAi(st)} đang chuẩn bị…  •  ${time}`; }
    setLog(st.tail || []);
    if (st.where) { setStatus("Đang chạy · " + st.where, "var(--primary)"); ui.titleSuffix = " · Đang chạy · " + st.where; if (sessionState.title) document.title = sessionState.title + ui.titleSuffix; }
    if (!st.active) return finishAgent(st);
  } catch {}
  setTimeout(pollAgent, 1500);
}
// Antigravity's 429 is Google's per-model CAPACITY throttle (not the account usage limit); the run already retried by itself 3 times.
const quotaMsg = (st) => "Antigravity báo model quá tải / hết dung lượng tạm thời (không phải hạn mức tài khoản)" + (st.quota_reset ? ", thử lại sau " + new Date(st.quota_reset).toTimeString().slice(0, 5) : "") + ". Đổi model Antigravity (Gemini 3.8 Flash hoặc Claude Sonnet 4.6) hoặc chọn Codex / Claude (Flow) rồi Chạy tiếp.";
async function finishAgent(st) {
  ui.titleSuffix = ""; if (sessionState.title) document.title = sessionState.title;
  setRunning(false);
  run.agent = false; run.modelInUse = "";
  await loadState();
  refreshResumable();
  await updateReviewButton();
  const pending = run.resultFolder ? await api("pending", { batch: run.resultFolder }).catch(() => 0) : 0;
  // The run is over: stop the moving bar (full when finished, empty otherwise) and show a clean line, not Claude's last chat text.
  const lp = st.progress || run.lastProgress, counted = lp && lp.total > 0;
  setBar(st.status === "done" ? 1 : counted ? lp.done : 0, st.status === "done" || !counted ? 1 : lp.total, false, st.status === "failed", st.status === "done" ? "done" : st.status === "stopped" ? "warn" : "");
  setTimeout(refreshRunLine, 300);
  const secs = Math.floor((Date.now() - run.started) / 1000);
  const took = `${Math.floor(secs / 60)} phút ${secs % 60} giây`;
  const counts = lp && lp.label ? lp.label.replace(/ · \d\d:\d\d.*$/, "") : "";
  const quota = /CAUSE:QUOTA/.test(st.error || "");
  ui.lblProgress.textContent = st.status === "done" ? `Đã xong lượt chạy${pending > 0 ? ` • ${pending} ảnh chờ duyệt` : ""} • ${took} • ${run.ai}`
    : st.status === "stopped" ? `Đã dừng${counts ? " • " + counts : ""} • ${took}` : quota ? `${quotaMsg(st)}${counts ? " • " + counts : ""}` : (counts ? `Chưa hoàn tất • ${counts}` : (st.last_text || "Lượt chạy chưa hoàn tất."));
  if (st.status === "stopped") { setStatus("Đã dừng", "var(--muted-foreground)"); appendLog("Đã dừng. Các link chưa hoàn tất được giữ lại."); }
  else if (st.status === "done" && pending > 0) { setStatus("Chờ bạn duyệt", "var(--emerald-700)"); appendLog(`${runAi(st)} đã xong. ${pending} ảnh chờ bạn duyệt: bấm Duyệt & xuất file (Giữ/Bỏ từng ảnh). ${runAi(st)} không tự Giữ/Bỏ.`); }
  else if (st.status === "done") { setStatus("! Cần kiểm tra", "var(--amber-700)"); appendLog(`${runAi(st)} đã dừng nhưng chưa có ảnh nào chờ duyệt. Xem tiến trình ở trên.`); }
  else { setStatus("! Cần thử lại", "var(--amber-700)"); appendLog(quota ? quotaMsg(st) + (cfg.reviewAi !== "auto" ? " Review của các ảnh đã xong do " + TEXT_NAMES[cfg.reviewAi] + " viết." : "") : "Lượt " + runAi(st) + " chưa hoàn tất" + (st.error ? ": " + String(st.error).replace(/\[CAUSE:[A-Z_]+\]\s*/g, "") : ".")); }
}
async function poll() {
  if (!run.active) return;
  try {
    const r = await (await fetch(`/api/run?since=${run.since}`)).json();
    for (const event of r.events) receive(event);
    run.since = r.next;
    if (r.resultFolder) run.resultFolder = r.resultFolder;
    updateRunDisplay();
    if (r.done && !r.running) return finish(r);
  } catch {}
  setTimeout(poll, 700);
}
async function finish(r) {
  setRunning(false);
  setBar(run.done, Math.max(1, run.total));
  for (const row of state.rows) row.stage = null;
  // Finished links leave the queue during the run; their images go too, so the list starts clean.
  await api("pruneMap").catch(() => {});
  await loadState();
  refreshQuota();
  const elapsed = Math.floor((Date.now() - run.started) / 1000);
  ui.lblProgress.textContent = `Đã xong ${run.done}/${run.total} ảnh • ${Math.floor(elapsed / 60)} phút ${elapsed % 60} giây • ${run.ai}`;
  { const ok = !r.stopped && r.exitCode === 0 && !run.failure, took = elapsed < 90 ? elapsed + " giây" : Math.round(elapsed / 60) + " phút";
    showResult({ level: r.stopped ? "warn" : ok ? (run.done < run.total ? "warn" : "ok") : "error", name: "Tạo ảnh & review (Codex)", text: r.stopped ? "Đã dừng · " + run.done + "/" + run.total + " ảnh" : ok ? "Xong · " + run.done + "/" + run.total + " ảnh · " + took : "Lỗi · " + run.done + "/" + run.total + " ảnh xong, một số sản phẩm chưa hoàn tất", key: "codex|" + Date.now() }); }
  if (r.stopped) { setStatus("Đã dừng", "var(--muted-foreground)"); appendLog("Đã dừng. Các link chưa hoàn tất được giữ lại."); }
  else if (r.exitCode === 0 && !run.failure) {
    setStatus("✔ Hoàn tất", "var(--emerald-700)");
    appendLog("Xong. Bấm Duyệt & xuất file để duyệt từng ảnh; file Loox chỉ tạo khi duyệt xong.");
  } else {
    setStatus("! Cần thử lại", "var(--amber-700)");
    appendLog("Một số sản phẩm chưa hoàn tất. Bạn có thể bấm Bắt đầu để thử lại các link còn lại, hoặc Duyệt & xuất file với các ảnh đã xong.");
  }
  await updateReviewButton();
  // Another AI was chosen and some links failed: Codex is the steady one, but only on the user's yes, and only for
  // this retry (the choices shown go back to theirs next time).
  const others = [run.text !== "codex" && TEXT_NAMES[run.text], run.image !== "codex" && run.image !== "none" && IMAGE_NAMES[run.image]].filter(Boolean);
  if (!r.stopped && (r.exitCode !== 0 || run.failure) && others.length && countUrls()) {
    const answer = await messageBox(`Một số sản phẩm chưa xong với ${others.join(" và ")}. Chạy lại các link còn lại bằng Codex?`, "Chạy lại bằng Codex", ["Yes", "No"], { Yes: "Chạy bằng Codex", No: "Không" });
    if (answer === "Yes") {
      // this retry only: the saved choices in Cấu hình are kept
      if (run.text !== "codex") cfg.text = "codex";
      if (run.image !== "codex" && run.image !== "none") cfg.image = "codex";
      startBatch();
    }
  }
}
// Running animation only in the status label.
setInterval(() => { if (run.active && !run.stopped && !run.agent) { run.anim = (run.anim + 1) % 3; setStatus("Đang chạy " + [".", "..", "..."][run.anim], "var(--primary)"); } }, 350);

// ---------- wiring ----------
function wire() {
  ui.btnAdd.onclick = () => showProductDialog();
  ui.btnBulk.onclick = showBulkDialog;
  // Xóa tất cả: during a run only the links the run does not work on go; its own links stay (the server keeps them too) and the question says so.
  ui.btnClear.onclick = async () => {
    const keep = state.rows.filter(rowLocked);
    if (keep.length) {
      const drop = state.rows.length - keep.length;
      if (!drop) return messageBox(`Cả ${keep.length} link trong danh sách đang được lượt chạy dùng: chờ xong hoặc bấm Dừng rồi xóa.`, "Xóa tất cả");
      const answer = await messageBox(`Xóa ${drop} link không thuộc lượt đang chạy?\n\n${keep.length} link đang được lượt chạy dùng được giữ lại (xóa được khi lượt chạy xong hoặc đã dừng).`, "Xóa tất cả", ["Yes", "No"], { Yes: "Xóa", No: "Hủy" });
      if (answer !== "Yes") return;
    }
    state.rows = state.rows.filter(rowLocked); renderRows(); updateStatus(); persist();
  };
  // Xóa thông báo works during a run too: a Claude / Antigravity run's log mirrors its last lines, so the lines cleared now stay hidden and only newer ones come back.
  ui.btnClearLog.onclick = () => {
    const shown = ui.txtLog.value.split("\n").filter(Boolean);
    clearLogs();
    if (run.active && run.agent) ui.logSkip = new Set(shown);
    if (!ui.resultBox.hidden) { ui.resultDismissed = ui.resultKey; hideResult(); }
  };
  // Kết quả = the Loox files Duyệt & xuất file made, one per export, named by time (workspace/exports). Each run keeps its own images in workspace/output/<run>.
  ui.btnOut.onclick = () => api("openPath", { path: state.exports });
  // Duyệt & xuất file stays open during a run: only the run still going is closed in it (and on the server).
  ui.btnReview.onclick = async () => { await showReviewDialog(); updateReviewButton(); };
  ui.btnSetup.onclick = showSetupDialog;
  ui.btnUpdate.onclick = () => (run.active ? messageBox("Đang xử lý sản phẩm. Chờ chạy xong rồi cập nhật.", "Cập nhật") : showUpdateDialog());

  ui.btnRun.onclick = () => startBatch();
  ui.btnResume.onclick = () => resumeRun();
  refreshResumable();
  ui.btnReload.onclick = async () => {
    if (run.active) return messageBox("Đang chạy. Dừng hoặc chờ xong rồi tải lại.");
    ui.btnReload.disabled = true;
    hcText(ui.btnReload, "Đang tải…");
    const r = await fetch("/api/reload", { method: "POST" }).catch(() => null);
    if (!r || !r.ok) return location.reload();
    const wait = () => fetch("/api/rpc", { method: "POST", body: JSON.stringify({ cmd: "state", args: {} }) })
      .then((x) => (x.ok ? location.reload() : setTimeout(wait, 400))).catch(() => setTimeout(wait, 400));
    setTimeout(wait, 900);
  };
  ui.btnStop.onclick = async () => { if (run.active && run.agent) { run.stopped = true; await fetch("/api/agent/stop", { method: "POST" }); setStatus("Đang dừng...", "var(--primary)"); } else if (run.active) { run.stopped = true; await fetch("/api/stop", { method: "POST" }); setStatus("Đang dừng...", "var(--primary)"); } };
  addEventListener("beforeunload", (e) => { if (run.active) { e.preventDefault(); e.returnValue = ""; } });
}

// A newer release shows on the button, green with its version, without updating anything: checked a few
// seconds after the window opens and every 6 hours.
async function checkUpdate() {
  const next = await api("updateCheck").catch(() => null);
  if (next === null) return;
  hcText(ui.btnUpdate, next ? `Cập nhật ${next}` : "Cập nhật");
  ui.btnUpdate.classList.toggle("t-primary", !!next);
}

const syncView = { timer: 0, hide: 0 };
// Starts Tải về máy for these danh mục; false when one is already running.
// Tải về máy line: the icon lives in its own slot so the spinner keeps turning while the text changes.
function syncSay(text, iconName) {
  const l = ui.syncLabel;
  if (!l._tx) { l._ic = el("span", "ic-slot"); l._tx = el("span"); l.replaceChildren(l._ic, l._tx); }
  const name = iconName || "";
  if (l._icName !== name) { l._icName = name; l._ic.innerHTML = name ? ico(name, "ic ic-lead" + (name === "loaderCircle" ? " ic-spin" : "")) : ""; }
  l._tx.textContent = text;
}
async function startSync(names) {
  const r = await fetch("/api/sync", { method: "POST", body: JSON.stringify({ groups: names }) }).catch(() => null);
  if (!r || !r.ok) return false;
  setActionBusy("sync", true);
  clearTimeout(syncView.hide);
  Object.assign(ui.syncLabel.style, { color: "" });
  syncSay("Đang tải về máy…", "loaderCircle"); ui.syncLabel.hidden = false;
  ui.syncBar.firstChild.style.width = "0%"; ui.syncBar.hidden = false;
  pollSync();
  return true;
}
async function pollSync() {
  clearTimeout(syncView.timer);
  const r = await fetch("/api/sync").then((response) => response.json()).catch(() => null);
  if (!r) { syncView.timer = setTimeout(pollSync, 1500); return; }
  const s = r.status;
  setActionBusy("sync", !!r.running);
  if (r.running) {
    if (s && !s.finished) {
      const where = s.groups.length > 1 ? `${s.group} (${s.index}/${s.groups.length})` : s.group;
      syncSay(`Đang tải về máy: ${where} · ${formatCount(s.done)}/${formatCount(s.missing)} ảnh`, "loaderCircle");
      ui.syncBar.firstChild.style.width = `${s.missing ? Math.round((100 * s.done) / s.missing) : 0}%`;
    }
    ui.syncLabel.hidden = ui.syncBar.hidden = false;
    syncView.timer = setTimeout(pollSync, 700);
    return;
  }
  if (ui.syncLabel.hidden || !s) return;
  ui.syncBar.hidden = true;
  const ok = s.groups.length - s.failed.length, failed = list(s.failed);
  syncSay(ok
    ? `Đã tải về máy ${s.groups.length > 1 ? `${ok} danh mục` : s.group}: ${formatCount(s.total)} ảnh (vừa tải ${formatCount(s.downloaded)})${failed.length ? ` · chưa tải được: ${failed.join(", ")}` : ""}`
    : `Chưa tải được về máy: ${failed.join(", ")}. Kiểm tra mạng và mật khẩu app.`, ok ? "circleCheck" : "");
  tone(ui.syncLabel, failed.length ? "var(--destructive)" : "var(--emerald-700)");
  syncView.hide = setTimeout(() => { ui.syncLabel.hidden = true; }, 12000);
}

buildMain();
wire();
loadState().catch((e) => appendLog(e.message)).then(() => ui.loadProject());
setTimeout(checkUpdate, 3000);
fetch("/api/sync").then((r) => r.json()).then((r) => { if (r.running) { ui.syncLabel.hidden = false; pollSync(); } }).catch(() => {});
updateUsage();
setTimeout(refreshQuota, 2000);
setInterval(refreshQuota, 60 * 1000);
setInterval(checkUpdate, 6 * 3600 * 1000);
