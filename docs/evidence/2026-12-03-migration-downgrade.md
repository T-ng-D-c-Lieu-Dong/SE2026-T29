# TASK-001 — Downgrade migration 0002 không làm hỏng lịch đã xóa mềm

- Người phụ trách: **Phạm Minh Cương (23001840)** — backend và kiến trúc, review migration.
- Ngày kiểm chứng: **03/12/2026**, môi trường phát triển cục bộ.
- Baseline: `948177883638250f272fdc0142e14871b4595450` (`origin/main` khi clone).
- Nhánh: `fix/task-001-migration-downgrade-23001840`.

## Căn cứ chọn việc

Theo [migration policy](../releases/migration-policy.md), rollback production chỉ đổi image và giữ
schema, không chạy `alembic downgrade`. Downgrade vẫn được dùng khi phát triển hoặc khôi phục thủ
công. Trước bản sửa này, `downgrade()` của `20261109_0002` sai trong hai trường hợp:

1. Lịch đã xóa mềm có slot được đặt lại: tạo lại unique index `status = 'booked'` gặp
   `UniqueViolationError`, cả lần downgrade bị hủy.
2. Lịch đã xóa mềm còn lại: downgrade chạy xong nhưng xóa cột `is_deleted`, nên lịch đó thành lịch
   đang hoạt động (`booked`) và chiếm slot.

Integration test dựng schema bằng `Base.metadata.create_all`; CI chỉ chạy `alembic upgrade head`
trên database rỗng. Vì vậy chưa có test nào chạy downgrade hoặc so model với file migration.

## Thay đổi

- `downgrade()` của `20261109_0002` chuyển lịch `booked` đã xóa mềm sang `cancelled`, với
  `cancelled_at = COALESCE(deleted_at, now())`, trước khi tạo lại index. Đây là trạng thái của
  revision `0001` giữ lại row nhưng giải phóng slot. `upgrade()` không đổi.
- `backend/tests/integration/test_migrations.py` tạo database tạm `<tên>_migrations_test` trên cùng
  server với `TEST_DATABASE_URL`, chạy Alembic bằng tiến trình riêng như CI, rồi xóa database:
  - không dữ liệu: `upgrade head` → `alembic check` → `downgrade base` → `upgrade head`;
  - hai trường hợp dữ liệu ở trên: downgrade về `20261007_0001`, rồi upgrade lại.
- Test nằm trong `backend/tests/integration`, nên job `backend-tests` của CI tự chạy, không cần sửa
  workflow.

## Kết quả

| Trường hợp | Trước sửa | Sau sửa |
| --- | --- | --- |
| Slot đã xóa mềm rồi được đặt lại, downgrade về `0001` | `UniqueViolationError`, downgrade thất bại | Thành công: lịch đã xóa thành `cancelled`, lịch mới vẫn `booked`; upgrade lại giữ nguyên |
| Lịch đã xóa mềm, downgrade về `0001` | Trở lại `('booked', None)` | `('cancelled', deleted_at)`; lịch đã hủy rồi xóa giữ `cancelled_at` cũ |
| Không dữ liệu: upgrade, check, downgrade base, upgrade | Đạt | Đạt |

Môi trường: Python 3.12.3, SQLAlchemy 2.1.9, Alembic 1.20.1, pytest 9.2.0.

| Lần chạy | Kết quả |
| --- | --- |
| 3 test migration trên migration cũ | 2 failed, 1 passed |
| 3 test migration sau sửa | 3 passed, khoảng 6 giây |
| Theo thứ tự CI trên PostgreSQL 16: `alembic upgrade head`, unit, integration | 264 passed, 1 xfailed; 89 passed |
| Integration trên PostgreSQL 18.7, bản trong `compose.test.yaml` | 89 passed |
| Ruff lint / format | Đạt; 185 file đã đúng format |

Sau lần chạy trên PostgreSQL 16 không còn database `*_migrations_test` trên server. Dựng database
test theo [kiểm chứng ngày 25/11/2026](2026-11-25-backend-validation.md#kiểm-thử-và-tái-lập), rồi chạy:

```bash
TEST_DATABASE_URL=postgresql+asyncpg://booking:booking@127.0.0.1:55432/booking_test \
  .venv/bin/pytest -q backend/tests/integration/test_migrations.py
```

## Giới hạn và việc còn lại

- Downgrade vẫn làm mất trạng thái xóa mềm và quyền sở hữu. Khi upgrade lại, `0002`/`0003` cách ly
  các row cũ (`legacy_…`, `owner_access_enabled = false`). Chỉ downgrade khi phát triển hoặc khôi
  phục thủ công có bản sao lưu.
- Chưa kiểm chứng (E14): rollback ứng dụng từ release có `0002` về release trước nó, ví dụ `v0.2.1`
  (`8e9af63`), chạy code không biết `is_deleted`. Theo code tại `8e9af63`, danh sách lịch và slot
  trống của bản đó không lọc lịch đã xóa mềm. Cần chạy thử bằng hai image thật như mục 4 của
  migration policy.
- Thay đổi được AI hỗ trợ phân tích, viết patch và chạy kiểm thử theo yêu cầu của người phụ
  trách; không ghi nhận việc sinh viên hoặc nhóm đã review khi chưa có review trên GitHub.
