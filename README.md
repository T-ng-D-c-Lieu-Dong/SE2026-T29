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

> **Release Engineering & SRE Verification (`TASK-005` / `TASK-007` — `anhxzje`)**
> - **Production Readiness Review (PRR):** [docs/releases/production-readiness-review.md](docs/releases/production-readiness-review.md)
> - **Machine-Readable Evidence Index:** [docs/evidence/index.json](docs/evidence/index.json)
> - **Self-Verification Gate:** `python3 -m scripts.sre_cli verify-all --strict`
> - **Latest Verified Release:** [`v1.0.2`](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29/releases/tag/v1.0.2) (immutable GHCR digests, CycloneDX SBOMs, `SHA256SUMS`, SLSA provenance)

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
        CI["ecr-gitops Workflow<br/>Quét bảo mật, build, quét image, deploy EKS"]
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
│   ├── alembic/                   # Database migrations (0001..0013); review tương thích rollback
│   └── tests/                     # Unit tests & Integration tests (PostgreSQL 16)
├── frontend/                      # React + Vite + TypeScript UI, Nginx (rate-limit, security headers) & Playwright E2E
├── loadtest/                      # Kịch bản k6 (booking.js, clinic.js, slots.js) & Node unit tests
├── .github/workflows/             # ecr-gitops.yml (pipeline PR/main), release, rollback, loadtest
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

## 3. Phân công và công việc chính của từng thành viên

| Thành viên | Vai trò | Công việc chính | Sản phẩm / Phạm vi phụ trách |
| --- | --- | --- | --- |
| **Phạm Minh Cương** | Backend & Kiến trúc | Thiết kế kiến trúc, phát triển API đặt lịch & phòng khám, cơ chế chống trùng lịch, fault injection và kiểm soát migration DB | `backend/app/` (Appointments, Auth, Clinic, Visits, Staff, Admin, Pharmacy, Prescriptions), `backend/alembic/`, unit & integration tests, [ADR & tài liệu kiến trúc](docs/architecture/README.md) |
| **Lê Văn Cường** | Frontend & E2E | Xây dựng giao diện React theo vai trò người dùng, cấu hình Nginx (reverse proxy, security headers, rate limit) và kiểm thử E2E | `frontend/src/` (Home, Auth, Patient, Staff, Admin), `frontend/nginx.conf`, `frontend/Dockerfile`, Vitest & Playwright E2E |
| **Nguyễn Mai Hoàng Anh** | DevOps — CI/CD & Hạ tầng | Xây dựng pipeline CI/CD, Docker Compose, vận hành máy demo và dựng hạ tầng stack observability / AWS EKS GitOps | `.github/workflows/` (`ecr-gitops.yml`, `deploy.yml`), `deploy/compose*.yaml`, cấu hình Collector/Prometheus/Loki/Tempo/Alertmanager |
| **Nguyễn Việt Anh** | Release & Độ tin cậy (SRE) | Quản lý release manifest, tự động hóa deploy/rollback an toàn, kiểm chứng toàn vẹn dữ liệu, viết kịch bản load test (k6) và chủ trì diễn tập sự cố | `scripts/` (`deploy.py`, `rollback.py`, `smoke_test.py`, `booking_integrity.py`, `preflight_check.py`, `slo_report.py`, `sre_cli.py`), `loadtest/` (`booking.js`, `clinic.js`), `docs/releases/`, `docs/incidents/`, [báo cáo SLO](docs/evidence/slo-demo.md) |
| **Vũ Thành Công** | Observability | Tích hợp OpenTelemetry SDK (metrics, traces, structured JSON logs), thiết kế dashboard Grafana, alert rules và truy vết tương quan sự cố | `backend/app/telemetry/`, `deploy/observability/grafana/`, `deploy/observability/prometheus/rules/`, [tài liệu observability](docs/devops/observability-local.md) |

Chi tiết danh sách task, bằng chứng đối chiếu và báo cáo đánh giá sẵn sàng vận hành xem tại [docs/tasks](docs/tasks/README.md), [docs/evidence.md](docs/evidence.md) và [Production Readiness Review (PRR)](docs/releases/production-readiness-review.md) (tự kiểm chứng bằng `python3 -m scripts.sre_cli verify-all --strict`).

**Cập nhật hệ thống Phòng khám (từ `v0.3.0` trở đi):** mở rộng từ đặt lịch cơ bản (`X-User-Id`, [ADR-002](docs/architecture/adr/002-caller-identity-at-the-edge.md)) sang quy trình phòng khám đầy đủ với xác thực tài khoản/session (`/api/auth/*`), chuyên khoa/bác sĩ/danh bạ công khai (`/api/specialties`, `/api/doctors`, `/api/doctors/directory`, `/api/clinic/live-status`), lượt khám & giữ chỗ (`/api/visits`, `/api/slot-holds`), cổng bác sĩ & hồ sơ bệnh án EMR (`/api/doctor/*`, `/api/medical-records/*`), hồ sơ người thân/tra cứu công khai/danh sách chờ, quản trị phòng/kho thuốc/đơn thuốc (`/api/admin/*`), DevSecOps hardening (Nginx unprivileged, Semgrep/Gitleaks, pinned Actions SHA) và bộ công cụ SRE đồng bộ.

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

> Pipeline của PR và `main` (`ecr-gitops.yml`) chỉ quét bảo mật, build và deploy, **không chạy
> lint hay test**. Chạy các lệnh dưới đây ở máy trước khi mở PR. Test gate của `release.yml` vẫn
> chạy ruff và pytest khi gắn tag `v*`.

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
| **SE2026-T29** (repo này) | Mã nguồn, CI. Workflow `ecr-gitops.yml`: quét bảo mật → build → quét image → ECR → ghi digest vào repo gitops |
| [SE2026-T29-helm-charts](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-helm-charts) | Helm chart `booking`, publish dạng OCI lên ECR |
| [SE2026-T29-gitops](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-gitops) | Argo CD Applications + values; observability trên EKS |
| [SE2026-T29-infra](https://github.com/T-ng-D-c-Lieu-Dong/SE2026-T29-infra) | Terraform: VPC, EKS, RDS, ECR, IAM/OIDC, Secrets Manager, Cloudflare/ACM |

```mermaid
flowchart LR
    Dev["Merge vào main"] --> GHA["GitHub Actions<br/>ecr-gitops.yml"]
    GHA -->|"SARIF"| Sec["GitHub Security<br/>(code scanning)"]
    GHA -->|"OIDC, push image<br/>đã quét"| ECR[("Amazon ECR")]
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

Pipeline `ecr-gitops.yml` là pipeline duy nhất cho PR và `main`. **PR chỉ chạy `.pre` và `scan`**
(4 job scan là status check bắt buộc để merge). **Sau khi merge vào `main`** mới chạy đủ mọi stage;
chỉ build service có file thay đổi, merge chỉ đổi docs thì dừng sau `upload`:

| Stage | Job | Chạy trên PR | Chặn pipeline khi |
| --- | --- | --- | --- |
| .pre | `fetch-dockerfile`: service nào đổi, Dockerfile, tag `main-<sha7>` | ✅ | — |
| scan | `gitleaks-scan` (secret) · `semgrep-sast` · `trivy-misconfig` · `trivy-source-sbom` (SBOM CycloneDX + CVE thư viện) | ✅ (required check) | gitleaks thấy secret |
| upload | `upload-scan-source`: SARIF lên tab **Security → Code scanning** | — | — |
| build | `dockerize (backend/frontend)`: build image, giữ làm artifact, chưa push | — | — |
| scan-image | `trivy-image-scan`: CVE trong image | — | CRITICAL có bản vá |
| upload-scan-image | `upload-scan-image`: SARIF lên Code scanning | — | — |
| deploy | `deploy-dev`: push image đã quét lên ECR (OIDC), commit digest vào repo gitops | — | — |

Thời gian: PR khoảng 1 phút; sau merge khoảng 4–5 phút, Argo CD đồng bộ thêm 1–2 phút. Lint và
test không chạy trong pipeline này (xem mục 4.3). Merge cần 1 approve và 4 job scan xanh.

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
