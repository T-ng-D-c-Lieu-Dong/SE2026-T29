# Frontend — Giới hạn tần suất ở Nginx

- **Ngày:** 10/12/2026, môi trường phát triển cục bộ
- **Task:** TASK-003 (người phụ trách Lê Văn Cường); thực hiện: Phạm Minh Cương (23001840)
- **Nền:** `a2a3c23` (`main` sau PR #60)
- **Nhánh:** `feat/task-003-rate-limit-23001840`

## Căn cứ

Theo [ADR-002](../../architecture/adr/002-caller-identity-at-the-edge.md), `X-User-Id` do trình
duyệt tự tạo. Giới hạn số lịch mỗi định danh ở backend
(`feat/task-002-booking-limit-23001840`) không chặn được script gửi mỗi request một UUID mới. Đo
trên stack thử, script như vậy gọi thẳng backend đặt được 453 lịch trong 5 giây, khoảng 5.400 lịch
mỗi phút. Nginx là chỗ duy nhất thấy địa chỉ client, nên giới hạn tần suất đặt ở đây.

## Thay đổi

| File | Nội dung |
| --- | --- |
| `frontend/nginx.conf` | Hai vùng `limit_req` theo `$binary_remote_addr` cho `/api/`: `api_writes` (mọi method trừ `GET`, `HEAD`, `OPTIONS`; 10/phút, dồn 30) và `api_requests` (mọi request; 20/giây, dồn 40). Vượt mức nhận `429` JSON từ named location `@rate_limited`, có `Retry-After: 10` và include lại header bảo mật |
| `frontend/src/api/client.ts` | `RateLimitError` cho `429`, không retry kể cả `GET`; `BookingLimitError` cho `409` có `code: booking_limit_reached`; `409` khác vẫn là `ConflictError` |
| `frontend/playwright.config.ts` | Mỗi lần chạy một identity `e2e-user-<thời điểm>` (nếu chưa đặt `E2E_USER_ID`); project `rate-limit` chạy sau mọi test khác |
| `frontend/e2e/rate-limit.spec.ts` | Dồn 120 request `GET /api/version`, kiểm tra `429` JSON có đủ header bảo mật, rồi chờ request qua lại |

## Kết quả

Stack Compose dựng từ bản ghép `main` + `refactor/task-002-booking-service-23001840` +
`feat/task-002-booking-limit-23001840` + nhánh này, với mạng và tag image riêng.

| Lệnh | Kết quả |
| --- | --- |
| `npm run lint`, `npm run format:check` | Đạt |
| `npx vitest --run` | Đạt — 6 file, 41 tests (3 mới) |
| `npm run build` | Đạt |
| `npx playwright test` ba lần liền nhau: song song, `--workers=1`, song song | Đạt — 13 passed mỗi lần (12 cũ + 1 mới) |

Đo thủ công. Mỗi phép đo chạy từ một container riêng trên mạng của stack để có địa chỉ client riêng:

| Phép đo | Kết quả |
| --- | --- |
| 35 lệnh `DELETE` liên tiếp tới id không tồn tại | 31 lệnh tới backend (`404`), 4 lệnh sau nhận `429` |
| Response `429` | Body `{"detail":"Too many requests from this address, retry later","code":"rate_limited"}`, `Content-Type: application/json`, `Retry-After: 10`, đủ 4 header bảo mật |
| Script đổi `X-User-Id` mỗi request, gọi thẳng `backend:8000` trong 5 giây | 453 lịch, khoảng 5.400 lịch/phút |
| Cùng script qua Nginx trong 120 giây, 10 request/giây, từ địa chỉ chưa dùng | 35 lịch trong 30 giây đầu, sau đó 5 lịch mỗi 30 giây; tổng 50 lịch, 1.106 request nhận `429` |

Khi E2E chạm giới hạn (lần thử với mức dồn 10, xem dưới), snapshot của Playwright cho thấy UI hiện
"Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại." và giữ slot đã chọn.

## Chọn mức dồn cho `api_writes`

Mỗi lần chạy E2E tạo 9 lượt ghi trong khoảng 2 giây (đặt, huỷ, ca thiếu identity).

| Mức dồn | Chạy E2E liền nhau | Kết quả |
| --- | --- | --- |
| 10 | 2 lần | Lần 2 fail 2 test: lượt ghi thứ 4 của lần 2 nhận `429` |
| 20 | 3 lần | Lần 3 fail 3 test: lượt ghi thứ 24 trong 16 giây nhận `429` |
| 30 | 3 lần | Cả 3 lần đạt |

Mức dồn chỉ quyết định vài chục request đầu. Số lịch một địa chỉ đặt được về lâu dài do tốc độ 10/phút
quyết định, như phép đo 120 giây ở trên.

## Kiểm tra ngược

Chạy `rate-limit.spec.ts` trên image đã build, thay cấu hình bằng bind mount:

| Cấu hình cố ý sai | Kết quả |
| --- | --- |
| Bỏ dòng include header bảo mật trong `@rate_limited` | Test fail: `content-security-policy`, `x-content-type-options`, … `undefined` trên response `429` |
| Bỏ `error_page 429 = @rate_limited` | Test fail: body `429` là trang HTML mặc định (`Unexpected token '<'`) |

## Lệnh tái lập

```bash
# từ thư mục gốc repository
docker compose -f deploy/compose.yaml up -d --build --wait

# 31 lệnh đầu nhận 404 từ backend, các lệnh sau nhận 429 từ Nginx. Lệnh này dùng hết ngân sách ghi
# của máy host trong khoảng 3 phút, nên chờ rồi mới chạy E2E.
for i in $(seq 35); do
  curl -s -o /dev/null -w '%{http_code} ' -X DELETE -H 'X-User-Id: rate-check' \
    "http://localhost:8080/api/appointments/$(cat /proc/sys/kernel/random/uuid)"
done; echo

cd frontend
npx playwright test
```

## Ghi chú

- Workflow **Load Test on Demo Host** gửi khoảng 2 lượt đặt và 2 lượt huỷ mỗi giây qua cổng 80 từ
  chính máy demo, vượt `api_writes`. Riêng `loadtest/booking.js` chưa gửi `X-User-Id`, bắt buộc từ
  09/11/2026 (`06cd0b4`), nên các lượt đặt của nó đã nhận `401` từ trước thay đổi này. Người phụ
  trách load test cần chọn: chạy k6 trong mạng Compose tới thẳng `backend:8000`, hoặc tạm nới
  `api_writes` khi đo.
- Máy demo được truy cập qua LAN hoặc Tailscale, cổng publish thẳng, nên Nginx thấy IP thật của từng
  client. Nếu sau này đặt sau Cloudflare Tunnel hay proxy khác, phải cấu hình `set_real_ip_from` và
  `real_ip_header` trước, nếu không mọi người dùng chung một ngân sách.
