# TASK-004 — Container hóa và CI

- Trạng thái: **Done**
- Người phụ trách: **Nguyễn Mai Hoàng Anh**
- Mốc: **M3 — Container + CI**
- Phụ thuộc: TASK-002, TASK-003

## Mục tiêu

Đóng gói ứng dụng và tạo kiểm tra tự động để thay đổi lỗi không đi qua pipeline chuẩn.

## Công việc

- Viết Dockerfile cho frontend và backend.
- Tạo Docker Compose cho môi trường local.
- Tạo GitHub Actions chạy lint, backend tests, frontend tests và build checks.
- Dùng PostgreSQL thật cho integration tests trong CI.
- Ghi lại hướng dẫn chạy local và các biến môi trường cần thiết.

## Tiêu chí hoàn thành

- Stack local khởi động được bằng Docker Compose và vượt qua smoke test.
- CI chạy tự động trên pull request.
- Một test cố ý lỗi làm workflow fail và ngăn pipeline chuẩn tiếp tục.
- Kiểm chứng E07 và E13 trong [Evidence](../evidence.md) đạt.

## Đồng bộ trạng thái ngày 25/10/2026

- Đã có Dockerfiles frontend/backend, Compose local, CI backend/frontend, E2E, build và smoke.
- E07/E13 đã có [bằng chứng GitHub/CI](../evidence/2026-10-21-container-ci.md); frontend có
  [kết quả local](../evidence/frontend/2026-10-25-task-003-local.md).
- Người phụ trách xác nhận CI trên commit tích hợp mới nhất trước khi chốt `Done`.

## Chốt Done ngày 29/11/2026

- Bốn tiêu chí hoàn thành đều đạt; E07 và E13 có bằng chứng
  ([container-ci](../evidence/2026-10-21-container-ci.md)).
- C060/E08: deploy thật `v0.2.1` qua pipeline lên máy demo đã đạt
  ([E08 28/10](../evidence/2026-10-28-e08-demo-deploy.md)); rollback trên demo host đạt E12
  ([04/11](../evidence/2026-11-04-e12-rollback-demo-host.md)), xác nhận lại trong
  [diễn tập chính thức 23/11](../incidents/2026-11-23-official-drill-report.md).
- Siết CI (cache build `type=gha`, Trivy chặn CRITICAL vá được, workflow gom evidence) merge qua
  PR #45.
- Còn lại là thao tác admin bật required reviewer cho GitHub Environment `demo` (ngoài code);
  đường ống deploy/rollback đã chứng minh hoạt động trong diễn tập 23/11.

Bối cảnh tuần 2 trước đó: [bảng đối chiếu tuần 2](../evidence/2026-10-28-week2-reconciliation.md).
