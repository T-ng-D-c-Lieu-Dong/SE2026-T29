# Frontend — Header bảo mật cho Nginx

- **Ngày:** 09/12/2026, môi trường phát triển cục bộ
- **Task:** TASK-003 (người phụ trách Lê Văn Cường); thực hiện: Phạm Minh Cương (23001840)
- **Nền:** `735cfee` (`main` sau PR #58)
- **Nhánh:** `fix/task-003-security-headers-23001840`

## Căn cứ

Trước thay đổi, Nginx không gửi header bảo mật nào. Theo
[ADR-002](../../architecture/adr/002-caller-identity-at-the-edge.md), định danh `booking.userId`
nằm trong `localStorage`, nên nếu có XSS thì script lạ đọc được định danh và thao tác thay trình
duyệt đó. CSP là lớp chặn chính: script chèn vào không chạy, và fetch, ảnh hay form không gửi được
dữ liệu tới origin khác.

## Thay đổi

| File | Nội dung |
| --- | --- |
| `frontend/security-headers.conf` | `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, đều có `always` để có cả trên response lỗi |
| `frontend/nginx.conf` | Include ở cấp `server` (cho `/api/`, `/health/`) và lại trong 4 location có `add_header` riêng: `= /healthz`, `/assets/`, `= /index.html`, `/` |
| `frontend/Dockerfile` | Copy file vào `/etc/nginx/snippets/`, ngoài `conf.d/` mà image nạp ở cấp `http` |
| `frontend/e2e/security-headers.spec.ts` | E2E kiểm tra header trên từng location và mở UI dưới CSP thật |

CSP: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:;
connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`.
Bản build Vite không có script hay style inline (`dist/index.html` chỉ tải file từ `/assets/`), nên
không cần `'unsafe-inline'`. Chưa bật HSTS vì máy demo chạy HTTP.

## Kết quả

`nginx -t` trong image mới: `syntax is ok`, `test is successful`. Header đo bằng `curl -D -` trên
stack Compose:

| Đường dẫn | Location phục vụ | Status | 4 header bảo mật |
| --- | --- | --- | --- |
| `/` | `= /index.html` (qua `index`) | 200 | Đủ |
| `/index.html` | `= /index.html` | 200 | Đủ |
| `/lich-hen/khong-ton-tai` | `/` → fallback `= /index.html` | 200 | Đủ |
| `/favicon.svg` | `/` | 200 | Đủ |
| `/assets/index-BGDxlQkc.js` | `/assets/` | 200 | Đủ |
| `/assets/khong-ton-tai.js` | `/assets/` | 404 | Đủ |
| `/healthz` | `= /healthz` | 200 | Đủ |
| `/health/live` | `/health/` (proxy) | 200 | Đủ |
| `/api/version` | `/api/` (proxy) | 200 | Đủ |
| `/api/khong-ton-tai` | `/api/` (proxy, lỗi từ backend) | 404 | Đủ |

Mỗi header xuất hiện đúng một lần (backend không tự gửi các header này), `Cache-Control` của từng
location giữ nguyên.

| Lệnh | Kết quả |
| --- | --- |
| `npm run lint` | Đạt |
| `npm run format:check` | Đạt |
| `npx vitest --run` | Đạt — 6 file, 38 tests |
| `npm run build` | Đạt |
| `npx playwright test` | Đạt — 12 passed (10 cũ + 2 mới), chạy song song và `--workers=1` như CI |

## Kiểm tra ngược

Chạy hai E2E mới trên image đã build, thay cấu hình bằng bind mount:

| Cấu hình cố ý sai | Kết quả |
| --- | --- |
| Chỉ include ở cấp `server`, bỏ 4 dòng include trong location | Test header fail ở 7 đường dẫn: `/`, `/index.html`, `/lich-hen/khong-ton-tai`, `/favicon.svg`, `/assets/index-*.js`, `/assets/khong-ton-tai.js`, `/healthz`; `/health/live` và `/api/*` vẫn đủ |
| `style-src 'none'` | Test CSP fail: `style-src-elem http://localhost:18082/assets/index-*.css` bị chặn |

Dòng đầu cho thấy vì sao phải include lại trong từng location: khai báo một lần ở cấp `server`
thì header mất ở mọi location có `add_header` riêng, gồm cả trang chính.

## Lệnh tái lập

```bash
# từ thư mục gốc repository
docker compose -f deploy/compose.yaml up -d --build --wait
curl -s -o /dev/null -D - http://localhost:8080/ \
  | grep -iE '^(content-security-policy|x-content-type-options|referrer-policy|permissions-policy)'

cd frontend
npx playwright test e2e/security-headers.spec.ts
```

## Ghi chú

- `deploy/compose.yaml` đặt cứng tên network `booking_local_net`. Dựng thêm một stack từ file này
  khi đã có stack khác đang chạy, dù khác project name và cổng, thì hai stack vào chung network;
  alias `backend` và `db` bị trùng nên Docker DNS chia request cho cả hai. Lần chạy đầu của kiểm
  chứng này gặp đúng lỗi đó (3–5 E2E fail vì request sang stack kia). Sau khi đổi tên network bằng
  file override, cả 12 E2E đạt.
