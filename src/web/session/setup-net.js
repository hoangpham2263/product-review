// Adds "Truy cập mạng" and "Mật khẩu" (the shell's own settings) to the Khác section of the Cấu hình page.
import { renderNetworkCards } from "/app/net-settings.js";
const box = document.getElementById("net");
if (box) renderNetworkCards(box, { flat: true }).catch(() => { box.textContent = ""; });
