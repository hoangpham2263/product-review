import { post, $ } from "/app/ui.js";

// Same-site relative path only: one leading "/", not "//", no backslash, no scheme, no control characters, never back to /login (copy of regen-image ui/js/login.js).
export function safeNext(n) {
  if (typeof n !== "string" || n[0] !== "/" || n[1] === "/" || n.includes("\\") || /[\u0000-\u001f\u007f]/.test(n) || /^\/login(?![\w-])/.test(n)) return "/";
  try { if (new URL(n, location.origin).origin !== location.origin) return "/"; } catch { return "/"; }
  return n;
}
// Where to go after signing in: ?next=<path> (validated), or the old /#/<path> link.
function nextUrl() {
  return safeNext(new URLSearchParams(location.search).get("next") || (location.hash.startsWith("#/") ? location.hash.slice(1) : ""));
}
$("#root").innerHTML = `<main class="login-wrap"><form class="login-card" id="f" autocomplete="on">
  <div class="brand"><span class="brand-tile" aria-hidden="true"><img src="/icon.svg" alt="" width="40" height="40"></span><strong class="brand-name">Product Review</strong></div>
  <input class="pw-user" type="text" name="username" value="admin" autocomplete="username" tabindex="-1" aria-hidden="true">
  <label class="field-label" for="pw">Mật khẩu</label>
  <input class="input" id="pw" name="password" type="password" autocomplete="current-password" required autofocus aria-describedby="err" aria-invalid="false">
  <p class="err-text" id="err" role="alert" hidden></p>
  <button class="btn" data-variant="default" type="submit" id="go"><span>Đăng nhập</span></button>
</form></main>`;
$("#f").onsubmit = async (e) => {
  e.preventDefault(); const b = $("#go"), er = $("#err"), pw = $("#pw"); b.disabled = true; er.hidden = true; pw.setAttribute("aria-invalid", "false"); b.firstElementChild.textContent = "Đang đăng nhập…";
  try { await post("/shell/api/login", { password: pw.value }); location.href = nextUrl(); }
  catch (x) { er.textContent = /many/i.test(x.message) ? "Sai quá nhiều lần. Chờ một phút rồi thử lại." : "Mật khẩu chưa đúng."; er.hidden = false; pw.setAttribute("aria-invalid", "true"); b.disabled = false; b.firstElementChild.textContent = "Đăng nhập"; pw.focus(); }
};
