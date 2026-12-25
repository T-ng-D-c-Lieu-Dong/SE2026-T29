# Frontend — Giao diện Phòng khám Đa khoa & Đặt lịch

Ứng dụng React + Vite + TypeScript + TanStack Query phục vụ 4 vai trò (**Khách/Bệnh nhân · Bác sĩ ·
Lễ tân · Quản trị**). UI gọi API cùng origin qua `/api`, xử lý thời gian thống nhất theo múi giờ
`Asia/Ho_Chi_Minh` (GMT+7), dùng cookie phiên `HttpOnly` và được phục vụ qua **Nginx 1.30 không
đặc quyền (cổng 8080)** có đủ Security Headers, CSP nghiêm ngặt và 3 vùng Rate Limit.

---

## 1. Yêu cầu & Chạy Phát triển Cục bộ

- **Node.js 22 LTS** (khuyến nghị `22.22+` / `22.24`)
- Backend API đang chạy ở `http://localhost:8000` (xem [backend/README.md](../backend/README.md))
- Docker (cho bản dựng Nginx và bộ E2E trên Compose)

```bash
cd frontend
npm ci
npm run dev
```

Vite chạy tại `http://localhost:5173` và proxy `/api` sang `VITE_PROXY_TARGET` (mặc định
`http://localhost:8000`).

### Biến môi trường

| Biến                                     | Nơi dùng                | Mặc định                | Ý nghĩa                                             |
| ---------------------------------------- | ----------------------- | ----------------------- | --------------------------------------------------- |
| `VITE_PROXY_TARGET`                      | Vite dev server         | `http://localhost:8000` | Backend nhận proxy `/api` khi chạy `npm run dev`    |
| `E2E_BASE_URL`                           | Playwright E2E          | `http://localhost:8080` | URL của UI qua Nginx khi chạy E2E                   |
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | Playwright global setup | —                       | Tài khoản admin khởi tạo dữ liệu cho phiên chạy E2E |
| `E2E_RUN_ID`                             | Playwright E2E          | timestamp base36        | Hậu tố cô lập dữ liệu giữa các lần chạy             |

---

## 2. Cấu trúc Thư mục & Định tuyến Hash

Ứng dụng dùng hash routing (`#/…`) tách biệt hoàn toàn theo vai trò đăng nhập để không xung đột
giữa Cổng Bệnh nhân, Doctor Portal và Trang Quản trị:

```text
frontend/
├── e2e/                         # 18 kịch bản Playwright E2E (17 chromium + 1 rate-limit)
├── src/
│   ├── api/                     # client.ts (typed errors, GET retry) + modules theo domain
│   ├── components/              # SlotMap, BookingTicketCard, QrCodeSvg, LiveClinicBoard,
│   │                            # DoctorDirectoryCard, NotificationBell, ReviewDialog,
│   │                            # WalkInBookingModal, PrescriptionDialog, VisitDetailDialog...
│   ├── pages/
│   │   ├── site/                # Trang công khai & Cổng Bệnh nhân
│   │   ├── doctor/              # Doctor Portal (Queue, Exam EMR, Patients, Schedule, Stats)
│   │   ├── admin/               # 8 phân hệ Quản trị (Dashboard, Doctors, Staff, Patients, Rooms, Visits, Prescriptions, Pharmacy)
│   │   ├── AdminPage.tsx        # Shell quản trị
│   │   └── StaffDayPage.tsx     # Bàn tiếp đón Lễ tân + Walk-in Booking
│   ├── qrEncode.ts              # Bộ mã hoá QR SVG offline (không gọi dịch vụ ngoài, đạt CSP)
│   ├── ics.ts                   # Xuất file lịch .ics (Google Calendar / Apple Calendar)
│   ├── time.ts & slotPeriods.ts # Định dạng ngày/giờ Asia/Ho_Chi_Minh, phân nhóm buổi khám
│   └── styles.css               # Design system phòng khám responsive + print stylesheet cho phiếu khám
├── Dockerfile                   # Multi-stage node:22.24.0-alpine → nginx:1.30-alpine (uid 101)
├── nginx.conf                   # Reverse proxy /api & /health, JSON log, 3 rate-limit zones
└── security-headers.conf        # 4 security headers gắn ở server level (kèm map Cache-Control/Retry-After)
```

### Bản đồ Route theo Vai trò

| Vai trò                     | Đường dẫn Hash                    | Màn hình                                                                                                                               |
| --------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Công khai / Bệnh nhân**   | `#/`                              | Trang chủ: tìm kiếm triệu chứng, chip gợi ý, chuyên khoa, bác sĩ nổi bật có slot bấm ngay, bảng phòng khám live, quy trình 3 bước, FAQ |
|                             | `#/chuyen-gia`                    | Danh bạ bác sĩ (lọc chuyên khoa, giá khám, BHYT, từ khoá, sắp xếp theo đánh giá/giá/kinh nghiệm)                                       |
|                             | `#/chuyen-gia/:id`                | Hồ sơ chi tiết bác sĩ, giới thiệu, lịch trống nhiều ngày, danh sách đánh giá xác thực, đăng ký danh sách chờ                           |
|                             | `#/dat-lich`                      | Quy trình đặt lịch 3 bước: sơ đồ giờ khám giữ chỗ 5 phút → chọn bản thân/người thân & đăng nhập nhanh → Phiếu khám QR                  |
|                             | `#/tra-cuu`                       | Tra cứu phiếu khám công khai không cần đăng nhập (nhập Mã lịch + SĐT)                                                                  |
|                             | `#/lich-cua-toi`                  | Danh sách phiếu khám dạng thẻ (mở QR, theo dõi STT live, đổi lịch, huỷ lịch, xem EMR/đơn thuốc, đánh giá bác sĩ)                       |
|                             | `#/ho-so`                         | Hồ sơ cá nhân, đổi mật khẩu, quản lý **Hồ sơ người thân** & **Danh sách chờ huỷ lịch**                                                 |
|                             | `#/dang-nhap`                     | Đăng nhập / Đăng ký tài khoản bệnh nhân                                                                                                |
| **Bác sĩ (`doctor`)**       | `#/kham-benh` (mặc định)          | Hàng đợi hôm nay (tự làm mới mỗi 10s, KPI ngày, gọi bệnh nhân tiếp theo, check-in/vắng)                                                |
|                             | `#/kham-benh/ca/:id`              | Màn hình Khám bệnh 2 cột: thông tin & cảnh báo dị ứng/bệnh nền + lịch sử khám ↔ EMR sinh hiệu/chẩn đoán + kê đơn + đặt tái khám        |
|                             | `#/kham-benh/benh-nhan`           | Danh sách bệnh nhân đã/đang khám & lịch sử khám                                                                                        |
|                             | `#/kham-benh/lich`                | Xem lịch làm việc tuần & tự khai báo ngày nghỉ cá nhân                                                                                 |
|                             | `#/kham-benh/thong-ke`            | Thống kê hiệu suất khám theo giai đoạn                                                                                                 |
|                             | `#/ho-so`                         | Hồ sơ bác sĩ & đổi mật khẩu                                                                                                            |
| **Lễ tân (`receptionist`)** | `#/` (mặc định)                   | Tiếp đón trong ngày (`StaffDayPage`), check-in cấp STT, đánh dấu vắng, modal **Đặt lịch tại quầy (Walk-in)**                           |
|                             | `#/ho-so`                         | Hồ sơ lễ tân & đổi mật khẩu                                                                                                            |
| **Quản trị (`admin`)**      | `#/tong-quan`                     | Dashboard KPI, trạng thái live các phòng khám, cảnh báo thuốc sắp hết                                                                  |
|                             | `#/bac-si` (mặc định)             | Quản lý bác sĩ (thêm kèm tài khoản, sửa hồ sơ/giá khám/BHYT/phòng, xoá an toàn)                                                        |
|                             | `#/nhan-su`                       | Quản lý tài khoản Lễ tân / Quản trị (tạo mới, khoá/mở khoá)                                                                            |
|                             | `#/benh-nhan` · `#/benh-nhan/:id` | Tra cứu bệnh nhân, lịch sử khám, khoá/mở khoá tài khoản                                                                                |
|                             | `#/phong-kham`                    | Quản lý phòng khám (thêm, đóng/mở, xoá phòng trống)                                                                                    |
|                             | `#/lich-kham`                     | Lịch khám toàn phòng khám, lịch đã huỷ, cài đặt giờ làm & ngày nghỉ bác sĩ                                                             |
|                             | `#/don-thuoc`                     | Phát thuốc cho đơn đang chờ, xem lại đơn đã phát                                                                                       |
|                             | `#/nha-thuoc`                     | Danh mục thuốc, cảnh báo tồn thấp, nhập kho, kiểm kho, lịch sử nhập xuất                                                               |

---

## 3. Script Kiểm thử & Build

| Lệnh                    | Mục đích                                                     |
| ----------------------- | ------------------------------------------------------------ |
| `npm run dev`           | Chạy Vite dev server có proxy `/api`                         |
| `npm run build`         | Type-check (`tsc --noEmit`) và build production vào `dist/`  |
| `npm run preview`       | Xem thử bản build ở `http://localhost:4173`                  |
| `npm run lint`          | ESLint toàn bộ `src/`, `e2e/` và file cấu hình               |
| `npm run format:check`  | Kiểm tra định dạng Prettier                                  |
| `npm run test -- --run` | Chạy toàn bộ **23 file / 127 Vitest unit & component tests** |
| `npm run test:e2e`      | Chạy **18 kịch bản Playwright E2E** trên stack Compose       |

### Chạy E2E cục bộ trên Docker Compose

```bash
# Từ thư mục gốc repository
docker compose -f deploy/compose.yaml up -d --build --wait
docker compose -f deploy/compose.yaml exec -T -e BOOKING_NEW_USER_PASSWORD="e2e-admin-pass-123" backend \
  python -m app.cli create-staff --role admin --email e2e-admin@example.test --full-name "E2E Admin"

cd frontend
npx playwright install --with-deps chromium   # chỉ cần lần đầu
E2E_BASE_URL=http://localhost:8080 E2E_ADMIN_EMAIL=e2e-admin@example.test E2E_ADMIN_PASSWORD=e2e-admin-pass-123 \
  npx playwright test
```

- Project `chromium` chạy tuần tự (`workers: 1`) để nằm gọn trong ngân sách rate-limit của Nginx;
  project `rate-limit` chỉ chạy sau khi toàn bộ 17 test trước hoàn tất.
- Chạy nhanh smoke test: `npx playwright test --grep @smoke`.

---

## 4. Docker, Nginx, Bảo mật CSP & Rate Limit

- **Container không đặc quyền:** multi-stage `node:22.24.0-alpine` → `nginx:1.30-alpine`, chạy dưới
  `USER 101` (`nginx`), lắng nghe cổng nội bộ **`8080`**, healthcheck `GET /healthz`.
- **Resolver động:** `resolver 127.0.0.11 valid=10s` để không giữ IP cũ khi container `backend`
  được recreate trong quá trình deploy/rollback.
- **Header bảo mật tập trung:** `nginx.conf` chỉ gọi `add_header` ở cấp `server` (kết hợp `map` cho
  `Cache-Control` và `Retry-After`) nên **100% mọi location** — kể cả `404`, `429` và response proxy
  từ `/api/` — đều kế thừa trọn vẹn 4 header từ `security-headers.conf`:
  - `Content-Security-Policy`: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=()`
- UI **không sử dụng inline `<script>` hay inline `style={...}`** (mã QR sinh bằng SVG offline,
  thanh đánh giá dùng `<progress>`), được kiểm chứng tự động ở `e2e/security-headers.spec.ts`.

### 3 Vùng Giới hạn Tần suất (Rate Limiting)

| Vùng            | Phạm vi áp dụng                                             | Hạn mức                   | Mục đích                                                       |
| --------------- | ----------------------------------------------------------- | ------------------------- | -------------------------------------------------------------- |
| `api_requests`  | Mọi request tới `/api/`                                     | `20 req/s`, burst `40`    | Chặn flood tầng HTTP                                           |
| `api_writes`    | Mọi method ghi (`POST`/`PUT`/`PATCH`/`DELETE`) trên `/api/` | `10 req/phút`, burst `60` | Chống spam đặt/huỷ lịch hàng loạt                              |
| `auth_attempts` | `POST /api/auth/login` và `/api/auth/register`              | `10 req/phút`, burst `30` | Chống brute-force mật khẩu, tách riêng khỏi ngân sách đặt lịch |

Khi vượt mức, Nginx trả `429` JSON (`{"detail":"Too many requests from this address, retry later","code":"rate_limited"}`)
kèm `Retry-After: 10` và đầy đủ 4 header bảo mật; UI hiển thị thông báo tiếng Việt thân thiện và
không tự retry.
