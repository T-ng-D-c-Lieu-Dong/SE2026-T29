# TASK-002 — Xây dựng Booking API

- Trạng thái: **Done**
- Người phụ trách: **Phạm Minh Cương (23001840)**
- Mốc: **M1 — Booking API**
- Phụ thuộc: TASK-001

## Mục tiêu

Xây dựng FastAPI và PostgreSQL cho luồng xem slot, tạo, xem và hủy booking.

## Công việc

- Tạo cấu trúc backend, cấu hình và kết nối PostgreSQL.
- Tạo migration cho bảng `appointments`, constraints và partial unique index.
- Cài đặt health, version, slots và appointments endpoints.
- Tách API, service, repository, model và domain errors theo module view.
- Viết unit tests và integration tests với PostgreSQL thật.

## Tiêu chí hoàn thành

- Các API chính trả đúng status và dữ liệu theo architecture context.
- Hai request đồng thời vào cùng slot cho kết quả một `201`, một `409`.
- Hủy có tính idempotent, giữ lịch sử và cho phép đặt lại slot.
- Các kiểm chứng E01–E05 trong [Evidence](../evidence.md) đạt.

## Kết quả

- Mã nguồn: commit `e0426ba`.
- Migration Alembic chạy thành công trên PostgreSQL 16.
- Ruff lint/format đạt; 21 unit và integration tests pass.
- Chi tiết: [Booking API test result](../evidence/2026-10-07-booking-api.md).

## Bàn giao bổ sung ngày 25/10/2026

- Fault injection có tỷ lệ, thời hạn và mode `error`/`latency`, chạy trước thao tác ghi DB.
- Request log JSON, trace correlation, spans `booking.create`/`booking.cancel` và metric conflict.
- Code bổ sung đã vào `main` qua [PR #14](https://github.com/CuongMotNang/SE2026-T29/pull/14).
- Review kiến trúc và migration hiện tại: [Architecture review](../evidence/2026-10-25-architecture-review.md).
- Tiếp tục phối hợp TASK-006/TASK-007 khi chạy demo; phần triển khai backend của Cương đã bàn giao.

## Bảo trì ngày 25/11/2026 — phản hồi validation

- Khắc phục TC19 của VT-118: tên khách hàng dài 1 MB bị từ chối bằng `422` nhưng không còn
  được lặp lại trong response. Lỗi schema/JSON/query/path chỉ trả `type`, `loc`, `msg`.
- Thêm 10 ca hồi quy không cần DB; TC19 chạy với PostgreSQL thật và xác nhận không tạo row
  hoặc gửi notification cho request lỗi.
- Kiểm chứng cục bộ: **259 passed, 1 xfailed**, Ruff lint/format đạt. Xem
  [evidence](../evidence/2026-11-25-backend-validation.md).
- TASK-002 giữ trạng thái Done; thay đổi bảo trì đi qua PR để nhóm review.

## Bảo trì ngày 03/12/2026 — ngày ngoài phạm vi

- Ngày sát năm 1 hoặc năm 9999 làm phép đổi múi giờ tràn `datetime` và trả `500`. Booking,
  slots và export nay trả `422` trước khi truy vấn hoặc ghi DB.
- Thêm 13 ca hồi quy (7 unit, 6 integration với PostgreSQL thật); cả 13 thất bại trên mã cũ.
- Kiểm chứng cục bộ: **363 passed, 1 xfailed**, Ruff lint/format đạt. Xem
  [evidence](../evidence/2026-12-03-backend-date-range.md).
- Chưa thêm giới hạn số ngày đặt trước; cần nhóm thống nhất trước khi đổi hợp đồng API.

## Bảo trì ngày 03/12/2026 — service có kiểu, lỗi DB, giới hạn ngày

- Service khai báo `AppointmentStore` và bỏ các nhánh dự phòng `TypeError`/`hasattr` từng có thể
  lấy tên khách làm chủ booking; ánh xạ lỗi nghiệp vụ sang HTTP nằm ở một chỗ.
- Mất kết nối PostgreSQL trả `503` thay vì `500`; đặt lịch xa hơn `BOOKING_MAX_DAYS_AHEAD`
  (mặc định 365) nhận `422`.
- Kiểm chứng: unit 292 passed, 1 xfailed; integration 93 passed; dừng DB trên stack Compose thật
  cho `503`. Xem [evidence](../evidence/2026-12-03-backend-service-cleanup.md).

## Bảo trì ngày 10/12/2026 — giới hạn lịch sắp tới mỗi định danh

- Mỗi `X-User-Id` giữ tối đa `BOOKING_MAX_UPCOMING_PER_OWNER` (mặc định 5) lịch sắp tới. Đặt
  thêm, hoặc khôi phục lịch đã xoá mềm khi đã đủ, nhận `409` với `code: booking_limit_reached`;
  lịch đã huỷ, đã xoá mềm hoặc đã tới giờ không tính.
- Service khoá định danh bằng advisory lock của PostgreSQL rồi mới đếm, cùng transaction với lệnh
  ghi, nên request song song không vượt giới hạn.
- Kiểm chứng: unit 299 passed, 1 xfailed; integration 98 passed; bỏ advisory lock thì 10 request
  song song đều đặt được. Xem [evidence](../evidence/2026-12-10-booking-limit.md).
- Mức 5 là đề xuất; cần nhóm thống nhất trước khi merge.
