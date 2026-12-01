// Duyệt kết quả page (review.html): the full-width replacement of the old "Duyệt kết quả" dialog and its small preview window. Same API as before
// (POST /api/rpc: reviewBatches, reviewItemsMany, reviewDecide, reviewExportAll, openPath, state; GET /api/runs/labels, /api/run/active-links, /api/agent/status), same rules.
// Left: the runs (checkboxes). Right: one card per review (big photo, product image, full text, Giữ / Chỉ lấy nội dung / Bỏ). Click a photo = near-fullscreen preview.
// "← Quay lại" goes to ?back= (the session page it was opened from).
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
  const ico = (name, cls = "") => window.PRI(name, cls);
  const list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
  const api = async (cmd, args = {}) => {
    const r = await fetch("/api/rpc", { method: "POST", body: JSON.stringify({ cmd, args }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
    return body.result;
  };
  const fileUrl = (p) => PR.url(`/file?path=${encodeURIComponent(p)}`);

  const back = new URLSearchParams(location.search).get("back");
  const backUrl = back && back.startsWith("/") && !back.startsWith("//") ? back : ((window.PR && PR.base) || "") + "/";
  $(".back").onclick = () => { location.href = backUrl; };
  $(".back").insertAdjacentHTML("afterbegin", ico("arrowLeft"));

  const KEEP = ["ok", "text"];
  const DECISIONS = [["ok", "Giữ"], ["text", "Chỉ lấy nội dung"], ["bad", "Bỏ"]];
  const DEC_KEYS = { g: "ok", k: "ok", c: "text", b: "bad" };
  const STATE_TEXT = { ok: "Đang giữ đánh giá và ảnh", text: "Chỉ giữ nội dung, CSV không có ảnh", bad: "Đang bỏ đánh giá này khỏi CSV" };
  const HINT = "Bấm ảnh để xem lớn. Phím: ← → chuyển đánh giá, G hoặc K = Giữ, C = Chỉ lấy nội dung, B = Bỏ.";
  const exportBtn = $(".export"), openBtn = $(".open-out"), statusBox = $("#status"), hint = $("#hint"), grid = $("#grid"), runsBox = $("#runs");

  // The place is kept per session in this browser (runs ticked, filter, the review you were on), so a reload comes back to it. Decisions themselves are saved on the server at once.
  const KEY = "pr.review:" + location.pathname;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { return {}; } })();
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ runs: runs.filter((r) => r.input.checked).map((r) => r.path), filter, item: cards[current]?.item.id || saved.item || "" })); } catch {} };
  let items = [], runs = [], labels = {}, activeRun = "", filter = ["all","new","ok","text","bad"].includes(saved.filter) ? saved.filter : "all", current = -1;
  const cards = []; // { item, card, n, paint }
  const chosen = () => runs.filter((r) => r.input.checked).map((r) => r.path);
  const good = () => items.filter((i) => KEEP.includes(i.decision)).length;
  const done = () => items.filter((i) => i.decision).length;
  const setStatus = (text, err = false) => { statusBox.textContent = text; statusBox.classList.toggle("status-text", err); if (err) statusBox.dataset.state = "error"; else delete statusBox.dataset.state; };

  // ----- counts, footer, filter chips -----
  const FILTERS = [["all", "Tất cả", () => true], ["new", "Chưa duyệt", (i) => !i.decision], ["ok", "Giữ", (i) => i.decision === "ok"], ["text", "Chỉ lấy nội dung", (i) => i.decision === "text"], ["bad", "Bỏ", (i) => i.decision === "bad"]];
  const filterBar = $("#filters");
  const drawFilters = () => {
    filterBar.replaceChildren(...FILTERS.map(([key, text, test]) => {
      const b = el("button", "", `${text} ${items.filter(test).length}`); b.type = "button";
      b.setAttribute("aria-pressed", String(filter === key));
      b.onclick = () => { filter = key; drawFilters(); applyFilter(); persist(); };
      return b;
    }));
  };
  const refresh = () => {
    drawFilters(); persist();
    if (!chosen().length) { setStatus("Tích chọn ít nhất một lần chạy trong danh sách để duyệt."); exportBtn.disabled = true; return; }
    setStatus(`Đã chọn ${chosen().length} lần chạy • Đã duyệt ${done()}/${items.length} đánh giá • Giữ ${good()} • Bỏ ${done() - good()}`);
    exportBtn.disabled = !(items.length > 0 && done() === items.length && good() > 0);
  };
  const visible = () => cards.filter((c) => !c.card.hidden);
  const applyFilter = () => {
    const test = FILTERS.find((f) => f[0] === filter)[2];
    for (const c of cards) c.card.hidden = !test(c.item);
    const empty = $("#empty");
    empty.hidden = !items.length || visible().length > 0;
    empty.textContent = "Không có đánh giá nào ở bộ lọc này.";
  };

  // ----- decisions (one place for the cards, the keys and the preview) -----
  const decide = async (c, value, toggle = true) => {
    const item = c.item, next = toggle && item.decision === value ? "" : value;
    try { await api("reviewDecide", { batch: item.batch, id: item.id, decision: next, reason: "" }); }
    catch (e) { setStatus(e.message, true); return false; }
    item.decision = next;
    c.paint();
    refresh();
    pv.sync(c);
    return true;
  };
  const segmented = (c, group) => {
    const nav = el("div", "segmented rv-seg"); nav.setAttribute("role", "group"); nav.setAttribute("aria-label", "Quyết định");
    const buttons = DECISIONS.map(([key, text]) => { const b = el("button", "", text); b.type = "button"; b.dataset.k = key; nav.append(b); return b; });
    const paint = () => buttons.forEach((b) => b.setAttribute("aria-pressed", String(c.item.decision === b.dataset.k)));
    buttons.forEach((b) => { b.onclick = (e) => { e.stopPropagation(); decide(c, b.dataset.k, group !== "preview"); }; });
    paint();
    return { nav, paint };
  };

  // ----- pictures: lazy, with an explicit aspect ratio -----
  // Zoom: hold Shift and hover to magnify around the pointer, a click keeps it zoomed (click again to release).
  const zoomable = (box) => {
    if (!box.querySelector("img")) return;
    box.classList.add("zoomable"); box.title = "Giữ Shift và rê chuột để phóng to, bấm để giữ";
    const at = (e) => { const r = box.getBoundingClientRect(); box.style.setProperty("--zx", ((e.clientX - r.left) / r.width * 100) + "%"); box.style.setProperty("--zy", ((e.clientY - r.top) / r.height * 100) + "%"); };
    const ctl = (e) => box.classList.toggle("zooming", e.shiftKey);
    box.addEventListener("mousemove", (e) => { at(e); ctl(e); }); box.addEventListener("mouseenter", (e) => { at(e); ctl(e); });
    box.addEventListener("mouseleave", () => box.classList.remove("zooming"));
    const key = (e) => { if (e.key === "Shift" && box.matches(":hover")) box.classList.toggle("zooming", e.type === "keydown"); };
    addEventListener("keydown", key); addEventListener("keyup", key);
    box.addEventListener("click", (e) => { at(e); box.classList.toggle("locked"); });
  };
  // The preview panel (pp-pic) shows few photos and must not wait for the lazy loader; the card grid stays lazy.
  const pic = (path, cls, emptyText) => {
    const p = el("div", "pic rv-pic " + cls);
    if (path) { const img = el("img"); img.loading = /pp-pic/.test(cls) ? "eager" : "lazy"; img.decoding = "async"; img.alt = ""; img.src = fileUrl(path); img.onerror = () => { img.remove(); p.append(el("div", "empty", "Không tải được ảnh")); }; p.append(img); }
    else if (emptyText) p.append(el("div", "empty", emptyText));
    return p;
  };

  // ----- the cards -----
  const buildCards = () => {
    cards.length = 0; current = -1;
    grid.replaceChildren(...items.map((item, n) => {
      const card = el("article", "rv-card"); card.tabIndex = 0;
      const c = { item, card, n, paint: null };
      const main = pic(item.review_only ? "" : item.image, "rv-main-pic", "Chỉ review, không có ảnh");
      if (!item.review_only && item.image) { main.classList.add("has"); main.tabIndex = 0; main.setAttribute("role", "button"); main.setAttribute("aria-label", "Xem lớn"); main.onclick = () => pv.open(c); main.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pv.open(c); } }; }
      else { main.classList.add("noimg"); main.onclick = () => pv.open(c); }
      const side = el("div", "rv-side");
      if (item.product) side.append(pic(item.product, "rv-thumb", ""));
      if (item.scene) side.append(pic(item.scene, "rv-thumb", ""));
      const media = el("div", "rv-media"); media.append(main); if (side.children.length) media.append(side);
      const head = el("div", "rv-head"); head.append(el("div", "rv-title", item.handle || item.id), Object.assign(el("div", "rv-meta", `#${n + 1} · ${item.id} · ${item.run.slice(11) || item.run}${item.review_only ? " · review không ảnh" : ""}`), { title: item.id }));
      const text = el("p", "rv-text", item.body);
      const seg = segmented(c, "card");
      c.paint = () => { seg.paint(); card.classList.toggle("ok", KEEP.includes(item.decision)); card.classList.toggle("bad", item.decision === "bad"); };
      card.addEventListener("focusin", () => { current = n; persist(); });
      card.append(media, head, text, seg.nav);
      c.paint();
      cards.push(c);
      return card;
    }));
    applyFilter();
  };
  const load = async () => {
    const picked = chosen();
    try { items = picked.length ? list(await api("reviewItemsMany", { batches: picked })) : []; }
    catch (e) { items = []; setStatus(e.message, true); }
    buildCards();
    refresh();
  };

  // ----- runs (newest first, grouped by day; none chosen at the start) -----
  const dayText = (day) => { if (!day) return "Không rõ ngày"; const d = new Date(day + "T00:00:00"), t = new Date(); t.setHours(0, 0, 0, 0); const diff = Math.round((t - d) / 86400000); return diff === 0 ? "Hôm nay" : diff === 1 ? "Hôm qua" : String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0"); };
  const loadLabels = async () => { labels = (await fetch("/api/runs/labels").then((r) => r.json()).catch(() => ({}))).runs || {}; };
  const loadActive = async () => {
    const a = await fetch("/api/run/active-links").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (a && typeof a.active === "boolean") { activeRun = a.active ? String(a.run || "") : ""; return; }
    const st = await fetch("/api/agent/status").then((r) => r.json()).catch(() => null); activeRun = st && st.active && st.mode === "flow" ? String(st.run_id || "") : "";
  };
  const showRun = (path) => { const c = cards.find((x) => x.item.batch === path && !x.card.hidden); if (c) c.card.scrollIntoView({ block: "start", behavior: "smooth" }); };
  const drawRuns = (all, keep) => {
    runs = all.filter((x) => x.images > 0).map((x) => {
      const row = el("div", "check runrow");
      const input = el("input"); input.type = "checkbox";
      input.checked = !!keep && keep.has(x.path) && x.name !== activeRun;
      input.disabled = x.name === activeRun; // a run that is still going is reviewed and exported once it has finished
      input.setAttribute("aria-label", x.name);
      input.onchange = load;
      const info = labels[x.name] || {};
      const main = info.site || info.short || x.name;
      const nameCell = el("span", "runtext rc-name"); nameCell.append(document.createTextNode(main), el("span", "runid", (info.site || main === x.name ? "" : "  " + x.name) + (x.name === activeRun ? "  đang chạy, duyệt khi xong" : "")));
      const status = x.exported ? ["đã xuất", "ok"] : x.pending ? ["chưa duyệt " + x.pending, "warn"] : ["đã duyệt hết", "info"];
      const size = `${info.items || x.images} mục · ${x.images} ảnh`;
      row.append(input, nameCell, el("span", "rc-when", info.when || ""), el("span", "rc-size", size), el("span", "rc-state " + status[1], status[0]));
      row.title = [main, info.when, size, status[0]].filter(Boolean).join(" · ") + "\n" + x.name + (info.handles && info.handles.length ? "\nSản phẩm đầu: " + info.handles.join(", ") : "");
      nameCell.style.cursor = "pointer";
      // Click anywhere on the row = tick / untick this run (the checkbox itself works as before). A ticked run jumps the list to its first review.
      row.classList.add("clickable");
      row.onclick = async (e) => { if (input.disabled || e.target === input) return; input.checked = !input.checked; await load(); if (input.checked) { showRun(x.path); runs.forEach((r) => r.row.classList.toggle("active", r.path === x.path)); } };
      return { path: x.path, input, row, day: info.day || "", started: info.started || "" };
    });
    runs.sort((a, b) => String(b.started).localeCompare(String(a.started)));
    const kids = []; let lastDay = null;
    for (const r of runs) { if (r.day !== lastDay) { lastDay = r.day; kids.push(el("div", "runday", dayText(r.day))); } kids.push(r.row); }
    runsBox.replaceChildren(...kids);
  };
  $(".pick-all").onclick = () => { runs.forEach((r) => { if (!r.input.disabled) r.input.checked = true; }); load(); };
  $(".pick-none").onclick = () => { runs.forEach((r) => { r.input.checked = false; }); load(); };

  // ----- export (progress on the button itself; one file for every chosen run) -----
  openBtn.onclick = async () => { try { const s = await api("state"); await api("openPath", { path: s.exports }); } catch (e) { setStatus(e.message, true); } };
  exportBtn.onclick = async () => {
    exportBtn.disabled = true; exportBtn.textContent = "Đang xuất…";
    try {
      const picked = chosen();
      const file = await api("reviewExportAll", { batches: picked });
      exportBtn.replaceChildren(); exportBtn.insertAdjacentHTML("beforeend", ico("check")); exportBtn.append("Đã xuất");
      hint.textContent = "Đã xuất 1 file: " + file;
      await loadLabels();
      drawRuns(list(await api("reviewBatches")), new Set(picked));
      setTimeout(() => { exportBtn.textContent = "Xuất file Loox"; hint.textContent = HINT; refresh(); }, 2000);
    } catch (e) { setStatus(e.message, true); exportBtn.textContent = "Xuất file Loox"; exportBtn.disabled = false; }
  };

  // ----- preview: the shared in-page panel (openPreviewPanel in ui.js); left the photos, right the details + full text, the decision sticky at the bottom -----
  const pv = (() => {
    let h = null, at = null, seg = null;
    const dl = (rows) => { const d = el("dl", "pp-dl"); for (const [k, v] of rows) { if (!v) continue; const dd = el("dd", "", v); dd.dataset.k = k; d.append(el("dt", "", k), dd); } return d; };
    const open = (c) => {
      if (h) return;
      const vis = visible();
      h = PRPanel({
        items: vis, index: vis.indexOf(c),
        title: (c2) => c2.item.handle || c2.item.id,
        renderMedia: (c2) => {
          const item = c2.item, big = el("div", "pp-photo"), photos = [big];
          big.append(pic(item.review_only ? "" : item.image, "pp-pic", "Chỉ review, không có ảnh"));
          const pair = el("div", "pp-pair"); // the two originals side by side, 50 / 50
          for (const [path, text] of [[item.product, "Ảnh sản phẩm gốc"], [item.scene, "Ảnh review ban đầu"]]) {
            if (!path) continue;
            const f = el("div", "pp-photo"); f.append(el("div", "pp-cap", text), pic(path, "pp-pic small", "")); pair.append(f);
          }
          if (pair.children.length) photos.push(pair);
          photos.forEach((p) => p.querySelectorAll(".pp-pic").forEach(zoomable));
          return photos;
        },
        renderDetails: (c2) => {
          const item = c2.item, info = labels[item.run] || {}, site = info.site || info.short || item.run;
          at = c2; current = c2.n; c2.card.scrollIntoView({ block: "nearest" }); // the page behind follows
          return [dl([["Sản phẩm", item.handle], ["Mã", item.id], ["Lần chạy", [site, info.when].filter(Boolean).join(" · ")], ["Thư mục", item.run], ["Loại", item.review_only ? "Review không ảnh" : "Ảnh + review"], ["Quyết định", STATE_TEXT[item.decision] || "Chưa chọn giữ hoặc bỏ"]]),
            el("div", "pp-cap", "Nội dung đánh giá"), el("p", "prm-text", item.body)];
        },
        // Trước / Sau sit with the decision, in one bar at the bottom: one place to click (the header keeps only the counter).
        actions: (c2) => {
          seg = segmented(c2, "preview");
          const step = (d, text, icon) => { const b = el("button", "btn"); b.type = "button"; b.dataset.variant = "outline"; b.title = text + " (phím " + (d < 0 ? "←" : "→") + ")"; b.innerHTML = d < 0 ? ico(icon) + text : text + ico(icon); b.onclick = () => h && h.step(d); return b; };
          const bar = el("div", "rv-actionbar");
          bar.append(step(-1, "Trước", "chevronLeft"), seg.nav, step(1, "Sau", "chevronRight"));
          return bar;
        },
        onKey: (e) => { const k = DEC_KEYS[e.key.toLowerCase()]; if (k) { e.preventDefault(); decide(at, k, false); } },
        onClose: () => { const c0 = at; h = at = seg = null; c0?.card.focus({ preventScroll: true }); },
      });
      h.root.classList.add("rv-panel"); // hides the header Trước / Sau (they live in the bottom bar)
    };
    // a decision made while the preview is open: the state line and the buttons update in place
    const sync = (c) => { if (!h || at !== c) return; seg?.paint(); const dd = h.root.querySelector('.pp-dl dd[data-k="Quyết định"]'); if (dd) dd.textContent = STATE_TEXT[c.item.decision] || "Chưa chọn giữ hoặc bỏ"; };
    return { open, sync, isOpen: () => !!h };
  })();

  // ----- keyboard on the page (never while typing, never under the preview) -----
  addEventListener("keydown", (e) => {
    if (pv.isOpen() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.("input, textarea, select")) return;
    const vis = visible(); if (!vis.length) return;
    const at = vis.findIndex((c) => c.n === current);
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const to = at < 0 ? (e.key === "ArrowRight" ? 0 : vis.length - 1) : Math.max(0, Math.min(vis.length - 1, at + (e.key === "ArrowRight" ? 1 : -1)));
      vis[to].card.focus(); vis[to].card.scrollIntoView({ block: "nearest" });
    } else if (DEC_KEYS[e.key.toLowerCase()] && at >= 0) { e.preventDefault(); decide(vis[at], DEC_KEYS[e.key.toLowerCase()], false); }
  });

  // ----- start -----
  hint.textContent = HINT;
  (async () => {
    refresh();
    try {
      await loadLabels(); await loadActive();
      const all = list(await api("reviewBatches"));
      drawRuns(all, new Set(saved.runs || []));
      if (!all.some((x) => x.images > 0)) setStatus("Chưa có lần chạy nào để duyệt. Lần chạy tạo ra ảnh sẽ hiện ở đây.");
      else {
        await load();
        const c = saved.item && cards.find((x) => x.item.id === saved.item && !x.card.hidden);
        if (c) { current = c.n; c.card.scrollIntoView({ block: "start" }); }
      }
    } catch (e) { setStatus(e.message, true); }
  })();
  fetch("/api/root").then((r) => r.json()).then((r) => { if (r.version) document.title = `Duyệt kết quả ${r.version}`; }).catch(() => {});
})();
