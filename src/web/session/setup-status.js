// Cấu hình page, part 2 (loaded after setup.js, uses window.SetupKit): inside "AI và model" the AI accounts and the install checks (POST /api/setup steps,
// each AI with the account it is signed in to, a button where it can be fixed or changed, Cài / cập nhật tất cả AI), and inside "Khác" the Lượt dùng AI table.
(() => {
  const { $, el, post, row, group, button } = window.SetupKit;
  const acct = $("#acct"), more = $("#rows-more");

  // ----- markup -----
  const all = button("Cài / cập nhật tất cả AI", "all"); all.dataset.variant = "default"; all.classList.add("primary");
  const again = button("Kiểm tra lại", "again");
  const rAll = row("Cài đặt và đăng nhập", "Cài hoặc cập nhật Codex và Antigravity CLI, rồi kiểm tra lại các mục dưới đây.", all, again);
  const result = el("div", "note-line"); result.id = "all-result"; result.hidden = true;
  const ai = el("div", "items"), base = el("div", "items");
  group(acct, "Tài khoản AI và cài đặt"); acct.append(rAll, result);
  group(acct, "Tài khoản AI"); acct.append(ai);
  group(acct, "Cài đặt trên máy"); acct.append(base);

  // Which list each step is in, in this order; anything else the check adds goes under Cài đặt trên máy.
  const AI = ["login", "antigravity"], BASE = ["node", "codex"];
  const NAMES = { login: "Codex (ChatGPT)", antigravity: "Antigravity CLI", node: "Node.js", codex: "Codex" };
  const LABELS = { install: "Cài", login: "Đăng nhập", antigravity: "Đăng nhập" };
  // Beside the sign-in button: the AI's own site in Chrome, to see or switch the account there.
  const SITES = { login: [["Mở ChatGPT", "chatgpt"]] };
  const WAIT = { install: "Đang cài…", login: "Đang mở trang đăng nhập…", antigravity: "Đã mở Terminal: gõ /login, xong bấm Kiểm tra lại.", site: "Đã mở trang. Xong bấm Kiểm tra lại." };
  // Status marks are Lucide icons (window.PRI); the pending mark is a spinner.
  const mark = (r, name, color = "") => { r.mark.innerHTML = window.PRI(name, "ic" + (name === "loaderCircle" ? " ic-spin" : "")); r.mark.style.color = color; };
  const marks = { ok: ["circleCheck", "var(--emerald-700)"], fail: ["circleX", "var(--destructive)"], warn: ["circleAlert", "var(--amber-700)"] };
  const items = new Map();
  const item = (id, parent) => {
    const box = el("div", "item"), m = el("span", "mark"), body = el("div", "body"), side = el("div", "side");
    const name = el("div", "name", NAMES[id] || ""), account = el("div", "account"), detail = el("div", "detail", "Đang kiểm tra…"), uses = el("div", "uses"), extra = el("div");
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
    all.disabled = true; result.hidden = false; result.textContent = "Đang cài và cập nhật…";
    const r = await post("/api/setup-step", { step: "update-all" });
    const results = r.results || [{ name: "Lỗi", ok: false, message: r.error || "Không chạy được." }];
    result.replaceChildren(...results.map((x) => { const d = el("div"); d.innerHTML = window.PRI(x.ok ? "circleCheck" : "circleX", "ic ic-lead"); d.append(`${x.name}${x.message ? ": " + x.message : ""}`); return d; }));
    all.disabled = false;
    check();
  };

  let checking = false;
  const check = async () => {
    if (checking) return;
    checking = true; again.disabled = true;
    for (const r of items.values()) { mark(r, "loaderCircle"); r.detail.textContent = "Đang kiểm tra…"; r.fix.hidden = true; r.side.querySelectorAll(".site").forEach((b) => b.remove()); }
    const abort = new AbortController(), timer = setTimeout(() => abort.abort(), 60000);
    const report = await fetch("/api/setup", { method: "POST", signal: abort.signal, cache: "no-store" }).then((r) => r.json())
      .catch((e) => ({ error: e.name === "AbortError" ? "Kiểm tra quá thời gian. Bấm Kiểm tra lại." : "Mất kết nối với app. Bấm Kiểm tra lại." }));
    clearTimeout(timer);
    const steps = [].concat(report.Steps || []);
    if (!steps.length) for (const r of items.values()) { mark(r, "circleAlert", marks.warn[1]); r.detail.textContent = report.error || "Chưa kiểm tra được. Bấm Kiểm tra lại."; }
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
      const isAi = AI.includes(step.Id), lapsed = { expired: " · hết hạn", signedout: " · đã đăng xuất" }[step.SignIn] || "";
      r.account.hidden = !isAi;
      r.account.textContent = step.Account ? `Tài khoản: ${step.Account}${lapsed}` : step.State === "ok" ? "Tài khoản: chưa đọc được email" : "Tài khoản: chưa đăng nhập";
      r.account.classList.toggle("none", !step.Account || !!lapsed);
      r.uses.textContent = "";
      if (step.Id === "login" && quota && quota.State !== "wait" && quota.Detail) r.detail.textContent = `${brief(step.Detail)} · Hạn mức: ${quota.Detail}`;
      if (step.Action) {
        const signedIn = step.State === "ok";
        r.fix.textContent = signedIn && AI.includes(step.Action) ? "Đổi tài khoản" : ["expired", "signedout"].includes(step.SignIn) ? "Đăng nhập lại" : LABELS[step.Action] || "Mở";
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
      const copy = el("button", "copy-code", "Chép mã"); copy.type = "button";
      copy.onclick = async () => {
        // The clipboard API needs a focused page; the old copy command covers the rest.
        const done = await navigator.clipboard.writeText(code).then(() => true, () => {
          const box = Object.assign(document.createElement("textarea"), { value: code });
          document.body.append(box); box.select();
          const ok = document.execCommand("copy");
          box.remove();
          return ok;
        });
        copy.textContent = done ? "Đã chép" : "Chưa chép được";
        setTimeout(() => { copy.textContent = "Chép mã"; }, 2000);
      };
      detail.replaceChildren(`Mã đăng nhập: ${code} `, copy);
      for (const b of buttons()) b.disabled = false;
    }, 1000);
  };

  // Installing, opening Chrome or signing in runs on this computer; the steps are checked again after.
  const buttons = () => [...acct.querySelectorAll(".item .side .btn")];
  const fix = async (step, r, site) => {
    for (const b of buttons()) b.disabled = true;
    r.detail.textContent = WAIT[step.Action] || "Đang mở…";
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
  const CAUSES = { QUOTA: "Hết lượt", AUTH: "Chưa đăng nhập", AI_TIMEOUT: "Quá thời gian", NETWORK: "Mất mạng", BUSY: "AI bận hoặc lỗi", PROCESS_ACTIVE: "Codex chưa dừng hẳn", UNSUPPORTED: "AI không làm được việc này", POLICY: "Bị từ chối (chính sách)", UNKNOWN: "Lỗi khác" };
  const when = (t) => { const d = new Date(t); return `${d.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} ${d.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })}`; };
  const tokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(".", ",")}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
  group(more, "Lượt dùng AI");
  more.insertAdjacentHTML("beforeend", `<div class="usage-wrap"><table class="usage"><thead><tr><th>AI · tài khoản</th><th>Hôm nay</th><th>7 ngày</th><th>30 ngày</th><th>Lỗi gần nhất</th></tr></thead><tbody id="usage"><tr><td colspan="5" class="sub">Đang đọc…</td></tr></tbody></table></div>`);
  const usage = async () => {
    const r = await fetch("/api/usage", { cache: "no-store" }).then((x) => x.json()).catch(() => ({ error: "Chưa đọc được lượt dùng." }));
    const body = $("#usage"), rows = [].concat(r.rows || []);
    if (!rows.length) {
      const tr = el("tr");
      tr.append(Object.assign(el("td", "sub", r.error || "Chưa có lượt gọi AI nào."), { colSpan: 5 }));
      return body.replaceChildren(tr);
    }
    body.replaceChildren(...rows.map((u) => {
      const tr = el("tr"), who = el("td");
      who.append(el("div", "", u.name), el("div", "sub", u.account || (u.ai === "chatgpt" ? "tài khoản ChatGPT trong Chrome" : u.ai === "antigravity" ? "tài khoản trong Antigravity" : "tài khoản mặc định")));
      tr.append(who);
      for (const w of ["today", "week", "month"]) {
        const c = u[w], td = el("td", "num");
        td.append(el("div", "", `${c.calls} lượt`));
        const sub = [c.fail ? `${c.fail} lỗi` : "", c.tokens ? `${tokens(c.tokens)} token` : ""].filter(Boolean).join(" · ");
        if (sub) td.append(el("div", "sub", sub));
        tr.append(td);
      }
      const fail = el("td");
      if (u.lastFail) {
        fail.append(el("div", u.lastFail.cause === "QUOTA" && !u.okSinceFail ? "warn" : "", `${CAUSES[u.lastFail.cause] || u.lastFail.cause} · ${when(u.lastFail.t)}`));
        fail.append(el("div", "sub", u.okSinceFail ? "đã chạy được lại sau đó" : "chưa chạy được lần nào sau đó"));
      } else fail.append(el("div", "sub", "Không có"));
      tr.append(fail);
      return tr;
    }));
  };
  usage();
  check();
})();
