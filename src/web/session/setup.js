// Cấu hình page (setup.html). One card per section, in the order a person works through them:
//   browser  Trình duyệt và tài khoản Flow    ai  AI và model (+ tài khoản AI, setup-status.js)    run  Chạy    more  Khác (collapsed; usage + network, setup-status.js / setup-net.js)
// Every row = a plain label, the control and its state ("Đã lưu" / the result) next to it. No descriptions; only the short reason a control is locked.
// Everything saves on change through the same endpoints as before (/api/run-settings, /api/flow-browser, /api/config/ai ...). ?sec=<section> keeps the place;
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const post = (path, data) => fetch(path, { method: "POST", body: data ? JSON.stringify(data) : undefined }).then((r) => r.json()).catch(() => ({ error: "Could not connect." }));
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
  const params = new URLSearchParams(location.search);
  fetch("/api/root").then((r) => r.json()).then((r) => { if (r.version) document.title = `Settings ${r.version}`; }).catch(() => {});

  // ----- one setting row -----
  // row(label, help, ...controls) -> .srow with: mean(text, tone) sentence under the help, why(text) the reason a control is locked,
  // cur(text, state) the current state next to the control, flash(text, bad) a short "Đã lưu" / error, show(bool), applies(bool, reason) hide-by-disable.
  const row = (label, help, ...controls) => {
    const r = el("div", "srow"), lab = el("div", "lab"), ctl = el("div", "ctl");
    const mean = el("small", "mean"), why = el("small", "mean"), cur = el("span", "status-text"), st = el("span", "status-text");
    mean.hidden = why.hidden = cur.hidden = st.hidden = true; st.setAttribute("role", "status");
    lab.append(el("b", "", label), why); // no help line, no consequence sentence: the label and the control say it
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
    r.result = (res, ok = "Saved") => { r.flash(res && res.error ? res.error : ok, !!(res && res.error)); return res; };
    return r;
  };
  const group = (parent, title) => parent.append(el("h3", "sub-title", title));
  const select = (cls) => el("select", "select " + cls);
  const number = (cls, min, max, label) => { const i = el("input", "input num " + cls); Object.assign(i, { type: "number", min, step: 1 }); if (max != null) i.max = max; i.setAttribute("aria-label", label); return i; };
  const mini = (text, input) => { const l = el("label", "mini"); l.append(el("span", "", text), input); return l; };
  const button = (text, cls = "") => { const b = el("button", "btn " + cls, text); b.type = "button"; b.dataset.variant = "outline"; return b; };
  const fill = (sel, values, labels, value) => { sel.replaceChildren(...values.map((v, i) => Object.assign(el("option", "", labels[i]), { value: v }))); sel.value = values.includes(value) ? value : ""; };
  const clamp = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, hi == null ? n : Math.min(hi, n)) : d; };
  window.SetupKit = { $, el, post, row, group, button, fill };

  const rowsBrowser = $("#rows-browser"), rowsAi = $("#rows-ai"), rowsRun = $("#rows-run");
  const sessionName = (((window.PR && PR.base) || "").split("/")[2] || "").replace(/^_default$/, "");
  const ownPath = (sessionName ? `workspace-sessions/${sessionName}` : "workspace") + "/chrome-profile";
  const saveRs = (part) => post("/api/run-settings", part);

  // ===== 1. Trình duyệt và tài khoản Flow =====
  const bengine = select("bengine"), fbProfile = select("fb-profile"), fbInstall = button("Install extension", "fb-install"), fbAccount = select("fb-account");
  const tokInput = el("input", "input fb-token"), tokSave = button("Save"), tokClear = button("Clear"), fbOpen = button("Open Chrome to log in", "fb-open"), fbRecheck = button("Check again", "fb-recheck");
  Object.assign(tokInput, { type: "password", autocomplete: "off" }); tokInput.setAttribute("aria-label", "Token Playwright");
  const rEngine = row("Browser", "Used by every step that needs a browser: Flow image generation, Scan website, Update reviews (also when the AI is Antigravity).", bengine);
  const rProfile = row("Chrome profile", "The Chrome that Playwright controls.", fbProfile, fbInstall);
  const rToken = row("Playwright token", "Optional: with a token the extension connects by itself, no need to click Connect on every run.", tokInput, tokSave, tokClear);
  const rAccount = row("Flow account", "The Google account Flow uses to generate images.", fbAccount);
  const rLogin = row("Google Flow login", "Opens a separate Chrome so you can log in once yourself; the tool never types it for you.", fbOpen, fbRecheck);
  rowsBrowser.append(rEngine, rProfile, rToken, rAccount, rLogin);
  let rs = {}, fb = { mode: "own", profile: "", profiles: [] };
  const BE = ["playwright", "devtools:own", "devtools:auto"], BE_LABELS = ["Playwright (default)", "Chrome DevTools · the tool's own Chrome", "Chrome DevTools · the Chrome that is already open (autoConnect)"];
  const engineValue = () => (rs.browserEngine === "devtools" ? "devtools:" + (rs.devtoolsConnect || "own") : "playwright");
  const isDev = () => rs.browserEngine === "devtools";
  const devOwn = () => isDev() && (rs.devtoolsConnect || "own") === "own";
  const ownChrome = () => devOwn() || (!isDev() && fb.mode === "own"); // the tool's own Chrome of this session (not the person's real Chrome)
  const curProfile = () => (isDev() || fb.mode === "own" ? null : fb.profiles.find((x) => x.folder === fb.profile) || null);
  const imageValue = (r) => (r.imageBackend === "muse" ? "muse" : r.imageBackend === "agent" ? (r.agentBackend === "antigravity" ? (r.agyImages === "flow" ? "agent-agy-flow" : "agent-agy") : "agent") : "codex");
  const flowUsed = () => { const v = imageValue(rs); return v === "agent" || v === "agent-agy-flow"; }; // the image choices that drive Google Flow in Chrome
  const engineMean = () => {
    const v = engineValue();
    if (v === "playwright") return "Playwright: uses the Chrome profile chosen below, with the Playwright MCP Bridge extension (or the tool's own Chrome).";
    if (v === "devtools:own") return `DevTools + the tool's own Chrome: a Chrome that belongs to THIS session (${ownPath}); log in to Flow once per session; no Chrome profile to choose.`;
    if (v === "devtools:auto") return "DevTools + open Chrome: attaches to the Chrome you are running, with remote debugging turned on at chrome://inspect/#remote-debugging (Chrome 144+); no profile to choose.";
    return `DevTools attaches to Chrome at ${v.slice(9)}; no profile to choose.`;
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
    rProfile.mean(fb.mode === "own" ? `The tool's own Chrome: a Chrome for this session (${ownPath}); log in to Flow once per session.` : p && !p.playwright_extension ? "This profile does not have the Playwright MCP Bridge extension yet: click Install extension (it opens the install page in that profile, then you click Add)." : "Your real Chrome through the extension; click Connect on every run unless a token is saved.", p && !p.playwright_extension ? "warn" : "");
    if (p) { const saved = !!p.token_saved; tokInput.placeholder = saved ? "Paste a new token to replace it" : "Paste this profile's token"; rToken.cur(saved ? "Token saved" : "", "ok"); rToken.mean(saved ? "Runs without clicking Connect." : "No token saved: click Connect on every run."); }
    const used = flowUsed(), flowWhy = "Only used when Image generation is Claude (Flow) or Antigravity (Flow).";
    rAccount.applies(used, flowWhy); if (used) refreshCheck();
    const own = ownChrome();
    if (rLogin.applies(used && own, !used ? flowWhy : "Using your real Chrome: log in to Google in that profile, not here.")) { rLogin.mean(`This session's own Chrome (${ownPath}).`); loginState(false); } else rLogin.cur("");
    lockLive(live);
  };
  const loginState = async (fresh) => {
    rLogin.cur("Checking…");
    const r = await fetch("/api/flow-login/status" + (fresh ? "?fresh=1" : "")).then((x) => x.json()).catch(() => null);
    const s = r?.state, text = { logged_in: "Logged in to Google Flow", logged_out: "Not logged in", busy: "Busy (Chrome is open or running)" }[s] || "Could not check";
    rLogin.cur(text + (s === "error" && r.detail ? ": " + r.detail : ""), s === "logged_in" ? "ok" : s === "logged_out" ? "error" : "idle");
  };
  const loadFb = () => fetch("/api/flow-browser").then((r) => r.json()).then((j) => {
    fb = { mode: j.mode === "own" ? "own" : "extension", profile: j.profile || "", profiles: j.profiles || [] };
    fill(fbProfile, ["own", ...fb.profiles.map((p) => p.folder)], ["The tool's own Chrome", ...fb.profiles.map((p) => ((p.email || p.name || p.folder).split("@")[0]) + " · " + p.folder + (p.playwright_extension ? "" : " · no extension"))], fb.mode === "own" ? "own" : fb.profile);
    fbProfile.title = fbProfile.selectedOptions[0]?.textContent || "";
  }).catch(() => {});
  const loadAccounts = () => {
    const cur = String(rs.flowAccount || "").toLowerCase(), list = [...new Set([...(rs.flowAccounts || []), ...(cur ? [cur] : [])])];
    fill(fbAccount, ["", ...list], ["Choose the Flow account automatically", ...list], cur);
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
  fbInstall.onclick = async () => { const r = await post("/api/flow-browser/install-extension", { profile: fbProfile.value }); rProfile.result(r, "Opened the install page in that profile. After adding it, come back to this page."); };
  const saveToken = async (token) => {
    const profile = fbProfile.value, r = await post("/api/flow-browser/token", { profile, token });
    tokInput.value = "";
    if (r.error) return rToken.flash(r.error, true);
    const p = fb.profiles.find((x) => x.folder === profile); if (p) p.token_saved = !!r.token_saved;
    applyBrowser(); rToken.flash(r.token_saved ? "Saved" : "Cleared");
  };
  tokSave.onclick = () => { const t = tokInput.value.trim(); if (t) saveToken(t); else { rToken.flash("Paste the token (from this profile's Playwright MCP Bridge page), then click Save.", true); tokInput.focus(); } };
  tokInput.addEventListener("keydown", (e) => { if (e.key === "Enter") tokSave.click(); });
  tokClear.onclick = () => { const p = curProfile(); if (p && !p.token_saved) { tokInput.value = ""; rToken.flash("No token saved.", true); } else saveToken(""); };
  fbOpen.onclick = async () => { const r = await post("/api/flow-login/open", {}); if (r.error) rLogin.flash("Could not open Chrome: " + r.error, true); else rLogin.flash("Chrome opened: log in, close that window, then click Check again."); };
  fbRecheck.onclick = () => loginState(true);
  addEventListener("focus", () => { if (!isDev() && flowUsed()) loadFb().then(applyBrowser); });

  // ===== 2. AI và model =====
  const rImage = row("Image generation", "The AI that generates product images.", select("rv-image")), rText = row("Review writing", "The AI that writes the review text for the photos.", select("rv-text"));
  const rScan = row("Scan website", "The AI that opens a shop website, reads the menu and collects products.", select("rv-scan")), rReviews = row("Update review counts", "The AI that recounts product reviews on the website (read-only).", select("rv-reviews"));
  const rQueue = row("Queue and prepare ahead", "The AI that picks context photos for Add to queue and Prepare ahead.", select("rv-queue"));
  const rvImage = rImage.controls[0], rvText = rText.controls[0], rvScan = rScan.controls[0], rvReviews = rReviews.controls[0], rvQueue = rQueue.controls[0];
  const model = select("model"), effort = select("effort"), cmodel = select("cmodel"), ceffort = select("ceffort"), ccustom = el("input", "input ccustom"), amodel = select("amodel"), aeffort = select("aeffort");
  Object.assign(ccustom, { type: "text", maxLength: 60, placeholder: "claude-opus-5-5", spellcheck: false }); ccustom.setAttribute("aria-label", "Claude model ID"); ccustom.hidden = true;
  const rCodex = row("Codex", "Codex model and reasoning level. Leave on default and Codex picks. Applies to every session.", model, effort);
  const rClaude = row("Claude", "Claude model and reasoning level. Choose Other to enter a model ID.", cmodel, ceffort, ccustom);
  const rAgy = row("Antigravity", "No model chosen: light tasks (queue, prepare, context) run Gemini 3.8 Flash (Medium), review writing uses the default model.", amodel, aeffort);
  group(rowsAi, "Which AI does each task"); rowsAi.append(rImage, rText, rScan, rReviews, rQueue);
  group(rowsAi, "Models and reasoning level"); rowsAi.append(rCodex, rClaude, rAgy);
  const acct = el("div"); acct.id = "acct"; rowsAi.append(acct); // Tài khoản AI and the install checks: setup-status.js
  const IMAGE_MEAN = { codex: "Codex generates the images, no browser used.", agent: "Claude drives Google Flow in Chrome (per the Browser row above).", "agent-agy": "Antigravity generates images itself with a subagent: no Flow, no Chrome.", "agent-agy-flow": "Antigravity drives Google Flow in Chrome (per the Browser row above).", muse: "Muse Router makes small pictures (about 498 px wide, flagged as low resolution); the product can drift in colour, so check every picture. Max 2 at a time. No browser used." };
  const effortNames = { low: "Low · fewest tokens", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max", ultra: "Ultra" };
  const effLabel = (e) => (e ? effortNames[e] : "Default reasoning level");
  const aiOf = (v) => (v === "codex" || v === "muse" ? "codex" : v === "agent" ? "claude" : "antigravity");
  const refreshUses = () => {
    const img = imageValue(rs), used = { codex: [], claude: [], antigravity: [] };
    if (img !== "muse") used[aiOf(img)].push("Image generation");
    const rv = rs.reviewAi || "auto"; if (rv !== "muse") used[rv === "auto" ? aiOf(img) : rv].push("Review writing");
    used[rs.scanAgent === "antigravity" ? "antigravity" : "claude"].push("Scan website"); used[rs.reviewsAgent === "antigravity" ? "antigravity" : "claude"].push("Update review counts"); used[rs.queueAgent === "antigravity" ? "antigravity" : "claude"].push("Queue and prepare ahead");
    for (const [r, k] of [[rCodex, "codex"], [rClaude, "claude"], [rAgy, "antigravity"]]) r.mean(used[k].length ? "Used for: " + used[k].join(", ") + "." : "No task uses this AI.");
  };
  const imageChanged = () => { rImage.mean(IMAGE_MEAN[rvImage.value] + (rvImage.value === "muse" ? ` Muse key ${rs.museKey ? "found" : "missing"}.` : "")); rText.mean(rvText.value === "auto" ? "Automatic: in an agent image run that agent writes the reviews, in a Codex run Codex writes them." : rvText.value === "muse" ? `Experimental, saves Claude quota: Muse writes the review text only (it cannot see the photo), product classification stays on Codex. Muse key ${rs.museKey ? "found" : "missing"}.` : ""); refreshUses(); };
  rvText.onchange = async () => { rText.result(await saveRs({ reviewAi: rvText.value })); rs.reviewAi = rvText.value; imageChanged(); };
  rvImage.onchange = async () => {
    // Claude (Flow) and Antigravity are the same agent run driven by a different agent (agentBackend); Codex leaves the agent as it is.
    const v = rvImage.value, part = v === "codex" || v === "muse" ? { imageBackend: v } : { imageBackend: "agent", agentBackend: v === "agent" ? "claude" : "antigravity", agyImages: v === "agent-agy-flow" ? "flow" : "self" };
    rImage.result(await saveRs(part));
    Object.assign(rs, part);
    if (!rs.threadsSaved) rvThreads.value = v === "codex" ? 2 : 1; // Codex keeps its old default 2 until a value is saved
    imageChanged(); applyBrowser();
  };
  for (const [r, key] of [[rScan, "scanAgent"], [rReviews, "reviewsAgent"], [rQueue, "queueAgent"]]) r.controls[0].onchange = async () => { r.result(await saveRs({ [key]: r.controls[0].value })); rs[key] = r.controls[0].value; refreshUses(); };
  // Codex model: /api/config/ai (empty keeps Codex's own default, saved for every tool).
  let models = [];
  const fillEfforts = (value) => { const m = models.find((x) => x.slug === model.value), list = ["", ...(m ? [].concat(m.efforts || []) : ["low", "medium", "high"])]; fill(effort, list, list.map((e) => (e ? effortNames[e] + (m && e === m.default_effort ? " (default)" : "") : "Default reasoning level")), value); };
  model.onchange = effort.onchange = async () => { fillEfforts(effort.value); rCodex.result(await post("/api/config/ai", { model: model.value, effort: effort.value })); };
  fetch("/api/config/ai").then((r) => r.json()).then((r) => {
    models = [].concat(r.models || []);
    const saved = r.settings || {};
    if (saved.model && !models.some((m) => m.slug === saved.model)) models.unshift({ slug: saved.model, name: saved.model, efforts: ["low", "medium", "high", "xhigh", "max", "ultra"], default_effort: "" });
    fill(model, ["", ...models.map((m) => m.slug)], ["Codex default model", ...models.map((m) => m.name)], saved.model || "");
    fillEfforts(saved.effort || "");
  }).catch(() => { fill(model, [""], ["Codex default model"], ""); fillEfforts(""); });
  // Claude: claudeModel = a listed alias / id or a custom id; claudeEffort = claude --effort, "" = no flag. The list comes from the server (claudeModelGroups).
  const CUSTOM = "__custom", CE = ["", "low", "medium", "high", "xhigh", "max"], DEFAULT_CM = "claude-sonnet-4-6", CM_RE = /^[A-Za-z0-9._\-[\]]{1,60}$/;
  const groupsOf = (groups, note) => groups.map((g) => { const og = el("optgroup"); og.label = g.family + (note && g.note ? " · " + g.note : ""); og.append(...g.models.map((m) => Object.assign(el("option", "", m.label), { value: m.id }))); return og; });
  let cgroups = [];
  const fillClaude = (value) => {
    const custom = !cgroups.flatMap((g) => g.models.map((m) => m.id)).includes(value);
    cmodel.replaceChildren(...groupsOf(cgroups, true), Object.assign(el("option", "", "Other (enter a model ID)"), { value: CUSTOM }));
    cmodel.value = custom ? CUSTOM : value; ccustom.value = custom ? value : ""; ccustom.hidden = !custom;
  };
  const saveClaude = async () => {
    const custom = cmodel.value === CUSTOM, id = custom ? ccustom.value.trim() : cmodel.value;
    ccustom.hidden = !custom; ccustom.classList.toggle("bad", custom && !!id && !CM_RE.test(id));
    if (custom && !CM_RE.test(id)) return id ? rClaude.flash("Invalid model ID.", true) : undefined; // wait for a valid id
    rClaude.result(await saveRs({ claudeModel: id, claudeEffort: ceffort.value }));
  };
  cmodel.onchange = () => { if (cmodel.value === CUSTOM) { ccustom.hidden = false; ccustom.focus(); if (!ccustom.value.trim()) return; } saveClaude(); };
  ccustom.onchange = ceffort.onchange = saveClaude;
  // Antigravity: agyModel / agyEffort of this window; the model list is `agy models` read by the server.
  const fillAgy = (groups, value) => {
    const extra = value && !groups.flatMap((g) => g.models.map((m) => m.id)).includes(value) ? [Object.assign(el("option", "", value), { value })] : [];
    amodel.replaceChildren(Object.assign(el("option", "", "Antigravity default model"), { value: "" }), ...extra, ...groupsOf(groups, true)); amodel.value = value || "";
  };
  amodel.onchange = aeffort.onchange = async () => rAgy.result(await saveRs({ agyModel: amodel.value, agyEffort: aeffort.value }));

  // ===== 3. Chạy =====
  // ONE Threads number for the whole tool: Start, Add to queue, Prepare ahead, scans, review counts. Edited only here.
  const rvThreads = number("rv-threads", 1, undefined, "Threads");
  const rThreads = row("Threads", "Runs at the same time everywhere: Start, Add to queue, Prepare ahead, scans and review counts (1 or more). Google Flow and browser-driven engines always run one at a time.", rvThreads);
  const rPrompt = row("Prompt type", "Auto picks the prompt type from the product. Set it when every product of this project is the same kind (e.g. Sign for neon).", select("rv-prompt"));
  const rvPrompt = rPrompt.controls[0];
  rvPrompt.onchange = async () => { rPrompt.result(await saveRs({ promptModule: rvPrompt.value })); rs.promptModule = rvPrompt.value; };
  const rvCount = number("rv-qcount", 1, undefined, "Products per run"), rvScenes = number("rv-qscenes", 1, 4, "Photos per product");
  const rCount = row("Products per run", "How many products one click on Run takes: the products of the project with the fewest reviews come first (1 or more).", rvCount);
  const rScenes = row("Photos per product", "Review photos drawn for each product from the project's library (1 to 4).", rvScenes);
  rvCount.onchange = () => { const n = clamp(rvCount.value, 1, undefined, 40); rvCount.value = n; saveRs({ queueCount: n }).then((x) => rCount.result(x)); };
  rvScenes.onchange = () => { const n = clamp(rvScenes.value, 1, 4, 2); rvScenes.value = n; saveRs({ queueScenes: n }).then((x) => rScenes.result(x)); };
  const rPick = row("Scene picking", "Random: the photos of each product are drawn from the project's library by code, no AI, in seconds. AI picks: an AI looks at candidate photos (queue prompt) and chooses.", select("rv-pick"));
  const rvPick = rPick.controls[0];
  rvPick.onchange = async () => { rPick.result(await saveRs({ scenePick: rvPick.value })); rs.scenePick = rvPick.value; };
  const rSign = row("Sign design", "Similar: neon and lit signs are designed anew in the style of the listing (new text, font and logo). Same as listing: the artwork stays and only the text changes.", select("rv-sign"));
  const rvSign = rSign.controls[0];
  rvSign.onchange = async () => { rSign.result(await saveRs({ signDesign: rvSign.value })); rs.signDesign = rvSign.value; };
  rowsRun.append(rThreads, rCount, rScenes, rPick, rPrompt, rSign); rThreads.querySelector(".lab").append(el("small", "mean", "Runs at the same time everywhere: Start, Add to queue, Prepare ahead, scans and review counts (1 or more). Google Flow and browser-driven engines always run one at a time."));
  rvThreads.onchange = () => { const n = clamp(rvThreads.value, 1, undefined, 1); rvThreads.value = n; rs.threadsSaved = true; saveRs({ threads: n }).then((x) => rThreads.result(x)); };

  // ===== load =====
  const loadRun = async () => {
    const r = await fetch("/api/run-settings").then((x) => (x.ok ? x.json() : Promise.reject())).catch(() => null);
    if (!r) { rEngine.flash("Could not read this session's settings.", true); return; }
    rs = r;
    fill(rvText, ["auto", "codex", "antigravity", "claude", "muse"], ["Automatic (follows the image AI)", "Codex", "Antigravity CLI", "Claude", "Muse"], r.reviewAi || "auto");
    const museTxt = [...rvText.options].find((o) => o.value === "muse");
    if (museTxt) { museTxt.disabled = !r.museKey; museTxt.title = r.museKey ? "Muse writes the review text only; it cannot see the photo, so product classification stays on Codex" : "Muse key missing: put muse-router.json in workspace/secrets/"; }
    fill(rvImage, ["codex", "agent", "agent-agy", "agent-agy-flow", "muse"], ["Codex", "Claude (Flow)", "Antigravity", "Antigravity (Flow)", "Muse (experimental)"], imageValue(r));
    // Muse needs its key file (workspace/secrets/muse-router.json): without it the option is shown but cannot be chosen.
    const museOpt = [...rvImage.options].find((o) => o.value === "muse");
    if (museOpt) { museOpt.disabled = !r.museKey; museOpt.title = r.museKey ? "Muse key found" : "Muse key missing: put muse-router.json in workspace/secrets/"; }
    rvImage.title = r.museKey ? "" : "Muse (experimental): key missing, add workspace/secrets/muse-router.json to enable it";
    for (const [box, key] of [[rvScan, "scanAgent"], [rvReviews, "reviewsAgent"], [rvQueue, "queueAgent"]]) fill(box, ["claude", "antigravity"], ["Claude", "Antigravity"], r[key] === "antigravity" ? "antigravity" : "claude");
    fill(rvPrompt, ["auto", "worn", "surface", "furniture-floor", "wall-mounted", "sign-lit"], ["Auto", "Worn", "Surface", "Furniture", "Wall-mounted", "Sign (lit)"], r.promptModule || "auto");
    fill(rvPick, ["random", "ai"], ["Random (no AI)", "AI picks (queue prompt)"], r.scenePick === "ai" ? "ai" : "random");
    fill(rvSign, ["similar", "same"], ["Similar (new text, font, logo)", "Same as listing (only the text changes)"], r.signDesign === "same" ? "same" : "similar");
    rvCount.value = r.queueCount; rvScenes.value = r.queueScenes;
    rvThreads.value = r.threadsSaved ? r.threads : imageValue(r) === "codex" ? 2 : 1;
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
  const note = $(".run-note"), BASE = "A run is in progress: changes here apply to the next run.", WHY = "Running: the current run reads this choice on every Flow submit. Stop the run or wait for it to finish, then change it.";
  let live = false;
  function lockLive(on) {
    live = on;
    for (const [box, r] of [[bengine, rEngine], [fbProfile, rProfile]]) { box.disabled = on; r.why(on ? WHY : ""); }
  }
  const poll = async () => {
    const a = await fetch("/api/run/active-links", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!a || typeof a.active !== "boolean") return;
    note.hidden = !a.active;
    note.textContent = BASE + (a.flow ? " Browser and Chrome profile are locked until the run finishes." : "");
    if (!!a.flow !== live) lockLive(!!a.flow);
  };
  poll(); setInterval(poll, 5000);
})();
