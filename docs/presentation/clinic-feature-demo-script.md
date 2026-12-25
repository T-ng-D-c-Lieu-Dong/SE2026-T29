# Kịch bản Demo Tính năng Phòng khám Đa vai trò (Clinic Feature Defense Demo Script)

- **Phạm vi:** Trình diễn toàn trình nghiệp vụ **Hệ thống Đặt lịch & Quản lý Phòng khám Đa khoa An Tâm** (4 vai trò: Bệnh nhân · Lễ tân · Bác sĩ · Quản trị).
- **Thời lượng chuẩn:** **8 – 10 phút** (có thể trình diễn trước hoặc song song với [Kịch bản Demo SRE & Rollback](defense-demo-script.md)).
- **URL cục bộ:** `http://localhost:8080` (hoặc `http://localhost:8081` nếu chạy với `WEB_PORT=8081`).

---

## 0. Chuẩn bị trước buổi trình diễn (2 phút trước khi lên bảng)

1. Khởi chạy stack và nạp dữ liệu mẫu sạch:
   ```bash
   docker compose -f deploy/compose.yaml up -d --build --wait
   docker compose -f deploy/compose.yaml exec backend python -m app.cli seed-clinic
   ```
2. Đảm bảo đã có sẵn 1 tài khoản `admin@clinic.local` và 1 tài khoản `reception@clinic.local` (tạo qua `python -m app.cli create-staff`), cùng thuốc có sẵn tồn kho (ví dụ *Paracetamol 500 mg*, tồn `20 viên`).
3. Mở sẵn **3 cửa sổ trình duyệt** (hoặc 1 cửa sổ thường + 2 cửa sổ ẩn danh/profile khác) để chuyển đổi nhanh giữa **Bệnh nhân**, **Lễ tân / Admin** và **Bác sĩ** mà không phải đăng xuất liên tục.

---

## 1. Dòng thời gian Trình diễn (Minute-by-Minute)

### Phút 00:00 – 02:30: Trải nghiệm Khách hàng & Đặt lịch Chuẩn BookingCare (Cửa sổ 1 — Bệnh nhân)
- **Thao tác:**
  1. Mở Trang chủ (`#/`): chỉ ra **Bảng trạng thái phòng khám live**, ô tìm kiếm theo triệu chứng (gõ `"đau ngực"` → lọc ra chuyên khoa Tim mạch / PGS.TS.BS Lê Minh Châu).
  2. Sang **Danh bạ bác sĩ (`#/chuyen-gia`)** → lọc theo *Áp dụng BHYT* / *Sắp xếp theo đánh giá* → bấm vào **ThS.BS Nguyễn Văn An (`#/chuyen-gia/:id`)** cho thấy giá khám minh bạch, kinh nghiệm, đánh giá xác thực.
  3. Chuyển sang **Đặt lịch (`#/dat-lich`)** với 1 khung giờ trống hôm nay trên **Sơ đồ giờ khám kiểu rạp phim (`SlotMap`)**:
     - Chỉ vào **banner đếm ngược giữ chỗ 5 phút** (`slot_holds` real-time).
     - Bấm *Đăng nhập / Đăng ký nhanh ngay trong modal* mà không bị mất khung giờ đang giữ.
     - Tạo 1 hồ sơ người thân (hoặc đặt cho bản thân), chọn chip triệu chứng `"Đau đầu, mất ngủ"` và bấm **Đặt lịch khám**.
  4. Chiếu **Phiếu khám điện tử kèm Mã QR SVG offline**, mã lịch 8 ký tự, nút tải `.ics` và In phiếu.
  5. Mở tab **Tra cứu (`#/tra-cuu`)**: nhập Mã lịch + SĐT để chứng minh người thân tra cứu được phiếu check-in mà **không lộ** lý do khám hay thông tin y tế.
- **Điểm nhấn thuyết minh:** Trải nghiệm đặt lịch mượt 3 bước, giữ chỗ real-time chống tranh suất, tuân thủ tuyệt đối CSP (không tải QR từ API bên ngoài).

### Phút 02:30 – 04:00: Tiếp đón Quầy Lễ tân & Walk-in (Cửa sổ 2 — Lễ tân)
- **Thao tác:**
  1. Đăng nhập `reception@clinic.local`: chỉ ra trên bảng tiếp đón **ẩn hoàn toàn lý do khám** (tách biệt quyền riêng tư).
  2. Bấm **Đã đến** cho bệnh nhân vừa đặt online → hệ thống cấp **STT #1**.
  3. Bấm **"+ Đặt lịch tại quầy (Walk-in)"** → tạo nhanh 1 khách vãng lai chưa có tài khoản + tích *Check-in ngay lập tức* → hệ thống cấp **Mã lịch** và **STT #2**.
  4. Quay nhanh lại Cửa sổ 1 (`#/lich-cua-toi`) cho hội đồng thấy bệnh nhân thấy ngay **STT #1** và thanh tiến độ hàng đợi live.
- **Điểm nhấn thuyết minh:** Hỗ trợ cả khách online lẫn khách walk-in không có tài khoản; cấp STT tuần tự an toàn đồng thời bằng PostgreSQL advisory lock.

### Phút 04:00 – 06:30: Doctor Portal — Hàng đợi, EMR nhẹ, Cảnh báo Dị ứng & Kê đơn (Cửa sổ 3 — Bác sĩ)
- **Thao tác:**
  1. Đăng nhập `doctor@clinic.local` vào `#/kham-benh`: chỉ ra **hàng đợi tự làm mới 10 giây** đã có ngay 2 bệnh nhân theo đúng STT #1, #2 (và **ẩn SĐT bệnh nhân**).
  2. Bấm **"Gọi bệnh nhân tiếp theo"** (STT #1) → trạng thái chuyển sang `in_progress` và mở màn hình khám 2 cột (`#/kham-benh/ca/:id`).
  3. Tại cột trái: bấm **Cập nhật dị ứng / bệnh nền** nhập `"Dị ứng Penicillin"` → **Banner cảnh báo đỏ** bật lên ngay lập tức.
  4. Tại cột phải (EMR): nhập sinh hiệu (`HA 120/80`, `Mạch 76`, `Nhiệt độ 36.8`, `SpO2 99`), ghi *Chẩn đoán* (`"Đau đầu căng thẳng"`), *Hướng điều trị*.
  5. Bấm **Kê đơn thuốc** → thấy *Chẩn đoán* đã tự điền sẵn từ EMR, chọn thuốc *Paracetamol 500 mg × 10 viên*, lưu đơn.
  6. Bấm **Hoàn tất lượt khám** → ca chuyển `completed` và quay về hàng đợi.
  7. Lướt nhanh 2 tab phụ của Bác sĩ: **Lịch & Ngày nghỉ (`#/kham-benh/lich`)** và **Thống kê (`#/kham-benh/thong-ke`)**.
- **Điểm nhấn thuyết minh:** Luồng bác sĩ khép kín một màn hình, ràng buộc mỗi bác sĩ chỉ khám 1 ca `in_progress` tại một thời điểm, chặn IDOR giữa các bác sĩ.

### Phút 06:30 – 08:00: Quản trị Dashboard, Phát thuốc Nguyên tử & Kiểm soát Kho (Cửa sổ 2 — Admin)
- **Thao tác:**
  1. Đăng nhập `admin@clinic.local` → mở **Tổng quan (`#/tong-quan`)**: chiếu KPI trong ngày, trạng thái phòng khám live và cảnh báo thuốc tồn thấp.
  2. Sang **Đơn thuốc (`#/don-thuoc`)** → mở đơn vừa kê → bấm **Đã phát thuốc** → đơn chuyển sang tab **Đã phát**.
  3. Sang **Nhà thuốc (`#/nha-thuoc`)** → tab **Lịch sử nhập xuất**: cho thấy sổ cái `stock_movements` vừa ghi nhận `-10 viên` gắn đúng mã đơn thuốc và người thực hiện.
- **Điểm nhấn thuyết minh:** Phát thuốc dùng khóa `SELECT ... FOR UPDATE` sắp xếp theo `medicine_id` tăng dần trong 1 transaction → chống deadlock, chống phát đúp (`409`) và không bao giờ âm tồn kho.

### Phút 08:00 – 09:30: Khép vòng Trải nghiệm Bệnh nhân — Kết quả EMR, Đơn thuốc & Đánh giá Xác thực (Cửa sổ 1 — Bệnh nhân)
- **Thao tác:**
  1. Tải lại `#/lich-cua-toi`: trạng thái lượt khám là **Đã khám** kèm nhãn **Đã phát thuốc**.
  2. Bấm **Chi tiết** → xem đầy đủ chỉ số sinh hiệu, chẩn đoán và hướng điều trị từ EMR.
  3. Bấm **Xem đơn thuốc** → xem danh mục thuốc đã phát và cách dùng.
  4. Bấm **Đánh giá bác sĩ ★** → chọn 5 sao, bấm 2 thẻ khen (*"Bác sĩ tận tâm"*, *"Đúng giờ"*), gửi đánh giá → mở lại `#/chuyen-gia/:id` cho thấy điểm sao trung bình và nhận xét (tên bệnh nhân được che bớt tự động) vừa cập nhật.

---

## 2. Câu hỏi Thường gặp của Hội đồng & Điểm Trả lời Nhanh

1. **Nếu 2 bệnh nhân bấm đặt cùng 1 khung giờ đúng cùng 1 mili-giây thì sao?**
   - Tầng DB dùng `pg_advisory_xact_lock(doctor_id)` + partial unique index `uq_appointments_active_starts_at`, kết hợp `slot_holds` 5 phút → đúng 1 người nhận `201`, người kia nhận `409 Conflict` và sơ đồ slot tự làm mới. Đã chứng minh bằng integration test song song và Playwright E2E `conflict.spec.ts`.
2. **Làm sao ngăn 2 dược sĩ/admin phát 2 đơn làm âm kho thuốc?**
   - Service phát thuốc khóa đơn bằng `FOR UPDATE`, gộp số lượng theo thuốc, sắp xếp `medicine_id` tăng dần rồi `SELECT ... FOR UPDATE` toàn bộ thuốc liên quan trong cùng transaction. Đã có async concurrency test trong `backend/tests/integration/`.
3. **Nếu Admin khoá tài khoản một nhân viên đang đăng nhập hoặc người dùng đổi mật khẩu thì phiên cũ có còn dùng được không?**
   - Không: `get_current_user` kiểm tra `is_active`, đồng thời lệnh khoá tài khoản / đổi mật khẩu xoá toàn bộ `user_sessions` cũ ngay trong transaction → request kế tiếp lập tức nhận `401 Unauthorized`.
4. **Dữ liệu kiểm thử & DevSecOps đạt mức nào?**
   - **367** backend unit tests, **216** PostgreSQL integration tests, **127** Vitest frontend tests, **18/18** Playwright E2E trên Compose (gồm cả CSP 0 vi phạm và Nginx rate-limit 429), **0** secret leak trên Gitleaks, container Alpine/Nginx không đặc quyền.
