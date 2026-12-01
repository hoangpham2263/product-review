// Cấu hình page, part 2 (loaded after setup.js, uses window.SetupKit): inside "AI và model" the AI accounts and the install checks (POST /api/setup steps,
// each AI with the account it is signed in to, a button where it can be fixed or changed, Cài / cập nhật tất cả AI), and inside "Khác" the Lượt dùng AI table.
(() => {
  const { $, el, post, row, group, button } = window.SetupKit;
  const acct = $("#acct"), more = $("#rows-more");

  // ----- markup -----
  const all = button("Install / update all AI", "all"); all.dataset.variant = "default"; all.classList.add("primary");
  const again = button("Check again", "again");
  const rAll = row("Install and login", "Install or update Codex and Antigravity CLI, then re-check the items below.", all, again);
  const result = el("div", "note-line"); result.id = "all-result"; result.hidden = true;
  const ai = el("div", "items"), base = el("div", "items");
  group(acct, "AI accounts and installs"); acct.append(rAll, result);
  group(acct, "AI accounts"); acct.append(ai);
  group(acct, "Installed on this computer"); acct.append(base);

  // Which list each step is in, in this order; anything else the check adds goes under Cài đặt trên máy.
  const AI = ["login", "antigravity"], BASE = ["node", "codex"];
  const NAMES = { login: "Codex (ChatGPT)", antigravity: "Antigravity CLI", node: "Node.js", codex: "Codex" };
  const LABELS = { install: "Install", login: "Log in", antigravity: "Log in" };
  // Beside the sign-in button: the AI's own site in Chrome, to see or switch the account there.
  const SITES = { login: [["Open ChatGPT", "chatgpt"]] };
  const WAIT = { install: "Installing…", login: "Opening the login page…", antigravity: "Terminal opened: type /login, then click Check again.", site: "Page opened. When done, click Check again." };
  // Status marks are Lucide icons (window.PRI); the pending mark is a spinner.
  const mark = (r, name, color = "") => { r.mark.innerHTML = window.PRI(name, "ic" + (name === "loaderCircle" ? " ic-spin" : "")); r.mark.style.color = color; };
  const marks = { ok: ["circleCheck", "var(--emerald-700)"], fail: ["circleX", "var(--destructive)"], warn: ["circleAlert", "var(--amber-700)"] };
  const items = new Map();
  const item = (id, parent) => {
    const box = el("div", "item"), m = el("span", "mark"), body = el("div", "body"), side = el("div", "side");
    const name = el("div", "name", NAMES[id] || ""), account = el("div", "account"), detail = el("div", "detail", "Checking…"), uses = el("div", "uses"), extra = el("div");
    const fix = button(""); fix.hidden = true;
    body.append(name, account, detail, uses, extra); side.append(fix);
    box.append(m, body, side); parent.append(box);
    m.innerHTML = window.PRI("loaderCircle", "ic ic-spin");
    const r = { box, mark: m, name, account, detail, uses, extra, fix, side };
    items.set(id, r);
    return r;
  };
  for (const id of AI) item(id, ai);
  for (const id of BASE) item(id, base);

  // Cài / cập nhật tất cả AI (server: step update-all), then the check again.
  all.onclick = async () => {
    all.disabled = true; result.hidden = false; result.textContent = "Installing and updating…";
    const r = await post("/api/setup-step", { step: "update-all" });
    const results = r.results || [{ name: "Error", ok: false, message: r.error || "Could not run." }];
    result.replaceChildren(...results.map((x) => { const d = el("div"); d.innerHTML = window.PRI(x.ok ? "circleCheck" : "circleX", "ic ic-lead"); d.append(`${x.name}${x.message ? ": " + x.message : ""}`); return d; }));
    all.disabled = false;
    check();
  };

  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true; again.disabled = true;
    for (const r of items.values()) { mark(r, "loaderCircle"); r.detail.textContent = "Checking…"; r.fix.hidden = true; r.side.querySelectorAll(".site").forEach((b) => b.remove()); }
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 60000);
    const report = await fetch("/api/setup", { method: "POST", signal: abort.signal, cache: "no-store" }).then((r) => r.json())
      .catch((e) => ({ error: e.name === "AbortError" ? "The check timed out. Click Check again." : "Lost connection to the app. Click Check again." }));
    clearTimeout(timer);
    const steps = [].concat(report.Steps || []);
    if (!steps.length) for (const r of items.values()) { mark(r, "circleAlert", marks.warn[1]); r.detail.textContent = report.error || "Could not check. Click Check again."; }
    const quota = steps.find((s) => s.Id === "quota");
    for (const step of steps) {
      const r = items.get(step.Id) || (step.Id !== "quota" && item(step.Id, base));
      if (!r) continue;
      if (!NAMES[step.Id]) r.name.textContent = step.Title;
      const [markName, color] = marks[step.State] || ["circle", ""];
      mark(r, markName, color);
      // Status only: the first clause of the check's detail ("Chưa cài", "Đã đăng nhập"), never its explanation.
      const brief = (d) => String(d || "").split(/\.\s|\s\(|\s[—–-]\s|:\s/)[0].trim();
      r.detail.textContent = brief(step.Detail);
      // The AIs: whose account; Codex also shows what is left of its quota. Expired or signed out still names whose account it was.
      const isAi = AI.includes(step.Id), lapsed = { expired: " · expired", signedout: " · signed out" }[step.SignIn] || "";
      r.account.hidden = !isAi;
      r.account.textContent = step.Account ? `Account: ${step.Account}${lapsed}` : step.State === "ok" ? "Account: email could not be read" : "Account: not logged in";
      r.account.classList.toggle("none", !step.Account || !!lapsed);
      r.uses.textContent = "";
      if (step.Id === "login" && quota && quota.State !== "wait" && quota.Detail) r.detail.textContent = `${brief(step.Detail)} · Quota: ${quota.Detail}`;
      if (step.Action) {
        const signedIn = step.State === "ok";
        r.fix.textContent = signedIn && AI.includes(step.Action) ? "Switch account" : ["expired", "signedout"].includes(step.SignIn) ? "Log in again" : LABELS[step.Action] || "Open";
        r.fix.classList.toggle("accent", !signedIn);
        r.fix.hidden = false;
        r.fix.onclick = () => fix(step, r);
      }
      if (step.Action && SITES[step.Id]) for (const [text, site] of SITES[step.Id]) {
        const b = button(text, "site");
        b.onclick = () => fix({ ...step, Action: "site" }, r, site);
        r.side.append(b);
      }
    }
    if (!items.get("login").detail.dataset.code) watchLogin();
    again.disabled = false; checking = false;
  };

  // While Codex signs in: the one-time code to type on the page opened in Chrome, with Chép mã.
  let watching = 0;
  const watchLogin = () => {
    if (watching) return;
    watching = setInterval(async () => {
      const { code } = await fetch("/api/setup-login").then((r) => r.json()).catch(() => ({}));
      const detail = items.get("login").detail;
      if (!code) { delete detail.dataset.code; return; }
      if (detail.dataset.code === code && detail.querySelector(".copy-code")) return;
      detail.dataset.code = code;
      const copy = el("button", "copy-code", "Copy code"); copy.type = "button";
      copy.onclick = async () => {
        // The clipboard API needs a focused page; the old copy command covers the rest.
        const done = await navigator.clipboard.writeText(code).then(() => true, () => {
          const box = Object.assign(document.createElement("textarea"), { value: code });
          document.body.append(box); box.select();
          const ok = document.execCommand("copy");
          box.remove();
          return ok;
        });
        copy.textContent = done ? "Copied" : "Could not copy";
        setTimeout(() => { copy.textContent = "Copy code"; }, 2000);
      };
      detail.replaceChildren(`Login code: ${code} `, copy);
      for (const b of buttons()) b.disabled = false;
    }, 1000);
  };

  // Installing, opening Chrome or signing in runs on this computer; the steps are checked again after.
  const buttons = () => [...acct.querySelectorAll(".item .side .btn")];
  const fix = async (step, r, site) => {
    for (const b of buttons()) b.disabled = true;
    r.detail.textContent = WAIT[step.Action] || "Opening…";
    if (step.Action === "login") watchLogin();
    const res = await post("/api/setup-step", { step: step.Action, site });
    if (res.superseded) return;
    for (const b of buttons()) b.disabled = false;
    // Signing in on a site or in Antigravity happens outside this page: keep the hint until Kiểm tra lại.
    if (["antigravity", "site"].includes(step.Action) && !res.error) return;
    await check();
    if (res.error) r.detail.textContent = res.error;
  };
  again.onclick = () => { check(); usage(); };

  // ----- Khác: Lượt dùng AI (GET /api/usage): calls, failures and Codex tokens per AI and account; the last failure with its cause -----
  const CAUSES = { QUOTA: "Out of quota", AUTH: "Not logged in", AI_TIMEOUT: "Timed out", NETWORK: "No network", BUSY: "AI busy or failed", PROCESS_ACTIVE: "Codex has not fully stopped", UNSUPPORTED: "The AI cannot do this task", POLICY: "Refused (policy)", UNKNOWN: "Other error" };
  const when = (t) => { const d = new Date(t); return `${d.toLocaleDateString("sv-SE").slice(5)} ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`; };
  const tokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", ",")}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
  group(more, "AI usage");
  more.insertAdjacentHTML("beforeend", `<div class="tablewrap box"><table class="table"><thead><tr><th>AI · account</th><th>Today</th><th>7 days</th><th>30 days</th><th>Last error</th></tr></thead><tbody id="usage"><tr><td colspan="5" class="sub">Reading…</td></tr></tbody></table></div>`);
  const usage = async () => {
    const r = await fetch("/api/usage", { cache: "no-store" }).then((x) => x.json()).catch(() => ({ error: "Could not read usage." }));
    const body = $("#usage"), rows = [].concat(r.rows || []);
    if (!rows.length) {
      const tr = el("tr");
      tr.append(Object.assign(el("td", "sub", r.error || "No AI calls yet."), { colSpan: 5 }));
      return body.replaceChildren(tr);
    }
    body.replaceChildren(...rows.map((u) => {
      const tr = el("tr"), who = el("td");
      who.append(el("div", "", u.name), el("div", "sub", u.account || (u.ai === "chatgpt" ? "ChatGPT account in Chrome" : u.ai === "antigravity" ? "account in Antigravity" : "default account")));
      tr.append(who);
      for (const w of ["today", "week", "month"]) {
        const c = u[w], td = el("td", "num");
        td.append(el("div", "", `${c.calls} calls`));
        const sub = [c.fail ? `${c.fail} failed` : "", c.tokens ? `${tokens(c.tokens)} tokens` : ""].filter(Boolean).join(" · ");
        if (sub) td.append(el("div", "sub", sub));
        tr.append(td);
      }
      const fail = el("td");
      if (u.lastFail) {
        fail.append(el("div", u.lastFail.cause === "QUOTA" && !u.okSinceFail ? "warn" : "", `${CAUSES[u.lastFail.cause] || u.lastFail.cause} · ${when(u.lastFail.t)}`));
        fail.append(el("div", "sub", u.okSinceFail ? "worked again afterwards" : "has not worked since"));
      } else fail.append(el("div", "sub", "None"));
      tr.append(fail);
      return tr;
    }));
  };
  usage();
  check();
})();
