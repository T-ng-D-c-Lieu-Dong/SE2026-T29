# Module View — Cấu trúc Mã nguồn

*Cập nhật ngày 25/12/2026 đối chiếu trực tiếp với mã nguồn nhánh hiện hành.*

Module view mô tả cách chia mã nguồn trong kiến trúc **Modular Monolith** (backend) kết hợp **React
SPA đa vai trò** (frontend), trách nhiệm của từng tầng và hướng phụ thuộc nghiêm ngặt giữa chúng.

## 1. Sơ đồ Phụ thuộc giữa Các Tầng

```mermaid
flowchart TD
    subgraph Frontend["Frontend — React 19 + TypeScript + TanStack Query"]
        Pages["pages/site · pages/doctor · pages/admin · StaffDayPage"]
        Components["components/ (SlotMap, BookingTicketCard, QrCodeSvg, LiveClinicBoard, Dialogs...)"]
        FEClient["api/client.ts & domain API modules"]
        Pages --> Components
        Pages --> FEClient
        Components --> FEClient
    end

    subgraph Edge["Web Edge — Nginx 1.30 (uid 101, :8080)"]
        Nginx["nginx.conf + security-headers.conf<br/>(CSP, 3 Rate-Limit Zones, /api Proxy)"]
    end

    subgraph Backend["Backend — FastAPI Modular Monolith (105 endpoints)"]
        Boot["app/main.py (Composition Root, Lifespan, Auto No-Show Loop)"]
        Guard["CrossSiteWriteGuard · RequestLogging · ErrorHandlers"]
        Routers["app/api/* (19 routers) + app/schemas/* (Pydantic v2)"]
        Services["app/services/* (13 service modules)"]
        Repos["app/repositories/* (Queries, Advisory Locks, FOR UPDATE)"]
        Models["app/models/* (18 bảng SQLAlchemy) + app/db.py"]
        Telemetry["app/telemetry/* (OTel Traces, Metrics, Log Bridge)"]
        CLI["app/cli.py (create-staff, seed-clinic, mark-no-show)"]

        Boot --> Guard
        Boot --> Routers
        Boot --> Telemetry
        Guard --> Routers
        Routers --> Services
        Services --> Repos
        Repos --> Models
        CLI --> Services
    end

    FEClient -->|"Same-origin HTTP /api/* + HttpOnly Cookie"| Nginx
    Nginx -->|"Proxy /api/* & /health/*"| Guard
```

Frontend và backend không chia sẻ mã nguồn trực tiếp mà giao tiếp thuần qua hợp đồng HTTP/JSON.
`app/main.py` là composition root duy nhất gắn middleware, error handlers, telemetry, 19 routers và
vòng lặp nền auto `no_show`.

## 2. Bản đồ Module Backend (`backend/app/`)

| Tầng / Module | Đường dẫn | Trách nhiệm chính | Ràng buộc tách lớp |
| --- | --- | --- | --- |
| **Bootstrap & Config** | `app/main.py`, `app/config.py`, `app/db.py` | Đọc `Settings` (`BOOKING_*`), tạo FastAPI app, lifespan (auto no-show, telemetry shutdown), handler `422` lược bỏ `input`/`ctx` | Không chứa quy tắc nghiệp vụ |
| **API Routers (19 files)** | `app/api/auth.py`, `clinic.py`, `visits.py`, `live.py`, `patient_experience.py`, `staff.py`, `doctor.py`, `medical_records.py`, `prescriptions.py`, `admin*.py` (5 files), `appointments.py`, `slots.py`, `exports.py`, `health.py`, `version.py` | Validate input qua Pydantic v2, kiểm tra RBAC qua `deps.py`, gọi service và ánh xạ lỗi domain sang HTTP status (`401`/`403`/`404`/`409`/`422`) | Không viết SQL trực tiếp |
| **Security & Middleware** | `app/api/deps.py`, `app/api/cross_site.py`, `app/api/errors.py`, `app/security.py`, `app/ownership.py` | Xác thực cookie `booking_session`, kiểm tra `is_active`, chặn CSRF cross-site, băm mật khẩu/token, bảo vệ định danh `X-User-Id` | Tập trung tại biên HTTP |
| **Schemas (Pydantic v2)** | `app/schemas/` | Định nghĩa hợp đồng request/response cho từng domain (kèm kiểm tra sinh hiệu `vitals`, số điện thoại, đánh giá 1–5 sao, phòng khám) | Độc lập với SQLAlchemy session |
| **Services (13 modules)** | `app/services/accounts.py`, `booking.py`, `clinic.py`, `scheduling.py`, `live.py`, `medical_records.py`, `prescriptions.py`, `pharmacy.py`, `patient_experience.py`, `family_lookup_waitlist.py`, `notifications.py`, `export.py`, `fault_injection.py` | Thực thi toàn bộ quy tắc nghiệp vụ, ranh giới transaction, state machine, chống IDOR, cấp STT, giữ chỗ 5 phút, phát thuốc nguyên tử, kích hoạt waitlist, auto `no_show` | Không phụ thuộc FastAPI `Request`/`Response` |
| **Repositories** | `app/repositories/` | Truy vấn SQLAlchemy async, thực thi `pg_advisory_xact_lock`, `SELECT ... FOR UPDATE`, chuyển lỗi unique constraint DB sang lỗi domain | Không quyết định HTTP status |
| **Models (8 files / 18 bảng)** | `app/models/account.py`, `appointment.py`, `clinic.py`, `live.py`, `medical_record.py`, `patient_experience.py`, `pharmacy.py`, `prescription.py` | Định nghĩa 18 bảng, khóa ngoại, `CHECK`/`UNIQUE` constraints và indexes | Khớp 1–1 với Alembic `0001..0013` |
| **Telemetry & Logging** | `app/telemetry/`, `app/request_logging.py` | Spans nghiệp vụ (`booking.create`, `booking.update`, `booking.cancel`...), HTTP/conflict metrics, JSON stdout log + OTLP log bridge | Lỗi Collector tuyệt đối không làm gãy request nghiệp vụ |
| **Admin CLI** | `app/cli.py` | `create-staff`, `seed-clinic`, `mark-no-show`, `remove-demo-doctors` | Tái sử dụng trực tiếp tầng Service |

## 3. Bản đồ Module Frontend (`frontend/src/`)

| Nhóm module | Đường dẫn | Trách nhiệm chính |
| --- | --- | --- |
| **Shell & Session** | `App.tsx`, `session.ts`, `hashRoute.ts`, `queryClient.ts` | Nạp phiên `/api/auth/me`, định tuyến đúng giao diện theo `account.role` (`Site`, `DoctorPortal`, `StaffDayPage`, `AdminPage`) |
| **HTTP Client & Domain API** | `src/api/client.ts`, `auth.ts`, `clinic.ts`, `live.ts`, `patientExperience.ts`, `doctor.ts`, `medicalRecords.ts`, `prescriptions.ts`, `pharmacy.ts` | `apiFetch` dùng `credentials: "same-origin"`, retry có giới hạn cho `GET`, ánh xạ mã lỗi `409`/`422`/`429` sang thông báo tiếng Việt, trích xuất `traceparent` |
| **Site & Patient Pages** | `src/pages/site/`: `HomePage`, `DoctorsDirectoryPage`, `DoctorDetailPage`, `BookingPage`, `PublicLookupPage`, `MyVisitsPage`, `ProfilePage`, `SignInPage`, `SiteFrame`, `routes.ts` | Toàn bộ trải nghiệm khách vãng lai & bệnh nhân (tìm kiếm triệu chứng, BookingCare cards, 3-step booking + inline auth, QR e-ticket, hồ sơ người thân, waitlist, đánh giá) |
| **Doctor Portal** | `src/pages/doctor/`: `DoctorPortal`, `DoctorLayout`, `DoctorQueuePage`, `DoctorExamPage`, `DoctorPatientsPage`, `DoctorSchedulePage`, `DoctorStatsPage` | Hàng đợi 10s real-time, màn hình khám EMR 2 cột + cảnh báo dị ứng + lịch sử khám + kê đơn + tái khám, quản lý lịch nghỉ & thống kê |
| **Receptionist Desk** | `src/pages/StaffDayPage.tsx`, `components/WalkInBookingModal.tsx` | Tiếp đón trong ngày, check-in cấp STT, đặt lịch walk-in không cần tài khoản |
| **Admin Console (8 phân hệ)** | `src/pages/AdminPage.tsx`, `src/pages/admin/`: `DashboardSection`, `DoctorsSection`, `StaffSection`, `PatientsSection`, `RoomsSection`, `VisitsSection`, `ScheduleTab`, `PrescriptionsSection`, `PharmacySection`, `sections.tsx` | Vận hành toàn phòng khám, nhà thuốc và phát thuốc |
| **Shared UI & Utilities** | `components/` (`SlotMap`, `BookingTicketCard`, `QrCodeSvg`, `LiveClinicBoard`, `DoctorDirectoryCard`, `NotificationBell`, `ReviewDialog`, `RescheduleDialog`, `VisitDetailDialog`, `PrescriptionDialog`...), `qrEncode.ts`, `ics.ts`, `time.ts`, `labels.ts`, `styles.css` | Thành phần tái sử dụng chuẩn accessibility, không dùng inline style/script để đạt CSP nghiêm ngặt |

## 4. Quy tắc Phụ thuộc Bắt buộc

1. **Một chiều từ ngoài vào trong:** `API` → `Service` → `Repository` → `Model/DB`.
2. **Lỗi domain tách khỏi HTTP:** `Service`/`Repository` chỉ ném ngoại lệ domain (`SlotAlreadyBooked`, `InsufficientStock`, `ForbiddenAction`...); `API` ánh xạ thành mã HTTP chuẩn.
3. **Database là tuyến phòng thủ cuối:** UI kiểm tra đầu vào để phản hồi nhanh, nhưng mọi ràng buộc bất biến (trùng slot, STT, tồn kho ≥ 0, 1 đánh giá/lượt khám) bắt buộc được bảo vệ bởi PostgreSQL.
4. **Migration đồng bộ schema:** mọi thay đổi model đi kèm một file Alembic mới trong `backend/alembic/versions/` có đủ `upgrade()` và `downgrade()`.

## 5. Module Hạ tầng, Kiểm thử & Vận hành

| Nhóm | Đường dẫn | Nội dung |
| --- | --- | --- |
| **Container** | `backend/Dockerfile`, `frontend/Dockerfile` | Multi-stage Alpine backend (không `curl`/`pip`) & Nginx 1.30 unprivileged (`USER 101`, cổng `8080`) |
| **Compose** | `deploy/compose.yaml`, `deploy/compose.production.yaml`, `deploy/compose.observability.yaml` | Đủ 4 service (`db`, `migrate`, `backend`, `web`) + overlay observability |
| **CI/CD & DevSecOps** | `.github/workflows/ci.yml`, `ecr-gitops.yml`, `release.yml`, `deploy.yml`, `rollback.yml`, `loadtest.yml` | Lint, Test, E2E, Smoke, Gitleaks, Semgrep, Trivy SBOM/Image, Release Manifest, Deploy/Rollback & EKS GitOps |
| **SRE Tooling** | `scripts/` (`deploy.py`, `rollback.py`, `deploy_lock.py`, `release_manifest.py`, `smoke_test.py`, `booking_integrity.py`, `preflight_check.py`, `slo_report.py`, `sre_cli.py`) | Tự động hoá phát hành, khoá triển khai, đối soát dữ liệu & báo cáo SLO |
| **Test Suites** | `backend/tests/unit` (367), `backend/tests/integration` (216), `frontend/src/**/*.test.*` (127), `frontend/e2e` (18), `loadtest/tests` (33) | Kiểm thử đa tầng từ unit tới E2E Compose và k6 load test |
