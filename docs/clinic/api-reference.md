# Danh mục API — Booking & Clinic API (105 Endpoints)

Tài liệu liệt kê toàn bộ **105 HTTP endpoints** được công bố bởi FastAPI (`backend/app/main.py`,
xem OpenAPI tương tác tại `/docs`).

- **Xác thực chuẩn phòng khám:** Cookie `HttpOnly` `booking_session` (đồng bộ qua `POST /api/auth/login` hoặc `/api/auth/register`). Mọi thao tác ghi được bảo vệ bởi `CrossSiteWriteGuard`.
- **Múi giờ:** Query `date` theo định dạng `YYYY-MM-DD` (múi giờ `Asia/Ho_Chi_Minh`); timestamp ISO 8601 có offset, backend chuẩn hóa UTC.

---

## 1. Hệ thống & Kiểm tra Sức khoẻ (3 endpoints)

| Method | Endpoint | Quyền | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/health/live` | Công khai | Liveness probe (không chạm DB) |
| `GET` | `/health/ready` | Công khai | Readiness probe (kiểm tra kết nối PostgreSQL & schema với timeout) |
| `GET` | `/api/version` | Công khai | Trả về `release`, `commit_sha`, `environment`, `fault_active` |

---

## 2. Xác thực & Hồ sơ Tài khoản (6 endpoints)

| Method | Endpoint | Quyền | Mã trả về | Mô tả |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Công khai | `201`, `409`, `422` | Đăng ký tài khoản `patient` + tạo hồ sơ `Patient`, cấp cookie phiên |
| `POST` | `/api/auth/login` | Công khai | `200`, `401`, `422` | Đăng nhập mọi vai trò (`patient`, `receptionist`, `doctor`, `admin`) |
| `POST` | `/api/auth/logout` | Đã đăng nhập | `204` | Xoá phiên hiện tại và xoá cookie |
| `GET` | `/api/auth/me` | Mọi tài khoản | `200`, `401` | Lấy thông tin tài khoản, hồ sơ bệnh nhân hoặc thông tin bác sĩ |
| `PATCH` | `/api/auth/me` | Mọi tài khoản | `200`, `422` | Cập nhật hồ sơ (đồng bộ tên bác sĩ/nhân sự, SĐT/giới tính/ngày sinh bệnh nhân) |
| `POST` | `/api/auth/change-password` | Mọi tài khoản | `204`, `401`, `422` | Verify mật khẩu cũ, đổi mật khẩu và thu hồi toàn bộ phiên cũ trên thiết bị khác |

---

## 3. Khám phá Công khai, Trạng thái Live & Giữ chỗ Real-time (14 endpoints)

| Method | Endpoint | Quyền | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/api/specialties` | Công khai | Danh sách chuyên khoa đang hoạt động |
| `GET` | `/api/doctors` | Công khai | Danh sách bác sĩ (lọc `specialty_id`, từ khoá `q`) |
| `GET` | `/api/doctors/directory` | Công khai | Danh bạ bác sĩ nâng cao (lọc chuyên khoa, triệu chứng/từ khoá, BHYT, giá tối đa, sắp xếp `recommended\|rating\|fee_asc\|fee_desc\|experience`, kèm điểm sao & slot trống gần nhất) |
| `GET` | `/api/doctors/{doctor_id}` | Công khai | Thông tin cơ bản của một bác sĩ |
| `GET` | `/api/doctors/{doctor_id}/detail` | Công khai | Hồ sơ chi tiết bác sĩ: chuyên môn, giá khám, ngôn ngữ, BHYT, lịch làm việc tuần, tổng hợp điểm sao & đánh giá gần đây |
| `GET` | `/api/doctors/{doctor_id}/reviews` | Công khai | Danh sách đánh giá xác thực có phân trang (tên bệnh nhân được che bớt) |
| `GET` | `/api/doctors/{doctor_id}/slots` | Công khai | Danh sách khung giờ trống của bác sĩ trong một ngày (`?date=YYYY-MM-DD`) |
| `GET` | `/api/doctors/{doctor_id}/available-days` | Công khai | Đếm số slot trống theo từng ngày trong khoảng `?from=&to=` |
| `GET` | `/api/doctors/{doctor_id}/slot-map` | Công khai | Sơ đồ toàn bộ khung giờ trong ngày kiểu rạp phim (`available`, `booked`, `held`, `off`, `past`) |
| `POST` | `/api/doctors/{doctor_id}/slot-holds` | Công khai / Đã đăng nhập | Giữ chỗ tạm 5 phút theo `holder_token` (trả `409` nếu đã có người đặt/giữ) |
| `DELETE` | `/api/slot-holds/{hold_id}` | Chủ `holder_token` / User | Giải phóng giữ chỗ tạm |
| `GET` | `/api/clinic/live-status` | Công khai | Bảng trạng thái phòng khám theo thời gian thực (bác sĩ đang khám STT nào, số người chờ, thời gian chờ ước tính, slot còn hôm nay) |
| `POST` | `/api/public/visits/lookup` | Công khai | Tra cứu phiếu khám không cần đăng nhập bằng `booking_code` + `phone` (chỉ trả thông tin phiếu check-in, không lộ dữ liệu y tế) |
| `GET` | `/api/slots` | Công khai | Endpoint slot nền tảng (tương thích ngược với load test & smoke test) |

---

## 4. Bệnh nhân: Lượt khám, Hồ sơ Người thân, Danh sách chờ, Đánh giá & Thông báo (18 endpoints)

| Method | Endpoint | Quyền | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/api/visits` | `patient` | Danh sách lịch khám của tôi (lọc `status`, `upcoming`, từ khoá `q`, phân trang `limit`/`offset`, kèm STT & tiến độ hàng đợi live) |
| `POST` | `/api/visits` | `patient` | Đặt lịch khám (hỗ trợ `holder_token` và đặt hộ qua `patient_id` người thân) |
| `GET` | `/api/visits/{visit_id}` | `patient` (chủ lịch) | Xem chi tiết một lịch khám |
| `PATCH` | `/api/visits/{visit_id}` | `patient` (chủ lịch) | Cập nhật lý do khám và/hoặc đổi lịch (`starts_at`) trong thời hạn cho phép |
| `DELETE` | `/api/visits/{visit_id}` | `patient` (chủ lịch) | Huỷ lịch khám (tự kích hoạt thông báo cho bệnh nhân trong `slot_waitlists`) |
| `GET` | `/api/visits/{visit_id}/medical-record` | `patient` (chủ lịch) | Xem kết quả khám EMR (chỉ đọc, khi lượt khám đã `completed`) |
| `GET` | `/api/visits/{visit_id}/prescription` | `patient` (chủ lịch) | Xem đơn thuốc và trạng thái phát thuốc của lượt khám |
| `POST` | `/api/visits/{visit_id}/review` | `patient` (chủ lịch) | Gửi đánh giá xác thực (1–5 sao, tags, nhận xét) cho lượt khám đã `completed` |
| `GET` | `/api/family-members` | `patient` | Danh sách hồ sơ người thân thuộc tài khoản |
| `POST` | `/api/family-members` | `patient` | Tạo hồ sơ người thân mới (tối đa theo giới hạn hợp lệ) |
| `PATCH` | `/api/family-members/{member_id}` | `patient` (chủ sở hữu) | Cập nhật hồ sơ người thân |
| `DELETE` | `/api/family-members/{member_id}` | `patient` (chủ sở hữu) | Xoá hồ sơ người thân (hoặc gỡ liên kết nếu đã có lịch sử khám) |
| `GET` | `/api/waitlist` | `patient` | Xem các đăng ký danh sách chờ huỷ lịch đang hoạt động |
| `POST` | `/api/waitlist` | `patient` | Đăng ký chờ lịch trống theo bác sĩ, ngày và buổi (`any`/`morning`/`afternoon`) |
| `DELETE` | `/api/waitlist/{waitlist_id}` | `patient` (chủ sở hữu) | Huỷ đăng ký danh sách chờ |
| `GET` | `/api/notifications` | Mọi tài khoản | Lấy danh sách thông báo trong ứng dụng & số chưa đọc |
| `PATCH` | `/api/notifications/{notification_id}/read` | Chủ thông báo | Đánh dấu 1 thông báo đã đọc |
| `POST` | `/api/notifications/read-all` | Mọi tài khoản | Đánh dấu toàn bộ thông báo đã đọc |

---

## 5. Tiếp đón Nhân viên, Hàng đợi, EMR & Đơn thuốc (15 endpoints)

| Method | Endpoint | Quyền | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/api/staff/appointments` | `receptionist`, `doctor`, `admin` | Danh sách lịch khám theo ngày (tự lọc dữ liệu lâm sàng theo vai trò) |
| `GET` | `/api/staff/appointments/days` | `receptionist`, `doctor`, `admin` | Các ngày sắp tới có lịch khám & số lượng |
| `GET` | `/api/staff/appointments/{appointment_id}` | `receptionist`, `doctor`, `admin` | Chi tiết một ca khám theo phân quyền vai trò |
| `POST` | `/api/staff/appointments/walk-in` | `receptionist`, `admin` | Đặt lịch tại quầy (chọn `patient_id` có sẵn hoặc tạo `new_patient` không cần `user_id`, hỗ trợ `auto_check_in=true`) |
| `GET` | `/api/staff/patients/search` | `receptionist`, `admin` | Tìm nhanh bệnh nhân tại quầy theo SĐT hoặc họ tên (tối đa 10 kết quả) |
| `POST` | `/api/staff/appointments/{appointment_id}/check-in` | `receptionist`, `doctor`, `admin` | Check-in bệnh nhân và cấp `queue_number` an toàn đồng thời |
| `POST` | `/api/staff/appointments/{appointment_id}/start` | `doctor`, `admin` | Gọi bệnh nhân vào khám (`checked_in` → `in_progress`, tối đa 1 ca/bác sĩ) |
| `POST` | `/api/staff/appointments/{appointment_id}/complete` | `doctor`, `admin` | Hoàn tất lượt khám (`in_progress` → `completed`) |
| `POST` | `/api/staff/appointments/{appointment_id}/no-show` | `receptionist`, `doctor`, `admin` | Đánh dấu bệnh nhân vắng mặt (`booked`/`checked_in` → `no_show`) |
| `GET` | `/api/staff/appointments/{appointment_id}/medical-record` | `doctor` (phụ trách), `admin` | Đọc hồ sơ khám EMR của ca khám |
| `PUT` | `/api/staff/appointments/{appointment_id}/medical-record` | `doctor` (phụ trách), `admin` | Tạo/cập nhật (upsert) hồ sơ khám EMR và chỉ số sinh hiệu `vitals` |
| `PATCH` | `/api/staff/patients/{patient_id}/clinical-profile` | `doctor`, `admin` | Cập nhật tiền sử dị ứng (`allergies`) và bệnh nền (`chronic_conditions`) |
| `GET` | `/api/staff/medicines` | `doctor`, `admin` | Danh mục thuốc đang hoạt động kèm tồn kho hiện tại để kê đơn |
| `GET` | `/api/staff/appointments/{appointment_id}/prescription` | `doctor` (phụ trách), `admin` | Đọc đơn thuốc của ca khám |
| `PUT` | `/api/staff/appointments/{appointment_id}/prescription` | `doctor` (phụ trách), `admin` | Tạo hoặc sửa đơn thuốc (khi ca `in_progress`/`completed` và đơn chưa `dispensed`) |

---

## 6. Cổng Bác sĩ — Doctor Portal (7 endpoints)

| Method | Endpoint | Quyền | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/api/doctor/patients` | `doctor`, `admin` | Danh sách bệnh nhân đã/đang có lịch với bác sĩ (tìm kiếm, phân trang) |
| `GET` | `/api/doctor/patients/{patient_id}/history` | `doctor` (chống IDOR), `admin` | Toàn bộ lịch sử các lần khám trước kèm EMR và đơn thuốc đã kê (ẩn SĐT) |
| `POST` | `/api/doctor/appointments/{appointment_id}/follow-up` | `doctor` (phụ trách), `admin` | Đặt lịch tái khám trực tiếp từ ca khám hiện tại |
| `GET` | `/api/doctor/schedule` | `doctor` | Xem lịch làm việc hàng tuần và danh sách ngày nghỉ cá nhân |
| `POST` | `/api/doctor/time-off` | `doctor` | Tự đăng ký khoảng thời gian nghỉ (tự huỷ lịch `booked` trùng giờ và thông báo bệnh nhân) |
| `DELETE` | `/api/doctor/time-off/{time_off_id}` | `doctor` | Huỷ lịch nghỉ cá nhân |
| `GET` | `/api/doctor/stats` | `doctor` | Thống kê hiệu suất khám (tổng ca, hoàn tất, vắng, huỷ, tỷ lệ hoàn tất) |

---

## 7. Quản trị Hệ thống & Nhà thuốc — Admin (34 endpoints)

| Nhóm | Method & Endpoint | Mô tả |
| --- | --- | --- |
| **Dashboard** | `GET /api/admin/dashboard` | KPI trong ngày, trạng thái live các phòng khám, đơn chờ phát và cảnh báo thuốc tồn thấp |
| **Chuyên khoa** | `GET/POST /api/admin/specialties`, `PATCH /api/admin/specialties/{id}` | Xem, tạo, bật/tắt/sửa chuyên khoa |
| **Phòng khám** | `GET/POST /api/admin/rooms`, `PATCH/DELETE /api/admin/rooms/{id}` | Xem, thêm, đóng/mở và xoá phòng (chặn xoá nếu còn bác sĩ) |
| **Bác sĩ & Lịch** | `GET/POST /api/admin/doctors`, `PATCH/DELETE /api/admin/doctors/{id}` | Thêm bác sĩ kèm tài khoản, cập nhật hồ sơ chuyên môn/giá khám/BHYT/phòng, ngừng nhận lịch an toàn |
| | `PUT /api/admin/doctors/{id}/working-hours` | Thay thế khung giờ làm việc trong tuần |
| | `GET/POST /api/admin/doctors/{id}/time-off`, `DELETE /api/admin/time-off/{id}` | Quản lý ngày nghỉ của bác sĩ |
| **Nhân sự** | `GET/POST /api/admin/staff`, `PATCH /api/admin/staff/{user_id}/active` | Tạo tài khoản `receptionist`/`admin`; khoá/mở khoá kèm thu hồi phiên |
| **Bệnh nhân** | `GET /api/admin/patients`, `GET /api/admin/patients/{id}` | Tìm kiếm danh sách và xem hồ sơ + lịch sử khám của bệnh nhân |
| | `POST /api/admin/patients/{id}/lock`, `POST /api/admin/patients/{id}/unlock` | Khoá tài khoản (đăng xuất ngay lập tức) / mở khoá |
| **Lịch khám** | `GET /api/admin/visits`, `POST /api/admin/visits/{id}/cancel` | Theo dõi toàn bộ lịch khám (lọc theo trạng thái/bác sĩ/ngày) và huỷ hộ kèm lý do |
| **Nhà thuốc** | `GET/POST /api/admin/medicines`, `PATCH /api/admin/medicines/{id}` | Quản lý danh mục thuốc, đơn giá, ngưỡng cảnh báo tồn thấp |
| | `POST /api/admin/medicines/{id}/import`, `POST /api/admin/medicines/{id}/count` | Nhập kho và kiểm kho thực tế (ghi sổ `stock_movements`) |
| | `GET /api/admin/stock-movements` | Xem lịch sử nhập/xuất/kiểm kho có lọc theo thuốc và loại biến động |
| **Đơn thuốc** | `GET /api/admin/prescriptions`, `GET /api/admin/prescriptions/{id}` | Danh sách đơn chờ phát / đã phát và chi tiết từng dòng thuốc kèm trạng thái đủ/thiếu kho |
| | `POST /api/admin/prescriptions/{id}/dispense` | Phát thuốc nguyên tử (`FOR UPDATE` theo thứ tự `medicine_id`), trừ kho & ghi sổ cái |

---

## 8. API Đặt lịch Nền tảng & Xuất CSV — SRE / Loadtest (8 endpoints)

Giữ tương thích ngược hoàn toàn cho `scripts/smoke_test.py`, `scripts/booking_integrity.py` và
`loadtest/booking.js`:

| Method | Endpoint | Xác thực | Mô tả |
| --- | --- | --- | --- |
| `GET` | `/api/appointments` | `X-User-Id` | Liệt kê booking của caller |
| `POST` | `/api/appointments` | `X-User-Id` | Tạo booking (chịu tác động fault injection khi bật drill) |
| `GET` | `/api/appointments/trash` | `X-User-Id` | Danh sách booking đã xoá mềm |
| `GET` | `/api/appointments/{appointment_id}` | `X-User-Id` | Xem 1 booking của caller |
| `PATCH` | `/api/appointments/{appointment_id}/soft-delete` | `X-User-Id` | Xoá mềm booking (idempotent) |
| `PATCH` | `/api/appointments/{appointment_id}/restore` | `X-User-Id` | Khôi phục booking đã xoá mềm |
| `DELETE` | `/api/appointments/{appointment_id}` | `X-User-Id` | Huỷ booking (idempotent `204`) |
| `GET` | `/api/exports/appointments` | `X-API-Key` | Xuất CSV theo khoảng thời gian `?from=&to=` |

---

## 9. Quy ước Mã lỗi HTTP `409 Conflict` & `422`

Frontend (`frontend/src/api/client.ts`) ánh xạ tự động từng mã `code` sang thông báo tiếng Việt:

| HTTP | `code` | Ý nghĩa |
| --- | --- | --- |
| `409` | _(không có `code`)_ | Khung giờ vừa có người khác đặt hoặc đang được giữ chỗ (`ConflictError`) |
| `409` | `booking_limit_reached` | Đã đạt giới hạn số lịch sắp tới cho phép |
| `409` | `patient_time_conflict` | Bệnh nhân đã có lịch khám khác trùng khung giờ này |
| `409` | `specialty_daily_limit` | Đã có lịch khám cùng chuyên khoa trong ngày |
| `409` | `doctor_unavailable` | Bác sĩ có lịch nghỉ trong khoảng giờ đã chọn |
| `409` | `cancellation_closed` | Đã quá hạn huỷ/đổi lịch tự động |
| `409` | `check_in_closed` | Ngoài khung giờ cho phép check-in |
| `409` | `no_show_too_early` | Chưa quá thời gian chờ để đánh dấu vắng |
| `409` | `invalid_status` | Trạng thái lịch không cho phép chuyển (hoặc bác sĩ đang có ca `in_progress` khác) |
| `409` | `stock_short` | Thiếu tồn kho thuốc khi phát đơn (kèm mảng `lacking` chi tiết từng thuốc) |
| `409` | `prescription_dispensed` | Đơn thuốc đã phát, không thể sửa hay phát lại |
| `409` | `email_taken` / `room_taken` / `room_in_use` / `room_closed` / `medicine_taken` / `medicine_inactive` / `catalog_conflict` | Xung đột ràng buộc danh mục quản trị |
| `422` | _(validation)_ | Mảng `detail` chỉ giữ `{type, loc, msg}` (bỏ `input` và `ctx`), hoặc chuỗi mô tả lỗi nghiệp vụ |
| `429` | `rate_limited` | Vượt ngưỡng Nginx rate limit (kèm header `Retry-After: 10`) |
