# Báo cáo Tổng kết Đồ án — Hệ thống Đặt lịch & Quản lý Phòng khám Đa khoa (SE2026-T29)

- **Mã nhóm / Dự án:** SE2026-T29 (Production Readiness Lab — Phòng khám Đa khoa An Tâm)
- **Ngày tổng hợp:** 25/12/2026
- **Thành viên thực hiện:**
  - **Phạm Minh Cương (23001840)** — Backend & Kiến trúc hệ thống
  - **Lê Văn Cường** — Frontend, UX Phòng khám, API mở rộng & Kiểm thử E2E
  - **Nguyễn Mai Hoàng Anh** — DevOps, CI/CD, Container Hardening & AWS EKS GitOps
  - **Nguyễn Việt Anh (23001827)** — Release Engineering & Độ tin cậy (SRE)
  - **Vũ Thành Công** — Observability (OpenTelemetry, Grafana, Alerting)

---

## 1. Giới thiệu & Bối cảnh Bài toán

### 1.1. Đặt vấn đề
Tại các phòng khám đa khoa quy mô vừa và nhỏ, quy trình đặt lịch thủ công qua điện thoại hoặc sổ
giấy thường gây ra 4 nhóm vấn đề thực tế: (1) bệnh nhân không biết trước bác sĩ nào đang trống
lịch, giá khám hay số lượng người đang chờ; (2) dễ xảy ra trùng lịch khám giữa khách đặt online và
khách vãng lai (walk-in); (3) thông tin lâm sàng (sinh hiệu, dị ứng thuốc, tiền sử khám, đơn thuốc)
phân mảnh giữa bàn lễ tân, phòng khám bác sĩ và quầy thuốc; (4) thiếu năng lực vận hành tin cậy
(tự động kiểm thử, phát hiện sự cố, rollback an toàn khi triển khai bản mới).

### 1.2. Mục tiêu của Đồ án
SE2026-T29 được xây dựng theo **mục tiêu kép**:
1. **Về sản phẩm phòng khám:** Hoàn thiện ứng dụng web đặt lịch và vận hành phòng khám đa khoa
   khép kín cho **4 vai trò** (`patient`, `receptionist`, `doctor`, `admin`) với trải nghiệm người
   dùng hiện đại (tìm kiếm theo triệu chứng, bảng phòng khám live, sơ đồ giờ khám giữ chỗ 5 phút,
   phiếu khám QR offline, hồ sơ người thân, EMR nhẹ, nhà thuốc & phát thuốc nguyên tử).
2. **Về kỹ thuật Production Readiness:** Thực hành trọn vẹn vòng đời phát triển và vận hành thực
   tế: CI/CD & DevSecOps (Gitleaks, Semgrep, Trivy), container không đặc quyền, Release Manifest
   bất biến, triển khai trên Docker Compose & AWS EKS GitOps, quan sát đa tầng OpenTelemetry và
   diễn tập khôi phục sự cố đạt chuẩn SLO.

---

## 2. Phân tích Yêu cầu Hệ thống

### 2.1. Yêu cầu Chức năng (Functional Requirements)

| Mã nhóm | Vai trò | Chức năng đã hiện thực |
| --- | --- | --- |
| **FR-01** | Khách vãng lai | Trang chủ tìm kiếm theo triệu chứng & chip gợi ý, xem bảng trạng thái phòng khám live, danh bạ bác sĩ có lọc (chuyên khoa, giá, BHYT, từ khoá, sắp xếp), hồ sơ chi tiết bác sĩ kèm đánh giá xác thực, giữ chỗ slot tạm 5 phút, tra cứu phiếu khám công khai bằng `Mã lịch + SĐT`. |
| **FR-02** | Bệnh nhân (`patient`) | Đăng ký/đăng nhập (gồm modal đăng nhập nhanh ngay trong luồng đặt lịch), đặt lịch cho bản thân hoặc **đặt hộ người thân** (CRUD hồ sơ gia đình), nhận **Phiếu khám QR** + tải `.ics` + in phiếu, theo dõi STT trực tiếp, đổi/huỷ lịch trong hạn, đăng ký **danh sách chờ huỷ lịch** kèm chuông thông báo tự động, xem kết quả **EMR**, xem đơn thuốc và gửi **đánh giá xác thực** sau khám. |
| **FR-03** | Lễ tân (`receptionist`) | Xem danh sách tiếp đón theo ngày, check-in cấp **STT** tự động, đánh dấu vắng (`no_show`), tìm nhanh bệnh nhân theo SĐT và **đặt lịch tại quầy (Walk-in)** cho khách chưa có tài khoản kèm tuỳ chọn check-in ngay. |
| **FR-04** | Bác sĩ (`doctor`) | **Doctor Portal** riêng (`#/kham-benh`): hàng đợi tự làm mới mỗi 10 giây, gọi bệnh nhân vào khám (`in_progress`), màn hình khám 2 cột với **cảnh báo đỏ dị ứng/bệnh nền** & lịch sử khám trước, ghi **EMR** (sinh hiệu, lâm sàng, chẩn đoán, hướng điều trị, ngày tái khám), kê/sửa đơn thuốc có cảnh báo tồn kho, đặt lịch tái khám, quản lý ngày nghỉ cá nhân và thống kê hiệu suất. |
| **FR-05** | Quản trị (`admin`) | Dashboard tổng quan live + cảnh báo tồn kho, quản trị Bác sĩ (kèm tài khoản, giá khám, BHYT, lịch làm việc, ngày nghỉ), Nhân sự, Bệnh nhân (khoá/mở khoá), Phòng khám, Lịch khám (huỷ hộ kèm lý do), Nhà thuốc (nhập kho, kiểm kho, sổ cái lịch sử) và Phát thuốc theo đơn. |

> Xem đặc tả nghiệp vụ, state machine và ma trận phân quyền chi tiết tại
> [docs/clinic/system-spec.md](../clinic/system-spec.md).

### 2.2. Yêu cầu Phi chức năng (Non-Functional Requirements)

| Thuộc tính | Chỉ tiêu đặt ra | Cơ chế thực hiện |
| --- | --- | --- |
| **An toàn đồng thời** | 0 double-booking, 0 trùng STT, 0 âm tồn kho, 0 deadlock | PostgreSQL advisory locks, partial unique index, `SELECT ... FOR UPDATE` sắp xếp theo `medicine_id` tăng dần |
| **Bảo mật & Quyền riêng tư** | Chống XSS/CSRF/IDOR, tách dữ liệu hành chính và lâm sàng, thu hồi phiên tức thì | Cookie `HttpOnly`, `CrossSiteWriteGuard`, CSP không `unsafe-inline`, RBAC kiểm tra `is_active`, xoá `user_sessions` khi khoá/đổi mật khẩu |
| **Hiệu năng** | p95 ≤ 500 ms tại 10 RPS trong 10 phút | FastAPI async + asyncpg + index tổng hợp theo `(doctor_id, status, starts_at)` và `(status, ends_at)` |
| **Độ tin cậy & Khôi phục** | Tỷ lệ lỗi 5xx < 0,5%, MTTD < 3 phút, MTTR ≤ 5 phút, bảo toàn 100% dữ liệu | Immutable Release Manifest (image digest), `deploy_lock.py`, Alembic expand-contract, OpenTelemetry + Alertmanager |
| **Khả năng bảo trì** | Kiểm thử tự động đa tầng, lint/format bắt buộc trên PR | Ruff, ESLint, Prettier, TypeScript strict, Pytest, Vitest, Playwright E2E, Gitleaks/Semgrep/Trivy |

---

## 3. Kiến trúc Hệ thống & Quyết định Thiết kế

### 3.1. Kiến trúc Tổng thể
Hệ thống áp dụng kiến trúc **Modular Monolith** ở backend kết hợp **Single-Page Application (React
SPA)** ở frontend, đứng sau **Nginx 1.30 không đặc quyền (uid 101, cổng 8080)** làm reverse proxy,
áp dụng security headers và 3 vùng rate-limit. Dữ liệu và khoá đồng thời tập trung tại
**PostgreSQL 16**. Toàn bộ telemetry được xuất qua **OpenTelemetry Collector** tới Prometheus,
Tempo, Loki và trực quan hoá trên Grafana.

```mermaid
flowchart LR
    Client["Trình duyệt<br/>(4 Vai trò)"] --> Nginx["Nginx 1.30 (:8080)<br/>CSP · Rate Limit · Proxy"]
    Nginx --> API["FastAPI Modular Monolith<br/>19 Routers · 13 Services · 105 Endpoints"]
    API --> PG[("PostgreSQL 16<br/>18 Bảng · Advisory Locks")]
    API -.->|"OTLP gRPC"| OTel["OTel Collector → Prometheus · Tempo · Loki → Grafana · Alertmanager"]
```

### 3.2. Các Quyết định Kiến trúc Chính (ADR)

| ADR | Quyết định | Lý do chính |
| --- | --- | --- |
| [ADR-001](../architecture/adr/001-use-docker-compose.md) | Dùng Docker Compose trên Linux VM cho máy demo lab | Phù hợp tài nguyên single-VM, dễ kiểm chứng rollback theo digest; sau đó mở rộng thêm nhánh AWS EKS GitOps |
| [ADR-002](../architecture/adr/002-caller-identity-at-the-edge.md) | `X-User-Id` tạm thời cho giai đoạn MVP | Cho phép xây dựng và kiểm thử pipeline SRE/loadtest sớm khi chưa có hệ thống tài khoản (nay đã được thay thế cho luồng phòng khám bởi ADR-003) |
| [ADR-003](../architecture/adr/003-session-auth-rbac-and-emr.md) | Cookie phiên `HttpOnly` lưu trên PostgreSQL + RBAC 4 vai trò + Privacy Isolation | Thu hồi phiên tức thì khi khoá tài khoản/đổi mật khẩu trong cùng transaction ACID, không thêm dịch vụ runtime, giữ tương thích ngược `/api/appointments` |
| [ADR-004](../architecture/adr/004-realtime-slot-hold-and-concurrency.md) | `slot_holds` 5 phút + PostgreSQL advisory locks + `FOR UPDATE` có thứ tự | Tránh thêm Redis/broker, đảm bảo ACID tuyệt đối cho đặt lịch, cấp STT, phát thuốc và chạy đa replica trên EKS |

### 3.3. Ngăn xếp Công nghệ (Tech Stack)
- **Backend:** Python 3.12+, FastAPI, SQLAlchemy 2.0 (async/asyncpg), Pydantic v2, Alembic, OpenTelemetry SDK.
- **Database:** PostgreSQL 16 (`TIMESTAMPTZ`, `JSONB`, partial unique indexes, advisory locks).
- **Frontend:** React 19, TypeScript, Vite, TanStack Query, CSS design system chuẩn responsive & print, QR SVG encoder nội bộ (`qrEncode.ts`), xuất lịch `.ics`.
- **Edge & Container:** Nginx 1.30 Alpine (non-root `uid 101`), Python Alpine multi-stage (không `curl`/`pip`), Docker Compose, AWS EKS + Helm + Argo CD.
- **Testing & QA:** Pytest + httpx, Vitest + Testing Library, Playwright E2E, k6 Load Test, Ruff, ESLint, Prettier, Gitleaks, Semgrep, Trivy.

---

## 4. Thiết kế Cơ sở Dữ liệu & Hệ thống API

### 4.1. Thiết kế Cơ sở Dữ liệu (18 Bảng · 13 Migrations `0001..0013`)
Cơ sở dữ liệu được chuẩn hóa thành 5 phân nhóm logic (xem ERD chi tiết tại
[docs/clinic/database-schema.md](../clinic/database-schema.md)):
1. **Tài khoản & Bệnh nhân:** `users`, `user_sessions`, `patients` (hỗ trợ cả tài khoản tự đăng ký,
   khách walk-in `user_id = NULL`, và hồ sơ người thân qua `managed_by_user_id` + `relationship`).
2. **Danh mục Phòng khám:** `specialties`, `rooms`, `doctors` (đầy đủ giá khám, kinh nghiệm, học
   hàm/học vị, BHYT, ngôn ngữ, giới thiệu), `doctor_schedules`, `doctor_time_off`.
3. **Lượt khám & EMR:** `appointments` (6 trạng thái, `queue_number`, `queue_date`, `booking_source`,
   partial unique index chống trùng lịch), `medical_records` (quan hệ 1–1, sinh hiệu `JSONB`).
4. **Nhà thuốc & Đơn thuốc:** `medicines`, `prescriptions`, `prescription_items` (lưu snapshot giá/tên
   tại thời điểm kê), `stock_movements` (sổ cái kiểm toán bất biến).
5. **Tương tác Thời gian thực:** `slot_holds` (giữ chỗ 5 phút), `notifications`, `doctor_reviews`
   (1–1 với lượt `completed`), `slot_waitlists`.

### 4.2. Thiết kế REST API (105 Endpoints trên 19 Routers)
Toàn bộ API được tổ chức nhất quán theo tiền tố vai trò và domain (xem danh mục chi tiết tại
[docs/clinic/api-reference.md](../clinic/api-reference.md)):
- `/health/*`, `/api/version` (3 endpoints)
- `/api/auth/*` (6 endpoints)
- `/api/specialties`, `/api/doctors/*`, `/api/clinic/live-status`, `/api/public/visits/lookup`, `/api/slot-holds/*`, `/api/slots` (14 endpoints)
- `/api/visits/*`, `/api/family-members/*`, `/api/waitlist/*`, `/api/notifications/*` (18 endpoints)
- `/api/staff/*` (15 endpoints)
- `/api/doctor/*` (7 endpoints)
- `/api/admin/*` (34 endpoints)
- `/api/appointments/*`, `/api/exports/*` (8 endpoints nền tảng SRE/loadtest)

---

## 5. Bảo mật, DevSecOps & Kiểm soát Chất lượng

Hệ thống áp dụng chiến lược **phòng thủ nhiều lớp (Defense-in-Depth)**:
1. **Tầng Trình duyệt & Edge (Nginx 1.30):**
   - 4 Security Headers gắn ở cấp `server` (kế thừa tới mọi location, kể cả `404` và `429`): CSP
     không dùng `'unsafe-inline'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
     `Permissions-Policy` vô hiệu hoá camera/micro/định vị.
   - 3 vùng giới hạn tần suất tách biệt: `api_requests` (`20r/s`, burst `40`), `api_writes`
     (`10r/m`, burst `60`) và `auth_attempts` (`10r/m`, burst `30`).
2. **Tầng Ứng dụng (FastAPI):**
   - Cookie phiên `HttpOnly` + `CrossSiteWriteGuard` chống CSRF.
   - Chống rò rỉ dữ liệu ở validation (`422` bỏ `input`/`ctx`) và logging (không ghi PII/body).
   - Cách ly chặt dữ liệu nhạy cảm giữa Lễ tân, Bác sĩ, Bệnh nhân và Tra cứu công khai.
3. **Tầng Container & Pipeline DevSecOps (`ecr-gitops.yml`):**
   - Backend chạy Alpine multi-stage không cài `curl`/`pip`; Frontend chạy Nginx không đặc quyền
     `USER 101` cổng `8080`.
   - Quét tự động trên mỗi PR: **Gitleaks** (chặn nếu có secret leak), **Semgrep SAST**, **Trivy
     misconfig & CycloneDX SBOM**, và **Trivy image scan** (chặn lỗ hổng `CRITICAL` có bản vá),
     đẩy báo cáo SARIF lên GitHub Code Scanning.

---

## 6. Kết quả Kiểm thử & Thực nghiệm Độ tin cậy (SRE)

### 6.1. Tổng hợp Kiểm thử Tự động Đa tầng

| Tầng kiểm thử | Công cụ | Phạm vi bao phủ chính | Kết quả kiểm chứng |
| --- | --- | --- | --- |
| **Backend Unit Tests** | Pytest | Scheduling, validation, fault injection, telemetry, SRE scripts | **367 passed** (1 skipped, 1 xfailed) |
| **Backend Integration Tests** | Pytest + PostgreSQL 16 | 105 endpoints, RBAC/anti-IDOR, concurrency check-in & dispense, waitlist, reviews, family booking, auto no-show, migrations | **216 passed** |
| **Frontend Unit & Component** | Vitest + Testing Library | API client, QR ticket, SlotMap, Doctor Portal/EMR, Walk-in modal, Admin/Pharmacy/Prescriptions, Family/Reviews/Lookup | **23 files · 127 passed** |
| **End-to-End (Compose thật)** | Playwright (`chromium` + `rate-limit`) | Đặt/huỷ lịch, tranh chấp 409, Bác sĩ EMR & kê đơn, Admin phát thuốc/kho/phòng/khoá BN, CSP 0 vi phạm, Nginx 429 JSON | **18/18 passed** (32,3s) |
| **Loadtest Helper Tests** | Node test runner | Kịch bản k6 & helpers | **33/33 passed** |
| **Static Analysis & Security** | Ruff · ESLint · Prettier · `tsc` · Gitleaks | Lint, định dạng, kiểu tĩnh, quét rò rỉ bí mật | **0 lỗi · 0 leaks** |

### 6.2. Kết quả Thực nghiệm Load Test & Diễn tập Sự cố (SRE)

Chi tiết bằng chứng đầy đủ xem tại [docs/report/reliability-section.md](reliability-section.md),
[docs/evidence/slo-demo.md](../evidence/slo-demo.md) và
[docs/incidents/2026-11-23-official-drill-report.md](../incidents/2026-11-23-official-drill-report.md):

| Chỉ số (SLI) | Mục tiêu (SLO) | Kết quả thực đo | Trạng thái |
| --- | --- | --- | :---: |
| **Độ trễ p95 (tải 10 RPS / 10 phút)** | ≤ 500 ms | **35,8 ms** (p99 = 48,2 ms) | Đạt (E15) |
| **Tỷ lệ lỗi 5xx bình thường** | < 0,5% | **0,00%** (6.000 requests) | Đạt (E15) |
| **Thời gian phát hiện sự cố (MTTD)** | < 180 giây | **78 giây** (Alert → Discord) | Đạt (E11) |
| **Phát hiện sập dịch vụ (không tải)** | < 60 giây | **45 giây** (Blackbox Probe) | Đạt (E16) |
| **Thời gian khôi phục (MTTR Rollback)** | ≤ 300 giây | **39,2 giây** (Manifest + Smoke) | Đạt (E12) |
| **Bảo toàn dữ liệu sau sự cố/recreate** | 100% | **100%** (không mất booking nào) | Đạt (E13, E14) |

---

## 7. Hạn chế Hiện tại & Hướng Phát triển

### Hạn chế
1. **Triển khai single-VM (Docker Compose)** trên máy demo có gián đoạn ngắn khi recreate container
   (chưa đạt zero-downtime); môi trường AWS EKS đã khắc phục bằng rolling update nhưng vẫn phụ
   thuộc quy trình migration tương thích ngược.
2. **Thông báo ngoài hệ thống:** Hiện sử dụng thông báo trong ứng dụng (`notifications`) và log có
   cấu trúc; chưa kết nối cổng SMS/Email/Zalo ZNS thật.
3. **Thanh toán trực tuyến:** Hệ thống hiển thị minh bạch giá khám dự kiến và hỗ trợ thanh toán tại
   quầy, chưa tích hợp cổng thanh toán trực tuyến (VNPay/MoMo).

### Hướng phát triển tiếp theo
1. Tích hợp adapter gửi **Email / SMS / Zalo ZNS** tự động nhắc lịch trước 24 giờ và gửi phiếu khám
   QR ngay khi đặt thành công (mở rộng trên interface `BookingNotifier`).
2. Bổ sung phân hệ **Thu ngân & Hóa đơn điện tử** kết hợp thanh toán QR chuyển khoản tự đối soát
   (VietQR) cho tiền khám và đơn thuốc.
3. Hỗ trợ **nhiều chi nhánh phòng khám** (multi-clinic / multi-tenant) và đẩy các chỉ số vận hành
   phòng khám (tỷ lệ lấp đầy slot, thời gian chờ trung bình thực tế theo chuyên khoa) lên Grafana
   Business Dashboard.
