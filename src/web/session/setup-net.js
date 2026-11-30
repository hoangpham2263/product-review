// Adds the "Truy cập mạng" and "Mật khẩu" cards (the shell's own settings) to the Cấu hình page.
import { renderNetworkCards } from "/app/net-settings.js";
const box = document.getElementById("net");
if (box) renderNetworkCards(box).catch(() => { box.textContent = ""; });
