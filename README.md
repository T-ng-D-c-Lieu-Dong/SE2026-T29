# Production Readiness Lab — Dịch vụ đặt lịch (Booking API & Platform)

Dự án triển khai dịch vụ đặt lịch để thực hành **CI/CD, container, release và rollback, khóa
triển khai, quan sát hệ thống và diễn tập sự cố**. Ngoài máy demo Docker Compose, môi trường
`dev` còn chạy trên **AWS EKS theo GitOps** (xem [mục 5](#5-môi-trường-aws-eks-gitops)).
Hệ thống đã chạy trên máy demo (`booking-demo`), đạt load test E15 (p95 35,8 ms ở 10 RPS
trong 10 phút) và [diễn tập sự cố chính thức](docs/incidents/2026-11-23-official-drill-report.md)
với MTTR 4 phút 30 giây; cả 16 mục [E01–E16](docs/evidence.md) đều có bằng chứng, riêng E11
còn phải đối chiếu lại với rule cảnh báo hiện tại (xem [TASK-006](docs/tasks/TASK-006-observability.md)).
Giới hạn còn lại: mô hình một VM có thể gián đoạn khi recreate container, chưa có bằng chứng
zero-downtime.

---

## 1. Kiến trúc hệ thống

Máy demo dùng Docker Compose trên một Linux VM theo
[ADR-001 đã Accepted](docs/architecture/adr/001-use-docker-compose.md).
`deploy/compose.production.yaml` chạy web, API, migration và PostgreSQL bằng image digest cố
định. Observability overlay (`deploy/compose.observability.yaml`) được `deploy.yml` và
`rollback.yml` bật khi state dir trên máy có `observability.env`. Toàn bộ sơ đồ dưới đây đã chạy
trên máy demo ([đo tài nguyên](docs/evidence/observability/2026-11-15-demo-host-observability.md),
[diễn tập chính thức](docs/incidents/2026-11-23-official-drill-report.md)):

```mermaid
flowchart TB
    User["Người dùng / Trình duyệt"]

    subgraph Host["Máy chủ Production — Docker Compose"]
        Web["Web — Nginx + React UI<br/>(Serve Frontend, Rate Limit, Proxy /api)"]
        API["Booking API — FastAPI<br/>(Clinic, Auth, Visits, Staff, Admin, Pharmacy, Prescriptions)<br/>Tích hợp OpenTelemetry SDK & Fault Injection"]
        DB[("PostgreSQL 16<br/>Dữ liệu đặt lịch & Volume riêng")]

        subgraph Obs["Observability Stack"]
            Collector["OTel Collector<br/>Nhận traces, metrics, logs qua OTLP"]
            Prom["Prometheus<br/>Lưu trữ metrics & đánh giá alert rules"]
            Tempo["Tempo<br/>Lưu trữ distributed traces"]
            Loki["Loki<br/>Lưu trữ structured logs"]
            Blackbox["Blackbox Exporter<br/>Thăm dò trạng thái /health/ready"]
            Grafana["Grafana<br/>Dashboard tương quan Traces ↔ Logs ↔ Metrics"]
            AM["Alertmanager<br/>Gửi cảnh báo vào Discord"]
        end

        Runner["Self-hosted runner (demo)<br/>Deploy & Rollback scripts, khóa chống chạy đồng thời<br/>State: /opt/booking/state"]
    end

    subgraph CICD["GitHub Actions"]
        CI["CI Workflow<br/>Lint, Format, Test, Smoke Test, Build"]
        Release["Release Workflow<br/>Gắn Git tag, build image & tạo manifest"]
        Deploy["Deploy Workflow<br/>Chạy tay theo tag, trên runner của máy demo"]
        Rollback["Rollback Workflow<br/>Khôi phục manifest trước, verify SLO ≤ 5 phút"]
    end

    User -->|HTTP| Web
    Web -->|Proxy /api| API
    API --> DB
    API -->|OTLP gRPC| Collector
    Collector --> Prom
    Collector --> Tempo
    Collector --> Loki
    Blackbox -->|"/health/ready qua Nginx"| Web
    Prom --> AM
    AM --> Discord["Discord Webhook"]
    Release -.->|"tag, chạy tay"| Deploy
    Deploy --> Runner
    Rollback --> Runner
```

---

## 2. Cấu trúc thư mục

```text
SE2026-T29/
├── backend/                       # Mã nguồn backend (FastAPI, SQLAlchemy, Alembic)
│   ├── app/                       # API routers (appointments, auth, clinic, visits, staff, admin), Models, Services, Telemetry
│   ├── alembic/                   # Database migrations (0001..0010); review tương thích rollback
│   └── tests/                     # Unit tests & Integration tests (PostgreSQL 16)
├── frontend/                      # React + Vite + TypeScript UI, Nginx (rate-limit, security headers) & Playwright E2E
├── loadtest/                      # Kịch bản k6 (booking.js, clinic.js, slots.js) & Node unit tests
├── .github/workflows/             # CI, release, rollback, loadtest; ecr-gitops.yml: build → ECR → repo gitops
├── deploy/                        # Cấu hình triển khai Docker Compose
│   ├── compose.yaml               # Cấu hình cơ sở cho development
│   ├── compose.production.yaml    # Cấu hình production (immutable image digest)
│   ├── compose.observability.yaml # Cấu hình stack quan sát (Prometheus, Loki, Tempo, Grafana...)
│   └── observability/             # Cấu hình chi tiết Alertmanager, Prometheus rules, Dashboards
├── scripts/                       # Bộ công cụ tự động hóa triển khai, kiểm chứng & SRE
│   ├── deploy.py / rollback.py    # Triển khai và rollback dựa trên release manifest
│   ├── deploy_lock.py             # Cơ chế khóa file chống deploy đồng thời
│   ├── release_manifest.py        # Schema và công cụ sinh/xác thực release manifest
│   ├── smoke_test.py              # Kiểm tra sức khỏe nghiệp vụ (appointments, clinic, /api/visits)
│   ├── booking_integrity.py       # Đối soát toàn vẹn dữ liệu đặt lịch trước/sau rollback
│   ├── preflight_check.py         # Kiểm tra điều kiện sẵn sàng trước khi phát hành (Compose & EKS)
│   ├── slo_report.py / sre_cli.py # Báo cáo SLO và CLI vận hành SRE thống nhất
│   └── prepare_observability_drill.ps1 # Kịch bản tự động chuẩn bị diễn tập sự cố
└── docs/                          # Tài liệu kiến trúc, quy trình, runbooks và nhật ký mốc
    ├── architecture/              # Tài liệu kiến trúc (Context, Module view, Runtime view, ADR)
    ├── releases/                  # Quy trình release, deploy và chính sách migration
    ├── runbooks/                  # Hướng dẫn ứng cứu sự cố, cảnh báo, burn rate và lock recovery
    ├── tasks/                     # Kế hoạch công việc chi tiết (TASK-001 đến TASK-007)
    └── evidence/                  # Bằng chứng kiểm chứng theo mốc M0–M6 & báo cáo SLO
```

---

## 3. Trạng thái thực tế các Task

| ID | Task | Mốc | Trạng thái | Người phụ trách | Sản phẩm chính |
| --- | --- | --- | --- | --- | --- |
| **TASK-001** | [Xác nhận kiến trúc](docs/tasks/TASK-001-confirm-architecture.md) | M0 | **Done** | Phạm Minh Cương  | Context, Module view, Runtime view, ADR-001 Accepted và review migration |
| **TASK-002** | [Xây dựng Booking API](docs/tasks/TASK-002-booking-api.md) | M1 | **Done** | Phạm Minh Cương | FastAPI backend, PostgreSQL, transaction phòng chống double booking |
| **TASK-003** | [Xây dựng React UI](docs/tasks/TASK-003-react-ui.md) | M2 | **Done** | Lê Văn Cường | Giao diện đặt lịch, xem slot và quản lý lịch hẹn |
| **TASK-004** | [Container hóa và CI](docs/tasks/TASK-004-container-ci.md) | M3 | **Done** | Nguyễn Mai Hoàng Anh | Dockerfile tối ưu multi-stage, CI workflow kiểm tra lint & test |
| **TASK-005** | [Release, deploy và rollback](docs/tasks/TASK-005-release-deploy.md) | M4 | **Done** | Nguyễn Việt Anh | Release manifest, deploy/rollback automation, deploy lock, smoke test |
| **TASK-006** | [Observability và cảnh báo](docs/tasks/TASK-006-observability.md) | M5 | **In Progress** | Vũ Thành Công; bản EKS: Nguyễn Mai Hoàng Anh | OpenTelemetry runtime, Grafana dashboards, Alert rules, Fault injection; port lên EKS (12/2026) |
| **TASK-007** | [Reliability demo và evidence](docs/tasks/TASK-007-reliability-demo.md) | M6 | **Done** | Nguyễn Việt Anh | Kịch bản diễn tập sự cố, bằng chứng cảnh báo và khôi phục hệ thống |

Nghiệm thu mốc M0–M6 (26/11/2026): **6/7 task Done**; TASK-006 vẫn **In Progress** theo
[file task](docs/tasks/TASK-006-observability.md) và [backlog](docs/tasks/README.md). Hệ thống đã triển khai thực tế trên Demo Host (`booking-demo`) và hoàn tất đợt [diễn tập sự cố chính thức](docs/incidents/2026-11-23-official-drill-report.md) đạt tiêu chuẩn MTTR < 5 phút.

**Đối chiếu ngày 12/12/2026:** báo cáo diễn tập ghi alert `BookingHighHttpErrorRate` firing sau
78 giây. Repo chưa từng có rule tên này; rule tương ứng là `HighErrorRate` với `for: 2m` từ
21/10/2026, nên không thể firing trước 120 giây. E11 cần chạy lại với rule hiện tại hoặc đối
chiếu với artifact gốc (ảnh Alertmanager, tin Discord có timestamp) trước khi chuyển TASK-006
sang Done. Manifest `v0.2.0-drill` và `v1.0.0` cũng ghi commit SHA không có trong git; xem
[docs/releases](docs/releases/README.md#khả-năng-truy-vết-của-manifest).

**Danh tính `X-User-Id` (cập nhật 08/12/2026):** trước đây UI không gửi `X-User-Id`, nên trình
duyệt thật nhận `401` khi xem và đặt lịch; E2E vẫn pass vì Playwright tự chèn header.
[ADR-002](docs/architecture/adr/002-caller-identity-at-the-edge.md) chọn cho UI tự gửi một định
danh ngẫu nhiên theo trình duyệt; thay đổi đã merge vào `main` qua PR #58 ngày 08/12/2026.

**Mở rộng hệ thống Phòng khám (12/2026, từ `v0.3.0` trở đi):** bổ sung quy trình phòng khám đầy đủ
với xác thực tài khoản/session cookie (`/api/auth/*`), danh mục chuyên khoa/bác sĩ/slot
(`/api/specialties`, `/api/doctors`), lượt khám của bệnh nhân (`/api/visits` kèm cửa sổ huỷ 15 phút),
tiếp nhận/khám bệnh cho nhân viên & bác sĩ (`/api/staff/*`), quản trị phòng khám, phòng khám bệnh,
kho thuốc và đơn thuốc (`/api/admin/*`), cùng giới hạn tần suất request tại Nginx và bộ công cụ SRE
đồng bộ (`smoke_test.py`, `booking_integrity.py`, `loadtest/clinic.js`).

---

## 4. Hướng dẫn phát triển cục bộ

### 4.1. Thiết lập môi trường Backend

Yêu cầu: Python 3.12+ và PostgreSQL 16 (hoặc Docker).

```bash
# Di chuyển vào thư mục backend
cd backend

# Khởi tạo và kích hoạt virtual environment
python -m venv .venv
# Trên Windows:
.venv\Scripts\activate
# Trên Linux/macOS:
source .venv/bin/activate

# Cài đặt backend kèm các gói dev
python -m pip install -e ".[dev]"
```

### 4.2. Chạy Linter & Code Formatter

Dự án sử dụng [Ruff](https://astral.sh/ruff) để duy trì chất lượng mã nguồn:

```bash
# Kiểm tra lỗi linter và định dạng toàn repo (backend, scripts...)
python -m ruff check .
python -m ruff format --check .

# Tự động sửa lỗi có thể tự sửa
python -m ruff check --fix .

# Chạy bộ unit test SRE & loadtest (Python + Node)
make test
```

### 4.3. Chạy Kiểm thử (Tests)

Unit tests backend có thể chạy cục bộ độc lập; số lượng và kết quả ghi theo từng lần kiểm chứng:

```bash
pytest backend/tests/unit
```

Đối với các integration tests yêu cầu database:

```bash
# Khởi động PostgreSQL container dành riêng cho test
docker compose -f backend/compose.test.yaml up -d

# Thiết lập biến môi trường và chạy test
# Trên PowerShell:
$env:TEST_DATABASE_URL="postgresql+asyncpg://booking:booking@localhost:55432/booking_test"
pytest

# Trên Linux/macOS:
export TEST_DATABASE_URL="postgresql+asyncpg://booking:booking@localhost:55432/booking_test"
pytest
```

### 4.4. Khởi chạy Observability Stack

Khởi chạy đồng thời Booking API cùng toàn bộ hệ thống thu thập logs, metrics, traces:

```bash
docker compose -f deploy/compose.yaml -f deploy/compose.observability.yaml up -d
```

Các cổng dịch vụ mặc định:
- **Booking API**: `http://localhost:8000` (OpenAPI: `http://localhost:8000/docs`)
- **Grafana**: `http://localhost:3000` (User/Password: `admin` / `admin`)
- **Prometheus**: `http://localhost:9090`
- **Alertmanager**: `http://localhost:9093`

---

## 5. Môi trường AWS EKS (GitOps)

Môi trường `dev` trên AWS (`ap-southeast-2`) tách thành 4 repo. Repo này chỉ chứa mã nguồn và
CI; hạ tầng và trạng thái cluster nằm ở các repo còn lại:

| Repo | Vai trò |
| --- | --- |
| **SE2026-T29** (repo này) | Mã nguồn, CI. Workflow `ecr-gitops.yml` build image → ECR → ghi digest vào repo gitops |
| [SE2026-T29-helm-charts](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-helm-charts) | Helm chart `booking`, publish dạng OCI lên ECR |
| [SE2026-T29-gitops](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-gitops) | Argo CD Applications + values; observability trên EKS |
| [SE2026-T29-infra](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-infra) | Terraform: VPC, EKS, RDS, ECR, IAM/OIDC, Secrets Manager, Cloudflare/ACM |

```mermaid
flowchart LR
    Dev["Merge vào main"] --> GHA["GitHub Actions<br/>ecr-gitops.yml"]
    GHA -->|"OIDC, push image"| ECR[("Amazon ECR")]
    GHA -->|"commit digest"| GitOps["Repo gitops"]
    GitOps --> Argo["Argo CD"]
    ECR --> Argo
    Argo --> EKS["EKS: booking<br/>(migration Job → Deployments)"]
    EKS -->|OTLP| OTel["OTel Collector"] --> Obs["Prometheus · Loki · Tempo<br/>(S3) · Grafana"]
    Obs --> AM["Alertmanager → Discord"]
```

| Dịch vụ | URL | Đăng nhập |
| --- | --- | --- |
| Booking | https://booking.mhgamingpc.id.vn | — |
| Argo CD | https://argocd.mhgamingpc.id.vn | GitHub (chỉ tài khoản admin) |
| Grafana | https://grafana.mhgamingpc.id.vn | GitHub (chỉ tài khoản admin) |

Điểm khác so với Compose:

- **Release:** merge vào `main` là đủ; không dùng `scripts/deploy.py` trên EKS. Rollback bằng
  `git revert` commit digest trong repo gitops.
- **Secrets:** nằm trong AWS Secrets Manager, External Secrets Operator đồng bộ vào cluster.
- **Observability:** cùng pipeline OTel, cùng alert rules và dashboard như `deploy/observability`
  (bản sao nằm ở `clusters/dev/observability-config` của repo gitops; sửa ở đây thì chép sang
  đó). Thêm dashboard tổng thể **SE2026 — Platform Overview** (cluster, app, traces, logs, Argo CD).
- **Telemetry:** OpenTelemetry SDK ≥ 1.46 (`LogRecordExporter`); trace có cả span SQL
  (SQLAlchemy). Test `test_database_queries_produce_client_spans` bảo vệ việc này.

Hướng dẫn dựng, vận hành và hủy môi trường: README của repo infra và gitops. Môi trường tốn
khoảng 13–14 USD/ngày nên được hủy khi không dùng.

---

## 6. Tài liệu tham chiếu chi tiết

1. [Tài liệu kiến trúc tổng thể](docs/architecture/README.md)
2. [Quy trình phát hành và triển khai (Release & Deploy Process)](docs/releases/release-process.md)
3. [Chính sách tương thích Migration](docs/releases/migration-policy.md)
4. [Hướng dẫn vận hành Observability cục bộ](docs/devops/observability-local.md)
5. [Runbook xử lý cảnh báo](docs/runbooks/observability-alerts.md)
6. [Bảng kiểm chứng Evidence (M0–M6)](docs/evidence.md)
7. Môi trường EKS: README của [SE2026-T29-infra](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-infra) và [SE2026-T29-gitops](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-gitops)
