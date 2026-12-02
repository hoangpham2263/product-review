// Product Review's page (served and proxied by core/tabs/shell-web.mjs under /s/<session>/): flex / grid layout in the regen-image look.
// The page logic of the web app (the old classic window and its src/mac/ui are gone); the work itself runs in PowerShell through src/mac/server.mjs.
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
// Category / collection names come from the stores (data, some in Vietnamese): shown in English, values untouched.
const CAT_EN = { "Áo": "Shirts", "Nội thất": "Furniture", "Cốc và bình": "Mugs & bottles", "Trang trí nhà cửa": "Home decor", "Phụ kiện": "Accessories", "Mũ": "Hats", "Đồ bếp": "Kitchenware", "Thể thao ngoài trời": "Outdoor sports", "Đồ thú cưng": "Pet supplies", "Quần đùi": "Shorts", "Đồ lót": "Underwear", "Đồng phục": "Uniforms", "Khác": "Other" };
const catName = (n) => CAT_EN[n] || n;
const mmss = (sec) => window.PRKit.mmss(sec); // kit ui.js mm:ss (PRKit is set by icons-bridge.js, loaded before this deferred script)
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
  p.onRemove = (fn) => { const x = el("button", "x", { type: "button", title: "Remove image" }); x.setAttribute("aria-label", "Remove image"); x.innerHTML = ico("x"); x.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); p.append(x); };
  return p;
}
// Number field = the kit's numbox (ui.js numbox(): span.numbox > input.input[type=number] + span.nbspin > button.up / .down). The kit's ONE delegated click handler steps
// the input (min / max / step) and fires input + change; here a change clamps + rounds the value and calls box.onchange (the same contract as before).
function numeric(min, max, value) {
  const tpl = document.createElement("template");
  tpl.innerHTML = window.PRKit.numbox({ value, min, max, step: 1 });
  const box = tpl.content.firstElementChild, input = box.querySelector("input"), btns = box.querySelectorAll(".nbspin button");
  const clamp = (v) => Math.max(box.min, Math.min(box.max ?? Infinity, Number.isFinite(v) ? Math.round(v) : box.min));
  Object.assign(box, { min, max });
  Object.defineProperty(box, "value", { get: () => clamp(Number(input.value)), set: (v) => { input.value = String(clamp(v)); } });
  Object.defineProperty(box, "enabled", { set: (on) => { input.disabled = !on; btns.forEach((x) => { x.disabled = !on; }); box.classList.toggle("disabled", !on); } });
  box.value = value;
  input.onchange = () => { box.value = box.value; }; // clamp first; box.onchange then fires once through the bubbling change event (kit click handler and typing alike)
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
  if (u.hostname === "local.invalid") return "Added product (no link)";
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
function openWindow(title, w, h) {
  const modal = el("div", "dialog-overlay");
  const win = el("div", "dialog-box prm");
  const bar = el("header");
  const close = el("button", "btn", { type: "button" });
  close.dataset.variant = "ghost"; close.dataset.size = "icon-sm"; close.setAttribute("aria-label", "Close"); close.title = "Close";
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
// Large dialog for content to inspect, compare or pick from (images, scenes, the image library): the shared PRPanel (openPreviewPanel) of ui.js, registered in the same stack as openWindow
// (so the action locks, Esc and paste work the same). view.media = the big column, view.body = the details column, view.bar = the sticky actions.
function openLargeWindow(title, opts = {}) {
  const h = PRPanel({ title, ...opts });
  const view = { h, media: h.media, body: h.content, bar: h.actions, win: h.root, closed: false, onClose: null, cancel: null, close: () => h.close() };
  h.cancel = () => (view.cancel || view.close)();
  h.onClose = () => { view.closed = true; stack.splice(stack.indexOf(view), 1); updateActionAvailability(); view.onClose?.(); };
  stack.push(view);
  updateActionAvailability();
  return view;
}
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
const TEXT_NAMES = { auto: "Auto", codex: "Codex", antigravity: "Antigravity CLI", claude: "Claude", muse: "Muse" };
const IMAGE_NAMES = { codex: "Codex", agent: "Claude (Flow)", "agent-agy": "Antigravity", "agent-agy-flow": "Antigravity (Flow)", muse: "Muse (experimental)" };
const cfg = { reviewAi: "auto", text: "codex", image: "codex", threads: 1, account: "" };
async function loadCfg() {
  try {
    const saved = await (await fetch("/api/run-settings")).json();
    modelInfo.claude = saved;
    // Viết review: auto = the image agent writes them (agent runs) / Codex (Codex run); an explicit AI writes them after the images (by the app)
    cfg.reviewAi = ["auto", "codex", "antigravity", "claude", "muse"].includes(saved.reviewAi) ? saved.reviewAi : "auto";
    cfg.text = cfg.reviewAi === "auto" ? "codex" : cfg.reviewAi;
    cfg.image = saved.imageBackend === "muse" && saved.museKey ? "muse" : saved.imageBackend === "agent" ? (saved.agentBackend === "antigravity" ? (saved.agyImages === "flow" ? "agent-agy-flow" : "agent-agy") : "agent") : "codex";
    // the server answers the effective Luồng (saved, else 1); the Codex run keeps its old default 2 until a value is saved (codexThreads)
    cfg.threads = Number.isInteger(Number(saved.threads)) && saved.threads >= 1 ? Number(saved.threads) : 1;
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
  // Page header: title + the run buttons of THIS session (sticky). App-wide Cập nhật / Tải lại and the pages (Cấu hình, Duyệt) live in the shell's topbar and session navigation. Tải về máy progress shows under it.
  const head = el("section", "page-header");
  const titleBox = el("div"); titleBox.append(el("h1", "", { text: "Product Review" }));
  const actions = el("div", "actions");
  // Tải về máy runs in the background (src/sync-source.ps1); its progress shows here, in the header, so work goes on.
  ui.syncLabel = label("", "muted");
  ui.syncBar = el("div", "progress");
  ui.syncBar.append(el("span"));
  ui.syncLabel.hidden = ui.syncBar.hidden = true;
  const sync = el("div", "pr-sync"); sync.append(ui.syncLabel, ui.syncBar);
  head.append(titleBox, actions);

  // Stat cards: queue size, progress of the run, state (read from what the page already knows; they change nothing).
  const stat = (key, text, iconPath) => { const t = statTile(text, iconPath); ui["stat" + key] = t.num; return t.el; };
  const stats = el("div", "cardgrid c3");
  stats.append(
    stat("Queue", "Links in queue", "link"),
    stat("Progress", "Images done", "circleCheck"),
    stat("State", "Status", "clock"),
  );

  // Link sản phẩm & ảnh (full width). Every setting lives in Cấu hình; this window only holds what is needed to RUN.
  const cardList = el("div", "card");
  const listHead = el("header"); listHead.append(el("h2", "", { text: "Product links & images" }));
  const listActions = el("div", "card-actions");
  ui.btnAdd = accent(small(button("Add products"))); ui.btnAdd.insertAdjacentHTML("afterbegin", ico("plus"));
  ui.btnBulk = small(button("Bulk import"));
  ui.btnClear = small(button("Clear all"));
  listActions.append(ui.btnAdd, ui.btnBulk, ui.btnClear);
  listHead.append(listActions);
  ui.flow = el("div", "qlist");
  const listBody = el("section", "flush"); listBody.append(ui.flow);
  cardList.append(listHead, listBody);

  // Run card: row 1 = Bắt đầu / Chạy tiếp / Dừng + status, row 2 = the four result and support buttons, then ONE read-only summary of what the
  // next run uses (click = Cấu hình) and the Codex token / quota lines (Codex only).
  const cardRun = el("div", "card"); ui.cardRun = cardRun;
  const runHead = el("header"); runHead.append(el("h2", "", { text: "Run" }));
  const runBody = el("section", "pad");
  ui.btnRun = button("Start", true);
  // Chạy tiếp: continues the last stopped / unfinished Flow run (Claude or Antigravity) with its own items, context and sign wording.
  ui.btnResume = button("Resume");
  ui.btnResume.disabled = true;
  ui.btnStop = button("Stop");
  ui.btnStop.disabled = true;
  ui.lblStatus = label("", "muted grow-10");
  // Bắt đầu / Chạy tiếp / Dừng sit in the sticky page header, always within reach; the status line stays in the Chạy card.
  const runKeys = el("div", "runkeys"); runKeys.append(ui.btnRun, ui.btnResume, ui.btnStop); actions.prepend(runKeys);
  const row1 = rowOf(ui.lblStatus);
  // In the order they are used: review the results, open them, then support. Cấu hình is in the header.
  ui.btnReview = button("Review & export"); ui.btnClearLog = button("Clear messages");
  const row2 = rowOf(ui.btnReview, ui.btnClearLog);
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
  const logHead = el("header"); logHead.append(el("h2", "", { text: "Progress & messages" }));
  ui.btnDetail = small(button("Details"));
  ui.btnDetail.title = "Show every detail line of the run";
  const logActions = el("div", "card-actions"); logActions.append(ui.btnDetail); logHead.append(logActions);
  const logBody = el("section", "pad");
  // always-visible run line: which feature runs (or ran last), for which project, since when, last step
  ui.runLine = label("", "muted");
  // ONE result line when a run ends (green done, amber partial / stopped, red failed): coloured left border, stays until the next run starts or Xóa thông báo
  ui.resultBox = el("div", "result"); ui.resultBox.hidden = true;
  setTimeout(refreshRunLine, 500);
  ui.bar = el("div", "progress");
  ui.bar.append(el("span"));
  ui.lblProgress = label("Add products and their images to start.");
  // the log shows only meaningful events (coloured status words / icons); the raw lines, nothing lost, are behind "Details"
  ui.logView = el("div", "logview");
  ui.txtLog = el("textarea", "text lograw", { readOnly: true });
  ui.txtLog.hidden = true;
  ui.btnDetail.onclick = () => { ui.showDetail = !ui.showDetail; ui.txtLog.hidden = !ui.showDetail; ui.logView.hidden = !!ui.showDetail; ui.btnDetail.textContent = ui.showDetail ? "Compact" : "Details"; };
  logBody.append(ui.runLine, ui.resultBox, ui.bar, ui.lblProgress, ui.logView, ui.txtLog);
  cardLog.append(logHead, logBody);

  const project = buildProjectCard(); ui.loadProject = project.load;
  // Chạy and Tiến trình side by side on a wide screen (two equal halves, same height), stacked on a narrow one.
  c.append(head, sync, stats, cardList, project.card, gridOf("runsplit", cardRun, cardLog));
}

// ----- log: clean view + raw details, and the result line -----
const NOISE = /Read run data|Run a tool command|View (the )?product image|View contact sheet|View images to build context|Check the project table|Write run temp file|^Working on:|Check browser tabs|Read (the )?(Flow )?page content|Wait for the page|Open (the )?Google Flow page|Open the web ?(page|site)|Click on|Type into|Press a key|Wait for Flow|Act on|Take a Flow screenshot|Capture the page|Read the (Flow )?page state|Upload reference images|Wait for pacing|Lock \/ unlock|Prepare the (image prompt|prompt to send)|Save product context|Get (a batch|the list|images)|View the image list|Antigravity (finished all steps|generates images?$)|(Claude|Antigravity) finished all steps|Run ended|Run stopped with an error|^Run: /;
const KEEP = /⚠|✖|Error|error|Started|Model in use|Item \d|Finished|retry|Error details|Context|Review|Split work/;
const isNoise = (line) => {
  const msg = line.replace(/^\S+\s+(\[[^\]]*\]\s*)?/, "");
  if (/^(Claude|Antigravity): /.test(msg)) return msg.length > 140 || /^(Claude|Antigravity): ([#*|>-]|\d+\.|-)/.test(msg); // the agent's long markdown summary stays under Chi tiết
  if (KEEP.test(msg) && !/Item \d+ · (Wait for pacing|Prepare the|Save product context)/.test(msg)) return false;
  return NOISE.test(msg) || /\(×\d+\)\s*$/.test(msg);
};
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
function paintLine(line) {
  const m = line.match(/^(\S+\s+(?:\[[^\]]*\]\s*)?)([\s\S]*)$/), head = m ? m[1] : "", body = m ? m[2] : line;
  const html = esc(head) + esc(body).replace(/(✔|Done|Finished)/g, (m) => '<b class="ok">' + (m === "✔" ? ico("circleCheck", "ic ic-mark") : m) + '</b>').replace(/(⚠|Stopped|Partly done|retry)/g, (m) => '<b class="warn">' + (m === "⚠" ? ico("triangleAlert", "ic ic-mark") : m) + '</b>').replace(/(✖|Error|error|Error details)/g, (m) => '<b class="bad">' + (m === "✖" ? ico("circleX", "ic ic-mark") : m) + '</b>').replace(/(Started|Model in use)/g, '<b class="info">$1</b>');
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
function updateStatus() { if (!run.active) setStatus(`Ready • ${countUrls()} products`); updateStats(); }
function updateStats() {
  if (!ui.statQueue) return;
  ui.statQueue.textContent = String(countUrls());
  ui.statProgress.textContent = run.total ? `${run.done}/${run.total}` : "0";
  ui.statState.textContent = run.active ? (run.stopped ? "Stopping" : "Running") : "Ready";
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
  if (scenes.some((s) => !s.ok) || products.some((p) => p.file && !p.ok)) return { text: "◑ Needs images", hint: "Could not read the images: attach them again.", color: "var(--amber-700)", image };
  if (products.some((p) => !p.scenes.length)) return { text: "◑ Needs images", hint: "An original image has no review image yet.", color: "var(--amber-700)", image };
  if (scenes.length) return { text: (products.length > 1 ? `◑ Queued · ${scenes.length} images` : scenes.length > 1 ? `◑ Queued · ${scenes.length} images` : "◑ Queued · 1 image"), color: "var(--muted-foreground)", image };
  return row.url.trim() ? { text: "◑ Needs images", hint: "No images yet: add the product images.", color: "var(--amber-700)", image: "" } : { text: "No link yet", color: "var(--muted-foreground)", image: "" };
}
// Each row's status label, so a run can update it without rebuilding the row (a rebuild reloads every thumbnail).
let statusOf = new WeakMap();
// State of every queue link in the newest agent run (Flow / Antigravity / Claude runs keep their links in the queue): done, running, partial, failed.
const normLink = (u) => String(u || "").trim().replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
function linkStage(l) {
  if (!l || l.state === "todo") return null;
  if (l.state === "done") return { text: `✔ Done · ${l.img} images · ${l.rev} reviews`, color: "var(--emerald-700)", link: true };
  if (l.state === "running") return { text: `◔ Running · ${l.img}/${l.total} images · ${l.rev}/${l.total} reviews`, color: "var(--primary)", link: true };
  if (l.state === "failed") return { text: `⚠ Incomplete · ${l.img}/${l.total} images`, hint: `Missing ${l.fail}/${l.total} images`, color: "var(--amber-700)", link: true };
  return { text: `⚠ Incomplete · ${l.img}/${l.total} images · ${l.rev}/${l.total} reviews`, color: "var(--amber-700)", link: true };
}
async function refreshLinkStates() {
  if (document.hidden) return; // also while a run goes: after a reload the rows get their state from the server (a row with a live stage of the local runner is skipped below)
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
    status.title = st.hint || "";
    tone(status, st.color);
  }
}
setInterval(refreshLinkStates, 4000);
// While a run goes ONLY the rows of the links it works on are locked (GET /api/run/active-links: the run's own copy of its links); every other row can be
// opened, edited or removed. keys = null while a run goes and the list is not known yet: every row waits until it is.
const runLinks = { keys: null, sig: "", run: "" };
const ROW_WHY = "Running — this product is used by the current run: wait for it to finish or click Stop to edit / remove it.";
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
  if (!state.rows.length) { ui.flow.innerHTML = window.PRKit.empty("layers", "No products yet. Click + Add products or Bulk import."); return; }
  ui.flow.replaceChildren(...state.rows.map((row, i) => {
    const card = el("div", "qrow");
    const st = row.stage ? { text: row.stage.text, color: row.stage.color } : rowStatus(row);
    const pic = picture("sm qpic");
    pic.set(rowStatus(row).image);
    // Wide enough for the longest stage ("◔ Đang tạo ảnh, lượt gửi 1/3").
    const status = label(st.text, "qstatus");
    status.title = st.hint || "";
    tone(status, st.color);
    statusOf.set(row, status);
    const open = small(button("View / edit")); open.insertAdjacentHTML("afterbegin", ico("pencil"));
    const remove = el("button", "btn", { type: "button" }); remove.dataset.variant = "outline"; remove.dataset.size = "icon-sm"; remove.setAttribute("aria-label", "Remove product"); remove.innerHTML = ico("x");
    remove.title = "Remove product";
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
      if (rowLocked(row)) return messageBox(ROW_WHY, "Running");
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
  if (rs.running && rs.running.length) return rs.running.map((r) => "Running: " + r.feature + (r.project ? " · " + r.project : "") + " · " + mmss(r.elapsed_s || 0) + (r.last_text ? " · " + r.last_text.replace(/\s+/g, " ").slice(0, 140) : ""));
  const l = rs.last;
  if (!l) return ["Idle: no run in progress"];
  const what = l.feature + (l.project ? " · " + l.project : ""), at = " at " + hhmm(l.updated || l.started);
  const result = l.status === "done" ? "done" : l.status === "stopped" ? "stopped" : "stopped with an error";
  return ["Idle · Last run: " + what + " · " + result + at + (l.status !== "done" && l.status !== "stopped" && l.error ? " (" + l.error.slice(0, 120) + ")" : "")];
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
    ui.lblProgress.textContent = pr && pr.label ? pr.label : (live.feature || "Running") + ": running · " + mmss(live.elapsed_s || 0);
    return;
  }
  if (ui.extProgress && rs.last && rs.last.mode !== "flow" && rs.last.kind !== "codex") {
    const pr = rs.last.progress || { total: 0, done: 0, label: (rs.last.feature || "") + ": " + mmss(rs.last.elapsed_s || 0) }, ok = rs.last.status === "done";
    ui.extProgress = false;
    setBar(ok ? 1 : pr.total > 0 ? pr.done : 0, ok || !(pr.total > 0) ? 1 : pr.total, false, rs.last.status === "failed", ok ? "done" : rs.last.status === "stopped" ? "warn" : "");
    ui.lblProgress.textContent = (pr.label || "").replace(/ · \d\d:\d\d.*$/, "") + (ok ? " • done" : rs.last.status === "stopped" ? " • stopped" : " • not finished");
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
  ui.btnReview.textContent = pending > 0 ? `Review & export (${pending})` : "Review & export";
  ui.btnReview.classList.toggle("accent", pending > 0);
}

// ----- product dialog: one row per product image, its review images beside it -----
// Small thumbnails only; clicking one opens it large. Each pair becomes one generated image.
function showImagePreview(path, title) {
  const view = openLargeWindow(title, { single: true });
  const photo = el("div", "pp-photo"), p = picture("pp-pic"); // the same picture box as the review preview: as large as the dialog allows
  p.set(path);
  photo.append(p); view.media.append(photo);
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
    const view = openLargeWindow("Pick review images from the image library", { wide: true });
    // Photos in the big column; danh mục, Mặc định, Tải về máy and the count in the details column.
    const groups = combo(); groups.classList.add("grow-12");
    // Mặc định: the picker opens on this danh mục next time (and loads it at once).
    const isDefault = checkbox("Default");
    isDefault.input.disabled = true;
    const sync = button("Download to this computer");
    sync.insertAdjacentHTML("beforeend", ico("chevronDown"));
    const count = label("", "muted grow-14");
    const note = label("");
    tone(note, "var(--destructive)");
    // Background loading shows on a thin bar along the top of the grid: running while the library listing loads,
    // then filling as the thumbnails arrive.
    const loadBar = el("div", "progress");
    loadBar.append(el("span"));
    loadBar.hidden = true;
    const grid = el("div", "box flowgrid");
    const add = button("Add", true), cancel = button("Cancel");
    add.disabled = true;
    view.bar.append(add, cancel);
    view.media.append(grid); view.body.append(field("Review image category", groups), isDefault, sync, count, loadBar, note);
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
      if (!groups.value) { count.textContent = "Choose a category to see its images."; add.disabled = true; return; }
      add.disabled = !picked.size;
      if (loading) { count.textContent = `${picked.size ? `${picked.size} selected · ` : ""}Loading images ${thumbs.done}/${thumbs.total} (${percent}%)`; return; }
      if (listing) { count.textContent = files.length ? `${files.length} images on this computer · loading the image library list…` : "Loading the list…"; return; }
      if (summary) { count.textContent = summary; return; }
      const local = files.filter((f) => f.local).length;
      count.textContent = files.length ? `${picked.size} / ${files.length} selected · ${local} images on this computer` : "This category has no images yet.";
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
        const more = el("button", "btn more", { text: "Show more", type: "button" });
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
      const next = await api("sourceFiles", { group }).catch(() => ({ Files: files, Error: "Could not reach the image library (network). Showing the images on this computer." }));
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
      note.textContent = (await startSync(names)) ? "Downloading in the background, see the top bar for progress. You can keep working." : "A download to this computer is already running, wait for it to finish and click again.";
    };
    sync.onclick = () => dropMenu(sync, [
      { text: "Selected category", disabled: !groups.value, onClick: () => runSync([groups.value]) },
      { text: `All categories (${all.length})`, onClick: () => runSync(all) },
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
      busy(true); count.textContent = missing.length ? `Downloading ${missing.length} selected images…` : "Adding…";
      try {
        const fetched = missing.length ? list(await api("sourcePick", { group: groups.value, files: missing.map(({ name, md5, url }) => ({ name, md5, url })) })) : [];
        result = [...chosen.filter((f) => f.local).map((f) => f.local), ...fetched];
        state.group = groups.value;
        busy(false);
        view.close();
      } catch { count.textContent = "Could not download the selected images. Check your network and try again."; busy(false); }
    };
    Promise.all([api("groups", { local: false }), api("sourceDefault").catch(() => "")]).then(([g, saved]) => {
      all = list(g);
      defaultGroup = saved || "";
      groups.setItems(["", ...all], ["Choose a category…", ...all.map(catName)]);
      groups.value = all.includes(defaultGroup) ? defaultGroup : "";
      showDefault();
      load();
      if (!all.length) { count.textContent = "No category is enabled."; sync.disabled = true; }
    }).catch(() => { count.textContent = "Could not load the category list."; });
  });
}

// ----- Quét web: Claude opens a shop website, reads its menu and takes the products with their main image into the web's PROJECT
// (workspace/projects/<id>/products.csv, docs/scan-prompt.md, /api/scan/*): a web already scanned only gets its new products;
// "Import to list" opens Nhập hàng loạt on that table -----
function showScanDialog() {
  const view = openWindow("Scan website", 760, 480);
  const hint = label("The AI opens the website in the app's own Chrome, reads the menu, collects the products and the main image of each collection, then saves them to that website's project (products.csv for Bulk import, column used = F; a link switches to T once it has run). Scanning a website again only adds new products.");
  const siteBox = el("input", "text", { value: "", placeholder: "https://ten-shop.com" });
  const projectBox = combo(["", ]);
  const log = el("textarea", "text mono");
  log.readOnly = true; log.wrap = "off"; log.rows = 10;
  const status = label("", "pre");
  const openDir = button("Open folder");
  const toImport = button("Import to list");
  const start = button("Start scan", true);
  const stop = button("Stop");
  const close = button("Close");
  const form = gridOf("scan-form", field("Website home page link", siteBox), field("Or pick an existing project", projectBox));
  const foot = el("footer", "dlg-foot"); start.style.order = "2"; stop.style.order = "2"; close.style.order = "2";
  const gap = el("span"); gap.style.flex = "1 1 auto"; gap.style.order = "1";
  foot.append(openDir, toImport, gap, start, stop, close);
  view.body.append(hint, form, log, status); view.setFoot(foot);
  openDir.hidden = toImport.hidden = true; stop.disabled = true;
  let timer = null, scan = null, startedAt = 0;
  const say = (text, color = "") => { tone(status, color); status.textContent = text; };
  // Quét web uses the main runner (one run per window, the server refuses it during Bắt đầu): the button says so instead of failing on click.
  const setBusy = (on) => { start.disabled = on || run.active; start.title = !on && run.active ? "Running — Scan website uses the main runner (one run at a time): wait for the image run to finish or click Stop." : ""; stop.disabled = !on; siteBox.readOnly = on; projectBox.disabled = on; };
  setBusy(false);
  // The link, "Max" and the project picked last time come back (saved per window); a scan that is running shows its own link.
  let known = [];
  const rememberScan = () => fetch("/api/run-settings", { method: "POST", body: JSON.stringify({ scanSite: siteBox.value.trim(), scanProject: projectBox.value }) }).catch(() => {});
  const savedScan = fetch("/api/run-settings").then((x) => x.json()).then((s) => { if (s.scanSite) siteBox.value = s.scanSite; return s.scanProject || ""; }).catch(() => "");
  api("projects").then(async (all) => {
    known = list(all);
    projectBox.setItems(["", ...known.map((p) => p.id)], ["Choose a project…", ...known.map((p) => `${p.name || p.id} (${p.products} products)`)]);
    const wantProject = await savedScan;
    if (wantProject && known.some((p) => p.id === wantProject)) projectBox.value = wantProject;
  }).catch(() => {});
  projectBox.onchange = () => {
    const p = known.find((x) => x.id === projectBox.value);
    if (p) { siteBox.value = p.site; }
    rememberScan();
  };
  siteBox.onchange = rememberScan;
  const poll = async () => {
    const st = await fetch("/api/scan/status").then((x) => x.json()).catch(() => null);
    if (!st) return;
    if (st.other_active) { setBusy(false); start.disabled = true; say("Another AI run (image generation) is in progress. Wait for it to finish, then scan.", "var(--amber-700)"); return; }
    if (!st.scan_run) return;
    if (!startedAt) startedAt = Date.now() - (st.elapsed_s || 0) * 1000;
    scan = st.scan || scan;
    log.value = list(st.tail).join("\n"); log.scrollTop = log.scrollHeight;
    const rows = scan?.rows ?? 0;
    if (st.active) { setBusy(true); say(`Scanning… ${since(startedAt)} · ${rows} products saved\n${st.last_text || ""}`.trim(), "var(--primary)"); return; }
    clearInterval(timer); timer = null; setBusy(false);
    const ok = st.status === "done";
    if (rows) { openDir.hidden = toImport.hidden = false; }
    const merge = scan && scan.added !== undefined ? ` (${scan.added} new, ${scan.already_known} already known)` : "";
    say(ok ? `Scan finished: ${rows} products in the project${merge}.\n${scan?.csv || ""}` : `Scan stopped${st.error ? ": " + st.error : ""}. The project has ${rows} products${merge}.${scan?.csv ? "\n" + scan.csv : ""}`, ok ? "var(--emerald-700)" : "var(--destructive)");
  };
  const watch = () => { if (!timer) timer = setInterval(poll, 1500); poll(); };
  start.onclick = async () => {
    if (run.active) return say("A run is in progress in the main window. Wait for it to finish, then scan.", "var(--amber-700)");
    const site = siteBox.value.trim();
    if (!site) return say("Paste the home page link of the website to scan.", "var(--destructive)");
    openDir.hidden = toImport.hidden = true; log.value = ""; scan = null; startedAt = Date.now();
    const r = await fetch("/api/scan/run", { method: "POST", body: JSON.stringify({ site }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) return say(body.error || "Could not start the scan.", "var(--destructive)");
    setBusy(true); say("Starting…", "var(--primary)"); watch();
  };
  // Quét web dialog: Dừng stops this scan (the Dự án card has its own Dừng buttons for the light and main runs)
  stop.onclick = async () => { stop.disabled = true; say("Stopping…", "var(--primary)"); await fetch("/api/scan/stop", { method: "POST" }).catch(() => {}); };
  openDir.onclick = () => scan?.dir && api("openPath", { path: scan.dir });
  toImport.onclick = () => { if (!scan?.csv) return; view.close(); showBulkDialog({ csv: scan.csv }); };
  // Closing the dialog leaves a running scan running; opening it again picks it up.
  view.onClose = () => { if (timer) { clearInterval(timer); timer = null; } };
  view.cancel = close.onclick = () => view.close();
  fetch("/api/scan/status").then((x) => x.json()).then((st) => { if (st?.scan_run && st.active) { siteBox.value = st.scan?.site || ""; watch(); } else if (st?.other_active) poll(); }).catch(() => {});
  siteBox.focus();
}

// ----- Dự án (a card of the session page): the project this session was opened for (menu "Mở dự án" opens it, nothing else switches it): its menu,
// product links, images, the used flag and the review number last
// seen on each product page. "Scan for updates" only adds new products (/api/scan/*); "Update review counts" has Claude read the number every
// product page shows (READ ONLY, docs/reviews-count-prompt.md, /api/project/reviews/*); "Import to list" imports the used = F rows -----
function buildProjectCard() {
  const card = el("div", "card"), cardHead = el("header"), body = el("section", "pad"), foot = el("footer", "stack");
  const content = el("div", "stack"); // everything below the title: shown only when the session has a project
  const title = el("h2", "", { text: "Project" }), tools = el("div", "card-actions");
  const fmtStamp = (s) => (s ? `${s.slice(5, 7)}-${s.slice(8, 10)} ${s.slice(11, 16)}` : "never");
  const projectLine = label("", "muted"); // only the hint "no project in this session"; the project itself is the card title
  // "Thêm web mới" (showScanDialog) is opened from the sidebar menu "Mở dự án" only
  const catLabel = label("Collection");
  const catBox = combo();
  const countLabel = label("", "muted push");
  const tbody = el("tbody"), tableBox = el("div", "tablewrap box");
  { const table = el("table", "table"), thead = el("thead"), tr = el("tr");
    tr.append(...["Product", "Collection", "Review", "Checked"].map((t, i) => el("th", i === 2 ? "r" : "", { text: t })));
    thead.append(tr); table.append(thead, tbody); tableBox.append(table); }
  const status = label("", "pre"); status.hidden = true; // the card footer line (.status-text[data-state] through tone()); shown while it has a message
  const stats = {};
  // The project numbers are one calm line (the big tiles above already show the run); same three numbers as before.
  const tiles = el("div", "statline");
  for (const [key, text] of [["products", "Product"], ["reviewed", "Reviews checked"], ["queued", "In queue"]]) { const n = el("strong", "", { text: "0" }), item = el("span", "statitem"); item.append(el("span", "muted", { text: text }), n); stats[key] = n; tiles.append(item); }
  // Review statistics next to the counters: products without a review, products by the star of their average rating, total reviews and the overall average.
  // A product only has a number of reviews and ONE average (not a count per star), so a "N stars" count is products whose rounded average is N. Click = filter the list.
  let reviewFilter = "";
  const reviewLine = el("div", "statline revstats");
  const prepLine = label("", "muted small"); // inside the Chuẩn bị trước card: "X sẵn sàng · Y chưa chuẩn bị"
  // Luồng for the next action of this card (Thêm vào hàng chờ, Chuẩn bị trước, Gắn nhãn kho ảnh: that many runs at once; Quét cập nhật, Cập nhật số review: that many tabs
  // at once). Remembered per window (projectThreads); edited ONLY here (first value = Threads of Settings).
  const runThreads = numeric(1, undefined, cfg.threads || 1);
  runThreads.title = "Runs at the same time for Add to queue, Prepare ahead, Tag image library (several runs at once) and tabs for Scan for updates, Update review counts; 1 or more, no upper limit. Default = Threads in Settings.";
  const thr = () => Math.max(1, Math.round(Number(runThreads.value)) || 1);
  // Two SEPARATE groups, each with its own numbers (remembered per session) and its own button; labels above the boxes.
  const queueCount = numeric(1, 200, 10);
  queueCount.title = "Products to add to the queue (by the selected collection, fewest reviews first), 1-200";
  const sceneCount = numeric(1, 4, 2);
  sceneCount.title = "Different context images per product when adding to the queue, 1-4. Taken first from the prepared store (rows with at least this many images), the AI picks the rest.";
  const queueBtn = button("Add to queue");
  queueBtn.title = "Products with the fewest reviews first (review count not checked = 0).";
  // retry the products skipped earlier because no scene fitted (their skipped row is replaced); off by default, remembered per session
  const prepCount = numeric(0, 500, 50);
  prepCount.title = "Products the AI prepares this time, 0 = all remaining products (by collection, fewest reviews first)";
  const prepScenes = numeric(1, 4, 4);
  prepScenes.title = "Context images prepared per product, 1-4. Best left at 4: Add to queue can use any number from 1 to 4 from the same row.";
  const prepBtn = button("Prepare ahead");
  prepBtn.title = "Picks context images ahead for the project's unprepared products (by collection) and saves them to the prepared store, fewest reviews first; the queue is not touched. Next time Add to queue takes them straight from this store.";
  const scanBtn = button("Scan for updates");
  const reviewsBtn = button("Update review counts");
  const stop = button("Stop");
  for (const b of [scanBtn, reviewsBtn, stop]) small(b);
  const stopMain = small(button("Stop")); stopMain.hidden = true;
  // the scene library tag index (shared by every project): state line + its own button on the last row
  const indexLine = label("", "muted small nowrap"); indexLine.hidden = true;
  const indexBtn = button("Tag image library"); indexBtn.hidden = true; // dormant: no tagging step in the flow
  indexBtn.title = "The AI looks at each library image ONCE (on a contact sheet) and tags it: place, people, light, empty wall space, which product types it suits. Prepare ahead and Add to queue use these tags to look at only the best-fitting images. Only untagged images are tagged; works while Start is running.";
  const toolbar = rowOf(catLabel, catBox, countLabel);
  // two equal cards: fields in ONE row, the option switch, the action at the card footer
  // Compact action card: title and its button on one line, the fields and the option below; no footer band.
  const subCard = (name, fields, option, action) => { const c = el("div", "card subcard"), h = el("header", "subhead"), b = el("section", "pad"); h.append(el("h2", "", { text: name }), action); const fr = rowOf(...fields); fr.classList.add("fields"); b.append(...[fr, option].filter(Boolean)); c.append(h, b); return c; };
  const queueCard = subCard("Add to queue", [field("Products", queueCount), field("Context images / product", sceneCount)], null, queueBtn);
  const prepCard = subCard("Prepare ahead", [field("Products (0 = all)", prepCount), field("Context images / product", prepScenes)], prepLine, prepBtn);
  const toolbar2 = rowOf(label("Threads"), runThreads); // same shape as the Danh mục row on the left: label and control on one line
  tools.append(scanBtn, reviewsBtn, stop, stopMain);
  cardHead.append(title, tools);
  // Two columns on a wide screen (7 : 5): the product list on the left, Luồng and the two actions on the right; stacked on a narrow one.
  content.append(tiles, reviewLine, gridOf("projsplit", gridOf("projcol", toolbar, tableBox), gridOf("projcol", toolbar2, gridOf("cardgrid", queueCard, prepCard))));
  foot.append(status, rowOf(indexLine, indexBtn));
  body.append(projectLine, content); card.append(cardHead, body, foot);
  // each pair is remembered separately (this session's run-settings); the buttons read only their own boxes
  // the window's saved picks: project, its category come back when the card loads; choose waits for them
  let savedPick = { category: "" };
  const settingsReady = fetch("/api/run-settings").then((x) => x.json()).then((s) => {
    savedPick = { category: s.lastCategory || "" };
    runThreads.value = s.projectThreads || s.threads || 1;
    if (s.queueCount) queueCount.value = s.queueCount; if (s.queueScenes) sceneCount.value = s.queueScenes;
    if (s.prepCount !== undefined) prepCount.value = s.prepCount; if (s.prepScenes) prepScenes.value = s.prepScenes;
    refreshPrepared();
  }).catch(() => {});
  const remember = () => fetch("/api/run-settings", { method: "POST", body: JSON.stringify({ queueCount: queueCount.value, queueScenes: sceneCount.value, prepCount: prepCount.value, prepScenes: prepScenes.value, projectThreads: thr(), lastProject: current, lastCategory: catBox.value }) }).catch(() => {});
  runThreads.onchange = remember;
  queueCount.onchange = remember; prepCount.onchange = remember; prepScenes.onchange = remember;
  sceneCount.onchange = () => { remember(); refreshPrepared(); }; // the footer counts the prepared rows the queue can use with THIS number of scenes

  // Two kinds of run can go at once: the main runner (scan / review count / the Flow run of Bắt đầu) and the LIGHT runner (queue, prep: no browser).
  let current = "", data = null, timer = null, runningMain = "", runningLight = "", startedAt = 0, lightStarted = 0, ticks = 0, otherActive = false, otherLight = false, prepText = "", fastNote = "", orderActive = false, orderWasActive = false;
  const syncFoot = () => { foot.hidden = !data || (status.hidden && !indexLine.textContent.trim()); };
  const say = (text, color = "") => { tone(status, color); status.textContent = text; status.hidden = !text; syncFoot(); };
  const KIND = { scan: "Scanning for updates", reviews: "Reading review counts on the product pages", queue: "Adding products to the queue (picking context images for each product)", prep: "Preparing context images ahead for the products", index: "Tagging the image library (the AI looks at contact sheets, once per image)" };
  const refreshButtons = () => {
    const has = !!data, mainBusy = !!runningMain, lightBusy = !!runningLight;
    const WHY_MAIN = "Another run is using the main runner (one run at a time, same browser): wait for it to finish or click Stop.", WHY_LIGHT = "Another light run is in progress (queue / prepare / tagging / image-run workers): wait for it to finish or click Stop.";
    const tip = (b, why, extra = "") => { if (b._t0 === undefined) b._t0 = b.title || ""; b.title = b.disabled ? why : b._t0 + extra; };
    const sharing = " (running together with another run: sharing the AI quota)";
    // run.active: the main window's Bắt đầu (Codex too) holds the main runner; the server refuses scan / review count meanwhile
    scanBtn.disabled = mainBusy || otherActive || run.active || !has;
    reviewsBtn.disabled = mainBusy || otherActive || run.active || !has || !data.rows.length;
    tip(scanBtn, WHY_MAIN); tip(reviewsBtn, WHY_MAIN);
    // One run look: the card gets the sliding bar, the button of the running action spins and says "Đang …"
    card.classList.toggle("is-running", mainBusy || lightBusy || orderActive);
    for (const [b, on, busyText] of [[scanBtn, runningMain === "scan", "Scanning for updates…"], [reviewsBtn, runningMain === "reviews", "Updating review counts…"], [queueBtn, runningLight === "queue" || orderActive, "Adding to the queue…"], [prepBtn, runningLight === "prep", "Preparing ahead…"], [indexBtn, runningLight === "index", "Tagging…"]]) {
      if (b._idle === undefined) b._idle = b.textContent;
      b.classList.toggle("is-running", on); b.textContent = on ? busyText : b._idle;
    }
    // queue / prep need no browser: only another LIGHT run blocks them, never the main Bắt đầu run
    queueBtn.disabled = orderActive || (lightBusy && runningLight === "queue") || !has || !data.rows.length;
    prepBtn.disabled = lightBusy || otherLight || !has || !data.rows.length;
    indexBtn.disabled = lightBusy || otherLight || orderActive;
    tip(queueBtn, "Another add-to-queue command is in progress.");
    tip(prepBtn, WHY_LIGHT, run.active || otherActive ? sharing : ""); tip(indexBtn, WHY_LIGHT, run.active || otherActive ? sharing : "");
    runThreads.enabled = !lightBusy; queueCount.enabled = !lightBusy; sceneCount.enabled = !lightBusy; prepCount.enabled = !lightBusy; prepScenes.enabled = !lightBusy;
    stop.disabled = !(mainBusy || lightBusy || orderActive); stop.hidden = stop.disabled;
    // each Dừng says what it stops; with two runs at once (main + light) there are two buttons
    const FEAT = { scan: "Scan website", reviews: "Update review counts", queue: "Add to queue", prep: "Prepare ahead", index: "Tag image library" };
    stop.textContent = "Stop" + (runningLight ? " " + FEAT[runningLight] : orderActive ? " Add to queue" : mainBusy ? " " + FEAT[runningMain] : "");
    stopMain.hidden = !(mainBusy && (lightBusy || orderActive));
    stopMain.textContent = mainBusy ? "Stop " + FEAT[runningMain] : "Stop";
  };
  const idleText = () => "";
  let inQueue = 0;
  // Products by their NUMBER of reviews (checked products only); a chip filters the list.
  const REVIEW_RANGES = [["1-5", 1, 5], ["6-10", 6, 10], ["11-25", 11, 25], ["26-50", 26, 50], ["51-100", 51, 100], ["100+", 101, Infinity]];
  const reviewsOf = (r) => parseInt(r.reviews_count, 10) || 0;
  const inRange = (r, lo, hi) => !!r.reviews_checked_at && reviewsOf(r) >= lo && reviewsOf(r) <= hi;
  const paintReviewStats = () => {
    const st = data?.project?.review_stats;
    reviewLine.hidden = !st;
    if (!st) { reviewLine.replaceChildren(); return; }
    const chip = (key, text, n) => { const b = el("button", "statchip", { type: "button" }); b.dataset.f = key; b.setAttribute("aria-pressed", String(reviewFilter === key)); b.append(el("span", "muted", { text }), el("strong", "", { text: String(n) })); b.title = reviewFilter === key ? "Clear filter" : "Show only these products"; b.onclick = () => { reviewFilter = reviewFilter === key ? "" : key; paintReviewStats(); renderTable(); }; return b; };
    const plain = (text, v) => { const i = el("span", "statitem"); i.append(el("span", "muted", { text }), el("strong", "", { text: String(v) })); return i; };
    const kids = [chip("none", "No reviews", st.none)];
    if (st.unchecked) kids.push(chip("unchecked", "Not checked", st.unchecked));
    for (const [key, lo, hi] of REVIEW_RANGES) { const n = list(data.rows).filter((r) => inRange(r, lo, hi)).length; if (n || reviewFilter === key) kids.push(chip(key, key + " reviews", n)); }
    kids.push(plain("Total reviews", Number(st.total_reviews).toLocaleString("en-US")), plain("Average rating", st.average == null ? "—" : String(st.average).replace(".", ",")));
    reviewLine.replaceChildren(...kids);
  };
  const paintStats = () => {
    paintReviewStats();
    stats.products.textContent = data ? data.project.products : 0;
    stats.reviewed.textContent = data ? data.project.with_reviews : 0; stats.queued.textContent = inQueue;
    prepLine.textContent = prepText; prepLine.hidden = !prepText;
  };
  // "Đã chuẩn bị: X sẵn sàng / Y sản phẩm" for the selected project and the category filter.
  const refreshPrepared = async () => {
    if (!current) { prepText = ""; return; }
    const q = new URLSearchParams({ project: current, category: catBox.value, scenes: String(sceneCount.value) });
    const r = await fetch("/api/project/prepared?" + q).then((x) => x.json()).catch(() => null);
    prepText = r && !r.error ? `${r.ready_usable} ready · ${r.to_prepare} not prepared` : "";
    inQueue = r && !r.error ? r.in_queue : 0; paintStats();
    if (!runningMain && !runningLight && !otherActive && !otherLight && data) say(idleText(), "");
  };
  // "Kho ảnh: N ảnh · M đã gắn nhãn" (src/scan.ps1 scene-index-status through /api/library/index)
  const refreshIndex = async () => {
    const r = await fetch("/api/library/index").then((x) => x.json()).catch(() => null);
    if (!r || r.error) { indexLine.textContent = "Image library: could not read the image count" + (r && r.error ? " (" + r.error + ")" : ""); return; }
    const left = Math.max(0, (r.photos || 0) - (r.indexed || 0));
    indexLine.textContent = r.offline ? `Image library: ${r.indexed} images tagged (could not reach the library to count the total)` : `Image library: ${r.photos} images · ${r.indexed} tagged` + (left ? ` · ${left} untagged` : " · all tagged");
  };



  const renderTable = () => {
    if (!data) { tbody.replaceChildren(); countLabel.textContent = ""; return; }
    const cat = catBox.value;
    // fewest reviews first (a product never checked counts as 0); ties keep the table order: the same order the queue and Chuẩn bị trước take products in
    const reviews = (r) => (r.reviews_checked_at ? parseInt(r.reviews_count, 10) || 0 : 0);
    const rows = data.rows.map((r, i) => [r, i]).filter(([r]) => !cat || r.collection === cat).filter(([r]) => !reviewFilter || (reviewFilter === "none" ? r.reviews_checked_at && !(parseInt(r.reviews_count, 10) > 0) : reviewFilter === "unchecked" ? !r.reviews_checked_at : (() => { const g = REVIEW_RANGES.find((x) => x[0] === reviewFilter); return !!g && inRange(r, g[1], g[2]); })())).sort((a, b) => reviews(a[0]) - reviews(b[0]) || a[1] - b[1]).map(([r]) => r);
    countLabel.textContent = `${rows.length}/${data.rows.length} products`;
    tbody.replaceChildren(...rows.map((r) => {
      const line = el("tr");
      const name = el("td");
      if (/^https?:\/\//i.test(r.url || "")) { const link = el("a", "plink", { text: r.title || r.url, title: "Open product in a new tab" }); link.href = r.url; link.target = "_blank"; link.rel = "noopener noreferrer"; name.append(link); } else { name.textContent = r.title || r.url; name.title = r.url; }
      const group = el("td", "dim", { text: catName(r.collection), title: catName(r.collection) });
      const count = el("td", "r", { text: r.reviews_checked_at ? r.reviews_count : "—", title: r.reviews_checked_at ? "" : "Not checked" });
      const when = el("td", "dim", { text: r.reviews_checked_at ? fmtStamp(r.reviews_checked_at) : "" });
      line.append(name, group, count, when);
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
    catBox.setItems(["", ...names], ["All collections", ...names.map((n) => `${catName(n)} (${count(n)})`)]);
    catBox.value = names.includes(keep) ? keep : "";
  };

  const choose = async (id, quiet = false) => {
    current = id;
    try {
      data = id ? await api("projectRows", { id }) : null;
      if (data) { data.rows = list(data.rows); data.menu = list(data.menu); try { const c = await fetch("/api/project/counts?project=" + encodeURIComponent(id)).then((x) => x.json()); if (!c.error) { data.project.products = c.products; } } catch {} }
    } catch (e) { data = null; say(e.message, "var(--destructive)"); }
    title.textContent = data ? `${data.project.name} · ${data.project.site}` : "Project";
    projectLine.textContent = data ? "" : id ? "Could not read the project." : "This session has no project: open one with Open project.";
    projectLine.hidden = !!data; content.hidden = !data; tools.hidden = !data; syncFoot(); paintStats();
    fillCategories(); renderTable(); refreshButtons();
    if (data) { if (!quiet && !runningMain && !runningLight) say(idleText(), ""); refreshPrepared(); }
  };

  // One poll for the two runners: /api/agent/status (scan, review count, the Flow run) and /api/light/status (queue, prep).
  const poll = async () => {
    const [st, lt, od] = await Promise.all([fetch("/api/agent/status").then((x) => x.json()).catch(() => null), fetch("/api/light/status").then((x) => x.json()).catch(() => null), fetch("/api/project/queue/order").then((x) => x.json()).catch(() => null)]);
    if (!st || !lt) return;
    orderActive = !!(od && od.active);
    await refreshRunLine();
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
      let text = ok ? "Done." : `Run stopped${lt.error ? ": " + lt.error : ""}.`;
      const tag = "[" + (kind === "queue" ? "Add to queue" : kind === "index" ? "Tag image library" : "Prepare ahead") + (data && kind !== "index" ? " · " + data.project.name : "") + "] ";
      if (kind === "queue") {
        // the session's own numbers: the order (links of this project in THIS window's urls.txt) and the run's own last text
        await reloadQueueRows().catch(() => {});
        const od2 = await fetch("/api/project/queue/order").then((x) => x.json()).catch(() => null);
        if (od2 && od2.line) { text = od2.line + (od2.message ? "\n" + od2.message : ""); ok = od2.state === "done" || (!od2.active && lt.status === "done" && od2.added >= od2.total); }
        else text = (lt.status === "done" ? "Add to queue finished." : "Add to queue stopped" + (lt.error ? ": " + lt.error : ".")) + (lt.last_text ? "\n" + lt.last_text : "");
      } else if (kind === "index") { await refreshIndex(); text = (ok ? "Tagging finished. " : `Tagging stopped${lt.error ? ": " + lt.error : ""}. Images already tagged are kept. `) + indexLine.textContent;
      } else { text = (ok ? "Prepare finished." : `Prepare stopped${lt.error ? ": " + lt.error : ""}. What was already prepared stays in the store.`); }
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
      let text = ok ? "Done." : `Run stopped${st.error ? ": " + st.error : ""}.`;
      if (kind === "scan") {
        const ss = await fetch("/api/scan/status").then((x) => x.json()).catch(() => null);
        const sc = ss?.scan;
        if (sc) text = `${ok ? "Scan finished" : "Scan stopped"}: ${sc.rows} products in the project (${sc.added ?? 0} new, ${sc.already_known ?? 0} already known).${ok ? "" : st.error ? " " + st.error : ""}`;
      } else if (ok) text = (st.fast && st.last_text) || "Review counts updated.";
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
    } else if (st.active && !mainNow) say("Another AI run (image generation) is in progress. Scan and Update review counts wait for it; Prepare ahead and Add to queue still work.", "var(--amber-700)");
    // Thêm vào hàng chờ order: its live line wins over the run text; when it ends, the main list is reloaded and the result shown once
    if (od && od.active) { say(od.line + (runningLight ? "\n" + (lt.last_text || "") : ""), "var(--primary)"); orderWasActive = true; }
    else if (orderWasActive && od) { orderWasActive = false; await reloadQueueRows().catch(() => {}); refreshPrepared(); say((od.line || "") + (od.message ? "\n" + od.message : ""), od.state === "done" ? "var(--emerald-700)" : "var(--amber-700)"); }
    refreshButtons();
    if (!st.active && !lt.active && !runningMain && !runningLight && !orderActive && timer) { clearInterval(timer); timer = null; }
  };
  const watch = () => { if (!timer) timer = setInterval(poll, 2000); poll(); };
  const begin = async (url, body, kind, failText) => {
    const isLight = kind === "queue" || kind === "prep" || kind === "index";
    if (!isLight && run.active) return say("A run is in progress in the main window. Wait for it to finish, then run.", "var(--amber-700)");
    const r = await fetch(url, { method: "POST", body: JSON.stringify({ ...body, threads: thr() }) });
    const answer = await r.json().catch(() => ({}));
    if (!r.ok) return say(answer.error || failText, "var(--destructive)");
    if (answer.finished) { await reloadQueueRows().catch(() => {}); refreshPrepared(); refreshButtons(); return say(answer.message || "Done.", "var(--emerald-700)"); }
    ticks = 0;
    if (isLight) { runningLight = kind; lightStarted = Date.now(); } else { runningMain = kind; startedAt = Date.now(); }
    refreshButtons(); say("Starting…", "var(--primary)"); watch();
  };

  scanBtn.onclick = () => { if (data) begin("/api/scan/run", { site: data.project.site }, "scan", "Could not start the scan."); };
  reviewsBtn.onclick = () => { if (data) begin("/api/project/reviews/run", { project: current }, "reviews", "Could not start updating review counts."); };
  // Thêm vào hàng chờ: first the READY products of the prepared store go into the queue instantly (no agent); Claude only picks scenes for the shortfall.
  // It never starts image creation and writes no review text.
  queueBtn.onclick = async () => {
    if (!data) return;
    if (sceneCount.value === 0) {
      // No scenes wanted: add the first N products of the table (same filters) straight into the queue, no Claude run. The queue writes are mutex-guarded,
      // so this is safe while Bắt đầu runs.
      queueBtn.disabled = true; say("Adding to the queue…", "var(--primary)");
      const r = await fetch("/api/project/queue/direct", { method: "POST", body: JSON.stringify({ project: current, category: catBox.value, count: queueCount.value }) });
      const answer = await r.json().catch(() => ({}));
      refreshButtons();
      if (!r.ok) return say(answer.error || "Could not add to the queue.", "var(--destructive)");
      await reloadQueueRows().catch(() => {});
      return say(`Added ${answer.added} products (no context images). See the list in the main window.`, "var(--emerald-700)");
    }
    queueBtn.disabled = prepBtn.disabled = true; say("Taking from the prepared store…", "var(--primary)");
    const r = await fetch("/api/project/queue/run", { method: "POST", body: JSON.stringify({ project: current, category: catBox.value, count: queueCount.value, scenes: sceneCount.value, threads: thr() }) });
    const a = await r.json().catch(() => ({}));
    if (!r.ok) { refreshButtons(); say(a.error || "Could not add to the queue.", "var(--destructive)"); return; }
    await reloadQueueRows().catch(() => {});
    const got = a.from_prepared || 0, need = a.needs_claude || 0, dropNote = (a.dropped || []).length ? ` (${a.dropped.length} prepared rows are no longer valid and went back to "not prepared")` : "";
    fastNote = `Took ${got} from the prepared store, ${need} still need ${taskAi("queueAgent")} to pick${dropNote}.`;
    refreshPrepared();
    if (need <= 0 || a.finished) { refreshButtons(); say(a.message ? (got ? `Took ${got} products from the prepared store${dropNote}. ` : "") + a.message : `Took ${got} products from the prepared store, no need for ${taskAi("queueAgent")}${dropNote}. See the list in the main window.`, got ? "var(--emerald-700)" : "var(--amber-700)"); return; }
    // the rest is an order of this window: it fills from the stock while Chuẩn bị trước runs, then Claude picks the remainder by itself
    orderActive = true; orderWasActive = true; ticks = 0; refreshButtons(); say((a.order && a.order.line) || fastNote, "var(--primary)"); watch();
  };
  // Chuẩn bị trước: Claude picks the scenes of the not-yet-prepared products and stores them (prepared.csv); the queue is not touched.
  prepBtn.onclick = () => { if (data) begin("/api/project/prep/run", { project: current, category: catBox.value, limit: prepCount.value, scenes: prepScenes.value }, "prep", "Could not start preparing."); };
  const stopMainRun = () => fetch(runningMain === "reviews" ? "/api/project/reviews/stop" : "/api/scan/stop", { method: "POST" }).catch(() => {});
  // Dừng stops the light run (index / prep / queue) or the queue order when there is one, else the main run; the second button stops the main run when both run
  stop.onclick = async () => {
    stop.disabled = true; say("Stopping " + stop.textContent.replace(/^Stop ?/, "") + "…", "var(--primary)");
    if (runningLight === "index") await fetch("/api/library/index/stop", { method: "POST" }).catch(() => {});
    else if (runningLight || orderActive) await fetch("/api/project/queue/stop", { method: "POST" }).catch(() => {});
    else if (runningMain) await stopMainRun();
  };
  stopMain.onclick = async () => { stopMain.disabled = true; say("Stopping " + stopMain.textContent.replace(/^Stop ?/, "") + "…", "var(--primary)"); await stopMainRun(); stopMain.disabled = false; };
  // Gắn nhãn kho ảnh: Claude tags the untagged library photos once (light runner, no browser; Bắt đầu keeps running). The index is shared by every project.
  indexBtn.onclick = () => begin("/api/library/index/run", {}, "index", "Could not start tagging the image library.");
  catBox.onchange = () => { savedPick.category = catBox.value; remember(); renderTable(); refreshPrepared(); };
  refreshButtons();
  ui.refreshProjectButtons = refreshButtons; // a run that starts or ends elsewhere in the page changes what these buttons may do
  // read once the session is known (loadState); a scan or review update already running is picked up by watch()
  const load = () => settingsReady.then(() => choose(sessionState.project || "")).then(() => watch());
  return { card, load };
}

async function showProductDialog(target = null) {
  let root;
  try { root = await api("draftOpen"); } catch (e) { return appendLog(e.message); }
  const view = openLargeWindow("Original product images & review images", { wide: true });
  let saved = false;
  view.onClose = () => { document.removeEventListener("paste", onPaste); if (!saved) api("draftDiscard", { root }).catch(() => {}); };
  const urlBox = el("input", "text", { value: target ? target.url : "" });
  const rowsBox = el("div", "box");
  const status = label("");
  const save = button("Save product", true);
  const cancel = button("Cancel");
  const headRow = rowOf(label("Original image", "muted"), label("Review images for that original image", "muted")); headRow.style.gap = "1.5rem";
  view.bar.append(save, cancel);
  view.media.append(headRow, rowsBox); view.body.append(field("Product link", urlBox), status);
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
    if (word) tile.append(word); else tile.setAttribute("aria-label", "Add image");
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
        ? thumb(p.file, p.ok, async () => { await api("draftClearProduct", { root, url, productIndex: i }).catch(fail); refresh(); }, `Original image #${i + 1}`)
        : el("div", "", { style: { position: "static", display: "flex", gap: "6px", flex: "none" } });
      if (!p.file) {
        product.title = "Add an original image to this row (review images stay as they are)";
        product.append(addTile("+", async () => { active = i; attachPaths(await chooseImages(""), i, true); }), addTile("Paste", () => { active = i; pasteButton(i, true); }));
      }
      const arrow = el("div", "label muted", { style: { position: "static", width: "16px", height: "56px", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" } }); arrow.innerHTML = ico("arrowRight", "ic");
      product.style.flex = "none";
      const reviews = el("div", "", { style: { display: "flex", flexWrap: "wrap", gap: "6px", flex: "1", minWidth: "0" } });
      row.append(product, arrow, reviews);
      reviews.append(...p.scenes.map((s, k) => thumb(s.file, s.ok, async () => {
        await api("draftRemoveScene", { root, url, productIndex: i, index: k }).catch(fail); refresh();
      }, `Review image ${k + 1} · original image #${i + 1}`)), addTile("+ Computer", async () => { active = i; attachPaths(await chooseImages(await api("reviewFolder", { group: state.group }).catch(() => "")), i); }),
        addTile("+ Library", async () => { active = i; attachPaths(await showLibraryPicker(), i); }),
        addTile("Paste", () => { active = i; pasteButton(i); }));
      // The row under the pointer receives pasted images.
      const select = () => { if (active !== i) { active = i; for (const [n, r] of [...rowsBox.children].entries()) r.style.background = n === i ? "var(--accent)" : ""; } };
      row.addEventListener("click", select);
      row.addEventListener("mouseenter", select);
      row.addEventListener("dragover", (e) => e.preventDefault());
      row.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); active = i; attach(e.dataTransfer.files, i); });
      return row;
    });
    const addRow = el("div", "", { style: { display: "flex", alignItems: "center", gap: "8px", padding: "6px" } });
    addRow.append(addTile("+", async () => attachPaths(await chooseImages(""), -1)), addTile("Paste", () => pasteButton(-1)), el("div", "label muted", { text: "Add original image", style: { position: "static" } }));
    addRow.addEventListener("mouseenter", () => { active = -1; for (const r of rowsBox.children) r.style.background = ""; });
    addRow.addEventListener("dragover", (e) => e.preventDefault());
    addRow.addEventListener("drop", (e) => { e.preventDefault(); e.stopPropagation(); attach(e.dataTransfer.files, -1); });
    rowsBox.replaceChildren(...rows, addRow);
    const reviews = products.reduce((n, p) => n + p.scenes.length, 0);
    const missing = products.filter((p) => !p.scenes.length).length;
    if (!url) { status.textContent = "No link yet"; tone(status, "var(--muted-foreground)"); }
    else if (!products.length) { status.textContent = "● No images yet"; tone(status, "var(--amber-700)"); }
    else if (missing) { status.textContent = `● ${missing} original images without review images`; tone(status, "var(--amber-700)"); }
    else { status.textContent = `● ${products.length} original images · ${reviews} review images → ${reviews} result images`; tone(status, "var(--emerald-700)"); }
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
    if (!paths.length) return fail(new Error("The clipboard has no image (copy an image or image file, then click Paste again)."));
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
  const view = openWindow("Bulk import", 760, 480);
  const hint = label("Paste links (one per line), or drop the product-import folder or its archive (or click Choose file… and pick products.csv) so the app attaches the images.");
  hint.style.whiteSpace = "normal";
  const pick = button("Choose file…");
  const text = el("textarea", "text mono");
  text.wrap = "off";
  const bar = el("div", "progress marquee");
  bar.append(el("span"));
  bar.hidden = true;
  const status = label("");
  status.style.whiteSpace = "pre-line";
  const save = button("Import", true);
  const cancel = button("Cancel");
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
        tone(status, ""); status.textContent = "Extracting…";
        const up = await fetch(`/api/upload?import=${Date.now().toString(36)}&name=${encodeURIComponent(zip.name)}`, { method: "POST", body: await fileOf(zip) }).then((x) => x.json());
        if (!up.path) throw new Error(up.error || "Did not receive the archive.");
        const r = await api("importArchive", { path: up.path });
        text.value = r.text; folder = r.folder;
        status.textContent = `Received ${zip.name}. Click Import.`;
      } catch (err) { fail(err.message); }
      return;
    }
    const root = dropped.find((x) => x?.isDirectory);
    if (!root) return fail("Drop the folder (with products.csv and images/) or its archive (.zip, .rar, .7z) here.");
    try {
      const top = await entries(root);
      const csv = top.find((x) => x.isFile && /\.csv$/i.test(x.name));
      if (!csv) throw new Error("The folder has no products.csv.");
      const images = top.find((x) => x.isDirectory && x.name === "images");
      const files = images ? (await entries(images)).filter((x) => x.isFile && /\.(jpe?g|png)$/i.test(x.name)) : [];
      if (!files.length) throw new Error("The images/ folder has no JPG/PNG images.");
      const id = Date.now().toString(36);
      tone(status, ""); folder = "";
      for (let i = 0; i < files.length; i++) {
        status.textContent = `Copying image ${i + 1}/${files.length}…`;
        const r = await fetch(`/api/upload?import=${id}&name=${encodeURIComponent(files[i].name)}`, { method: "POST", body: await fileOf(files[i]) }).then((x) => x.json());
        folder = r.folder;
      }
      text.value = await (await fileOf(csv)).text();
      status.textContent = `Received ${root.name}: ${files.length} images. Click Import.`;
    } catch (err) { fail(err.message); }
  });
  const finish = async (s) => {
    clearInterval(timer); timer = null; busy(false); cancel.textContent = "Close";
    if (!s) return fail("Could not import. Try again.");
    if (s.errors?.length) return fail(s.errors.slice(0, 3).join("\n"));
    await addLinks(list(s.links));
    const summary = `Imported ${list(s.links).length} links, ${s.products} original images, ${s.reviews} review images.`;
    const failed = list(s.failed);
    if (!failed.length) { view.close(); return; }
    fail(`${summary} ${failed.length} images failed:\n` + failed.slice(0, 2).map((f) => `Line ${f.line}: ${f.reason}`).join("; "));
    text.value = ["# Images that could not be imported (fix and import these lines again):", ...failed.map((f) => `# Line ${f.line}: ${f.image} - ${f.reason}`)].join("\n");
  };
  save.onclick = async () => {
    tone(status, ""); status.textContent = "";
    try {
      if (!text.value.trim()) throw new Error("Paste links or the import table first.");
      const parsed = await api("importParse", { text: text.value, folder });
      if (list(parsed.errors).length) throw new Error(list(parsed.errors).slice(0, 3).join("\n"));
      if (!parsed.images) { await addLinks(list(parsed.links)); view.close(); return; }
      const r = await fetch("/api/import", { method: "POST", body: JSON.stringify({ text: text.value, folder }) });
      if (!r.ok) throw new Error((await r.json()).error);
      busy(true);
      bar.classList.add("marquee");
      status.textContent = "Attaching images…";
      timer = setInterval(async () => {
        const { running, status: s } = await (await fetch("/api/import")).json();
        if (s?.total) { bar.classList.remove("marquee"); bar.firstChild.style.width = `${Math.round((100 * s.done) / s.total)}%`; status.textContent = `Attaching images ${s.done}/${s.total}…` + skipNote; }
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
        tone(status, ""); status.textContent = "Scan table loaded. Click Import.";
      } catch (err) { fail(err.message); }
    })();
  }
  text.focus();
}

// ----- Duyệt kết quả: its own page (review.html + review.js); the shell's session navigation switches back to Tổng quan -----
function showReviewPage() { location.href = PR.url("/review"); }

// ----- run (Start-GuiBatch, timer ticks) -----
const actionLocks = new Set();
function updateActionAvailability() {
  // While a run goes only what would break it stays closed: Bắt đầu / Chạy tiếp (a second run in this window), Cập nhật and Tải lại (they restart the app under the run)
  // and the rows of the links the run works on (renderRows, rowLocked). Thêm sản phẩm, Nhập hàng loạt, Xóa tất cả (keeps the run's links), every other row, the Dự án card,
  // Duyệt & xuất file (the other runs), Mở kết quả, Xóa thông báo and Cấu hình stay usable; the server refuses only the part that touches the run.
  // An open popup or a running action still closes everything, as before. Each closed control says why.
  const runBusy = run.active, modal = actionLocks.size > 0 || stack.length > 0, busy = runBusy || modal;
  const RUN_WHY = "Running — each window runs one run: wait for it to finish or click Stop.", MODAL_WHY = "Another window is open: close it first.";
  const setBtn = (b, off, why) => { if (b._t0 === undefined) b._t0 = b.title || ""; b.disabled = off; b.title = off && why ? why : b._t0; };
  setBtn(ui.btnRun, busy, runBusy ? RUN_WHY : MODAL_WHY);
  // One run look (pr.css "Run standard"): the Chạy card gets the sliding bar, Bắt đầu spins and says what is going on.
  ui.cardRun.classList.toggle("is-running", runBusy);
  if (ui.btnRun._idle === undefined) ui.btnRun._idle = ui.btnRun.textContent;
  ui.btnRun.classList.toggle("is-running", runBusy); ui.btnRun.textContent = runBusy ? "Running…" : ui.btnRun._idle;
  setBtn(ui.btnClearLog, modal, MODAL_WHY);
  // runLinks.legacy: the server still runs older code without the run guards (until Tải lại when idle): these stay closed during a run as before.
  const legacy = runBusy && runLinks.legacy, LEGACY_WHY = "Running — the app is on an old version: click Reload when no run is active to use this button during a run.";
  for (const b of [ui.btnAdd, ui.btnBulk, ui.btnClear, ui.btnReview]) setBtn(b, modal || legacy, legacy && !modal ? LEGACY_WHY : MODAL_WHY);
  if (!modal && !legacy && runBusy) ui.btnClear.title = "Running: only links not used by the current run are cleared (the run's links are kept).";
  // Claude (Flow) cannot start until its own Chrome is signed in to Google Flow.
  if (usesFlow(cfg.image) && !flowExtensionMode() && flowLogin.state !== "logged_in") setBtn(ui.btnRun, true, "Not logged in to Google Flow: open Settings to log in.");
  ui.btnStop.disabled = !run.active;
  // Chạy tiếp: for a Flow run only when Tạo ảnh is a Flow engine; for a stopped / failed / interrupted Codex or Muse run (kind queue) always: it starts the run again on the unfinished links.
  if (ui.btnResume) { ui.btnResume.disabled = busy || !ui.resumeRun || ui.btnRun.disabled || (ui.resumeKind !== "queue" && !isFlow(cfg.image)); if (ui.btnResume._t0 === undefined) ui.btnResume._t0 = ui.btnResume.title || ""; ui.btnResume.title = busy ? (runBusy ? RUN_WHY : MODAL_WHY) : ui.btnResume._t0; }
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
  let activity = [...run.stages].filter(([, v]) => !["Done", "Not finished"].includes(v)).sort((a, b) => a[0] - b[0]).map(([k, v]) => `SP ${k}: ${v}`);
  if (run.stage === "Saving results" || !activity.length) activity = [run.stage];
  ui.lblProgress.textContent = `${run.done}/${run.total} images done  •  ${activity.join("  |  ")}  •  ${time}  •  ${run.ai}`;
  // Each job's live stage on its queue row (a link with several images runs several jobs).
  for (const [key, value] of run.stages) {
    const i = run.jobRows.length >= key ? run.jobRows[key - 1] - 1 : key - 1;
    const row = state.rows[i];
    if (!row) continue;
    const done = value === "Done";
    row.stage = { text: done ? "✔ Done" : `◔ ${value}`, color: done ? "var(--emerald-700)" : "var(--primary)" };
  }
  // Only the status labels change during a run; a row drawn before the run started is rebuilt once.
  if (state.rows.some((row) => !statusOf.get(row)?.isConnected)) return renderRows();
  for (const row of state.rows) {
    const status = statusOf.get(row), st = row.stage || rowStatus(row);
    if ((status.dataset.raw ?? status.textContent) !== st.text) status.textContent = st.text;
    status.title = st.hint || "";
    tone(status, st.color);
  }
}
const usage = { quota: "Quota: reading…", at: 0, reading: false };
const formatCount = (n) => Number(n).toLocaleString("en-US");
// Antigravity and Claude report no tokens here: each finished call is counted instead ([AI-CALL]), and its limit is
// the Google account's own, shown on its site. Codex's tokens and quota only show when Codex is used.
const CALL_NAMES = { antigravity: ["Antigravity", "calls"], claude: ["Claude", "calls"] };
const LIMIT_NAMES = { antigravity: "Antigravity quota", claude: "Claude quota" };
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
  if (!id) return "default model";
  for (const g of (modelInfo.claude.agyModelGroups || [])) { const m = g.models.find((x) => x.id === id); if (m) return m.label.split(" · ")[0] === id ? id : m.label.split(" · ")[0] + " (" + id + ")"; }
  return id;
}
// What the next run uses, one line per job: Tạo ảnh, Viết review, Trình duyệt, Luồng (read-only; changed in Cấu hình).
function updateModelLine() {
  if (!ui.lblModel) return;
  const EFFORT = { low: "low", medium: "medium", high: "high", xhigh: "extra high", max: "max" };
  const image = cfg.image, flowRun = isFlow(image), mc = modelInfo.claude || {};
  const claudeText = () => { const [name, id] = claudeLabel(mc.claudeModel), shown = String(name).replace(/^Claude /, ""); return `${shown === id ? id : shown + " (" + id + ")"} · reasoning ${EFFORT[mc.claudeEffort] || "default"}`; };
  const agyText = () => `${String(agyLabel(mc.agyModel)).replace(/^Antigravity /, "")} · reasoning ${EFFORT[mc.agyEffort] || "default"}`;
  const codexText = () => String(modelInfo.codex || "default model").replace(/^Codex /, "").replace(/\s*\([^)]*\)\s*$/, ""); // the note in brackets (where it is set) is dropped: the whole card says it is changed in Cấu hình
  const detail = (ai) => (ai === "muse" ? "muse-image · small pictures, check the product" : ai === "claude" ? claudeText() : ai === "antigravity" ? agyText() : codexText());
  // which AI makes the pictures, which writes the reviews ("auto" follows the picture AI on a Flow run, otherwise Codex)
  const imageAI = image === "agent" ? "claude" : image === "agent-agy" || image === "agent-agy-flow" ? "antigravity" : image === "muse" ? "muse" : "codex";
  const reviewAI = cfg.reviewAi !== "auto" ? cfg.reviewAi : flowRun ? imageAI : "codex";
  const imageName = IMAGE_NAMES[image] || imageAI;
  const rows = [
    ["Image generation", `${imageName} · ${detail(imageAI)}` + (run.active && run.modelInUse ? ` · running: ${run.modelInUse}` : "")],
    ["Review writing", `${TEXT_NAMES[reviewAI] || reviewAI} · ${detail(reviewAI)}`],
    ["Browser", usesFlow(image) ? (mc.browserEngine === "devtools" ? "Chrome DevTools · " + (mc.devtoolsConnect === "auto" ? "Chrome already open" : "Session's own Chrome") : "Playwright · everyday Chrome (extension)") : "Not used"],
    ["Threads", String(cfg.threads)]
  ];
  const warn = usesFlow(image) && !flowExtensionMode() && flowLogin.state === "logged_out" ? "⚠ not logged in to Flow (open Settings)" : "";
  if (warn) rows.push(["Warning", warn]);
  ui.lblModel.classList.add("modellist");
  ui.lblModel.replaceChildren(...rows.flatMap(([k, v]) => [el("span", "mk", { text: k }), el("span", "mv", { text: v })]));
  ui.lblModel.title = rows.map(([k, v]) => k + ": " + v).join("\n") + "\nChange in Settings";
  tone(ui.lblModel, warn ? "var(--amber-700)" : "");
}
async function refreshModelInfo() {
  try { const r = await (await fetch("/api/run-settings")).json(); modelInfo.claude = r; } catch {}
  try { modelInfo.codex = String(await api("aiSummary")).replace(/ ((set in Settings|Codex default))/, ""); } catch {}
  updateModelLine();
}
window.addEventListener("focus", refreshModelInfo);
function updateUsage() {
  updateModelLine();
  if (!ui.lblTokens) return;
  const t = run.tokens || { in: 0, cached: 0, out: 0 };
  const [text, image] = run.active ? [run.text, run.image] : [cfg.text, cfg.image];
  const usesCodex = text === "codex" || image === "codex";
  const parts = Object.entries(run.calls || {}).map(([k, n]) => `${(CALL_NAMES[k] || [k])[0]}: ${formatCount(n)} ${(CALL_NAMES[k] || [, "calls"])[1]}`);
  if (t.in || t.out) parts.unshift(`Tokens: ${formatCount(t.in + t.out)} · in ${formatCount(t.in)} · out ${formatCount(t.out)}`);
  ui.lblTokens.textContent = parts.length ? parts.join(" · ") : usesCodex ? "Tokens: not run yet" : "AI calls: not run yet";
  const web = [...new Set([text, image])].filter((k) => LIMIT_NAMES[k]).map((k) => LIMIT_NAMES[k]);
  const webText = web.length ? `${web.join(", ")} per the AI account` : "";
  ui.lblQuota.textContent = !usesCodex ? `Quota: ${webText}, see the AI's own page` : web.length ? `${usage.quota} · ${webText}` : usage.quota;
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
    case "Completed": if (run.stages.get(event.Index) !== "Done") run.done++; run.stages.set(event.Index, event.Stage); break;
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
  if (!countUrls()) return messageBox("Add at least one product link.");
  if (!state.codex) return messageBox('No processing tool available. Click "Settings" for instructions.');
  clearLogs();
  Object.assign(run, { since: 0, total: countUrls(), done: 0, index: 0, stages: new Map(), jobRows: [], stage: "Preparing", stopped: false, failure: false, started: Date.now(), resultFolder: "", tokens: { in: 0, cached: 0, out: 0 }, calls: {} });
  updateUsage();
  for (const r of state.rows) r.stage = null;
  await updateReviewButton();
  // The AIs chosen are the only ones used: nothing falls back to Codex without asking (finish()).
  Object.assign(run, { text: cfg.text, image: cfg.image });
  // Shown on the progress line for the whole run: which AI writes, which one draws.
  run.ai = `Review writing: ${TEXT_NAMES[cfg.text]} · ` + `Image generation: ${IMAGE_NAMES[cfg.image]}`;
  const r = await fetch("/api/run", { method: "POST", body: JSON.stringify({ threads: cfg.threads, backend: run.image, text: run.text }) });
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    return appendLog("Could not start the run: " + (body.error || r.status));
  }
  setRunning(true);
  setStatus("Running", "var(--primary)");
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
  if (c.block) { await messageBox(c.block, "Flow account"); return false; }
  if (c.warn) return (await messageBox(c.warn + "\n\nRun with this profile anyway?", "Check Chrome profile", ["Yes", "No"], { Yes: "Run anyway", No: "Cancel" })) === "Yes";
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
  if (!countUrls()) return messageBox("Add at least one product link.");
  if (!(await flowPreflight())) return;
  clearLogs();
  const r = await fetch("/api/agent/run", { method: "POST", body: JSON.stringify({ text: cfg.text }) });
  if (!r.ok) { const body = await r.json().catch(() => ({})); return appendLog("Could not start " + agentName() + ": " + (body.error || r.status)); }
  attachAgent(Date.now());
}
// Chạy tiếp: which run can be continued (GET /api/agent/resumable), refreshed on load and after every run.
async function refreshResumable() {
  const r = await fetch("/api/agent/resumable").then((x) => x.json()).catch(() => null);
  ui.resumeRun = r?.resumable ? r.run : "";
  ui.resumeKind = r?.resumable ? r.kind || "flow" : "";
  if (ui.btnResume && ui.resumeKind === "queue") ui.btnResume.title = `Resume: ${r.left} link(s) unfinished (${r.status}); finished images and reviews are kept and are not redone.`;
  else if (ui.btnResume) ui.btnResume.title = ui.resumeRun ? `Resume run ${r.run}: ${r.left}/${r.items} images left, ${r.left_reviews || 0} reviews, ${r.left_finish || 0} unfinished items (keeps the chosen descriptions and text).` : "No unfinished run to resume.";
  updateActionAvailability();
}
async function resumeRun() {
  if (!ui.resumeRun) return;
  if (ui.resumeKind === "queue") { ui.resumeRun = ""; return startBatch(); } // Codex / Muse: the queue holds exactly the unfinished links, saved images and reviews are reused
  if (!isFlow(cfg.image)) return appendLog("Resume of this run needs Image generation = Claude (Flow), Antigravity or Antigravity (Flow) (set in Settings).");
  if (!(await flowPreflight())) return;
  clearLogs();
  const r = await fetch("/api/agent/run", { method: "POST", body: JSON.stringify({ run: ui.resumeRun }) });
  if (!r.ok) { const body = await r.json().catch(() => ({})); return appendLog("Could not resume: " + (body.error || r.status)); }
  ui.resumeRun = "";
  attachAgent(Date.now());
}
function attachAgent(started) {
  Object.assign(run, { lastProgress: null, agent: true, since: 0, total: countUrls(), done: 0, stopped: false, failure: false, started, resultFolder: "", ai: cfg.image === "agent-agy" ? "Antigravity (image generation)" : cfg.image === "agent-agy-flow" ? "Antigravity (Google Flow)" : "Claude (Google Flow)" });
  setRunning(true);
  setStatus("Running", "var(--primary)");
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
    else { setBar(0, 1, true); ui.lblProgress.textContent = st.progress && st.progress.label ? st.progress.label : `${runAi(st)} is preparing…  •  ${time}`; }
    setLog(st.tail || []);
    if (st.where) { setStatus("Running · " + st.where, "var(--primary)"); ui.titleSuffix = " · Running · " + st.where; if (sessionState.title) document.title = sessionState.title + ui.titleSuffix; }
    if (!st.active) return finishAgent(st);
  } catch {}
  setTimeout(pollAgent, 1500);
}
// Antigravity's 429 is Google's per-model CAPACITY throttle (not the account usage limit); the run already retried by itself 3 times.
const quotaMsg = (st) => "Antigravity reports the model is overloaded / out of capacity for now (not an account quota)" + (st.quota_reset ? ", try again after" + new Date(st.quota_reset).toTimeString().slice(0, 5) : "") + ". Change the Antigravity model (Gemini 3.8 Flash or Claude Sonnet 4.6) or choose Codex / Claude (Flow), then Resume.";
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
  const took = `${Math.floor(secs / 60)} min ${secs % 60} s`;
  const counts = lp && lp.label ? lp.label.replace(/ · \d\d:\d\d.*$/, "") : "";
  const quota = /CAUSE:QUOTA/.test(st.error || "");
  ui.lblProgress.textContent = st.status === "done" ? `Run finished${pending > 0 ? ` • ${pending} images waiting for review` : ""} • ${took} • ${run.ai}`
    : st.status === "stopped" ? `Stopped${counts ? " • " + counts : ""} • ${took}` : quota ? `${quotaMsg(st)}${counts ? " • " + counts : ""}` : (counts ? `Not finished • ${counts}` : (st.last_text || "The run did not finish."));
  if (st.status === "stopped") { setStatus("Stopped", "var(--muted-foreground)"); appendLog("Stopped. Links that did not finish are kept."); }
  else if (st.status === "done" && pending > 0) { setStatus("Waiting for your review", "var(--emerald-700)"); appendLog(`${runAi(st)} finished. ${pending} images wait for your review: click Review & export (Keep/Remove each image). ${runAi(st)} never keeps or removes by itself.`); }
  else if (st.status === "done") { setStatus("! Needs checking", "var(--amber-700)"); appendLog(`${runAi(st)} stopped but no image is waiting for review. See the progress above.`); }
  else { setStatus("! Needs retry", "var(--amber-700)"); appendLog(quota ? quotaMsg(st) + (cfg.reviewAi !== "auto" ? " Reviews of the finished images were written by " + TEXT_NAMES[cfg.reviewAi] + "." : "") : "Run of " + runAi(st) + " did not finish" + (st.error ? ": " + String(st.error).replace(/\[CAUSE:[A-Z_]+\]\s*/g, "") : ".")); }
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
  ui.lblProgress.textContent = `Done ${run.done}/${run.total} images • ${Math.floor(elapsed / 60)} min ${elapsed % 60} s • ${run.ai}`;
  { const ok = !r.stopped && r.exitCode === 0 && !run.failure, took = elapsed < 90 ? elapsed + " s" : Math.round(elapsed / 60) + " min";
    showResult({ level: r.stopped ? "warn" : ok ? (run.done < run.total ? "warn" : "ok") : "error", name: "Images & reviews (Codex)", text: r.stopped ? "Stopped · " + run.done + "/" + run.total + " images" : ok ? "Done · " + run.done + "/" + run.total + " images · " + took : "Error · " + run.done + "/" + run.total + " images done, some products did not finish", key: "codex|" + Date.now() }); }
  if (r.stopped) { setStatus("Stopped", "var(--muted-foreground)"); appendLog("Stopped. Links that did not finish are kept."); }
  else if (r.exitCode === 0 && !run.failure) {
    setStatus("✔ Finished", "var(--emerald-700)");
    appendLog("Done. Click Review & export to review each image; the Loox file is only created after the review.");
  } else {
    setStatus("! Needs retry", "var(--amber-700)");
    appendLog("Some products did not finish. Click Start to retry the remaining links, or Review & export with the finished images.");
  }
  await updateReviewButton();
  refreshResumable();
  if (r.stopped || r.exitCode !== 0 || run.failure) {
    // Links that did not finish stay in the queue: show them as such, so nothing looks lost.
    for (const row of state.rows) if (row.url.trim()) row.stage = { text: "◑ Stopped → Queued (Resume continues here)", color: "var(--amber-700)" };
    renderRows();
    appendLog(`${run.done} finished (saved in Review & export), ${state.rows.length} still queued. Click Resume: finished images and reviews are not redone.`);
  }
  // Another AI was chosen and some links failed: Codex is the steady one, but only on the user's yes, and only for
  // this retry (the choices shown go back to theirs next time).
  const others = [run.text !== "codex" && TEXT_NAMES[run.text], run.image !== "codex" && run.image !== "none" && IMAGE_NAMES[run.image]].filter(Boolean);
  if (!r.stopped && (r.exitCode !== 0 || run.failure) && others.length && countUrls()) {
    const answer = await messageBox(`Some products did not finish with ${others.join(" and ")}. Run the remaining links again with Codex?`, "Run again with Codex", ["Yes", "No"], { Yes: "Run with Codex", No: "No" });
    if (answer === "Yes") {
      // this retry only: the saved choices in Cấu hình are kept
      if (run.text !== "codex") cfg.text = "codex";
      if (run.image !== "codex" && run.image !== "none") cfg.image = "codex";
      startBatch();
    }
  }
}
// Running animation only in the status label.
setInterval(() => { if (run.active && !run.stopped && !run.agent) { run.anim = (run.anim + 1) % 3; setStatus("Running " + [".", "..", "..."][run.anim], "var(--primary)"); } }, 350);

// ---------- wiring ----------
function wire() {
  ui.btnAdd.onclick = () => showProductDialog();
  ui.btnBulk.onclick = showBulkDialog;
  // Xóa tất cả: during a run only the links the run does not work on go; its own links stay (the server keeps them too) and the question says so.
  ui.btnClear.onclick = async () => {
    const keep = state.rows.filter(rowLocked);
    if (keep.length) {
      const drop = state.rows.length - keep.length;
      if (!drop) return messageBox(`All ${keep.length} links in the list are used by the current run: wait for it to finish or click Stop, then clear.`, "Clear all");
      const answer = await messageBox(`Clear ${drop} links not used by the current run?\n\n${keep.length} links used by the current run are kept (you can clear them once the run finishes or is stopped).`, "Clear all", ["Yes", "No"], { Yes: "Clear", No: "Cancel" });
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
  // Duyệt & xuất file stays open during a run: only the run still going is closed in it (and on the server).
  ui.btnReview.onclick = () => showReviewPage();

  ui.btnRun.onclick = () => startBatch();
  ui.btnResume.onclick = () => resumeRun();
  refreshResumable();
  ui.btnStop.onclick = async () => { if (run.active && run.agent) { run.stopped = true; await fetch("/api/agent/stop", { method: "POST" }); setStatus("Stopping...", "var(--primary)"); } else if (run.active) { run.stopped = true; await fetch("/api/stop", { method: "POST" }); setStatus("Stopping...", "var(--primary)"); } };
  addEventListener("beforeunload", (e) => { if (run.active) { e.preventDefault(); e.returnValue = ""; } });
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
  syncSay("Downloading to this computer…", "loaderCircle"); ui.syncLabel.hidden = false;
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
      syncSay(`Downloading to this computer: ${where} · ${formatCount(s.done)}/${formatCount(s.missing)} images`, "loaderCircle");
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
    ? `Downloaded to this computer ${s.groups.length > 1 ? `${ok} categories` : s.group}: ${formatCount(s.total)} images (${formatCount(s.downloaded)} just downloaded)${failed.length ? ` · could not download: ${failed.join(", ")}` : ""}`
    : `Could not download to this computer: ${failed.join(", ")}. Check your network and the app password.`, ok ? "circleCheck" : "");
  tone(ui.syncLabel, failed.length ? "var(--destructive)" : "var(--emerald-700)");
  syncView.hide = setTimeout(() => { ui.syncLabel.hidden = true; }, 12000);
}

buildMain();
wire();
loadState().catch((e) => appendLog(e.message)).then(() => ui.loadProject());
fetch("/api/sync").then((r) => r.json()).then((r) => { if (r.running) { ui.syncLabel.hidden = false; pollSync(); } }).catch(() => {});
updateUsage();
setTimeout(refreshQuota, 2000);
setInterval(refreshQuota, 60 * 1000);
