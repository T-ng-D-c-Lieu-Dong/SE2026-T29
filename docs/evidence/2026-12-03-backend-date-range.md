# TASK-002 — Ngày ngoài phạm vi trả 422 thay vì 500

- Người phụ trách: **Phạm Minh Cương (23001840)** — backend và kiến trúc.
- Ngày kiểm chứng: **03/12/2026**, môi trường phát triển cục bộ.
- Baseline: `948177883638250f272fdc0142e14871b4595450` (`origin/main` khi clone).
- Nhánh: `fix/task-002-date-range-23001840`.

## Căn cứ chọn việc

Khi rà soát backend, ngày sát giới hạn của `datetime` trong Python (năm 1 và năm 9999) làm phép
đổi giữa `Asia/Ho_Chi_Minh` và UTC ném `OverflowError`. Lỗi không được bắt nên API trả `500`.
Client nào cũng gửi được các request này, và mỗi request được tính vào tỷ lệ 5xx mà alert
`HighErrorRate` theo dõi. Đây là đầu vào sai, không phải sự cố của hệ thống, nên phải trả `422`.

## Thay đổi và hợp đồng HTTP

| Endpoint | Đầu vào gây lỗi | Sau sửa |
| --- | --- | --- |
| `POST /api/appointments` | `starts_at` sát năm 1 hoặc năm 9999 | `422`, `starts_at is outside the supported date range` |
| `GET /api/slots` | `date=0001-01-01`, `date=9999-12-31` | `422`, `date is outside the supported date range` |
| `GET /api/exports/appointments` | `from`/`to` là `0001-01-01` hoặc `9999-12-31` | `422`, `export window is outside the supported date range` |

`OverflowError` được chuyển thành lỗi nghiệp vụ có sẵn (`InvalidSlot`, `InvalidExportRange`), nên
`detail` là chuỗi như các lỗi nghiệp vụ `422` hiện có. Với booking, kiểm tra chạy trước fault
injection và trước khi ghi DB; với slots, trước khi truy vấn DB. Export giữ thứ tự `401 → 403 → 422`
của bảng quyết định VT-119 (quy tắc R3). Ngày hợp lệ không đổi hành vi.

## Probe cùng request trước/sau

Probe bằng `httpx.ASGITransport` (`raise_app_exceptions=False`) với PostgreSQL 16, header
`X-User-Id` và một API key `export_admin`:

| Request | Trước | Sau |
| --- | --- | --- |
| `GET /api/slots?date=0001-01-01` | 500 | 422 |
| `GET /api/slots?date=9999-12-31` | 500 | 422 |
| `GET /api/slots?date=2027-01-04` (đối chứng) | 200, 48 slot | 200, 48 slot |
| `POST /api/appointments`, `starts_at=0001-01-01T00:00:00+07:00` | 500 | 422 |
| `POST /api/appointments`, `starts_at=9999-12-31T23:30:00+00:00` | 500 | 422 |
| `GET /api/exports/appointments?from=0001-01-01&to=0001-01-01` | 500 | 422 |
| `GET /api/exports/appointments?from=9999-12-31&to=9999-12-31` | 500 | 422 |

Ở cả hai lần, bảng `appointments` không có dòng nào sau probe. Access log JSON của lần trước sửa
ghi `"status":500` cho cả sáu request lỗi.

## Kiểm thử và tái lập

Môi trường: Python 3.12.3, FastAPI 0.165.0, Pydantic 2.14.4, SQLAlchemy 2.1.9, pytest 9.2.0,
PostgreSQL 16 (`postgres:16-alpine`), database test `booking_test` trên localhost:55432. Dựng
database, chạy migration và toàn bộ test theo
[kiểm chứng ngày 25/11/2026](2026-11-25-backend-validation.md#kiểm-thử-và-tái-lập). Chỉ chạy
13 ca hồi quy mới:

```bash
TEST_DATABASE_URL=postgresql+asyncpg://booking:booking@127.0.0.1:55432/booking_test \
  .venv/bin/pytest -q \
  -k "outside_datetime_range or R3-first-date or R3-last-date or query2 or query3" \
  backend/tests/unit/test_booking_service.py backend/tests/unit/test_export_policy.py \
  backend/tests/integration/test_appointments_api.py backend/tests/integration/test_export_api.py
```

| Kiểm chứng | Kết quả |
| --- | --- |
| 13 ca hồi quy mới (7 unit, 6 integration) trên `backend/app` của baseline | 13 failed, đều do `OverflowError` |
| 13 ca hồi quy sau sửa | 13 passed |
| Unit backend | 271 passed, 1 xfailed |
| Integration backend với PostgreSQL thật | 92 passed |
| Toàn bộ backend | **363 passed, 1 xfailed** |
| Ruff lint / format | Đạt; 184 file đã đúng format |
| `git diff --check` | Đạt |

Lần chạy backend có một cảnh báo deprecation của Starlette TestClient về httpx, giống baseline.

## Phạm vi bàn giao và việc còn lại

- Chưa có giới hạn số ngày được đặt trước: `starts_at` năm 2999 vẫn nhận `201`. Giới hạn này đổi
  hợp đồng API và ảnh hưởng UI, k6, E2E, nên cần nhóm thống nhất trước khi làm.
- Phần export thuộc VT-119 của Lê Văn Cường; commit `fix(export)` cần Cường review.
- Thay đổi được AI hỗ trợ phân tích, viết patch và chạy kiểm thử theo yêu cầu của người phụ
  trách; không ghi nhận việc sinh viên hoặc nhóm đã review khi chưa có review trên GitHub.
