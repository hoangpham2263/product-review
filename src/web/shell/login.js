import { icon, esc, post, $ } from "/app/ui.js";

$("#root").innerHTML = `<div class="login"><div class="card">
  <header><div class="brand"><span class="brand-tile" aria-hidden="true">${icon("images")}</span><span><strong class="brand-name">Product Review</strong></span></div></header>
  <section><form id="f" autocomplete="on">
    <h1 style="font-size:.875rem">Đăng nhập</h1>
    <input class="pw-user" type="text" name="username" value="admin" autocomplete="username" tabindex="-1" aria-hidden="true" readonly><div><label class="field-label" for="pw">Mật khẩu</label><input class="input" id="pw" name="password" type="password" autocomplete="current-password" required autofocus></div>
    <p class="err-text" id="err" role="alert" hidden></p>
    <button class="btn" data-variant="default" type="submit" id="go"><span>Đăng nhập</span></button>
  </form></section></div></div>`;
$("#f").onsubmit = async (e) => {
  e.preventDefault(); const b = $("#go"), er = $("#err"); b.disabled = true; er.hidden = true; b.firstElementChild.textContent = "Đang đăng nhập…";
  try { await post("/shell/api/login", { password: $("#pw").value }); location.href = "/"; }
  catch (x) { er.textContent = /many/i.test(x.message) ? "Sai quá nhiều lần. Chờ một phút rồi thử lại." : "Mật khẩu chưa đúng."; er.hidden = false; b.disabled = false; b.firstElementChild.textContent = "Đăng nhập"; }
};
