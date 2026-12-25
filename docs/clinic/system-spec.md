# Đặc tả Hệ thống Phòng khám Đa khoa (Clinic System Specification)

Tài liệu này đặc tả đầy đủ nghiệp vụ, phân quyền theo vai trò (RBAC), máy trạng thái (State
Machine), nguyên tắc cách ly dữ liệu y tế và cơ chế an toàn đồng thời của **Hệ thống Đặt lịch &
Quản lý Phòng khám Đa khoa An Tâm (SE2026-T29)**.

---

## 1. Phạm vi & Các Vai trò Người dùng

Hệ thống phân tách rõ **5 nhóm tác nhân** (1 công khai + 4 vai trò đã đăng nhập trong cột
`users.role`):

| Tác nhân | Mã vai trò | Mục tiêu sử dụng chính |
| --- | --- | --- |
| **Khách vãng lai** | _(chưa đăng nhập)_ | Xem trạng thái phòng khám live, tìm kiếm bác sĩ theo triệu chứng/chuyên khoa/giá/BHYT, xem lịch trống & giữ chỗ tạm 5 phút, tra cứu phiếu khám bằng mã + SĐT, đăng nhập/đăng ký nhanh ngay trong bước đặt lịch. |
| **Bệnh nhân** | `patient` | Đặt lịch cho bản thân hoặc **đặt hộ người thân** (hồ sơ gia đình), nhận phiếu khám QR & tải `.ics`, theo dõi STT trực tiếp, đổi/huỷ lịch, đăng ký danh sách chờ huỷ lịch, nhận thông báo, xem kết quả khám (EMR), xem đơn thuốc và gửi đánh giá xác thực. |
| **Lễ tân** | `receptionist` | Tiếp đón bệnh nhân trong ngày, check-in cấp số thứ tự (STT), đánh dấu vắng mặt (`no_show`), tìm nhanh bệnh nhân theo SĐT và **đặt lịch tại quầy (Walk-in)** cho khách chưa có tài khoản web. |
| **Bác sĩ** | `doctor` | Vận hành **Doctor Portal** (`#/kham-benh`): quản lý hàng đợi theo STT, gọi bệnh nhân vào khám (`in_progress`), ghi **hồ sơ khám EMR** (sinh hiệu, lâm sàng, chẩn đoán, hướng điều trị, ngày tái khám), cập nhật cảnh báo dị ứng/bệnh nền, xem lịch sử khám cũ, kê/sửa đơn thuốc, đặt lịch tái khám, quản lý lịch nghỉ và xem thống kê cá nhân. |
| **Quản trị viên** | `admin` | Giám sát Dashboard tổng quan live, quản lý bác sĩ & tài khoản, nhân sự (`receptionist`/`admin`), phòng khám, bệnh nhân (khoá/mở khoá kèm thu hồi phiên), toàn bộ lịch khám & ngày nghỉ, danh mục thuốc, nhập/kiểm kho và phát thuốc theo đơn kê. |

---

## 2. Ma trận Phân quyền RBAC & Cách ly Quyền riêng tư (Privacy Isolation)

Hệ thống thực thi phân quyền tại tầng FastAPI dependency (`backend/app/api/deps.py`) và kiểm tra
quyền sở hữu ở tầng service/repository nhằm **chặn triệt để IDOR** và bảo vệ thông tin y tế nhạy
cảm:

| Nhóm chức năng / Dữ liệu | Khách | `patient` | `receptionist` | `doctor` | `admin` |
| --- | :---: | :---: | :---: | :---: | :---: |
| Xem chuyên khoa, danh bạ/chi tiết bác sĩ, đánh giá, bảng live, slot-map | Có | Có | Có | Có | Có |
| Giữ chỗ slot tạm 5 phút (`slot-holds`) | Có (`holder_token`) | Có | Không | Không | Không |
| Tra cứu phiếu công khai (`POST /api/public/visits/lookup`) | Có (chỉ thông tin check-in) | Có | Có | Có | Có |
| Đặt/xem/đổi/huỷ lịch cá nhân & người thân (`/api/visits/*`, `/api/family-members/*`) | Không | Chỉ lịch mình sở hữu | Không | Không | Không |
| Đăng ký danh sách chờ & đánh giá sau khám (`/api/waitlist`, `/review`) | Không | Chỉ lượt `completed` của mình | Không | Không | Không |
| Xem `reason`, `allergies`, `chronic_conditions`, `medical_record`, `prescription` | **Cấm** | Chỉ của chính mình (khi `completed`) | **Cấm tuyệt đối** | Chỉ ca/bệnh nhân của mình | Có |
| Check-in cấp STT & đánh dấu `no_show` | Không | Không | Có | Chỉ ca của mình | Có |
| Tạo lịch Walk-in tại quầy & tìm bệnh nhân theo SĐT | Không | Không | Có | Không | Có |
| Bắt đầu khám (`start` → `in_progress`) & Hoàn tất (`complete`) | Không | Không | **Cấm (403)** | Chỉ ca của mình | Có |
| Ghi/sửa Hồ sơ khám EMR & Kê/sửa đơn thuốc | Không | Không | **Cấm (403)** | Chỉ ca của mình | Có |
| Xem lịch sử khám bệnh nhân (`/api/doctor/patients/{id}/history`) | Không | Không | **Cấm (403)** | Chỉ BN từng đặt với mình | Có |
| Phát thuốc (`dispense`), quản lý kho thuốc, phòng, bác sĩ, nhân sự, khoá tài khoản | Không | Không | Không | Không | Có |
| Cập nhật hồ sơ cá nhân & đổi mật khẩu (`/api/auth/me`, `/change-password`) | Không | Có | Có | Có | Có |

### Quy tắc Bảo vệ Dữ liệu Nhạy cảm (Privacy Rules)

1. **Tách biệt thông tin hành chính vs lâm sàng:**
   - **Lễ tân** thấy SĐT bệnh nhân để tiếp đón/walk-in, nhưng API **tuyệt đối không trả** `reason`, `allergies`, `chronic_conditions`, `medical_record` hay `prescription`.
   - **Bác sĩ** thấy đầy đủ thông tin lâm sàng (`reason`, dị ứng, bệnh nền, lịch sử khám, EMR, đơn thuốc) nhưng **ẩn SĐT** bệnh nhân trên hàng đợi và lịch sử khám.
   - **Tra cứu công khai (`#/tra-cuu`)** đòi hỏi nhập đúng đồng thời `booking_code` + `phone` khớp bản ghi, và chỉ trả về phiếu check-in (giờ khám, bác sĩ, phòng, STT live, giá khám dự kiến), tuyệt đối không lộ lý do khám, chẩn đoán, EMR hay đơn thuốc.
2. **Chống IDOR chéo bác sĩ & chéo bệnh nhân:**
   - Bác sĩ A gọi `GET/PUT` EMR hoặc `GET` lịch sử bệnh nhân của bác sĩ B bị chặn ngay bằng `403 Forbidden`.
   - Bệnh nhân A không thể xem/sửa/huỷ lịch, EMR, đơn thuốc hay hồ sơ người thân của bệnh nhân B (`404`/`403`).
3. **Thu hồi phiên tức thì (Immediate Session Revocation):**
   - Mọi request xác thực đều kiểm tra `users.is_active == True`.
   - Khi Admin khoá tài khoản (`lock` bệnh nhân hoặc `active=false` nhân sự), toàn bộ bản ghi trong `user_sessions` bị xoá trong cùng transaction → người dùng bị đăng xuất ngay lập tức.
   - Khi đổi mật khẩu (`POST /api/auth/change-password`), mọi phiên cũ trên thiết bị khác bị thu hồi ngay.

---

## 3. Quy tắc Nghiệp vụ Cốt lõi

| Quy tắc | Giá trị mặc định / Cơ chế thực thi |
| --- | --- |
| **Múi giờ chuẩn** | `Asia/Ho_Chi_Minh` (GMT+7) cho mọi tính toán ngày khám, slot, cửa sổ check-in, số thứ tự `queue_date`; lưu trữ DB dưới dạng `TIMESTAMPTZ` (UTC). |
| **Khung giờ khám (Slots)** | Sinh tự động theo `doctor_schedules` (theo thứ 0–6) và độ dài `doctors.slot_minutes` (mặc định 20 hoặc 30 phút), loại trừ `doctor_time_off`, lịch đang hoạt động và `slot_holds` còn hiệu lực. |
| **Giữ chỗ tạm (Cinema Slot Hold)** | Khi người dùng bấm chọn 1 giờ trống trên `SlotMap`, hệ thống giữ slot trong **5 phút** (`slot_holds.expires_at`), tự gia hạn/đổi khi chọn giờ khác và tự giải phóng khi đặt lịch thành công hoặc hết hạn. |
| **Giới hạn đặt trước** | Tối đa `BOOKING_MAX_DAYS_AHEAD = 365` ngày; mỗi bệnh nhân giữ tối đa `BOOKING_MAX_UPCOMING_PER_OWNER = 5` lịch sắp tới. |
| **Chống trùng giờ & giới hạn chuyên khoa** | Một bệnh nhân (`patient_id`) không thể có 2 lịch trùng giờ khám, và chỉ đặt tối đa 1 lịch/ngày trong cùng chuyên khoa. Khi đặt hộ người thân, kiểm tra xung đột được **tách riêng theo từng `patient_id`** (bố và con có thể đặt cùng chuyên khoa trong cùng ngày). |
| **Cửa sổ đổi & huỷ lịch** | Bệnh nhân tự đổi/huỷ miễn phí trước giờ khám **120 phút** (`BOOKING_CANCEL_DEADLINE_MINUTES`), hoặc trong **15 phút ân hạn** ngay sau khi vừa đặt (`BOOKING_CANCEL_GRACE_MINUTES`). |
| **Hàng đợi & Giới hạn ca đang khám** | Check-in chỉ mở trong cửa sổ hợp lệ ngày khám (mở trước `120 phút`) và tự động cấp `queue_number` tăng dần từ `1` theo cặp `(doctor_id, queue_date)`. Tại một thời điểm, mỗi bác sĩ chỉ có tối đa **1 ca `in_progress`** (cố gọi ca thứ 2 trả `409`). |
| **Tự động xử lý ngày nghỉ bác sĩ** | Khi Admin/Bác sĩ thêm `doctor_time_off`, hệ thống **chỉ tự huỷ các lịch `booked`** trùng khoảng thời gian (kèm thông báo tới bệnh nhân), tuyệt đối không đụng các lịch đã `checked_in`, `in_progress` hoặc `completed`. |
| **Tự động đánh dấu `no_show`** | Background loop (mặc định mỗi 600 giây) hoặc CLI `mark-no-show` tự chuyển lịch `booked` đã quá `ends_at + 30 phút` sang `no_show`. |
| **Danh sách chờ huỷ lịch (Waitlist)** | Khi bác sĩ kín lịch trong ngày, bệnh nhân đăng ký chờ theo buổi (`morning`/`afternoon`/`any`). Ngay khi có người huỷ hoặc đổi lịch ra khỏi khung giờ đó, hệ thống tự chuyển trạng thái waitlist sang `notified` và phát thông báo trong ứng dụng (`notifications`). |
| **Đánh giá xác thực (Verified Review)** | Chỉ bệnh nhân có lượt khám ở trạng thái `completed` mới được đánh giá 1 lần duy nhất (`uq_doctor_reviews_appointment_id`) gồm điểm 1–5 sao, tối đa 5 thẻ khen nhanh và nhận xét. Tên người đánh giá hiển thị công khai dưới dạng che bớt ký tự (ví dụ `Nguyễn M*** Q***`). |

---

## 4. Máy Trạng thái (State Machines)

### 4.1. Vòng đời Lượt khám (`appointments.status`)

```mermaid
stateDiagram-v2
    [*] --> booked: Bệnh nhân đặt online / Lễ tân walk-in
    booked --> checked_in: Lễ tân / Bác sĩ / Admin check-in (cấp STT)
    booked --> cancelled: Bệnh nhân tự huỷ / Admin huỷ hộ / Bác sĩ nghỉ
    booked --> no_show: Quá giờ đến (thủ công hoặc Auto No-Show)

    checked_in --> in_progress: Bác sĩ / Admin gọi vào khám (tối đa 1 ca/bác sĩ)
    checked_in --> no_show: Đã check-in nhưng bỏ về

    in_progress --> completed: Bác sĩ / Admin hoàn tất lượt khám

    completed --> [*]
    cancelled --> [*]
    no_show --> [*]
```

### 4.2. Vòng đời Đơn thuốc (`prescriptions.status`) & Ràng buộc EMR

```mermaid
stateDiagram-v2
    [*] --> pending: Bác sĩ kê đơn (khi lượt khám in_progress hoặc completed)
    pending --> pending: Bác sĩ chỉnh sửa đơn thuốc
    pending --> dispensed: Admin phát thuốc (khoá tồn kho FOR UPDATE & ghi stock_movements)
    dispensed --> [*]: Khoá cứng, không cho sửa hoặc phát lại (409)
```

- **Hồ sơ khám EMR (`medical_records`):** chỉ được tạo/cập nhật khi lượt khám ở trạng thái `in_progress` hoặc `completed`, và chỉ hiển thị cho bệnh nhân (read-only) sau khi lượt khám chuyển sang `completed`.

---

## 5. Luồng Nghiệp vụ Đa vai trò Đầu – Cuối

```mermaid
sequenceDiagram
    actor Patient as Bệnh nhân
    participant Web as React + Nginx
    participant API as FastAPI
    participant DB as PostgreSQL
    actor Desk as Lễ tân
    actor Doc as Bác sĩ
    actor Admin as Admin / Nhà thuốc

    Patient->>Web: Xem bảng Live & chọn giờ trên SlotMap
    Web->>API: POST /api/doctors/{id}/slot-holds (holder_token)
    API->>DB: Lock doctor + lưu slot_holds (TTL 5 phút)
    API-->>Web: 201 Hold (đếm ngược 5 phút)

    Patient->>Web: Xác nhận đặt lịch (bản thân hoặc người thân)
    Web->>API: POST /api/visits (holder_token)
    API->>DB: Advisory lock + INSERT appointment + xoá hold
    API-->>Patient: 201 Phiếu khám QR + mã lịch 8 ký tự

    Desk->>API: POST /api/staff/appointments/{id}/check-in
    API->>DB: Advisory lock (doctor_id, queue_date) → cấp STT #N
    API-->>Patient: Cập nhật hàng đợi live (còn X người trước bạn)

    Doc->>API: POST /api/staff/appointments/{id}/start
    API->>DB: Kiểm tra chưa có ca in_progress → in_progress
    Doc->>API: PUT /api/staff/appointments/{id}/medical-record (EMR + sinh hiệu)
    Doc->>API: PUT /api/staff/appointments/{id}/prescription (kê thuốc)
    Doc->>API: POST /api/staff/appointments/{id}/complete
    API->>DB: completed + gửi thông báo kết quả

    Admin->>API: POST /api/admin/prescriptions/{id}/dispense
    API->>DB: FOR UPDATE đơn & các thuốc theo thứ tự ID tăng dần → trừ kho + ghi stock_movements
    API-->>Patient: Đơn thuốc chuyển "Đã phát thuốc"

    Patient->>API: GET /api/visits/{id}/medical-record & /prescription
    Patient->>API: POST /api/visits/{id}/review (★ 5/5 + tags)
```

---

## 6. Cơ chế Chống Tranh chấp Đồng thời (Concurrency Controls)

| Tác vụ dễ race condition | Cơ chế bảo vệ trong PostgreSQL | Kết quả đảm bảo |
| --- | --- | --- |
| Hai người đặt/giữ cùng 1 khung giờ | `pg_advisory_xact_lock(doctor_id)` + `slot_holds` + partial unique index `uq_appointments_active_starts_at` | Đúng 1 yêu cầu nhận `201`, yêu cầu còn lại nhận `409 Conflict` |
| Một người gửi nhiều request vượt giới hạn 5 lịch / 1 lịch chuyên khoa | `pg_advisory_xact_lock(owner_or_patient)` trước khi đếm | Không bao giờ vượt giới hạn dù gửi song song |
| Hai nhân viên check-in cùng lúc cho cùng 1 bác sĩ | `pg_advisory_xact_lock(doctor_id, queue_date)` + `UniqueConstraint(doctor_id, queue_date, queue_number)` | Số thứ tự 1, 2, 3 tuần tự, không bao giờ trùng hay crash 500 |
| Hai request phát thuốc đồng thời cho các đơn dùng chung thuốc | `SELECT ... FROM prescriptions WHERE id = :id FOR UPDATE` → gộp số lượng → sắp xếp `medicine_id` tăng dần → `SELECT ... FROM medicines WHERE id IN (...) ORDER BY id FOR UPDATE` | Chống deadlock, chống phát đúp (idempotent `409`), không bao giờ âm tồn kho |
| Nhiều worker cùng chạy job Auto No-Show | `pg_try_advisory_xact_lock(fixed_key)` | Chỉ 1 worker thực thi tại mỗi chu kỳ |
