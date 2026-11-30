// Tabs shell: one tab per live session (GET /api/tabs every 3 s). A tab's iframe is created once and kept: switching only shows / hides
// it, so a run panel keeps its state. A tab goes when its session is gone; a restart (new pid) keeps the tab.
// "+" = the project picker (open a project's session as a tab, show a hidden tab again, the "open in tab" option); "✕" = hide the tab, or
// stop an idle session. Dialogs are built from the app's own classes (app.css: .modal .window .titlebar .wbody .msg .list .btn .check).
(() => {
  const bar = document.querySelector(".tabstrip"), frames = document.querySelector(".tabpage"), empty = document.getElementById("empty");
  const plus = bar.querySelector(".plus");
  const tabs = new Map(); // key session -> { btn, dot, name, frame, row, missing }
  let current = "", picked = false; // picked = the person chose the current tab (else it was chosen for them and may still move)
  let settings = { openInTabs: true }, starting = [], refreshes = 0;
  // One tab per SESSION: a restart (Tải lại, new pid) keeps the same tab; the page reloads itself on its own port. A new port loads anew (update).
  const keyOf = (t) => `${t.session}`;
  const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  // The tab the person last chose (its session; "" = default). null = never chose one: the default session's tab is preferred.
  const remembered = () => store.get("pr.tabs.current");
  // Hidden tabs (session): the session keeps running, the tab comes back from "+".
  const hidden = new Set((() => { try { return JSON.parse(store.get("pr.tabs.hidden") || "[]"); } catch { return []; } })());
  const saveHidden = () => store.set("pr.tabs.hidden", JSON.stringify([...hidden]));
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  function select(key, byPerson = false) {
    if (!tabs.has(key)) return;
    current = key;
    for (const [k, t] of tabs) { const on = k === key; t.btn.classList.toggle("on", on); t.btn.setAttribute("aria-selected", String(on)); t.btn.tabIndex = on ? 0 : -1; t.frame.classList.toggle("on", on); }
    if (byPerson) { picked = true; store.set("pr.tabs.current", tabs.get(key).row.session); }
  }
  function show(key) { if (hidden.delete(key)) saveHidden(); const t = tabs.get(key); if (t) t.btn.hidden = false; select(key, true); }
  const visible = () => [...tabs].filter(([, t]) => !t.btn.hidden);
  function selectFallback() {
    const want = remembered() ?? "";
    const list = visible();
    const pick = list.find(([, t]) => t.row.session === want) || list[0];
    if (pick) select(pick[0]); else { current = ""; for (const [, t] of tabs) { t.btn.classList.remove("on"); t.frame.classList.remove("on"); } }
  }
  function describe(t) {
    return [t.status_line, `Phiên: ${t.session || "mặc định"}`, t.project ? `Dự án: ${t.project_name || t.project}` : "", t.profile_label ? `Chrome: ${t.profile_label}` : "", `Cổng ${t.port}`].filter(Boolean).join("\n");
  }
  function add(t) {
    const key = keyOf(t);
    const btn = el("button"); btn.type = "button"; btn.setAttribute("role", "tab");
    const dot = el("span", "dot"), name = el("span", "name"), x = el("span", "x", "✕");
    x.title = "Đóng tab"; x.setAttribute("aria-label", "Đóng tab");
    btn.append(dot, name, x);
    btn.onclick = (e) => { if (e.target === x) { e.stopPropagation(); closeTab(key); } else select(key, true); };
    btn.addEventListener("auxclick", (e) => { if (e.button === 1) closeTab(key); });
    const frame = el("iframe");
    frame.src = `http://${t.session || "default"}.localhost:${t.port}/`; // own host name per session: own connection pool (core/tabs/shell-port.mjs)
    frames.append(frame);
    const entry = { btn, dot, name, frame, row: t, missing: 0 };
    btn.hidden = hidden.has(key);
    tabs.set(key, entry);
    update(entry, t);
  }
  function update(entry, t) {
    if (entry.row && entry.row.port !== t.port) entry.frame.src = `http://${t.session || "default"}.localhost:${t.port}/`;
    entry.row = t;
    entry.name.textContent = t.label;
    entry.dot.className = "dot " + (t.state || "idle");
    entry.btn.title = describe(t);
    entry.frame.title = t.label;
  }
  function remove(key) { const t = tabs.get(key); if (!t) return; t.btn.remove(); t.frame.remove(); tabs.delete(key); if (hidden.delete(key)) saveHidden(); }

  async function refresh() {
    let data;
    try { data = await (await fetch("/api/tabs", { cache: "no-store" })).json(); } catch { return; } // keep the tabs as they are on a hiccup
    const list = data.tabs || [];
    settings = data.settings || settings; starting = data.starting || [];
    const want = new Set(list.map(keyOf));
    // Hidden keys of sessions that are gone are forgotten, but not on the first lists: a busy session can be listed late.
    let pruned = false;
    if (++refreshes > 3) for (const k of [...hidden]) if (!want.has(k) && !tabs.has(k)) { hidden.delete(k); pruned = true; }
    if (pruned) saveHidden();
    // a tab goes after two lists in a row without it (a registry read caught mid-write never drops a live session's iframe)
    for (const [k, t] of [...tabs]) { if (want.has(k)) t.missing = 0; else if (++t.missing >= 2) remove(k); }
    for (const t of list) { const e = tabs.get(keyOf(t)); if (e) update(e, t); else add(t); }
    const order = [...list.map((t) => tabs.get(keyOf(t)).btn), plus]; // registry order (stt), "+" last; moved only when it changed (keeps focus)
    if (order.some((b, i) => bar.children[i] !== b)) for (const b of order) bar.append(b);
    empty.hidden = visible().length > 0;
    if (data.focus !== null && data.focus !== undefined) { const f = list.find((t) => t.session === data.focus); if (f) { show(keyOf(f)); return; } }
    // Until the person clicks a tab, the preferred one (last chosen, else default) is selected as soon as it shows: a busy session can
    // answer later than the others, so the first list may lack it.
    if (!tabs.has(current) || tabs.get(current).btn.hidden) picked = false;
    if (!picked) {
      const want2 = remembered() ?? "";
      const pick = visible().find(([, t]) => t.row.session === want2);
      if (pick) select(pick[0]); else if (!tabs.has(current) || tabs.get(current).btn.hidden) selectFallback();
    }
  }

  // ----- dialogs: the app's own window (openWindow / messageBox in src/mac/ui/app.js), same classes -----
  const stack = [];
  function openWindow(title, w, h) {
    const modal = el("div", "modal"), win = el("div", "window"), tb = el("div", "titlebar"), close = el("button", "close", "✕");
    close.type = "button";
    tb.append(el("div", "t", title), close);
    const body = el("div", "wbody");
    if (w) body.style.width = w + "px";
    if (h) body.style.height = h + "px";
    win.append(tb, body); modal.append(win); document.body.append(modal);
    const place = () => { win.style.left = Math.max(0, Math.round((innerWidth - win.offsetWidth) / 2)) + "px"; win.style.top = Math.max(0, Math.round((innerHeight - win.offsetHeight) / 2)) + "px"; };
    const view = { body, win, place, onClose: null, closed: false };
    view.close = () => { if (view.closed) return; view.closed = true; removeEventListener("resize", place); modal.remove(); stack.splice(stack.indexOf(view), 1); view.onClose?.(); };
    close.onclick = () => view.close();
    addEventListener("resize", place);
    stack.push(view);
    requestAnimationFrame(place); place();
    return view;
  }
  addEventListener("keydown", (e) => { const top = stack.at(-1); if (e.key === "Escape" && top) { e.preventDefault(); top.close(); } });
  // Resolves with the index of the button pressed, or -1 (✕ / Esc).
  function messageBox(text, title, buttons) {
    return new Promise((resolve) => {
      const view = openWindow(title || "Product Review", 0, 0);
      view.win.classList.add("msg");
      const b = el("div", "bar");
      let answer = -1;
      buttons.forEach((label, i) => { const btn = el("button", "btn", label); btn.type = "button"; btn.onclick = () => { answer = i; view.close(); }; b.append(btn); });
      view.body.append(el("div", "txt", text), b);
      view.onClose = () => resolve(answer);
      view.place();
      b.firstChild.focus();
    });
  }

  async function closeTab(key) {
    const t = tabs.get(key); if (!t) return;
    const r = t.row, name = r.label;
    const hide = () => { hidden.add(key); saveHidden(); t.btn.hidden = true; if (current === key) selectFallback(); empty.hidden = visible().length > 0; };
    if (r.state === "running") {
      const a = await messageBox(`${name} đang chạy. Ẩn tab thì lượt chạy vẫn tiếp tục, mở lại tab từ nút +.\n\nMuốn dừng lượt chạy thì bấm Dừng trong tab.`, "Đóng tab", ["Chỉ ẩn tab (vẫn chạy)", "Huỷ"]);
      if (a === 0) hide();
      return;
    }
    if (!r.session) {
      const a = await messageBox(`Phiên mặc định không dừng từ cửa sổ tab. Ẩn tab ${name}? Mở lại tab từ nút +.`, "Đóng tab", ["Chỉ ẩn tab", "Huỷ"]);
      if (a === 0) hide();
      return;
    }
    const a = await messageBox(`Đóng tab và dừng phiên ${name}?`, "Đóng tab", ["Dừng phiên", "Chỉ ẩn tab", "Huỷ"]);
    if (a === 1) return hide();
    if (a !== 0) return;
    const res = await fetch("/api/stop", { method: "POST", body: JSON.stringify({ session: r.session, pid: r.pid }) }).then((x) => x.json()).catch((e) => ({ error: e.message }));
    if (res.error) return messageBox(res.error, "Dừng phiên", ["OK"]);
    remove(key);
    if (current === key || !tabs.has(current)) selectFallback();
    empty.hidden = visible().length > 0;
  }

  // ----- "+": open a project as a tab -----
  async function openPicker() {
    if (stack.length) return;
    const W = 440, H = 330;
    const view = openWindow("Mở dự án trong tab", W, H);
    const at = (e, x, y, w, h) => { e.style.left = x + "px"; e.style.top = y + "px"; if (w) e.style.width = w + "px"; if (h) e.style.height = h + "px"; return e; };
    const title = at(el("div", "label", "Dự án"), 12, 10, W - 24, 18);
    const list = at(el("div", "list"), 12, 30, W - 24, 196);
    const note = at(el("div", "label muted", ""), 12, 230, W - 24, 18);
    const opt = at(el("label", "check"), 12, 254, W - 24, 18);
    const box = el("input"); box.type = "checkbox"; box.checked = !!settings.openInTabs;
    opt.append(box, el("span", "", "Mở phiên mới trong tab, không mở cửa sổ riêng"));
    opt.title = "Bật (mặc định): nút Mở phiên trong Các phiên của mỗi tab mở phiên mới thành một tab ở đây. Tắt: mở cửa sổ riêng như trước. start-app.cmd --window luôn mở cửa sổ riêng.";
    const go = at(el("button", "btn primary", "Mở trong tab"), W - 12 - 120 - 8 - 80, H - 12 - 28, 120, 28);
    const shut = at(el("button", "btn", "Đóng"), W - 12 - 80, H - 12 - 28, 80, 28);
    go.type = shut.type = "button";
    view.body.append(title, list, note, opt, go, shut);
    shut.onclick = () => view.close();
    box.onchange = async () => {
      const r = await fetch("/api/settings", { method: "POST", body: JSON.stringify({ openInTabs: box.checked }) }).then((x) => x.json()).catch(() => null);
      if (r) settings = r; else box.checked = !!settings.openInTabs;
    };
    note.textContent = "Đang đọc danh sách dự án…";
    const data = await fetch("/api/projects", { cache: "no-store" }).then((x) => x.json()).catch(() => ({ projects: [] }));
    if (view.closed) return;
    const tabOf = (session) => [...tabs].find(([, t]) => t.row.session === session);
    const rows = [], named = new Set();
    for (const p of data.projects || []) {
      const tab = p.holder !== null ? tabOf(p.holder) : null;
      if (tab) named.add(tab[0]);
      const isHidden = !!tab && tab[1].btn.hidden;
      const state = tab ? (isHidden ? "tab đã ẩn" : "đang mở " + tab[1].row.label) : p.holder !== null ? "đang dùng ở phiên " + (p.holder || "mặc định") : starting.includes(p.id) ? "đang mở…" : "";
      rows.push({ text: p.name + (state ? " · " + state : ""), held: p.holder !== null, action: tab ? (isHidden ? "Hiện lại tab" : "Chuyển tới tab") : p.holder !== null ? "Chuyển tới tab" : "Mở trong tab", run: async () => {
        if (tab) return show(tab[0]);
        if (p.holder !== null) { await fetch("/api/focus", { method: "POST", body: JSON.stringify({ session: p.holder }) }).catch(() => {}); return refresh(); }
        const r = await fetch("/api/open", { method: "POST", body: JSON.stringify({ project: p.id }) }).then((x) => x.json()).catch((e) => ({ error: e.message }));
        if (r.error) return messageBox(r.error, "Mở dự án", ["OK"]);
        if (r.focus !== undefined) return refresh();
        note.textContent = "";
      } });
    }
    // hidden tabs of sessions no project row names (the default session without a project, a free-named session)
    for (const [k, t] of tabs) if (t.btn.hidden && !named.has(k)) rows.push({ text: t.row.label + " · tab đã ẩn", held: true, action: "Hiện lại tab", run: () => show(k) });
    let sel = -1;
    const choose = (i) => { sel = i; [...list.children].forEach((d, j) => d.classList.toggle("on", j === i)); go.textContent = rows[i] ? rows[i].action : "Mở trong tab"; go.disabled = !rows[i]; };
    rows.forEach((r, i) => { const d = el("div", r.held ? "held" : "", r.text); d.title = r.text; d.onclick = () => choose(i); d.ondblclick = () => act(); list.append(d); });
    const act = async () => { const r = rows[sel]; if (!r) return; view.close(); await r.run(); };
    go.onclick = act;
    note.textContent = rows.length ? "Dự án đang mở ở một phiên chỉ chuyển tới tab đó, không mở lần hai." : "Chưa có dự án nào. Tạo dự án bằng Quét web trong một tab.";
    choose(rows.findIndex((r) => !r.held));
  }
  plus.onclick = openPicker;

  // Arrow keys move between tabs (tablist pattern).
  bar.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const keys = [...bar.children].map((b) => [...tabs].find(([, t]) => t.btn === b && !b.hidden)?.[0]).filter(Boolean);
    const i = keys.indexOf(current); if (i < 0) return;
    const next = keys[(i + (e.key === "ArrowRight" ? 1 : keys.length - 1)) % keys.length];
    select(next, true); tabs.get(next).btn.focus(); e.preventDefault();
  });
  refresh();
  setInterval(refresh, 3000);
})();
