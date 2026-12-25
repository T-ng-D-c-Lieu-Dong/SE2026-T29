# Architecture

Thư mục này mô tả kiến trúc của **SE2026-T29 — Hệ thống Đặt lịch & Quản lý Phòng khám Đa khoa
(Production Readiness Lab)**, ban đầu được Phạm Minh Cương (23001840) chốt nền tảng trong TASK-001
ngày 25/10/2026 và đã được cập nhật đồng bộ tới phiên bản Phòng khám đầy đủ ngày **25/12/2026**
(105 endpoints, 18 bảng PostgreSQL, 13 migrations `0001..0013`, 4 vai trò RBAC, Nginx 1.30 không
đặc quyền và AWS EKS GitOps).

## Tài liệu Kiến trúc

1. [Architecture context](architecture-context.md) — bối cảnh, 4 vai trò người dùng, phạm vi nghiệp vụ phòng khám, ranh giới hệ thống và thuộc tính chất lượng.
2. [Module view](module-view.md) — cấu trúc mã nguồn modular monolith (19 routers, 13 services, 18 models, React SPA đa vai trò) và hướng phụ thuộc.
3. [Runtime view](runtime-view.md) — luồng xử lý cạnh tranh & giữ chỗ real-time, container runtime (Docker Compose + AWS EKS), pipeline OpenTelemetry, CI/DevSecOps và rollback.
4. [SLO và Error Budget](slo-and-error-budget.md) — định nghĩa SLI/SLO, burn rate và mục tiêu khôi phục.
5. [Kết quả review kiến trúc và migration](../evidence/2026-10-25-architecture-review.md) — mốc đối chiếu nền tảng TASK-001.

## Architecture Decision Records (ADR)

| ADR | Trạng thái | Tóm tắt quyết định |
| --- | --- | --- |
| [ADR-001](adr/001-use-docker-compose.md) | **Accepted** | Dùng Docker Compose trên Linux VM cho máy demo production lab |
| [ADR-002](adr/002-caller-identity-at-the-edge.md) | **Superseded** *(cho UI phòng khám bởi ADR-003; giữ tương thích cho `/api/appointments`)* | Định danh `X-User-Id` tạm thời ở trình duyệt trong giai đoạn MVP chưa có tài khoản |
| [ADR-003](adr/003-session-auth-rbac-and-emr.md) | **Accepted** | Xác thực cookie phiên `HttpOnly`, phân quyền RBAC 4 vai trò, chống CSRF/IDOR và cách ly dữ liệu lâm sàng (EMR) |
| [ADR-004](adr/004-realtime-slot-hold-and-concurrency.md) | **Accepted** | Giữ chỗ 5 phút (`slot_holds`) và kiểm soát đồng thời hoàn toàn bằng PostgreSQL advisory locks, `FOR UPDATE` có thứ tự và partial unique index |

## Tài liệu Đặc tả Chi tiết Liên quan

- [Đặc tả Hệ thống Phòng khám](../clinic/system-spec.md)
- [Thiết kế Cơ sở Dữ liệu & ERD 18 bảng](../clinic/database-schema.md)
- [Danh mục 105 HTTP API Endpoints](../clinic/api-reference.md)

## Quy tắc Cập nhật

- Cập nhật tài liệu kiến trúc cùng pull request khi code hoặc cấu hình làm thay đổi thiết kế.
- Tạo ADR mới cho quyết định quan trọng; **không xóa ADR cũ** khi quyết định bị thay thế.
- Dùng trạng thái `Proposed`, `Accepted`, `Deprecated` hoặc `Superseded` cho ADR.
- Liên kết thay đổi với [task](../tasks/README.md) và cập nhật [Evidence](../evidence.md) khi đã có kết quả kiểm chứng.
