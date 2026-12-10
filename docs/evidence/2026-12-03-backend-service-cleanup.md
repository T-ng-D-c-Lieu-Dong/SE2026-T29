# TASK-002 — Service có kiểu rõ ràng, lỗi DB trả 503, giới hạn ngày đặt trước

- Người phụ trách: **Phạm Minh Cương (23001840)** — backend và kiến trúc.
- Ngày kiểm chứng: **03/12/2026**, môi trường phát triển cục bộ.
- Baseline: `9d37546` (nhánh `fix/task-002-date-range-23001840`, xếp chồng lên PR sửa ngày).
- Nhánh: `refactor/task-002-booking-service-23001840`.

## Thay đổi

| Commit | Nội dung |
| --- | --- |
| refactor(booking) | `BookingService` khai báo `AppointmentStore` (Protocol), bỏ `try/except TypeError`, `hasattr` và `getattr` vốn chỉ để repository giả cũ chạy được. `owner_id`, `caller_id` bắt buộc; delete/restore/cancel dùng chung một kiểm tra quyền sở hữu |
| refactor(api) | Một handler cho mỗi lỗi nghiệp vụ (404/403/409/422/500) thay cho `try/except` lặp ở từng route; status và message không đổi |
| feat(api) | Mất kết nối PostgreSQL trả `503` với message cố định; log chỉ ghi tên lớp lỗi. `IntegrityError` và lỗi DB khác vẫn `500` |
| feat(booking) | `BOOKING_MAX_DAYS_AHEAD` (mặc định 365, từ 1 đến 3650): đặt xa hơn nhận `422`, `/api/slots` không đưa slot ngoài khoảng này |

Thay đổi hành vi cần nhóm biết khi review:

- Trước đây `TypeError` phát sinh bên trong repository làm service gọi lại không kèm `owner_id`, và
  repository lấy tên khách làm chủ booking. Nay lỗi được ném ra; có test hồi quy fail trên mã cũ.
- Row có `owner_access_enabled` chưa xác định (`None`) bị coi là chưa xác minh (fail-closed). Row
  đọc từ DB luôn có giá trị vì cột là `NOT NULL`.
- Restore gặp slot đã có người đặt nay cũng tăng `booking_conflicts_total`, như create.
- DB sập nay trả `503` thay vì `500`. Alert `HighErrorRate` đếm mọi `5xx` nên vẫn bắn như cũ.

## Kiểm chứng trên stack Compose thật

Dựng `deploy/compose.yaml` (image backend `python:3.15-slim`), dừng container `db`, gọi thẳng
backend ở cổng 8000 với header `X-User-Id`:

| Request khi DB dừng | Trước (baseline) | Sau |
| --- | --- | --- |
| `GET /api/appointments` | 500 `Internal Server Error` | 503 `The booking database is temporarily unavailable` |
| `GET /api/slots?date=2026-12-20` | 500 | 503 |
| `POST /api/appointments` | 500 | 503 |
| `GET /health/ready` | 503 | 503 (không đổi) |

Lỗi gốc là `socket.gaierror` (lớp con của `OSError`) vì Docker không còn phân giải được host `db`;
sau sửa, mỗi request ghi một dòng JSON `booking.database_unavailable error=gaierror`.
Khi DB chạy, đặt lịch 400 ngày tới nhận `422` (`starts_at must be at most 365 days ahead`); trên
mã cũ, đặt lịch năm 2999 nhận `201`.

## Kiểm thử

Môi trường: Python 3.12.3, FastAPI 0.165.0, SQLAlchemy 2.1.9, pytest 9.2.0, PostgreSQL 16.

| Kiểm chứng | Kết quả |
| --- | --- |
| Test hồi quy `TypeError` trên service cũ / mới | 1 failed / 1 passed |
| 7 test lỗi DB (6 loại lỗi kết nối và một lần gọi API thật tới cổng đóng) trước khi có handler | 7 failed |
| Unit backend | 292 passed, 1 xfailed |
| Integration backend với PostgreSQL thật | 93 passed |
| Ruff lint / format | Đạt |

## Giới hạn

- Giá trị 365 ngày là đề xuất; nhóm có thể đổi bằng biến môi trường mà không sửa code.
  `deploy/compose*.yaml` chưa truyền biến này nên đang dùng mặc định.
- Thay đổi được AI hỗ trợ phân tích, viết patch và chạy kiểm thử theo yêu cầu của người phụ
  trách; không ghi nhận việc sinh viên hoặc nhóm đã review khi chưa có review trên GitHub.
