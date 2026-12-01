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
  ${card("Truy cập mạng", `
    ${row("Chế độ", "", `<span class="badge status-success">${n.lan ? "Mạng nội bộ (mặc định)" : "Chỉ máy này (--local)"}</span>`)}
    ${row("Đăng nhập", "Mọi trang và mọi API đều cần đăng nhập, cả trên máy này lẫn trong mạng.", `<span class="badge status-success">Luôn bật</span>`)}
    ${row("Cổng", "Cổng cố định của Product Review.", `<span class="muted mono">${n.port}</span>`)}
    ${row(n.lan ? "Địa chỉ mở app" : "Địa chỉ", n.lan ? "Địa chỉ đầu tiên là địa chỉ chính của máy này: gửi cho máy khác cùng mạng. Bấm vào địa chỉ để chọn rồi copy. Địa chỉ cuối chỉ dùng trên máy này." : "Chỉ máy này mở được.", `<div class="url-list">${list.map((u, i) => `<span class="actions" style="justify-content:flex-end"><code class="mono url-copy${i === 0 && n.lan && n.primary ? " url-main" : ""}" tabindex="0" data-url style="user-select:all;cursor:pointer">${esc(u)}</code><button class="btn" data-variant="outline" data-size="sm" type="button" data-copy="${esc(u)}">${icon("copy")}<span>Copy</span></button></span>`).join("")}</div>`)}
    ${row(n.lan ? "Tắt chế độ mạng" : "Mở cho mạng nội bộ", n.lan ? "Muốn chỉ máy này dùng được: tắt tool ("+STOP+"), rồi mở lại bằng lệnh bên phải. Chỉ cổng này mở ra mạng; các phiên vẫn chỉ nằm trên máy này." : "Tắt tool ("+STOP+"), rồi mở lại bằng "+START+" (không thêm --local).", n.lan ? `<code class="code">${START} --local</code>` : `<code class="code">${START}</code>`)}`, flat)}
  ${card("Mật khẩu", `
    <form id="pwform" autocomplete="on"><input class="pw-user" type="text" name="username" value="admin" autocomplete="username" tabindex="-1" aria-hidden="true" readonly>
    ${row("Mật khẩu hiện tại", "Ít nhất 8 ký tự cho mật khẩu mới. Đổi xong, mọi phiên đăng nhập khác bị đăng xuất.", `<input class="input" id="pw0" name="current-password" type="password" autocomplete="current-password" aria-label="Mật khẩu hiện tại">`)}
    ${row("Mật khẩu mới", "", `<input class="input" id="pw1" name="new-password" type="password" autocomplete="new-password" aria-label="Mật khẩu mới">`)}
    ${row("Nhập lại", "", `<input class="input" id="pw2" name="confirm-password" type="password" autocomplete="new-password" aria-label="Nhập lại mật khẩu mới"><button class="btn" data-variant="default" type="submit"><span>Đổi mật khẩu</span></button>`)}
    </form>`, flat)}`;
  // select-on-click: one click selects the whole address, so Ctrl+C copies it
  el.querySelectorAll("[data-url]").forEach((c) => { const sel = () => { const r = document.createRange(); r.selectNodeContents(c); const g = getSelection(); g.removeAllRanges(); g.addRange(r); }; c.onclick = sel; c.onfocus = sel; });
  el.querySelectorAll("[data-copy]").forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast("Đã copy: " + b.dataset.copy); } catch { toast(b.dataset.copy); } }; });
  el.querySelector("#pwform").onsubmit = async (e) => {
    e.preventDefault();
    const a = el.querySelector("#pw0").value, b = el.querySelector("#pw1").value, c = el.querySelector("#pw2").value;
    if (b !== c) return toast("Hai mật khẩu mới chưa giống nhau.", true);
    try { await post("/shell/api/password", { current: a, next: b }); toast("Đã đổi mật khẩu."); renderNetworkCards(el, { flat }); } catch (x) { toast(x.message, true); }
  };
}
