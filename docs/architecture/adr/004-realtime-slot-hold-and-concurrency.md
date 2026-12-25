# ADR-004 — Giữ chỗ Thời gian thực (`slot_holds`) & Kiểm soát Đồng thời bằng PostgreSQL Locks

- Ngày: 25/12/2026
- Trạng thái: **Accepted** — triển khai qua migration `20261218_0011` và `20261224_0012`.
- Phạm vi: kiểm soát tranh chấp (concurrency) khi đặt lịch, giữ chỗ tạm 5 phút, cấp số thứ tự
  (STT), phát thuốc trừ tồn kho và tự động đánh dấu `no_show`.

## Context

Trong phòng khám thật và dưới tải song song, hệ thống gặp 5 bài toán tranh chấp đồng thời điển
hình:

1. **Tranh chấp khung giờ (Double-Booking):** hai bệnh nhân mở cùng ngày và bấm đặt cùng 1 khung giờ
   (hoặc đặt online trùng với lễ tân tạo lịch walk-in).
2. **Trải nghiệm chọn giờ như đặt vé xem phim:** bệnh nhân cần thấy ngay khung giờ nào đang trống,
   đã đặt, hay đang có người khác thao tác giữ chỗ để không điền xong form mới bị báo lỗi.
3. **Cấp số thứ tự (STT) song song:** nhiều nhân viên check-in cùng lúc cho bệnh nhân của cùng 1
   bác sĩ trong ngày.
4. **Trừ tồn kho thuốc khi phát đơn (Inventory Race & Deadlock):** hai đơn thuốc độc lập kê chung
   1 loại thuốc còn ít tồn kho được bấm phát cùng lúc có thể gây âm kho hoặc deadlock nếu khoá bảng
   `medicines` theo thứ tự khác nhau.
5. **Job tự động `no_show` trên nhiều replica/worker:** tránh hai tiến trình cùng quét và cập nhật
   chồng chéo các lịch quá hạn.

## Decision

Tập trung toàn bộ cơ chế khóa đồng thời vào **PostgreSQL 16** (không thêm Redis hay message broker
để giữ đơn giản hạ tầng single-VM & EKS):

1. **Giữ chỗ tạm 5 phút (`slot_holds`):**
   - Bấm chọn slot trên `SlotMap` gọi `POST /api/doctors/{id}/slot-holds` kèm `holder_token` theo
     phiên trình duyệt; khoá `pg_advisory_xact_lock(doctor_id)`, dọn các bản ghi hết hạn
     (`expires_at <= now`) và tạo giữ chỗ TTL 5 phút.
   - Khi xác nhận đặt lịch (`POST /api/visits`), backend xác minh `holder_token`, khóa bác sĩ + bệnh
     nhân, chèn `Appointment` (được bảo vệ bổ sung bởi partial unique index
     `uq_appointments_active_starts_at`) và xoá hold trong cùng 1 transaction.
2. **Cấp STT tuần tự theo bác sĩ/ngày:**
   - Check-in lấy `pg_advisory_xact_lock(doctor_id, queue_date_int)`, tính `MAX(queue_number) + 1`,
     và được ràng buộc cứng bởi `UniqueConstraint(doctor_id, queue_date, queue_number)`.
3. **Phát thuốc chống âm kho & chống deadlock:**
   - Khóa đơn thuốc `SELECT ... FROM prescriptions WHERE id = :id FOR UPDATE` → kiểm tra
     `status == "pending"` (idempotency trả `409`).
   - Gom tổng số lượng theo `medicine_id`, **sắp xếp danh sách `medicine_id` tăng dần**, rồi chạy
     `SELECT ... FROM medicines WHERE id IN (:ids) ORDER BY id FOR UPDATE`.
   - Xác minh toàn bộ thuốc đang `is_active` và đủ `stock` trước khi trừ kho và ghi sổ
     `stock_movements` trong cùng 1 transaction.
4. **Auto `no_show` an toàn đa worker:**
   - Dùng `pg_try_advisory_xact_lock` với khóa cố định; chỉ 1 worker thực thi tại một chu kỳ, không
     chặn worker khác.

## Alternatives

| Phương án | Lợi ích | Nhược điểm / Lý do không chọn |
| --- | --- | --- |
| Redis distributed lock (Redlock) + TTL key | Tốc độ in-memory cao | Thêm một stateful service cần vận hành/backup/HA; vẫn phải đồng bộ trạng thái với PostgreSQL (nguy cơ split-brain giữa Redis TTL và DB commit) |
| Optimistic locking (version column + retry) | Không giữ row lock lâu | Tỷ lệ retry cao dưới xung đột; vẫn khó bảo đảm cấp STT tuần tự sạch không lỗ hổng |
| **PostgreSQL Advisory Locks + `FOR UPDATE` có thứ tự + Partial Unique Index (Đã chọn)** | Tính nguyên tử ACID tuyệt đối cùng dữ liệu chính, không thêm thành phần hạ tầng, tự giải phóng khóa khi commit/rollback | Thời gian giữ lock phải ngắn (tất cả thao tác chỉ là vài câu SQL nội bộ, không gọi I/O ngoài trong transaction) |

## Consequences

- **Tích cực:** Zero double-booking, zero trùng STT, zero âm tồn kho và không deadlock ngay cả khi
  chạy `asyncio.gather` song song. Hỗ trợ chạy nhiều replica FastAPI trên AWS EKS mà không cần
  Redis.
- **Đánh đổi:** Mọi thao tác giữ lock tuyệt đối không được thực hiện network call bên trong
  transaction DB; giữ chỗ `slot_holds` dọn lười (lazy purge) trên mỗi thao tác đọc/ghi liên quan.

## Validation

- `backend/tests/integration/test_p0_clinic_ops.py`: test đồng thời 2 coroutine check-in cùng bác
  sĩ/ngày; test đồng thời 2 đơn thuốc tranh cùng tồn kho 10 viên (mỗi đơn kê 6 viên → đúng 1 đơn
  thành công còn 4 viên, 1 đơn nhận `409 stock_short`); test phát đúp đơn trả `409`; test
  `mark_overdue_appointments_no_show`.
- `backend/tests/integration/test_live_and_ops_api.py` & `frontend/e2e/conflict.spec.ts`: xác nhận
  giữ chỗ 5 phút chặn người thứ 2 ngay lập tức bằng `409` và giải phóng đúng khi đặt hoặc huỷ.

## Khi xem lại quyết định

Xem lại nếu hệ thống đạt lưu lượng cực lớn (hàng nghìn lượt giữ chỗ/giây) khiến ghi bảng
`slot_holds` tạo áp lực WAL đáng kể trên PostgreSQL — khi đó có thể chuyển riêng lớp giữ chỗ tạm
sang Redis trong khi vẫn giữ PostgreSQL làm nguồn chân lý cuối cho `appointments` và tồn kho.
