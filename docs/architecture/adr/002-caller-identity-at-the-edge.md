# ADR-002 — Danh tính người gọi `X-User-Id` khi chưa có tài khoản

- Ngày: 03/12/2026
- Trạng thái: **Accepted** — chọn phương án B ngày 08/12/2026, thực hiện ở nhánh
  `fix/task-003-browser-identity`.
- Phạm vi: hợp đồng danh tính giữa trình duyệt, Nginx và Booking API.
- Người chịu trách nhiệm quyết định: **Phạm Minh Cương (23001840)** — backend và kiến trúc.
- Review của Lê Văn Cường (frontend, E2E) và nhóm làm VT-116 được ghi qua pull request.

## Context

Từ VT-116 (`aed7866`, 09/11/2026), mọi route `/api/appointments` bắt buộc header `X-User-Id` và
chỉ trả booking của danh tính đó; thiếu header nhận `401`. `app/ownership.py` ghi rõ header do
"trusted upstream" khẳng định và không phải xác thực. Phạm vi MVP không làm tài khoản người dùng,
nên trong cách triển khai hiện tại không có upstream nào được tin cậy:

- `frontend/src/api/client.ts` chỉ gửi `Accept` và `Content-Type`.
- `frontend/nginx.conf` chuyển tiếp `/api/` mà không đặt hoặc xóa `X-User-Id`, nên header do
  client tự gửi đi thẳng tới backend.
- E2E vẫn pass vì `frontend/playwright.config.ts` thêm `X-User-Id` vào mọi request của trình duyệt
  test, kể cả request do trang tự gọi.

Kiểm chứng ngày 03/12/2026 trên `deploy/compose.yaml` dựng từ `main` (`9481778`):

| Kiểm tra | Kết quả |
| --- | --- |
| Mở `http://localhost:8080` bằng trình duyệt thật, không có header thêm | Mục "Lịch đã đặt" báo `Authentication required: X-User-Id header is missing or empty` |
| Chọn slot, nhập tên, bấm "Đặt lịch" | `POST /api/appointments` → `401`, không tạo được lịch |
| `GET /api/appointments` qua Nginx, không header | `401` |
| `GET /api/appointments` qua Nginx với `X-User-Id: someone-else` | `200`: client tự chọn danh tính bất kỳ |

Hệ quả: bước 1 của kịch bản demo (đặt và hủy lịch trên UI) không làm được với người dùng thật,
và ai cũng xem/hủy được booking của danh tính khác nếu biết hoặc đoán được giá trị header.

## Decision

Chọn phương án B dưới đây cho lab:

- Trình duyệt tự tạo một định danh ngẫu nhiên (`crypto.randomUUID()`), lưu trong `localStorage`
  và gửi trong `X-User-Id` ở mọi request `/api/appointments`.
- Hợp đồng backend giữ nguyên: header bắt buộc, tối đa 100 ký tự, các giá trị dành riêng bị cách
  ly. Tài liệu API ghi rõ `X-User-Id` là định danh ẩn danh theo trình duyệt, **không phải xác
  thực**.
- Khi có tài khoản thật, thay bằng phương án C mà không đổi backend: lớp edge xác thực, xóa
  header do client gửi và đặt `X-User-Id` từ danh tính đã xác minh.

## Alternatives

| Phương án | Lợi ích | Chi phí / giới hạn | Đánh giá trong bối cảnh lab |
| --- | --- | --- | --- |
| A. Nginx đặt một danh tính demo chung (`proxy_set_header X-User-Id "web-demo"`) | Sửa hai dòng; client không giả mạo được qua cổng web | Mọi người xem chung danh sách và tên khách, đi ngược mục tiêu riêng tư của VT-116; `identity.spec.ts` và việc tách danh tính trong E2E phải sửa | Phương án dự phòng nếu B làm vỡ E2E |
| B. Trình duyệt gửi định danh ngẫu nhiên | Giữ danh sách riêng theo trình duyệt; không đổi backend, Nginx hay `identity.spec.ts` | Định danh do client giữ: xóa dữ liệu trình duyệt là mất quyền với lịch cũ; ai lấy được giá trị thì dùng được | **Đề xuất** |
| C. Xác thực ở edge (ví dụ OIDC qua oauth2-proxy) | Đúng nghĩa "trusted upstream" mà backend giả định | Cần tài khoản và hạ tầng, ngoài phạm vi MVP | Khi có người dùng thật |
| Giữ nguyên | Không tốn công | UI không dùng được ngoài Playwright | Không chấp nhận |

## Consequences

**Tích cực:** UI dùng được trong demo; dữ liệu giữa các trình duyệt vẫn tách nhau như VT-116 dự
định; lối đi sang xác thực thật không cần sửa backend.

**Đánh đổi:** `X-User-Id` vẫn là định danh do client giữ, không phải bằng chứng danh tính. Không
dùng hệ thống này cho dữ liệu khách thật khi chưa có phương án C.

**Việc phát sinh:** `client.ts` thêm header; test component cho việc tạo và giữ định danh; kiểm tra
lại tương tác giữa header của trang và `extraHTTPHeaders` của Playwright; README và runbook ghi rõ
giới hạn.

## Validation

1. Mở UI qua cổng web bằng trình duyệt thật (không phải Playwright): đặt, xem và hủy lịch được.
2. Một hồ sơ trình duyệt khác không thấy lịch của hồ sơ đầu.
3. Request không có header vẫn nhận `401` (`frontend/e2e/identity.spec.ts`).
4. Toàn bộ E2E và smoke test trong CI pass.

Kết quả cục bộ ngày 08/12/2026 trên stack Compose, không đặt `DEV_USER_ID`: trình duyệt thật
nhận `200` cho danh sách và `201` khi đặt lịch; một danh tính khác thấy `0` lịch; request không
có header vẫn `401`; toàn bộ E2E 10 passed, gồm ca mới mở trang không được Playwright chèn
header (ca này fail trên UI cũ). CI trên GitHub chưa chạy cho thay đổi này.

## Khi xem lại quyết định

Xem lại khi hệ thống phục vụ khách thật, khi cần đăng nhập, hoặc khi một trình duyệt cần quản lý
lịch của người khác. Khi đó ADR mới chọn phương án C và thay thế ADR này.
