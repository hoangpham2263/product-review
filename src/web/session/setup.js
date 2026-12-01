// Cấu hình page (setup.html). One card per section, in the order a person works through them:
//   browser  Trình duyệt và tài khoản Flow    ai  AI và model (+ tài khoản AI, setup-status.js)    run  Chạy    more  Khác (collapsed; usage + network, setup-status.js / setup-net.js)
// Every row = a plain label, ONE help line, the control and its state ("Đã lưu" / the result) next to it; a choice with consequences gets a sentence under the help.
// Everything saves on change through the same endpoints as before (/api/run-settings, /api/flow-browser, /api/config/ai ...). ?sec=<section> keeps the place; ?back= is the page to return to.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const post = (path, data) => fetch(path, { method: "POST", body: data ? JSON.stringify(data) : undefined }).then((r) => r.json()).catch(() => ({ error: "Không kết nối được." }));
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
  const params = new URLSearchParams(location.search);
  const back = params.get("back");
  const backUrl = back && back.startsWith("/") && !back.startsWith("//") ? back : ((window.PR && PR.base) || "") + "/";
  $(".back").onclick = () => { location.href = backUrl; };
  $(".back").insertAdjacentHTML("afterbegin", window.PRI("arrowLeft"));
  fetch("/api/root").then((r) => r.json()).then((r) => { if (r.version) document.title = `Cấu hình ${r.version}`; }).catch(() => {});

  // ----- one setting row -----
  // row(label, help, ...controls) -> .srow with: mean(text, tone) sentence under the help, why(text) the reason a control is locked,
  // cur(text, state) the current state next to the control, flash(text, bad) a short "Đã lưu" / error, show(bool), applies(bool, reason) hide-by-disable.
  const row = (label, help, ...controls) => {
    const r = el("div", "srow"), lab = el("div", "lab"), ctl = el("div", "ctl");
    const mean = el("small", "mean"), why = el("small", "mean"), cur = el("span", "status-text"), st = el("span", "status-text");
    mean.hidden = why.hidden = cur.hidden = st.hidden = true; st.setAttribute("role", "status");
    lab.append(el("b", "", label), ...(help ? [el("small", "", help)] : []), mean, why);
    ctl.append(...controls, cur, st);
    r.append(lab, ctl);
    r.controls = controls;
    r.mean = (t, tone = "") => { mean.textContent = t || ""; mean.hidden = !t; mean.dataset.tone = tone; };
    r.why = (t) => { why.textContent = t || ""; why.hidden = !t; why.dataset.tone = "warn"; };
    r.cur = (t, state = "idle") => { cur.textContent = t || ""; cur.hidden = !t; cur.dataset.state = state; };
    let timer;
    r.flash = (t, bad = false) => { clearTimeout(timer); st.textContent = t; st.dataset.state = bad ? "error" : "ok"; st.hidden = !t; if (t && !bad) timer = setTimeout(() => { st.hidden = true; }, 2500); };
    r.show = (on) => { r.hidden = !on; };
    // A row that does not apply to the current choice stays visible but disabled, with the reason.
    r.applies = (on, reason) => { for (const c of r.querySelectorAll("select, input, button")) c.disabled = !on; r.classList.toggle("na", !on); r.mean(on ? "" : reason); return on; };
    r.result = (res, ok = "Đã lưu") => { r.flash(res && res.error ? res.error : ok, !!(res && res.error)); return res; };
    return r;
  };
  const group = (parent, title) => parent.append(el("h3", "sub-title", title));
  const select = (cls) => el("select", "select " + cls);
  const number = (cls, min, max, label) => { const i = el("input", "input num " + cls); Object.assign(i, { type: "number", min, max, step: 1 }); i.setAttribute("aria-label", label); return i; };
  const mini = (text, input) => { const l = el("label", "mini"); l.append(el("span", "", text), input); return l; };
  const button = (text, cls = "") => { const b = el("button", "btn " + cls, text); b.type = "button"; b.dataset.variant = "outline"; return b; };
  const fill = (sel, values, labels, value) => { sel.replaceChildren(...values.map((v, i) => Object.assign(el("option", "", labels[i]), { value: v }))); sel.value = values.includes(value) ? value : ""; };
  const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  window.SetupKit = { $, el, post, row, group, button, fill };

  const rowsBrowser = $("#rows-browser"), rowsAi = $("#rows-ai"), rowsRun = $("#rows-run");
  const sessionName = (((window.PR && PR.base) || "").split("/")[2] || "").replace(/^_default$/, "");
  const ownPath = (sessionName ? `workspace-sessions/${sessionName}` : "workspace") + "/chrome-profile";
  const saveRs = (part) => post("/api/run-settings", part);

  // ===== 1. Trình duyệt và tài khoản Flow =====
  const bengine = select("bengine"), fbProfile = select("fb-profile"), fbInstall = button("Cài extension", "fb-install"), fbAccount = select("fb-account");
  const tokInput = el("input", "input fb-token"), tokSave = button("Lưu"), tokClear = button("Xoá"), fbOpen = button("Mở Chrome để đăng nhập", "fb-open"), fbRecheck = button("Kiểm tra lại", "fb-recheck");
  Object.assign(tokInput, { type: "password", autocomplete: "off" }); tokInput.setAttribute("aria-label", "Token Playwright");
  const rEngine = row("Trình duyệt", "Dùng cho mọi bước có trình duyệt: Tạo ảnh Flow, Quét web, Cập nhật review (cả khi AI là Antigravity).", bengine);
  const rProfile = row("Chrome profile", "Chrome mà Playwright điều khiển.", fbProfile, fbInstall);
  const rToken = row("Token Playwright", "Tùy chọn: có token thì extension tự kết nối, không phải bấm Connect mỗi lượt.", tokInput, tokSave, tokClear);
  const rAccount = row("Tài khoản Flow", "Tài khoản Google mà Flow dùng để tạo ảnh.", fbAccount);
  const rLogin = row("Đăng nhập Google Flow", "Mở Chrome riêng để tự đăng nhập một lần; tool không bao giờ nhập hộ.", fbOpen, fbRecheck);
  rowsBrowser.append(rEngine, rProfile, rToken, rAccount, rLogin);
  let rs = {}, fb = { mode: "own", profile: "", profiles: [] };
  const BE = ["playwright", "devtools:own", "devtools:auto"], BE_LABELS = ["Playwright (mặc định)", "Chrome DevTools · Chrome riêng của tool", "Chrome DevTools · Chrome đang mở (autoConnect)"];
  const engineValue = () => (rs.browserEngine === "devtools" ? "devtools:" + (rs.devtoolsConnect || "own") : "playwright");
  const isDev = () => rs.browserEngine === "devtools";
  const devOwn = () => isDev() && (rs.devtoolsConnect || "own") === "own";
  const ownChrome = () => devOwn() || (!isDev() && fb.mode === "own"); // the tool's own Chrome of this session (not the person's real Chrome)
  const curProfile = () => (isDev() || fb.mode === "own" ? null : fb.profiles.find((x) => x.folder === fb.profile) || null);
  const imageValue = (r) => (r.imageBackend === "agent" ? (r.agentBackend === "antigravity" ? (r.agyImages === "flow" ? "agent-agy-flow" : "agent-agy") : "agent") : "codex");
  const flowUsed = () => { const v = imageValue(rs); return v === "agent" || v === "agent-agy-flow"; }; // the image choices that drive Google Flow in Chrome
  const engineMean = () => {
    const v = engineValue();
    if (v === "playwright") return "Playwright: dùng Chrome profile chọn ở dưới, với extension Playwright MCP Bridge (hoặc Chrome riêng của tool).";
    if (v === "devtools:own") return `DevTools + Chrome riêng của tool: một Chrome của CHÍNH phiên này (${ownPath}); đăng nhập Flow một lần cho mỗi phiên; không chọn Chrome profile.`;
    if (v === "devtools:auto") return "DevTools + Chrome đang mở: gắn vào Chrome bạn đang chạy, đã bật gỡ lỗi từ xa ở chrome://inspect/#remote-debugging (Chrome 144+); không chọn được profile.";
    return `DevTools gắn vào Chrome ở ${v.slice(9)}; không chọn được profile.`;
  };
  const refreshCheck = () => {
    const c = window.FlowCheck.flowAccountCheck(curProfile(), fbAccount.value);
    rAccount.mean(c.block || c.warn, c.block ? "bad" : "warn");
    fbAccount.style.borderColor = c.block ? "var(--destructive)" : c.warn ? "var(--amber-700)" : "";
  };
  const applyBrowser = () => {
    const v = engineValue(), extra = BE.includes(v) ? [] : [v];
    fill(bengine, [...BE, ...extra], [...BE_LABELS, ...extra.map((x) => "Chrome DevTools · " + x.slice(9))], v);
    if (!bengine.value) bengine.value = "playwright";
    rEngine.mean(engineMean());
    const p = curProfile(), pw = !isDev();
    rProfile.show(pw); rToken.show(pw && !!p && !!p.playwright_extension);
    fbInstall.hidden = !p || !!p.playwright_extension;
    rProfile.mean(fb.mode === "own" ? `Chrome riêng của tool: một Chrome của phiên này (${ownPath}); đăng nhập Flow một lần cho mỗi phiên.` : p && !p.playwright_extension ? "Profile này chưa có extension Playwright MCP Bridge: bấm Cài extension (mở trang cài trong đúng profile đó, bạn tự bấm Thêm)." : "Chrome thật của bạn qua extension; mỗi lượt bấm Connect trừ khi có token.", p && !p.playwright_extension ? "warn" : "");
    if (p) { const saved = !!p.token_saved; tokInput.placeholder = saved ? "Dán token mới để thay" : "Dán token của profile này"; rToken.cur(saved ? "Đã lưu token" : "", "ok"); rToken.mean(saved ? "Chạy không cần bấm Connect." : "Chưa lưu token: mỗi lượt bấm Connect."); }
    const used = flowUsed(), flowWhy = "Chỉ dùng khi Tạo ảnh là Claude (Flow) hoặc Antigravity (Flow).";
    rAccount.applies(used, flowWhy); if (used) refreshCheck();
    const own = ownChrome();
    if (rLogin.applies(used && own, !used ? flowWhy : "Đang dùng Chrome thật của bạn: đăng nhập Google ngay trong profile đó, không cần ở đây.")) { rLogin.mean(`Chrome riêng của phiên này (${ownPath}).`); loginState(false); } else rLogin.cur("");
    lockLive(live);
  };
  const loginState = async (fresh) => {
    rLogin.cur("Đang kiểm tra…");
    const r = await fetch("/api/flow-login/status" + (fresh ? "?fresh=1" : "")).then((x) => x.json()).catch(() => null);
    const s = r?.state, text = { logged_in: "Đã đăng nhập Google Flow", logged_out: "Chưa đăng nhập", busy: "Đang bận (Chrome đang mở hoặc đang chạy)" }[s] || "Chưa kiểm tra được";
    rLogin.cur(text + (s === "error" && r.detail ? ": " + r.detail : ""), s === "logged_in" ? "ok" : s === "logged_out" ? "error" : "idle");
  };
  const loadFb = () => fetch("/api/flow-browser").then((r) => r.json()).then((j) => {
    fb = { mode: j.mode === "own" ? "own" : "extension", profile: j.profile || "", profiles: j.profiles || [] };
    fill(fbProfile, ["own", ...fb.profiles.map((p) => p.folder)], ["Chrome riêng của tool", ...fb.profiles.map((p) => ((p.email || p.name || p.folder).split("@")[0]) + " · " + p.folder + (p.playwright_extension ? "" : " · chưa có extension"))], fb.mode === "own" ? "own" : fb.profile);
    fbProfile.title = fbProfile.selectedOptions[0]?.textContent || "";
  }).catch(() => {});
  const loadAccounts = () => {
    const cur = String(rs.flowAccount || "").toLowerCase(), list = [...new Set([...(rs.flowAccounts || []), ...(cur ? [cur] : [])])];
    fill(fbAccount, ["", ...list], ["Tự chọn tài khoản Flow", ...list], cur);
  };
  bengine.onchange = async () => {
    const [engine, ...rest] = bengine.value.split(":"), connect = rest.join(":");
    rEngine.result(await saveRs(engine === "devtools" ? { browserEngine: "devtools", devtoolsConnect: connect || "own" } : { browserEngine: "playwright" }));
    await loadRun(); // the server moves the Flow account to the Chrome the run will drive: re-read everything
  };
  fbProfile.onchange = async () => {
    const v = fbProfile.value, r = await post("/api/flow-browser", v === "own" ? { mode: "own" } : { mode: "extension", profile: v });
    await loadRun(); rProfile.result(r);
  };
  fbAccount.onchange = async () => { rAccount.result(await saveRs({ flowAccount: fbAccount.value })); refreshCheck(); };
  fbInstall.onclick = async () => { const r = await post("/api/flow-browser/install-extension", { profile: fbProfile.value }); rProfile.result(r, "Đã mở trang cài trong profile đó. Thêm xong, quay lại trang này."); };
  const saveToken = async (token) => {
    const profile = fbProfile.value, r = await post("/api/flow-browser/token", { profile, token });
    tokInput.value = "";
    if (r.error) return rToken.flash(r.error, true);
    const p = fb.profiles.find((x) => x.folder === profile); if (p) p.token_saved = !!r.token_saved;
    applyBrowser(); rToken.flash(r.token_saved ? "Đã lưu" : "Đã xoá");
  };
  tokSave.onclick = () => { const t = tokInput.value.trim(); if (t) saveToken(t); else { rToken.flash("Dán token (trang Playwright MCP Bridge của profile này) rồi bấm Lưu.", true); tokInput.focus(); } };
  tokInput.addEventListener("keydown", (e) => { if (e.key === "Enter") tokSave.click(); });
  tokClear.onclick = () => { const p = curProfile(); if (p && !p.token_saved) { tokInput.value = ""; rToken.flash("Chưa lưu token.", true); } else saveToken(""); };
  fbOpen.onclick = async () => { const r = await post("/api/flow-login/open", {}); if (r.error) rLogin.flash("Chưa mở được Chrome: " + r.error, true); else rLogin.flash("Đã mở Chrome: đăng nhập xong thì đóng cửa sổ đó rồi Kiểm tra lại."); };
  fbRecheck.onclick = () => loginState(true);
  addEventListener("focus", () => { if (!isDev() && flowUsed()) loadFb().then(applyBrowser); });

  // ===== 2. AI và model =====
  const rImage = row("Tạo ảnh", "AI tạo ảnh sản phẩm.", select("rv-image")), rText = row("Viết review", "AI viết nội dung review cho ảnh.", select("rv-text"));
  const rScan = row("Quét web", "AI mở một web shop, đọc menu và lấy sản phẩm.", select("rv-scan")), rReviews = row("Cập nhật số review", "AI đếm lại số review của sản phẩm trên web (chỉ đọc).", select("rv-reviews"));
  const rQueue = row("Hàng chờ và chuẩn bị trước", "AI chọn ảnh ngữ cảnh cho Thêm vào hàng chờ và Chuẩn bị trước.", select("rv-queue"));
  const rvImage = rImage.controls[0], rvText = rText.controls[0], rvScan = rScan.controls[0], rvReviews = rReviews.controls[0], rvQueue = rQueue.controls[0];
  const model = select("model"), effort = select("effort"), cmodel = select("cmodel"), ceffort = select("ceffort"), ccustom = el("input", "input ccustom"), amodel = select("amodel"), aeffort = select("aeffort");
  Object.assign(ccustom, { type: "text", maxLength: 60, placeholder: "claude-opus-5-5", spellcheck: false }); ccustom.setAttribute("aria-label", "Mã model Claude"); ccustom.hidden = true;
  const rCodex = row("Codex", "Model và mức suy nghĩ của Codex. Để mặc định thì Codex tự chọn. Áp dụng cho mọi phiên.", model, effort);
  const rClaude = row("Claude", "Model và mức suy nghĩ của Claude. Chọn Khác để nhập mã model.", cmodel, ceffort, ccustom);
  const rAgy = row("Antigravity", "Chưa chọn model: việc nhẹ (hàng chờ, chuẩn bị, ngữ cảnh) chạy Gemini 3.8 Flash (Medium), viết review dùng model mặc định.", amodel, aeffort);
  group(rowsAi, "Mỗi việc dùng AI nào"); rowsAi.append(rImage, rText, rScan, rReviews, rQueue);
  group(rowsAi, "Model và mức suy nghĩ"); rowsAi.append(rCodex, rClaude, rAgy);
  const acct = el("div"); acct.id = "acct"; rowsAi.append(acct); // Tài khoản AI and the install checks: setup-status.js
  const IMAGE_MEAN = { codex: "Codex tạo ảnh, không dùng trình duyệt.", agent: "Claude điều khiển Google Flow trong Chrome (theo mục Trình duyệt ở trên).", "agent-agy": "Antigravity tự tạo ảnh bằng subagent: không Flow, không Chrome.", "agent-agy-flow": "Antigravity điều khiển Google Flow trong Chrome (theo mục Trình duyệt ở trên)." };
  const effortNames = { low: "Thấp · ít token nhất", medium: "Vừa", high: "Cao", xhigh: "Rất cao", max: "Tối đa", ultra: "Siêu cao" };
  const effLabel = (e) => (e ? effortNames[e] : "Mức suy nghĩ mặc định");
  const aiOf = (v) => (v === "codex" ? "codex" : v === "agent" ? "claude" : "antigravity");
  const refreshUses = () => {
    const img = imageValue(rs), used = { codex: [], claude: [], antigravity: [] };
    used[aiOf(img)].push("Tạo ảnh");
    const rv = rs.reviewAi || "auto"; used[rv === "auto" ? aiOf(img) : rv].push("Viết review");
    used[rs.scanAgent === "antigravity" ? "antigravity" : "claude"].push("Quét web"); used[rs.reviewsAgent === "antigravity" ? "antigravity" : "claude"].push("Cập nhật số review"); used[rs.queueAgent === "antigravity" ? "antigravity" : "claude"].push("Hàng chờ và chuẩn bị trước");
    for (const [r, k] of [[rCodex, "codex"], [rClaude, "claude"], [rAgy, "antigravity"]]) r.mean(used[k].length ? "Đang dùng cho: " + used[k].join(", ") + "." : "Chưa có việc nào dùng AI này.");
  };
  const imageChanged = () => { rImage.mean(IMAGE_MEAN[rvImage.value]); rText.mean(rvText.value === "auto" ? "Tự động: lượt tạo ảnh bằng agent thì agent đó viết review, lượt Codex thì Codex viết." : ""); refreshUses(); };
  rvText.onchange = async () => { rText.result(await saveRs({ reviewAi: rvText.value })); rs.reviewAi = rvText.value; imageChanged(); };
  rvImage.onchange = async () => {
    // Claude (Flow) and Antigravity are the same agent run driven by a different agent (agentBackend); Codex leaves the agent as it is.
    const v = rvImage.value, part = v === "codex" ? { imageBackend: "codex" } : { imageBackend: "agent", agentBackend: v === "agent" ? "claude" : "antigravity", agyImages: v === "agent-agy-flow" ? "flow" : "self" };
    rImage.result(await saveRs(part));
    Object.assign(rs, part);
    if (!rs.threadsSaved) rvThreads.value = v === "codex" ? 2 : 1; // Codex keeps its old default 2 until a value is saved
    imageChanged(); applyBrowser();
  };
  for (const [r, key] of [[rScan, "scanAgent"], [rReviews, "reviewsAgent"], [rQueue, "queueAgent"]]) r.controls[0].onchange = async () => { r.result(await saveRs({ [key]: r.controls[0].value })); rs[key] = r.controls[0].value; refreshUses(); };
  // Codex model: /api/config/ai (empty keeps Codex's own default, saved for every tool).
  let models = [];
  const fillEfforts = (value) => { const m = models.find((x) => x.slug === model.value), list = ["", ...(m ? [].concat(m.efforts || []) : ["low", "medium", "high"])]; fill(effort, list, list.map((e) => (e ? effortNames[e] + (m && e === m.default_effort ? " (mặc định)" : "") : "Mức suy nghĩ mặc định")), value); };
  model.onchange = effort.onchange = async () => { fillEfforts(effort.value); rCodex.result(await post("/api/config/ai", { model: model.value, effort: effort.value })); };
  fetch("/api/config/ai").then((r) => r.json()).then((r) => {
    models = [].concat(r.models || []);
    const saved = r.settings || {};
    if (saved.model && !models.some((m) => m.slug === saved.model)) models.unshift({ slug: saved.model, name: saved.model, efforts: ["low", "medium", "high", "xhigh", "max", "ultra"], default_effort: "" });
    fill(model, ["", ...models.map((m) => m.slug)], ["Model mặc định của Codex", ...models.map((m) => m.name)], saved.model || "");
    fillEfforts(saved.effort || "");
  }).catch(() => { fill(model, [""], ["Model mặc định của Codex"], ""); fillEfforts(""); });
  // Claude: claudeModel = a listed alias / id or a custom id; claudeEffort = claude --effort, "" = no flag. The list comes from the server (claudeModelGroups).
  const CUSTOM = "__custom", CE = ["", "low", "medium", "high", "xhigh", "max"], DEFAULT_CM = "claude-sonnet-4-6", CM_RE = /^[A-Za-z0-9._\-[\]]{1,60}$/;
  const groupsOf = (groups, note) => groups.map((g) => { const og = el("optgroup"); og.label = g.family + (note && g.note ? " · " + g.note : ""); og.append(...g.models.map((m) => Object.assign(el("option", "", m.label), { value: m.id }))); return og; });
  let cgroups = [];
  const fillClaude = (value) => {
    const custom = !cgroups.flatMap((g) => g.models.map((m) => m.id)).includes(value);
    cmodel.replaceChildren(...groupsOf(cgroups, true), Object.assign(el("option", "", "Khác (nhập mã model)"), { value: CUSTOM }));
    cmodel.value = custom ? CUSTOM : value; ccustom.value = custom ? value : ""; ccustom.hidden = !custom;
  };
  const saveClaude = async () => {
    const custom = cmodel.value === CUSTOM, id = custom ? ccustom.value.trim() : cmodel.value;
    ccustom.hidden = !custom; ccustom.classList.toggle("bad", custom && !!id && !CM_RE.test(id));
    if (custom && !CM_RE.test(id)) return id ? rClaude.flash("Mã model chưa hợp lệ.", true) : undefined; // wait for a valid id
    rClaude.result(await saveRs({ claudeModel: id, claudeEffort: ceffort.value }));
  };
  cmodel.onchange = () => { if (cmodel.value === CUSTOM) { ccustom.hidden = false; ccustom.focus(); if (!ccustom.value.trim()) return; } saveClaude(); };
  ccustom.onchange = ceffort.onchange = saveClaude;
  // Antigravity: agyModel / agyEffort of this window; the model list is `agy models` read by the server.
  const fillAgy = (groups, value) => {
    const extra = value && !groups.flatMap((g) => g.models.map((m) => m.id)).includes(value) ? [Object.assign(el("option", "", value), { value })] : [];
    amodel.replaceChildren(Object.assign(el("option", "", "Model mặc định của Antigravity"), { value: "" }), ...extra, ...groupsOf(groups, true)); amodel.value = value || "";
  };
  amodel.onchange = aeffort.onchange = async () => rAgy.result(await saveRs({ agyModel: amodel.value, agyEffort: aeffort.value }));

  // ===== 3. Chạy =====
  const rvThreads = number("rv-threads", 1, 4, "Luồng"), projThreads = number("proj-threads", 1, 4, "Luồng của Dự án");
  const qCount = number("q-count", 1, 200, "Số sản phẩm vào hàng chờ"), qScenes = number("q-scenes", 1, 4, "Ảnh ngữ cảnh mỗi sản phẩm (hàng chờ)");
  const pCount = number("p-count", 0, 500, "Số sản phẩm chuẩn bị trước"), pScenes = number("p-scenes", 1, 4, "Ảnh ngữ cảnh mỗi sản phẩm (chuẩn bị trước)");
  const pRetry = el("input"); pRetry.type = "checkbox"; const pRetryLabel = el("label", "check"); pRetryLabel.append(pRetry, "Thử lại sản phẩm đã bỏ qua");
  const sMax = number("s-max", 1, 200, "Số sản phẩm tối đa mỗi danh mục");
  const rThreads = row("Luồng", "Số link chạy cùng lúc khi bấm Bắt đầu (1-4). Chưa chọn: Codex 2, agent 1.", rvThreads);
  const rProjThreads = row("Luồng của Dự án", "Số lượt chạy cùng lúc cho Thêm vào hàng chờ, Chuẩn bị trước, và số tab cho Quét cập nhật, Cập nhật số review (1-4).", projThreads);
  const rQ = row("Thêm vào hàng chờ", "Mặc định điền sẵn trong popup Dự án: số sản phẩm (1-200) và số ảnh ngữ cảnh mỗi sản phẩm (1-4).", mini("Sản phẩm", qCount), mini("Ảnh ngữ cảnh", qScenes));
  const rP = row("Chuẩn bị trước", "Mặc định điền sẵn trong popup Dự án: số sản phẩm (0 = tất cả còn lại) và ảnh ngữ cảnh (1-4, nên để 4).", mini("Sản phẩm", pCount), mini("Ảnh ngữ cảnh", pScenes), pRetryLabel);
  const rS = row("Quét web", "Số sản phẩm tối đa mỗi danh mục khi quét (1-200).", sMax);
  rowsRun.append(rThreads, rProjThreads, rQ, rP, rS);
  const saveNum = (r, input, key, lo, hi, d) => () => { const n = clamp(input.value, lo, hi, d); input.value = n; rs[key] = n; saveRs({ [key]: n }).then((x) => r.result(x)); };
  rvThreads.onchange = () => { const n = clamp(rvThreads.value, 1, 4, 1); rvThreads.value = n; rs.threadsSaved = true; saveRs({ threads: n }).then((x) => rThreads.result(x)); };
  projThreads.onchange = saveNum(rProjThreads, projThreads, "projectThreads", 1, 4, 1);
  qCount.onchange = saveNum(rQ, qCount, "queueCount", 1, 200, 10); qScenes.onchange = saveNum(rQ, qScenes, "queueScenes", 1, 4, 2);
  pCount.onchange = saveNum(rP, pCount, "prepCount", 0, 500, 50); pScenes.onchange = saveNum(rP, pScenes, "prepScenes", 1, 4, 4);
  pRetry.onchange = () => saveRs({ prepRetrySkipped: pRetry.checked }).then((x) => rP.result(x));
  sMax.onchange = saveNum(rS, sMax, "scanMax", 1, 200, 20);

  // ===== load =====
  const loadRun = async () => {
    const r = await fetch("/api/run-settings").then((x) => (x.ok ? x.json() : Promise.reject())).catch(() => null);
    if (!r) { rEngine.flash("Chưa đọc được cấu hình của phiên này.", true); return; }
    rs = r;
    fill(rvText, ["auto", "codex", "antigravity", "claude"], ["Tự động (theo AI tạo ảnh)", "Codex", "Antigravity CLI", "Claude"], r.reviewAi || "auto");
    fill(rvImage, ["codex", "agent", "agent-agy", "agent-agy-flow"], ["Codex", "Claude (Flow)", "Antigravity", "Antigravity (Flow)"], imageValue(r));
    for (const [box, key] of [[rvScan, "scanAgent"], [rvReviews, "reviewsAgent"], [rvQueue, "queueAgent"]]) fill(box, ["claude", "antigravity"], ["Claude", "Antigravity"], r[key] === "antigravity" ? "antigravity" : "claude");
    rvThreads.value = r.threadsSaved ? r.threads : imageValue(r) === "codex" ? 2 : 1;
    projThreads.value = r.projectThreads || r.threads || 1; qCount.value = r.queueCount || 10; qScenes.value = r.queueScenes || 2; pCount.value = r.prepCount ?? 50; pScenes.value = r.prepScenes || 4; pRetry.checked = r.prepRetrySkipped === true; sMax.value = r.scanMax || 20;
    cgroups = r.claudeModelGroups || []; fillClaude(r.claudeModel || DEFAULT_CM);
    fill(ceffort, CE, CE.map(effLabel), r.claudeEffort || "");
    fillAgy(r.agyModelGroups || [], r.agyModel || "");
    const ae = CE.filter((x) => x !== "max"); fill(aeffort, ae, ae.map(effLabel), r.agyEffort || "");
    loadAccounts(); await loadFb();
    imageChanged(); applyBrowser();
  };

  // ===== left nav, ?sec= =====
  const secs = [...document.querySelectorAll(".set-sec")], nav = $("#set-nav");
  let current = "", hold = 0;
  const setCurrent = (id) => {
    if (id === current) return;
    current = id;
    for (const a of nav.children) a.setAttribute("aria-current", a.dataset.sec === id ? "true" : "false");
    const q = new URLSearchParams(location.search); q.set("sec", id);
    history.replaceState(null, "", location.pathname + "?" + q);
    try { parent.postMessage({ pr: "sec", sec: id }, location.origin); } catch {}
  };
  const go = (id, smooth) => { const s = $("#sec-" + id); if (!s) return; if (id === "more") s.open = true; hold = Date.now() + 700; setCurrent(id); s.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" }); };
  for (const s of secs) {
    const a = el("a"); a.href = "?sec=" + s.dataset.sec; a.dataset.sec = s.dataset.sec; a.innerHTML = window.PRI(s.dataset.icon) + "<span></span>"; a.lastChild.textContent = s.dataset.title;
    a.onclick = (e) => { e.preventDefault(); go(s.dataset.sec, true); };
    nav.append(a);
  }
  const spy = () => { if (Date.now() < hold) return; let id = secs[0].dataset.sec; for (const s of secs) if (s.getBoundingClientRect().top <= 96) id = s.dataset.sec; setCurrent(id); };
  let tick = 0; addEventListener("scroll", () => { cancelAnimationFrame(tick); tick = requestAnimationFrame(spy); }, { passive: true });
  $("#sec-more .set-sum").insertAdjacentHTML("beforeend", window.PRI("chevronDown", "ic set-chev"));
  const start = params.get("sec"), first = secs.some((s) => s.dataset.sec === start) ? start : "browser";
  setCurrent(first); if (start) go(first, false);
  loadRun().then(() => { if (start) go(first, false); });

  // ===== a run in progress =====
  // A changed setting only reaches the NEXT run, except Chrome profile and Trình duyệt: a run that drives Google Flow reads them on every prompt, so they stay closed until it ends (the server refuses them too).
  const note = $(".run-note"), BASE = "Đang có lượt chạy: thay đổi ở đây áp dụng cho lượt sau.", WHY = "Đang chạy: lượt đang chạy đọc lựa chọn này ở mỗi lần gửi Flow. Dừng lượt chạy hoặc chờ xong rồi đổi.";
  let live = false;
  function lockLive(on) {
    live = on;
    for (const [box, r] of [[bengine, rEngine], [fbProfile, rProfile]]) { box.disabled = on; r.why(on ? WHY : ""); }
  }
  const poll = async () => {
    const a = await fetch("/api/run/active-links", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!a || typeof a.active !== "boolean") return;
    note.hidden = !a.active;
    note.textContent = BASE + (a.flow ? " Trình duyệt và Chrome profile bị khóa cho tới khi lượt chạy xong." : "");
    if (!!a.flow !== live) lockLive(!!a.flow);
  };
  poll(); setInterval(poll, 5000);
})();
