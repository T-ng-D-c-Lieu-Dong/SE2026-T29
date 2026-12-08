## Task

<!-- ID task, ví dụ TASK-002. Nhánh: feat/task-00x-<mô-tả>, fix/..., docs/... -->

## Thay đổi

-

## Kiểm chứng

<!-- Lệnh đã chạy và kết quả (lint, unit, integration, E2E, smoke). Ghi rõ phần chưa kiểm chứng. -->

## Migration

Bỏ qua mục này nếu PR không thêm hoặc sửa file trong `backend/alembic/versions/`.
Theo [migration policy](../docs/releases/migration-policy.md):

- [ ] Cột mới `nullable=True` hoặc có `server_default`; không xóa, đổi tên hay thu hẹp kiểu cột trong release này
- [ ] Index hoặc constraint mới không chặn INSERT hợp lệ của release trước
- [ ] `downgrade()` chạy được trên dữ liệu thật và không làm lịch đã xóa hoặc đã hủy hoạt động trở lại
- [ ] `backend/tests/integration/test_migrations.py` pass (upgrade, `alembic check`, downgrade, upgrade lại)
- [ ] Có kế hoạch kiểm chứng E14: image release trước chạy tạo/xem/hủy trên schema mới

## Trước khi merge

- [ ] CI xanh và có ít nhất một người review; không tự merge PR của mình
- [ ] Không có secret trong diff; biến môi trường mới có trong `.env.example`
- [ ] Trạng thái trong `docs/tasks/` và evidence liên quan đã cập nhật nếu PR đổi trạng thái task
