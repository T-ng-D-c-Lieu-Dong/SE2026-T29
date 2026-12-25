# Architecture Context

*Chốt nền tảng MVP ngày 25/10/2026 (TASK-001); cập nhật toàn diện theo Hệ thống Phòng khám Đa khoa
và AWS EKS GitOps ngày 25/12/2026.*

## 1. Mục đích và Bối cảnh

SE2026-T29 vừa là một **ứng dụng phòng khám đa khoa hoàn chỉnh** vừa là **Production Readiness Lab**
thực hành trọn vẹn vòng đời phần mềm hiện đại: thiết kế kiến trúc, kiểm thử tự động đa tầng, bảo
mật DevSecOps, đóng gói container không đặc quyền, phát hành theo manifest bất biến, quan sát toàn
trình (OpenTelemetry), đo tải và diễn tập khôi phục sự cố (MTTR ≤ 5 phút).

## 2. Người dùng và Nhu cầu

| Nhóm người dùng | Vai trò | Nhu cầu chính | Tương tác |
| --- | --- | --- | --- |
| **Khách vãng lai & Bệnh nhân** | `patient` | Tìm bác sĩ theo triệu chứng/chuyên khoa/giá/BHYT, xem phòng khám live, giữ chỗ 5 phút, đặt lịch cho bản thân & người thân, nhận phiếu QR, tra cứu công khai, theo dõi STT, xem EMR & đơn thuốc, đánh giá bác sĩ | React SPA (Cổng Bệnh nhân `#/*`) gọi `/api/*` |
| **Lễ tân** | `receptionist` | Tiếp đón bệnh nhân trong ngày, check-in cấp STT, đánh dấu vắng, đặt lịch tại quầy (Walk-in) | React SPA (`StaffDayPage`) gọi `/api/staff/*` |
| **Bác sĩ** | `doctor` | Quản lý hàng đợi 10s real-time, gọi bệnh nhân vào khám, ghi EMR & cảnh báo dị ứng, xem lịch sử khám cũ, kê đơn thuốc, đặt tái khám, quản lý ngày nghỉ & thống kê | React SPA (**Doctor Portal** `#/kham-benh*`) gọi `/api/staff/*`, `/api/doctor/*` |
| **Quản trị viên** | `admin` | Theo dõi Dashboard live, quản lý bác sĩ, nhân sự, bệnh nhân, phòng khám, lịch khám, kho thuốc & phát thuốc | React SPA (**Admin Console** `#/tong-quan`..`#/nha-thuoc`) gọi `/api/admin/*` |
| **Developer / Operator / SRE** | Vận hành | Thay đổi code an toàn qua CI/DevSecOps, deploy/rollback theo digest, theo dõi Grafana/Tempo/Loki/Discord Alert | GitHub Actions, Argo CD, `scripts/sre_cli.py`, Grafana |

## 3. Phạm vi Nghiệp vụ & Tiến hoá từ MVP sang Hệ thống Phòng khám

1. **Giai đoạn MVP (TASK-001, `0001..0003`):** 1 tài nguyên dùng chung, slot 30 phút, danh tính
   tạm `X-User-Id` ([ADR-002](adr/002-caller-identity-at-the-edge.md)) — hiện vẫn được giữ tương
   thích ngược trên `/api/appointments` và `/api/slots` để phục vụ smoke test và load test SRE.
2. **Giai đoạn Hệ thống Phòng khám Đầy đủ (`0004..0013`):**
   - Xác thực phiên cookie `HttpOnly` + RBAC 4 vai trò + cách ly dữ liệu y tế ([ADR-003](adr/003-session-auth-rbac-and-emr.md)).
   - Nhiều chuyên khoa, nhiều phòng khám, nhiều bác sĩ với lịch làm việc tuần & thời lượng slot linh
     hoạt (20/30 phút), giá khám minh bạch, BHYT và ngày nghỉ riêng.
   - Quy trình khám khép kín 6 trạng thái (`booked` → `checked_in` → `in_progress` → `completed` |
     `no_show` | `cancelled`), EMR nhẹ + cảnh báo dị ứng/bệnh nền, đơn thuốc + nhà thuốc (nhập/kiểm
     kho, phát thuốc khoá `FOR UPDATE`).
   - Trải nghiệm bệnh nhân hiện đại: trạng thái phòng khám live, sơ đồ giờ khám kiểu rạp phim kèm
     giữ chỗ 5 phút ([ADR-004](adr/004-realtime-slot-hold-and-concurrency.md)), đặt hộ người thân,
     phiếu khám QR SVG offline, xuất `.ics`, tra cứu công khai, danh sách chờ huỷ lịch và đánh giá
     xác thực sau khám.
   - Múi giờ nghiệp vụ thống nhất `Asia/Ho_Chi_Minh` (GMT+7); lưu DB chuẩn UTC (`TIMESTAMPTZ`).
   - Ngoài phạm vi hiện tại: thanh toán trực tuyến qua cổng ngân hàng, gửi SMS/email thật (hiện dùng
     thông báo trong ứng dụng & structured log notifier).

## 4. Ranh giới Hệ thống

```mermaid
flowchart TD
    Users["Khách · Bệnh nhân · Lễ tân · Bác sĩ · Admin"] --> Web["Web Edge: Nginx 1.30 (CSP, Rate Limit) + React SPA"]
    Web -->|"HTTP /api & /health"| API["Booking & Clinic API (FastAPI · 105 endpoints)"]
    API --> DB[("PostgreSQL 16 (18 bảng)")]
    API -->|"OTLP gRPC"| Obs["Observability: OTel Collector · Prometheus · Tempo · Loki · Grafana · Alertmanager"]
    Operator["Developer / Operator / SRE"] --> Delivery["GitHub Actions (CI, DevSecOps, Release) + GHCR/ECR + Argo CD"]
    Delivery -->|"Deploy / Rollback theo Digest"| Web
    Delivery -->|"Deploy / Rollback theo Digest"| API
    Operator --> Obs
    Obs -->|"Webhook"| Discord["Discord Alert Channel"]
```

## 5. Ràng buộc & Lựa chọn Kiến trúc

| Nội dung | Cơ sở | Áp dụng |
| --- | --- | --- |
| Modular Monolith (FastAPI + SQLAlchemy Async) | Quy mô nhóm & ưu tiên tốc độ bàn giao/vận hành | 1 tiến trình API chia lớp rõ (`api` → `services` → `repositories` → `models`), dễ kiểm thử và kiểm soát transaction ACID |
| PostgreSQL 16 làm nguồn chân lý & bộ khoá đồng thời | Tránh thêm Redis/broker trên hạ tầng lab ([ADR-004](adr/004-realtime-slot-hold-and-concurrency.md)) | Partial unique index, advisory locks, `SELECT ... FOR UPDATE` có thứ tự |
| Docker Compose (demo host) & AWS EKS GitOps (`dev`) | [ADR-001](adr/001-use-docker-compose.md) & mở rộng cloud-native | Cùng container images bất biến (Alpine backend, Nginx 1.30 unprivileged uid 101 port 8080) |
| Bảo mật nhiều lớp (Defense-in-Depth) | DevSecOps & bảo vệ dữ liệu y tế | Cookie `HttpOnly`, `CrossSiteWriteGuard`, CSP không `unsafe-inline`, 3 vùng Nginx rate limit, Gitleaks/Semgrep/Trivy |

## 6. Hợp đồng API & Cơ sở Dữ liệu Hiện hành

- **API (105 HTTP endpoints trên 19 routers):** xem bảng đầy đủ tại
  [docs/clinic/api-reference.md](../clinic/api-reference.md).
- **Schema PostgreSQL (18 bảng, revision `20261224_0013`):** xem ERD và chi tiết từng bảng tại
  [docs/clinic/database-schema.md](../clinic/database-schema.md).
- **Đặc tả nghiệp vụ, RBAC & State Machine:** xem tại
  [docs/clinic/system-spec.md](../clinic/system-spec.md).

## 7. Thuộc tính Chất lượng, Tiêu chí Đo & Kết quả Đã Kiểm chứng

| Thuộc tính | Tiêu chí / Mục tiêu | Cách kiểm chứng & Kết quả thực tế |
| --- | --- | --- |
| **Data Correctness & Concurrency** | Chống double-booking, chống trùng STT, chống vượt giới hạn lịch, chống âm tồn kho & deadlock | 216 PostgreSQL integration tests (kể cả async concurrency tests) + Playwright `conflict.spec.ts` → **100% Pass** |
| **Security & Privacy** | Không lộ PII/EMR cho Lễ tân hay tra cứu công khai, chặn IDOR, thu hồi phiên tức thì, 0 vi phạm CSP, 0 secret leak | Integration tests anti-IDOR + Playwright `security-headers.spec.ts` (CSP violations = `[]`) + `rate-limit.spec.ts` + Gitleaks (`0 leaks`) |
| **Reliability (SLO)** | ≥ 99,5% request hợp lệ không trả 5xx trong cửa sổ 30 ngày | Load test E15 đạt **0,00%** lỗi 5xx ([slo-demo.md](../evidence/slo-demo.md)) |
| **Performance** | Tải tham chiếu 10 RPS / 10 phút: p95 ≤ 500 ms | Đạt **p95 = 35,8 ms** (p99 = 48,2 ms) trên máy demo (E15) |
| **Observability & Alertability** | Phát hiện lỗi < 3 phút, tương quan Alert → Trace → Log | MTTD thực tế **78 giây**, Blackbox probe outage **45 giây** (E11, E16) |
| **Recoverability** | Rollback ≤ 5 phút, bảo toàn 100% dữ liệu | MTTR thực tế **39,2 giây**, bảo toàn **100%** booking cũ (E12, E13, E14) |

## 8. Giới hạn Vận hành & Hướng Mở rộng

- Máy demo Docker Compose vẫn là single-VM nên recreate container có gián đoạn ngắn (không phải
  zero-downtime); môi trường AWS EKS giải quyết phần lớn bài toán rolling update nhưng vẫn phụ
  thuộc chính sách expand-contract cho migration DB.
- Thông báo bệnh nhân hiện gửi trong ứng dụng (`notifications`) và log structured; khi lên
  production thực tế có thể tích hợp thêm kênh Email/SMS/Zalo OA qua adapter của `BookingNotifier`.
