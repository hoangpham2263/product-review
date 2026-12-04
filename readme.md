# Product Review

[Tải bản mới nhất](https://github.com/hoangpham2263/product-review/releases/latest/download/product-review.zip) · [Trang tải](https://hoangpham2263.github.io/product-review/)

- Ảnh nguồn: [product-review-sources](https://github.com/hoangpham2263/product-review-sources)
- Ảnh kết quả: [product-review-results](https://github.com/hoangpham2263/product-review-results) (ghi qua Worker `worker/`)
- Phát hành: push tag `vX.Y.Z`; app nhận bản mới ở nút **Cập nhật**.
- Kiểu chạy chọn riêng mỗi lượt: "Ảnh + review" (mặc định) hoặc "Chỉ viết review" (không tạo ảnh, không upload; review viết từ ảnh review gốc, CSV Loox để trống cột ảnh).
- Viết review chọn được Codex, Antigravity CLI hoặc Claude (Claude Code CLI, `claude -p`, chỉ đọc ảnh review; không bắt buộc cài, đặt `PR_CLAUDE_CLI` nếu không có trong PATH).

## Mở app
`start-app.cmd` (Windows) / `start-app.command` (macOS, cùng một cách) mở app trong trình duyệt mặc định (cổng cố định 46119, đăng nhập bắt buộc, mật khẩu mặc định `admin123`: đổi trong Cấu hình > Mật khẩu). Một lần nhấp là xong: tự bật tên miền `.local` dùng chung (`..\local-domains`) và mở `http://product-review.local/` (không trả lời trong ~8 giây thì mở theo IP máy, `http://<IP>:46119/`) để máy khác trong mạng nội bộ vào được; `start-app.cmd --local` chỉ cho máy này. Máy khác không vào được: cho phép Node.js trên mạng riêng (Windows Defender Firewall / tường lửa macOS). `stop-app.cmd` / `stop-app.command` tắt app.

## Nhiều cửa sổ (phiên)
Mặc định `start-app.cmd` chỉ mở khung ngoài (chưa có phiên nào), bạn chọn dự án bằng "Mở dự án" thì phiên của dự án đó mới được tạo. Mở thêm cửa sổ chạy dự án khác: menu "Mở dự án" ở thanh bên của app, hoặc `start-app.cmd <tên-phiên>`. Mỗi phiên có hàng chờ, log và cổng riêng (`workspace-sessions/<tên>/`); cấu hình, danh sách dự án và ảnh nguồn dùng chung.

Mở một dự án: menu "Mở dự án" ở thanh bên (cách duy nhất). "Chuẩn bị trước" (thẻ Dự án trong trang của phiên) cho Claude chọn sẵn ảnh bối cảnh theo từng sản phẩm; "Thêm vào hàng chờ" sau đó lấy ngay từ kho đã chuẩn bị, chỉ phần thiếu mới cần Claude.
