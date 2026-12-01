// "Truy cập mạng" and "Mật khẩu" cards, shared by the Cấu hình page (flat: sub-blocks inside its Khác card) and the shell's Cài đặt view. They talk to the shell (/shell/api/...), not to a session.
import { esc, api, post, toast, icon } from "/app/ui.js";

const row = (label, hint, ctl = "", cls = "") => `<div class="srow"><div class="lab"><b>${esc(label)}</b>${hint ? `<small>${esc(hint)}</small>` : ""}</div>${ctl ? `<div class="ctl ${cls}">${ctl}</div>` : ""}</div>`;
const card = (title, body, flat) => (flat ? `<h3 class="sub-title">${esc(title)}</h3>${body}` : `<div class="card"><header><h2>${esc(title)}</h2></header><section class="flush">${body}</section></div>`);

// The start/stop file of the machine the page is opened on: .command on macOS, .cmd on Windows.
const EXT = /Mac|iPhone|iPad/i.test(navigator.platform || "") ? ".command" : ".cmd", START = "start-app" + EXT, STOP = "stop-app" + EXT;

export async function renderNetworkCards(el, { flat = false } = {}) {
  const n = await api("/shell/api/network");
  const list = n.lan ? [...(n.urls || []), n.local] : [n.local];
  el.innerHTML = `
  ${card("Network access", `
    ${row("Mode", "", `<span class="badge status-success">${n.lan ? "Local network (default)" : "This computer only (--local)"}</span>`)}
    ${row("Login", "Every page and API requires login, on this computer and on the network.", `<span class="badge status-success">Always on</span>`)}
    ${row("Port", "Fixed port of Product Review.", `<span class="muted mono">${n.port}</span>`)}
    ${row(n.lan ? "App address" : "Address", n.lan ? "The first address is this computer's main address: share it with other computers on the network. Click an address to select it, then copy. The last address works on this computer only." : "Only this computer can open it.", `<div class="url-list">${list.map((u, i) => `<span class="actions" style="justify-content:flex-end"><code class="mono url-copy${i === 0 && n.lan && n.primary ? " url-main" : ""}" tabindex="0" data-url style="user-select:all;cursor:pointer">${esc(u)}</code><button class="btn" data-variant="outline" data-size="sm" type="button" data-copy="${esc(u)}">${icon("copy")}<span>Copy</span></button></span>`).join("")}</div>`)}
    ${row(n.lan ? "Turn off network mode" : "Open to the local network", n.lan ? "To make it usable on this computer only: stop the tool ("+STOP+"), then reopen it with the command on the right. Only this port is opened to the network; sessions stay on this computer." : "Stop the tool ("+STOP+"), then reopen it with "+START+" (without --local).", n.lan ? `<code class="code">${START} --local</code>` : `<code class="code">${START}</code>`)}`, flat)}
  ${card("Password", `
    <form id="pwform" autocomplete="on"><input class="pw-user" type="text" name="username" value="admin" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
    ${row("Current password", "New password needs at least 8 characters. After changing it, all other logins are signed out.", `<input class="input" id="pw0" name="current-password" type="password" autocomplete="current-password" aria-label="Current password">`)}
    ${row("New password", "", `<input class="input" id="pw1" name="new-password" type="password" autocomplete="new-password" aria-label="New password">`)}
    ${row("Confirm", "", `<input class="input" id="pw2" name="confirm-password" type="password" autocomplete="new-password" aria-label="Confirm new password"><button class="btn" data-variant="default" type="submit"><span>Change password</span></button>`)}
    </form>`, flat)}`;
  // select-on-click: one click selects the whole address, so Ctrl+C copies it
  el.querySelectorAll("[data-url]").forEach((c) => { const sel = () => { const r = document.createRange(); r.selectNodeContents(c); const g = getSelection(); g.removeAllRanges(); g.addRange(r); }; c.onclick = sel; c.onfocus = sel; });
  el.querySelectorAll("[data-copy]").forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast("Copied: " + b.dataset.copy); } catch { toast(b.dataset.copy); } }; });
  el.querySelector("#pwform").onsubmit = async (e) => {
    e.preventDefault();
    const a = el.querySelector("#pw0").value, b = el.querySelector("#pw1").value, c = el.querySelector("#pw2").value;
    if (b !== c) return toast("The two new passwords do not match.", true);
    try { await post("/shell/api/password", { current: a, next: b }); toast("Password changed."); renderNetworkCards(el, { flat }); } catch (x) { toast(x.message, true); }
  };
}
