# Runtime View — Hệ thống khi Chạy

*Cập nhật ngày 25/12/2026: bao gồm luồng đặt lịch giữ chỗ real-time (`slot_holds`), phát thuốc khoá
tồn kho, nền tảng Docker Compose (Nginx 1.30 không đặc quyền cổng 8080) và AWS EKS GitOps.*

## 1. Luồng Đặt lịch Real-time & Xử lý Cạnh tranh

```mermaid
sequenceDiagram
    participant UI as React SPA (Browser)
    participant Web as Nginx 1.30 (:8080)
    participant API as FastAPI (:8000)
    participant DB as PostgreSQL 16
    participant OTel as OTel Collector

    UI->>Web: POST /api/doctors/{id}/slot-holds (holder_token)
    Web->>API: Kiểm tra rate limit (api_writes) & proxy
    API->>DB: pg_advisory_xact_lock(doctor_id) + dọn hold hết hạn
    alt Khung giờ còn trống
        API->>DB: INSERT slot_holds (TTL 5 phút) & Commit
        API-->>UI: 201 SlotHoldRead (đếm ngược 5 phút)
    else Đã có người đặt hoặc giữ chỗ
        API-->>UI: 409 Conflict (SlotAlreadyBooked)
    end

    UI->>Web: POST /api/visits (Cookie booking_session + holder_token)
    Web->>API: CrossSiteWriteGuard + xác thực user_sessions (is_active)
    API->>DB: Lock doctor + patient → kiểm tra giới hạn & trùng giờ → INSERT appointment + DELETE hold
    alt Commit thành công
        DB-->>API: Committed
        API-->>UI: 201 VisitRead (mã lịch 8 ký tự + QR E-Ticket)
    else Trùng slot / vượt giới hạn / quy tắc phòng khám
        DB-->>API: Rollback
        API-->>UI: 409 Conflict (kèm code có cấu trúc nếu là quy tắc nghiệp vụ)
    end
    API-)OTel: Batch export Trace + Metrics + JSON Log (non-blocking)
```

- **Luồng nền Auto `no_show`:** Trong FastAPI `lifespan`, một `asyncio.Task` chạy định kỳ mỗi
  `BOOKING_AUTO_NOSHOW_INTERVAL_SECONDS` (mặc định 600s, tự tắt trong test), dùng
  `pg_try_advisory_xact_lock` để chuyển lịch `booked` quá `ends_at + 30 phút` sang `no_show`.
- **Luồng phát thuốc nguyên tử:** `POST /api/admin/prescriptions/{id}/dispense` khoá bản ghi đơn
  thuốc (`FOR UPDATE`), sắp xếp `medicine_id` tăng dần rồi `SELECT ... FOR UPDATE` trên bảng
  `medicines`, trừ tồn kho và ghi sổ cái `stock_movements` trong 1 transaction duy nhất.

## 2. Dịch vụ và Mạng Runtime

| Thành phần | Image / Môi trường | Cổng & Mạng | Vai trò runtime |
| --- | --- | --- | --- |
| **Web / Reverse Proxy** | `nginx:1.30-alpine` (`USER 101`, non-root) | Nội bộ `:8080` (host mapping `8080` hoặc `8081`) | Serve static SPA, gắn 4 Security Headers, 3 vùng Rate Limit (`api_requests`, `api_writes`, `auth_attempts`), JSON access log, dynamic DNS resolver `127.0.0.11`, proxy `/api/` & `/health/` |
| **Booking API** | Python 3.15 Alpine multi-stage (không `curl`/`pip`) | Nội bộ `:8000` | Phục vụ 105 HTTP endpoints, chạy background auto `no_show`, export OTLP tới Collector |
| **Migration Job** | Cùng image `backend` (`alembic upgrade head`) | Chạy trước `backend` | Đảm bảo DB luôn ở revision `20261224_0013` trước khi API nhận traffic |
| **PostgreSQL** | `postgres:16-alpine` + named volume riêng | Nội bộ `:5432` | Lưu 18 bảng dữ liệu bền vững qua container recreate và rollback |
| **Observability Stack** | `otelcol-contrib`, `prometheus`, `tempo`, `loki`, `blackbox-exporter`, `grafana`, `alertmanager` | Mạng quản trị / `127.0.0.1` | Thu thập OTLP, đánh giá alert rules, tương quan Traces ↔ Logs ↔ Metrics, gửi Discord Webhook |

### Hai Đích Triển khai Song song

1. **Máy Demo Single-VM (`deploy/compose.production.yaml` + `deploy/compose.observability.yaml`):**
   - Deploy/rollback qua GitHub Actions (`deploy.yml`, `rollback.yml`) trên self-hosted runner
     `demo`, dùng manifest bất biến theo image digest, khóa chống chạy đồng thời
     (`deploy_lock.py`) và state dir `/opt/booking/state`.
2. **AWS EKS Dev (`ap-southeast-2`, GitOps):**
   - Pipeline `ecr-gitops.yml` chạy sau khi CI trên `main` xanh: quét bảo mật (Gitleaks, Semgrep,
     Trivy misconfig/SBOM) → build image → quét CVE image (Trivy) → push lên Amazon ECR qua OIDC →
     commit digest vào `SE2026-T29-gitops` → Argo CD đồng bộ migration Job và Deployments lên EKS
     (External Secrets đồng bộ từ AWS Secrets Manager).

## 3. Pipeline Observability

```mermaid
flowchart TD
    API["FastAPI: OTel SDK (Traces · Metrics · Logs)"] -->|"OTLP gRPC"| Collector["OTel Collector"]
    Nginx["Nginx JSON Access Log"] --> Loki
    Collector -->|"Prometheus exporter"| Prom["Prometheus"]
    Collector -->|"OTLP traces"| Tempo["Tempo"]
    Collector -->|"OTLP logs"| Loki["Loki"]
    Blackbox["Blackbox Exporter"] -->|"Probe /health/ready qua Nginx"| Web["Nginx :8080"]
    Prom -->|"Scrape"| Blackbox
    Prom --> Grafana["Grafana Dashboards"]
    Tempo --> Grafana
    Loki --> Grafana
    Prom -->|"Alert Rules"| AM["Alertmanager"] --> Discord["Discord Webhook"]
```

- **Structured Logs:** JSON trên stdout chứa `method`, route template, `status`, `duration_ms`,
  `release`, `commit_sha`, `trace_id`, `span_id`; tuyệt đối không ghi body, mật khẩu hay dữ liệu
  bệnh nhân (PII/EMR).
- **Metrics:** request count, 5xx count, duration histogram theo route template (cardinality thấp),
  counter `booking_conflicts_total` tách riêng `409` khỏi sự cố `5xx`.
- **Traces:** FastAPI + SQLAlchemy instrumentation + span nghiệp vụ (`booking.create`,
  `booking.update`, `booking.cancel`, `booking.check_in`, `booking.complete`, ...).
- **Resilience:** Batch queue và timeout hữu hạn (`BOOKING_TELEMETRY_*`) đảm bảo Collector lỗi
  không làm chậm hay gián đoạn đặt lịch.

## 4. Pipeline CI/CD, DevSecOps & Phát hành

1. **Pull Request (`ci.yml` + `ecr-gitops.yml`):**
   - `lint-and-format`: Ruff lint/format + ShellCheck.
   - `backend-tests`: 367 unit tests + `alembic upgrade head` + 216 PostgreSQL integration tests.
   - `frontend-checks`: ESLint, Prettier, 127 Vitest tests, `tsc --noEmit` + Vite build, 33 loadtest
     unit tests.
   - `e2e`: dựng stack Compose thật + tạo admin E2E + chạy 18 kịch bản Playwright (`chromium` +
     `rate-limit`).
   - `compose-smoke`: smoke test nghiệp vụ + xác minh bảo toàn dữ liệu sau recreate container (E13).
   - `observability-config`: xác thực `promtool`, `amtool`, `otelcol`, `blackbox`, `tempo`, `loki`.
   - `docker-build-check` & `ecr-gitops`: Gitleaks (chặn), Semgrep SAST, Trivy misconfig/SBOM, build
     image và Trivy image scan (chặn CRITICAL có bản vá).
2. **Release & Deploy Compose (`release.yml` → `deploy.yml` → `rollback.yml`):**
   - Push tag build & đẩy cả image `backend` và `frontend` lên GHCR, sinh Release Manifest ghi đủ 2
     digest và Alembic revision.
   - `scripts/deploy.py` khoá deploy, chạy migration, cập nhật container theo digest, chờ readiness
     và chạy `scripts/smoke_test.py`. Nếu lỗi sẽ tự khôi phục bản trước.

## 5. Fault Injection, Incident Drill & Rollback

- Fault injection (`BOOKING_FAULT_MODE=error|latency`, bắt buộc có `BOOKING_FAULT_UNTIL`) chỉ tác
  động trước khi ghi DB để mô phỏng release lỗi mà không làm hỏng dữ liệu.
- Quy trình diễn tập đã nghiệm thu (23/11/2026): tiêm lỗi 20% HTTP 500 dưới tải 10 RPS → phát hiện
  sau **78s** → điều tra Alert → Tempo Trace → Loki Log → rollback bằng manifest bất biến hoàn tất
  sau **39,2s** (≤ 300s) → đối soát `booking_integrity.py` xác nhận bảo toàn **100%** booking cũ.
- Khi rollback, tuyệt đối không dùng `docker compose down -v`; mọi migration trong cửa sổ rollback
  tuân thủ nguyên tắc expand → switch → contract ([migration-policy.md](../releases/migration-policy.md)).
