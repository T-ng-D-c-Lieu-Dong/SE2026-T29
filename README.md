# SE2026-T29 — Hệ thống Đặt lịch & Quản lý Phòng khám Đa khoa (Production Readiness Lab)

Dự án xây dựng **Hệ thống Đặt lịch Khám & Quản lý Phòng khám Đa khoa An Tâm** theo chuẩn **Production Readiness**: kết hợp đầy đủ nghiệp vụ phòng khám 4 vai trò (**Bệnh nhân · Bác sĩ · Lễ tân · Quản trị**) với vòng đời kỹ thuật hoàn chỉnh (**CI/CD, DevSecOps, Container, Release & Rollback bất biến, Observability OpenTelemetry, Load Test và Diễn tập Sự cố**).

Ngoài môi trường cục bộ và máy demo Docker Compose (`booking-demo`), môi trường `dev` còn vận hành trên **AWS EKS theo mô hình GitOps** (xem [Mục 6](#6-môi-trường-aws-eks-gitops)). Hệ thống đã đạt load test E15 (**p95 = 35,8 ms** ở 10 RPS trong 10 phút, 0% lỗi 5xx) và [diễn tập sự cố chính thức](docs/incidents/2026-11-23-official-drill-report.md) (**MTTD 78 giây**, **MTTR 39,2 giây** ≤ 5 phút, bảo toàn 100% dữ liệu đặt lịch).

---

## 1. Tổng quan Chức năng Hệ thống Phòng khám

Hệ thống phục vụ trọn vẹn quy trình khám chữa bệnh từ lúc khách tra cứu bác sĩ cho đến khi nhận thuốc và đánh giá sau khám:

| Vai trò | Phạm vi chức năng chính |
| --- | --- |
| **Khách vãng lai & Bệnh nhân** (`patient`) | Trang chủ với bảng trạng thái phòng khám theo thời gian thực, tìm kiếm theo triệu chứng/chuyên khoa; danh bạ bác sĩ chuẩn BookingCare (`#/chuyen-gia`, `#/chuyen-gia/:id`) có giá khám, BHYT, đánh giá xác thực và khung giờ trống; sơ đồ giờ khám kiểu rạp phim kèm **giữ chỗ 5 phút real-time**; đặt lịch cho bản thân hoặc **đặt hộ người thân** (hồ sơ gia đình); đăng nhập/đăng ký nhanh ngay trong luồng đặt lịch; **Phiếu khám điện tử kèm mã QR**, xuất `.ics`, in phiếu, theo dõi số thứ tự trực tiếp; **tra cứu phiếu công khai bằng mã + SĐT** (`#/tra-cuu`); đăng ký **danh sách chờ huỷ lịch** kèm thông báo tự động; đổi lịch/huỷ lịch, xem **kết quả khám (EMR)**, đơn thuốc và gửi **đánh giá xác thực sau khám**. |
| **Bác sĩ** (`doctor`) | **Doctor Portal** riêng (`#/kham-benh`): hàng đợi bệnh nhân theo STT tự làm mới mỗi 10 giây, nút gọi bệnh nhân tiếp theo; màn hình khám bệnh **EMR nhẹ** (sinh hiệu huyết áp/mạch/nhiệt độ/SpO2/cân nặng/chiều cao, triệu chứng, khám lâm sàng, chẩn đoán, hướng điều trị, ngày tái khám), cảnh báo đỏ **dị ứng & bệnh nền** và xem nhanh **lịch sử các lần khám trước**; kê/sửa đơn thuốc có cảnh báo tồn kho; đặt lịch **tái khám** trực tiếp cho bệnh nhân; quản lý lịch làm việc/ngày nghỉ cá nhân (`#/kham-benh/lich`) và thống kê hiệu suất khám (`#/kham-benh/thong-ke`). |
| **Lễ tân** (`receptionist`) | Tiếp đón trong ngày, check-in bệnh nhân (tự động cấp **STT** theo bác sĩ/ngày an toàn đồng thời), đánh dấu vắng mặt (`no_show`), và **đặt lịch tại quầy (Walk-in)** cho khách chưa có tài khoản kèm tuỳ chọn check-in ngay; tách biệt quyền riêng tư (không truy cập lý do khám, EMR, dị ứng hay đơn thuốc). |
| **Quản trị viên** (`admin`) | Dashboard vận hành tổng quan (`#/tong-quan`) gồm KPI ngày, trạng thái phòng khám live và cảnh báo tồn kho thuốc; quản trị **Bác sĩ** (thêm kèm tài khoản, chỉnh hồ sơ chuyên môn/giá khám/BHYT/lịch làm việc/ngày nghỉ, ngừng nhận lịch an toàn); quản trị **Nhân sự** (tạo/khoá tài khoản kèm thu hồi phiên tức thì); quản trị **Phòng khám**, **Bệnh nhân**, **Lịch khám** (huỷ hộ kèm lý do); **Nhà thuốc** (nhập kho, kiểm kho, lịch sử nhập xuất) và **Phát thuốc đơn kê** (khoá tồn kho chống race condition). |

---

## 2. Kiến trúc Hệ thống

Máy demo dùng Docker Compose trên Linux VM theo [ADR-001](docs/architecture/adr/001-use-docker-compose.md). `deploy/compose.production.yaml` chạy `web` (Nginx 1.30 không đặc quyền, cổng nội bộ `8080`), `backend` (FastAPI Alpine), job `migrate` (Alembic `0001..0013`) và `db` (PostgreSQL 16) bằng image digest cố định. Overlay `deploy/compose.observability.yaml` bổ sung toàn bộ stack quan sát OpenTelemetry.

```mermaid
flowchart TB
    User["Người dùng / Trình duyệt<br/>(Bệnh nhân · Bác sĩ · Lễ tân · Admin)"]

    subgraph Host["Máy chủ Triển khai — Docker Compose"]
        Web["Web — Nginx 1.30 (uid 101, :8080) + React SPA<br/>(Security Headers, CSP, 3 vùng Rate Limit, Proxy /api)"]
        API["Booking API — FastAPI (105 endpoints)<br/>(Auth/RBAC, Clinic, Visits, Live SlotMap, EMR, Walk-in,<br/>Pharmacy, Prescriptions, Auto No-Show, OTel SDK)"]
        DB[("PostgreSQL 16<br/>18 bảng · Alembic 0001..0013<br/>Advisory Locks & Partial Unique Index")]

        subgraph Obs["Observability Stack"]
            Collector["OTel Collector<br/>OTLP Traces · Metrics · Logs"]
            Prom["Prometheus<br/>Metrics & Alert Rules"]
            Tempo["Tempo<br/>Distributed Traces"]
            Loki["Loki<br/>Structured JSON Logs"]
            Blackbox["Blackbox Exporter<br/>Probe /health/ready"]
            Grafana["Grafana<br/>Dashboards & Correlation"]
            AM["Alertmanager<br/>Discord Webhook"]
        end

        Runner["Self-hosted Runner<br/>Deploy / Rollback Scripts & Lock"]
    end

    subgraph CICD["GitHub Actions"]
        CI["CI Workflow<br/>Ruff · Pytest · ESLint · Vitest · Playwright E2E · Smoke · Trivy"]
        SecOps["DevSecOps / GitOps<br/>Gitleaks · Semgrep · Trivy SBOM/Image · ECR → Argo CD"]
        Release["Release / Deploy / Rollback<br/>Immutable Manifest · Verify SLO ≤ 5 phút"]
    end

    User -->|HTTP| Web
    Web -->|Proxy /api & /health| API
    API --> DB
    API -->|OTLP gRPC| Collector
    Collector --> Prom
    Collector --> Tempo
    Collector --> Loki
    Blackbox -->|"/health/ready qua Nginx"| Web
    Prom --> AM
    AM --> Discord["Discord Webhook"]
    Release -.->|"Manifest theo Digest"| Runner
```

---

## 3. Cấu trúc Thư mục & Bản đồ Tài liệu

```text
SE2026-T29/
├── backend/                        # FastAPI, SQLAlchemy async, Alembic (0001..0013)
│   ├── app/
│   │   ├── api/                    # 19 routers (105 endpoints) + CrossSiteWriteGuard + error handlers
│   │   ├── models/                 # 18 bảng SQLAlchemy (account, appointment, clinic, live, medical_record, patient_experience, pharmacy, prescription)
│   │   ├── repositories/           # Tầng truy vấn DB, advisory locks, SELECT ... FOR UPDATE
│   │   ├── schemas/                # Pydantic v2 request/response schemas
│   │   ├── services/               # Nghiệp vụ đặt lịch, phòng khám, EMR, đơn thuốc, kho thuốc, waitlist, fault injection
│   │   ├── telemetry/              # OpenTelemetry traces, metrics, log bridge
│   │   └── cli.py                  # CLI: create-staff, seed-clinic, mark-no-show, remove-demo-doctors
│   ├── alembic/versions/           # 13 migrations chuẩn tương thích rollback (0001..0013)
│   └── tests/                      # 367 unit tests & 216 PostgreSQL integration tests
├── frontend/                       # React 19 + Vite + TypeScript + TanStack Query
│   ├── src/
│   │   ├── api/                    # Typed HTTP client (HttpOnly cookie, retry GET, mã lỗi tiếng Việt)
│   │   ├── components/             # SlotMap, BookingTicketCard, QrCodeSvg, LiveClinicBoard, NotificationBell, Dialogs...
│   │   └── pages/
│   │       ├── site/               # Home, DoctorsDirectory, DoctorDetail, Booking, PublicLookup, MyVisits, Profile, SignIn
│   │       ├── doctor/             # DoctorPortal: Queue, Exam (EMR), Patients, Schedule, Stats
│   │       ├── admin/              # Dashboard, Doctors, Staff, Patients, Rooms, Visits, Prescriptions, Pharmacy
│   │       └── StaffDayPage.tsx    # Tiếp đón Lễ tân + Walk-in Booking
│   ├── e2e/                        # 18 kịch bản Playwright E2E (chromium + rate-limit)
│   ├── nginx.conf & security-headers.conf
│   └── Dockerfile                  # Multi-stage Node 22.24 → Nginx 1.30 unprivileged (:8080)
├── loadtest/                       # Kịch bản k6 (booking.js, clinic.js, slots.js) & 33 Node unit tests
├── deploy/                         # Docker Compose (local, production, observability) & Grafana/Prometheus/Loki/Tempo configs
├── scripts/                        # Bộ công cụ SRE (deploy, rollback, lock, manifest, smoke_test, booking_integrity, sre_cli)
├── .github/workflows/              # ci.yml, ecr-gitops.yml, release.yml, deploy.yml, rollback.yml, loadtest.yml
└── docs/                           # Kho tài liệu dự án đầy đủ
    ├── clinic/                     # Đặc tả hệ thống phòng khám, CSDL (ERD), API Reference, Hướng dẫn sử dụng
    ├── architecture/               # Context, Module View, Runtime View, SLO, ADR-001..ADR-004
    ├── presentation/               # Kịch bản demo bảo vệ (SRE + Tính năng Phòng khám)
    ├── report/                     # Báo cáo tổng kết đồ án & phân tích độ tin cậy
    ├── releases/                   # Quy trình phát hành, migration policy, release notes
    ├── runbooks/                   # Runbook ứng cứu sự cố, alert, burn rate, disaster recovery
    ├── incidents/                  # Nhật ký diễn tập & báo cáo sự cố chính thức
    └── evidence/                   # Bằng chứng nghiệm thu E01–E16
```

### Danh mục Tài liệu Chính

| Tài liệu | Nội dung |
| --- | --- |
| [Đặc tả Hệ thống Phòng khám](docs/clinic/system-spec.md) | Phân tích yêu cầu, 4 vai trò & ma trận phân quyền RBAC, state machine lịch khám/đơn thuốc, xử lý đồng thời |
| [Thiết kế Cơ sở Dữ liệu (ERD)](docs/clinic/database-schema.md) | Sơ đồ ERD 18 bảng, mô tả từng cột/ràng buộc/index và lịch sử 13 bản Alembic migration |
| [Danh mục API (105 Endpoints)](docs/clinic/api-reference.md) | Chi tiết toàn bộ REST API theo nhóm chức năng, quyền truy cập, mã lỗi HTTP và bảng mã `409 Conflict` |
| [Hướng dẫn Sử dụng theo Vai trò](docs/clinic/user-guide.md) | Hướng dẫn thao tác chi tiết cho Khách/Bệnh nhân, Bác sĩ, Lễ tân, Quản trị + tài khoản demo |
| [Kịch bản Demo Tính năng Phòng khám](docs/presentation/clinic-feature-demo-script.md) | Kịch bản demo luồng đa vai trò đầu-cuối (Bệnh nhân → Lễ tân → Bác sĩ EMR → Admin Nhà thuốc) |
| [Kịch bản Demo Bảo vệ SRE](docs/presentation/defense-demo-script.md) | Kịch bản 10 phút trình diễn Load Test, Observability, Tiêm lỗi và Rollback tự động |
| [Báo cáo Tổng kết Đồ án](docs/report/project-report.md) | Báo cáo môn học đầy đủ (Bài toán, Kiến trúc, Thiết kế, Bảo mật, Kiểm thử, SRE & Kết luận) |
| [Tài liệu Kiến trúc & ADR](docs/architecture/README.md) | Architecture Context, Module View, Runtime View, SLO và ADR-001 → ADR-004 |
| [Backend README](backend/README.md) · [Frontend README](frontend/README.md) | Hướng dẫn cài đặt, chạy dev, biến môi trường, CLI và kiểm thử cho từng dịch vụ |

---

## 4. Khởi chạy Nhanh Cục bộ (Docker Compose)

Cách nhanh nhất để chạy đầy đủ Web + API + PostgreSQL + Migration + Dữ liệu phòng khám mẫu:

```bash
# 1. Dựng toàn bộ stack (tự chạy alembic upgrade head qua service migrate)
docker compose -f deploy/compose.yaml up -d --build --wait

# 2. (Tuỳ chọn) Nếu cổng 8000 hoặc 8080 đã bận trên máy host:
BACKEND_PORT=8001 WEB_PORT=8081 docker compose -f deploy/compose.yaml up -d --build --wait

# 3. Nạp dữ liệu phòng khám demo (6 chuyên khoa, 6 phòng, 6 bác sĩ có lịch làm việc & đánh giá mẫu)
docker compose -f deploy/compose.yaml exec backend python -m app.cli seed-clinic

# 4. Tạo tài khoản Quản trị (và Lễ tân nếu cần)
docker compose -f deploy/compose.yaml exec -e BOOKING_NEW_USER_PASSWORD="<mat-khau-toi-thieu-8-ky-tu>" backend \
  python -m app.cli create-staff --role admin --email admin@clinic.local --full-name "Quản trị viên"
```

Truy cập sau khi khởi chạy:
- **Giao diện web (Nginx + React):** `http://localhost:8080` (hoặc `http://localhost:8081` nếu đổi `WEB_PORT`)
- **Booking API & OpenAPI Docs:** `http://localhost:8000/docs`
- **Tài khoản bác sĩ mẫu từ `seed-clinic`:** `doctor@clinic.local`, `chau.timmach@clinic.local`, `ha.nhikhoa@clinic.local`, `lan.dalieu@clinic.local`, `long.tmh@clinic.local`, `hung.cxk@clinic.local` (xem chi tiết tại [Hướng dẫn sử dụng](docs/clinic/user-guide.md#1-tài-khoản-demo--khởi-tạo-dữ-liệu-mẫu)).

### Khởi chạy kèm Observability Stack

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.observability.yaml up -d
```

- **Grafana:** `http://localhost:3000` · **Prometheus:** `http://localhost:9090` · **Alertmanager:** `http://localhost:9093`

### Lệnh Kiểm thử & Chất lượng Mã nguồn

```bash
# Backend lint, format & unit tests
ruff check .
ruff format --check .
pytest backend/tests/unit

# Backend integration tests (PostgreSQL 16 test container)
docker compose -f backend/compose.test.yaml up -d
TEST_DATABASE_URL="postgresql+asyncpg://booking:booking@localhost:55432/booking_test" pytest backend/tests/integration

# Frontend lint, format, unit/component tests & production build
cd frontend && npm run lint && npm run format:check && npm run test -- --run && npm run build

# Playwright E2E trên Compose stack đang chạy (cần tài khoản admin E2E)
cd frontend && npx playwright test

# Quét bảo mật secret cục bộ giống CI
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/src" -w /src \
  ghcr.io/gitleaks/gitleaks:v8.24.2 dir . --config .gitleaks.toml --redact --no-banner --exit-code 1
```

---

## 5. Phân công và Đóng góp của Thành viên

| Thành viên | Vai trò | Phạm vi phụ trách chính |
| --- | --- | --- |
| **Phạm Minh Cương** | Backend & Kiến trúc | Kiến trúc hệ thống, API đặt lịch & phòng khám, kiểm soát đồng thời PostgreSQL, fault injection, quản lý migration DB, [tài liệu kiến trúc & ADR](docs/architecture/README.md) |
| **Lê Văn Cường** | Frontend, UX Phòng khám & E2E | Giao diện React đa vai trò (Patient UX chuẩn BookingCare, QR E-Ticket, Live SlotMap, Doctor Portal & EMR, Walk-in Lễ tân, Admin & Nhà thuốc), các API mở rộng trải nghiệm người dùng/bác sĩ, cấu hình Nginx (security headers, CSP, rate limit), Vitest & Playwright E2E |
| **Nguyễn Mai Hoàng Anh** | DevOps — CI/CD & Hạ tầng | Pipeline CI/CD & DevSecOps (`ci.yml`, `deploy.yml`, `ecr-gitops.yml`), Docker Compose, Alpine/unprivileged container hardening, hạ tầng AWS EKS GitOps |
| **Nguyễn Việt Anh** | Release & Độ tin cậy (SRE) | Release manifest bất biến, tự động hoá deploy/rollback có khoá, kiểm chứng toàn vẹn dữ liệu, load test k6, chủ trì diễn tập sự cố và [báo cáo SLO](docs/evidence/slo-demo.md) |
| **Vũ Thành Công** | Observability | OpenTelemetry SDK (metrics, traces, structured JSON logs), dashboard Grafana, Prometheus alert rules và truy vết tương quan sự cố |

Chi tiết danh sách task và bằng chứng xem tại [docs/tasks](docs/tasks/README.md) và [docs/evidence.md](docs/evidence.md).

---

## 6. Môi trường AWS EKS (GitOps)

Môi trường `dev` trên AWS (`ap-southeast-2`) tách thành 4 repository:

| Repo | Vai trò |
| --- | --- |
| **SE2026-T29** (repo này) | Mã nguồn và CI/DevSecOps (`ecr-gitops.yml`: quét bảo mật → build → quét image → push ECR → commit digest vào repo gitops) |
| [SE2026-T29-helm-charts](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-helm-charts) | Helm chart `booking`, publish dạng OCI lên ECR |
| [SE2026-T29-gitops](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-gitops) | Argo CD Applications, values & observability config trên EKS |
| [SE2026-T29-infra](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-infra) | Terraform: VPC, EKS, RDS, ECR, IAM/OIDC, Secrets Manager, Cloudflare/ACM |

```mermaid
flowchart LR
    Dev["Merge vào main"] --> CI["CI xanh"] --> GHA["GitHub Actions<br/>ecr-gitops.yml"]
    GHA -->|"SARIF"| Sec["GitHub Security<br/>(Code Scanning)"]
    GHA -->|"OIDC, push image<br/>đã quét"| ECR[("Amazon ECR")]
    GHA -->|"commit digest"| GitOps["Repo gitops"]
    GitOps --> Argo["Argo CD"]
    ECR --> Argo
    Argo --> EKS["EKS: booking<br/>(Migration Job → Deployments)"]
    EKS -->|OTLP| OTel["OTel Collector"] --> Obs["Prometheus · Loki · Tempo (S3) · Grafana"]
    Obs --> AM["Alertmanager → Discord"]
```

| Dịch vụ | URL | Đăng nhập |
| --- | --- | --- |
| Booking | https://booking.mhgamingpc.id.vn | Công khai / Tài khoản phòng khám |
| Argo CD | https://argocd.mhgamingpc.id.vn | GitHub (chỉ tài khoản admin) |
| Grafana | https://grafana.mhgamingpc.id.vn | GitHub (chỉ tài khoản admin) |

Pipeline `ecr-gitops.yml` (chạy đầy đủ sau khi CI trên `main` xanh; PR chạy toàn bộ trừ `deploy-dev`):

| Stage | Job | Chặn pipeline? |
| --- | --- | --- |
| `.pre` | `fetch-dockerfile`: nhận diện service thay đổi (`backend`, `frontend`) | Có |
| `scan` | `gitleaks-scan` · `semgrep-sast` · `trivy-misconfig` · `trivy-source-sbom` (CycloneDX) | Chỉ `gitleaks-scan` |
| `upload` | `upload-scan-source`: tải SARIF lên **Security → Code scanning** | Không |
| `build` | `dockerize (backend/frontend)`: build image dạng artifact | Có |
| `scan-image` | `trivy-image-scan`: quét CVE trong container image | CRITICAL có bản vá |
| `upload-scan-image` | `upload-scan-image`: tải SARIF lên Code scanning | Không |
| `deploy` | `deploy-dev`: push ECR qua OIDC và commit digest sang repo gitops | Có (chỉ trên `main`) |
