# TASK-002 — Giới hạn lịch sắp tới mỗi định danh

- Người phụ trách: **Phạm Minh Cương (23001840)** — backend và kiến trúc.
- Ngày kiểm chứng: **10/12/2026**, môi trường phát triển cục bộ.
- Baseline: `2c7fd9e` (nhánh `refactor/task-002-booking-service-23001840`, xếp chồng lên nhánh đó).
- Nhánh: `feat/task-002-booking-limit-23001840`.

## Căn cứ

Trước thay đổi, một `X-User-Id` đặt được mọi slot còn trống: script chỉ cần lặp lại request đặt
lịch. Header do client tự khai ([ADR-002](../architecture/adr/002-caller-identity-at-the-edge.md)),
nên giới hạn theo định danh chỉ chặn được trường hợp giữ nguyên một định danh. Script đổi định danh
liên tục thì do giới hạn theo địa chỉ IP ở Nginx xử lý (`feat/task-003-rate-limit-23001840`).

## Thay đổi

| Commit | Nội dung |
| --- | --- |
| feat(booking) | `BOOKING_MAX_UPCOMING_PER_OWNER` (mặc định 5, từ 1 đến 10000). Lịch sắp tới là lịch `booked`, chưa xoá mềm, bắt đầu sau thời điểm hiện tại. Tạo lịch, hoặc khôi phục một lịch `booked` đã xoá mềm, khi đã đủ thì nhận `409` với `{"detail":"One identity may hold at most 5 upcoming bookings","code":"booking_limit_reached"}`; `409` trùng slot giữ nguyên, không có `code` |
| feat(booking) | Repository gọi `pg_advisory_xact_lock(1001, hashtext(owner_id))` rồi mới đếm, trong cùng transaction với lệnh ghi. Request song song của một định danh phải đếm lần lượt; commit hoặc rollback nhả khoá |
| test(booking) | Integration trên PostgreSQL: vượt giới hạn, slot bị từ chối vẫn trống cho người khác, lịch đã huỷ / xoá mềm / đã qua không tính, khôi phục bị tính, 10 request song song khi còn một chỗ |

Kiểm tra nằm sau validate slot và fault injection, nên request sai không giữ khoá, và độ trễ giả lập
của drill không kéo dài thời gian giữ khoá.

## Kết quả

| Lệnh | Kết quả |
| --- | --- |
| `ruff check backend`, `ruff format --check backend` | Đạt |
| `pytest backend/tests/unit` trên nhánh (OpenTelemetry 1.45 như baseline) | 299 passed, 1 xfailed |
| `pytest backend/tests/integration`, PostgreSQL 16 | 98 passed (5 mới) |
| Bản ghép `main` + nhánh refactor + nhánh này + nhánh rate limit (OpenTelemetry 1.46 như `main`) | unit 300 passed, 1 xfailed; integration 98 passed |

Trên stack Compose dựng từ bản ghép, gọi qua Nginx:

| Phép đo | Kết quả |
| --- | --- |
| Một định danh đặt 7 slot trống liên tiếp | 5 lượt `201`, 2 lượt `409` với `code: booking_limit_reached`; slot bị từ chối vẫn có trong `/api/slots` |
| UI với định danh đã có 5 lịch, đặt lịch thứ 6 | UI báo "Bạn đã có đủ số lịch hẹn sắp tới được phép. Hãy huỷ bớt một lịch rồi đặt lại.", giữ slot đã chọn và tên khách |

## Kiểm tra ngược

| Mã cố ý sai | Kết quả |
| --- | --- |
| Bỏ lệnh `pg_advisory_xact_lock` | `test_concurrent_bookings_cannot_overshoot_the_limit` fail: cả 10 request đều `201`, định danh giữ 12 lịch với giới hạn 3 |

Bản đầu của test này không giữ khoảng giữa bước đếm và bước insert, nên dù bỏ khoá test vẫn đạt:
request đầu xong trước khi các request khác mở xong kết nối tới PostgreSQL. Test hiện chèn 0,2 giây
trước insert để mọi request kịp đếm trước, và chỉ đạt khi có khoá.

## Ảnh hưởng

- Định danh đang giữ hơn 5 lịch sắp tới vẫn còn đủ các lịch đó, chỉ không đặt hoặc khôi phục thêm
  cho tới khi xuống dưới mức.
- Test `test_tc16_sixty_concurrent_bookings_survive_a_failing_channel` nay đặt bằng 60 định danh
  thay vì một. `test_export_during_concurrent_writes_stays_consistent` gửi 8 lượt đặt bằng một định
  danh nên có 3 lượt nhận `409`; test chỉ kiểm tra file export nên vẫn đúng mục đích.
- `scripts/loadtest_vt116.py` đặt một lịch cho mỗi định danh nên không bị ảnh hưởng. Harness nào
  đặt nhiều lịch bằng một định danh thì cần tăng `BOOKING_MAX_UPCOMING_PER_OWNER`.
- E2E dùng một định danh cho mỗi lần chạy (thay đổi nằm ở nhánh rate limit). Nếu nhánh này merge
  trước, identity `e2e-user` cố định sẽ chạm giới hạn sau vài lần chạy E2E trên DB giữ dữ liệu.

## Lệnh tái lập

```bash
# từ thư mục gốc repository, cần một PostgreSQL test (tên DB kết thúc bằng _test)
export TEST_DATABASE_URL=postgresql+asyncpg://booking:booking@localhost:55432/booking_test
pytest backend/tests/unit
pytest backend/tests/integration/test_booking_limit_api.py -v
```
