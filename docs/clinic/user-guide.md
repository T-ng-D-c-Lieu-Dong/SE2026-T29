# Hướng dẫn Sử dụng Hệ thống theo Vai trò (User Guide)

Tài liệu hướng dẫn thao tác chi tiết trên giao diện web cho cả 4 vai trò (**Bệnh nhân · Lễ tân ·
Bác sĩ · Quản trị**) và cách khởi tạo dữ liệu demo cục bộ.

---

## 1. Tài khoản Demo & Khởi tạo Dữ liệu Mẫu

Sau khi dựng stack bằng Docker Compose (`docker compose -f deploy/compose.yaml up -d --build --wait`):

```bash
# 1. Nạp 6 chuyên khoa, 6 phòng khám, 6 bác sĩ có lịch làm việc cả tuần và đánh giá mẫu
docker compose -f deploy/compose.yaml exec backend python -m app.cli seed-clinic

# 2. Tạo tài khoản Quản trị (Admin)
docker compose -f deploy/compose.yaml exec -e BOOKING_NEW_USER_PASSWORD="<mat-khau-admin>" backend \
  python -m app.cli create-staff --role admin --email admin@clinic.local --full-name "Quản trị viên"

# 3. Tạo tài khoản Lễ tân (Receptionist)
docker compose -f deploy/compose.yaml exec -e BOOKING_NEW_USER_PASSWORD="<mat-khau-le-tan>" backend \
  python -m app.cli create-staff --role receptionist --email reception@clinic.local --full-name "Lễ tân Quầy 1"
```

### Danh sách 6 Bác sĩ Mẫu từ `seed-clinic`

| Chuyên khoa | Bác sĩ | Phòng | Giá khám | BHYT | Email đăng nhập |
| --- | --- | --- | --- | :---: | --- |
| Nội tổng quát | ThS.BS Nguyễn Văn An | P.101 | 250.000 đ | Có | `doctor@clinic.local` |
| Tim mạch | PGS.TS.BS Lê Minh Châu | P.201 | 400.000 đ | Có | `chau.timmach@clinic.local` |
| Nhi khoa | BS.CKII Hoàng Thu Hà | P.202 | 280.000 đ | Có | `ha.nhikhoa@clinic.local` |
| Da liễu | BS.CKI Đặng Ngọc Lan | P.301 | 260.000 đ | Có | `lan.dalieu@clinic.local` |
| Tai Mũi Họng | ThS.BS Bùi Thanh Long | P.302 | 250.000 đ | Có | `long.tmh@clinic.local` |
| Cơ xương khớp | BS.CKII Phạm Quốc Hưng | P.401 | 350.000 đ | Không | `hung.cxk@clinic.local` |

- Mật khẩu mặc định của các bác sĩ mẫu và bệnh nhân đánh giá mẫu được định nghĩa trong hàm `seed_demo_clinic()` tại [backend/app/cli.py](../../backend/app/cli.py).
- **Bệnh nhân** có thể tự đăng ký mới trực tiếp tại `#/dang-nhap` (tab **Đăng ký**) hoặc ngay trong hộp thoại đăng nhập nhanh ở bước xác nhận đặt lịch.

---

## 2. Hướng dẫn cho Khách vãng lai & Bệnh nhân (`patient`)

### 2.1. Tìm bác sĩ & Xem trạng thái phòng khám trực tiếp
1. Tại **Trang chủ (`#/`)**:
   - Nhập triệu chứng (ví dụ `"đau ngực"`, `"sốt"`, `"viêm xoang"`) hoặc bấm chip triệu chứng gợi ý để lọc bác sĩ phù hợp.
   - Xem **Bảng trạng thái phòng khám trực tiếp**: biết bác sĩ nào đang khám tới STT bao nhiêu, số người chờ và thời gian chờ ước tính.
   - Bấm trực tiếp vào một khung giờ trống trên thẻ bác sĩ nổi bật để chuyển thẳng tới bước đặt lịch.
2. Tại **Danh bạ Bác sĩ (`#/chuyen-gia`)**:
   - Lọc theo **Chuyên khoa**, **Áp dụng BHYT**, **Mức giá tối đa**, từ khoá và sắp xếp (*Đề xuất · Đánh giá cao · Giá thấp → cao · Kinh nghiệm*).
   - Bấm vào tên bác sĩ để mở **Hồ sơ chi tiết (`#/chuyen-gia/:id`)**: xem giới thiệu, kinh nghiệm, ngôn ngữ, lịch trống theo ngày và danh sách **đánh giá xác thực** từ bệnh nhân đã khám.

### 2.2. Đặt lịch 3 bước với Giữ chỗ Real-time & Phiếu QR (`#/dat-lich`)
1. **Bước 1 — Chọn bác sĩ & giờ khám:**
   - Chọn chuyên khoa (hoặc tìm tên bác sĩ), chọn ngày trên thanh *Lịch trống 7 ngày*, rồi bấm vào 1 khung giờ trống trên **Sơ đồ giờ khám (`SlotMap`)**.
   - Hệ thống tự động **giữ chỗ khung giờ trong 5 phút** (hiển thị bộ đếm thời gian giữ chỗ).
   - Nếu ngày đó đã kín lịch, bấm **"Báo tôi khi có lịch trống"** để đăng ký danh sách chờ theo buổi (sáng / chiều / cả ngày).
2. **Bước 2 — Xác nhận thông tin:**
   - Chọn đối tượng **Cho bản thân** hoặc **Cho người thân** (có thể thêm nhanh hồ sơ người thân ngay tại chỗ).
   - Chọn loại lượt khám (*Khám mới* / *Tái khám*), bấm chip triệu chứng nhanh hoặc nhập lý do khám.
   - Nếu chưa đăng nhập, hộp thoại **Đăng nhập / Đăng ký nhanh** sẽ mở ngay tại trang mà **không làm mất khung giờ đang giữ**.
3. **Bước 3 — Nhận Phiếu khám điện tử (QR E-Ticket):**
   - Hiển thị **Mã QR check-in** + mã lịch 8 ký tự, giá khám dự kiến, danh sách chuẩn bị trước khám.
   - Hỗ trợ **Sao chép mã**, **Thêm vào lịch (`.ics`)**, **In phiếu khám** và **Chỉ đường**.

### 2.3. Tra cứu phiếu không cần đăng nhập (`#/tra-cuu`)
- Nhập **Mã lịch 8 ký tự** và **Số điện thoại** đã đăng ký để mở lại Phiếu khám QR và theo dõi tiến độ hàng đợi live (hữu ích cho người thân hoặc khách đặt tại quầy).

### 2.4. Quản lý Lịch khám, Kết quả EMR, Đơn thuốc & Đánh giá (`#/lich-cua-toi`)
- Lọc theo tab (*Tất cả · Sắp tới · Đã khám · Đã huỷ*) hoặc tìm theo mã lịch / tên bác sĩ.
- Với lịch **Đã đặt**: bấm **Mở phiếu QR**, **Đổi lịch** (chọn ngày/giờ mới), **Huỷ lịch** (còn hiệu lực trước giờ khám 2 tiếng hoặc trong 15 phút sau khi đặt) hoặc **Chi tiết** (cập nhật lý do khám).
- Với lịch **Đã đến (`checked_in`)**: xem thanh tiến độ hàng đợi trực tiếp (*Đang khám STT #X · Còn Y người trước bạn · ~Z phút*).
- Với lịch **Đã khám (`completed`)**:
  - Bấm **Chi tiết** để xem **Kết quả khám (EMR)**: sinh hiệu, chẩn đoán, hướng điều trị, ngày hẹn tái khám.
  - Bấm **Xem đơn thuốc** để xem danh sách thuốc, cách dùng, chi phí và trạng thái *Chờ phát thuốc / Đã phát thuốc*.
  - Bấm **Đánh giá bác sĩ ★** để gửi đánh giá xác thực 1–5 sao kèm thẻ khen nhanh.

### 2.5. Hồ sơ cá nhân, Người thân & Danh sách chờ (`#/ho-so`)
- Cập nhật họ tên, SĐT, ngày sinh, giới tính, đổi mật khẩu (tự động đăng xuất mọi phiên cũ ở thiết bị khác).
- Quản lý danh sách **Hồ sơ người thân** (thêm/xoá) và theo dõi/huỷ các đăng ký **Danh sách chờ huỷ lịch**.
- Bấm biểu tượng **Chuông thông báo** trên thanh điều hướng để xem thông báo khi lịch được đặt/đổi/huỷ hoặc có suất trống từ danh sách chờ.

---

## 3. Hướng dẫn cho Lễ tân (`receptionist`)

Sau khi đăng nhập, Lễ tân vào trực tiếp màn hình **Tiếp đón trong ngày (`#/`)**:

1. **Tiếp đón & Check-in bệnh nhân đã đặt online:**
   - Chọn ngày khám (mặc định hôm nay), lọc theo bác sĩ hoặc tìm theo tên / mã lịch.
   - Khi bệnh nhân xuất trình mã QR / mã lịch, bấm **Đã đến** → hệ thống tự động cấp **Số thứ tự (STT)** tuần tự theo bác sĩ/ngày và đẩy ngay sang hàng đợi của bác sĩ.
   - Nếu quá thời gian chờ mà bệnh nhân không đến, bấm **Vắng**.
2. **Đặt lịch tại quầy (Walk-in) cho khách đến trực tiếp:**
   - Bấm **"+ Đặt lịch tại quầy (Walk-in)"**.
   - **Bước 1:** Gõ SĐT hoặc họ tên để tìm hồ sơ có sẵn; nếu khách mới chưa có tài khoản, chọn **"Tạo bệnh nhân mới"** (nhập Họ tên, SĐT, Ngày sinh, Giới tính).
   - **Bước 2:** Chọn Chuyên khoa → Bác sĩ → Ngày → Khung giờ trống.
   - **Bước 3:** Giữ tích **"Check-in ngay lập tức (cấp STT)"** (nếu khám hôm nay) rồi xác nhận → hệ thống trả về **Mã lịch** và **STT** để giao cho bệnh nhân.
3. **Lưu ý bảo mật:** Giao diện Lễ tân ẩn toàn bộ lý do khám, dị ứng, bệnh nền, EMR và đơn thuốc.
4. **Hồ sơ & Đổi mật khẩu:** Truy cập `#/ho-so` để cập nhật tên hiển thị hoặc đổi mật khẩu.

---

## 4. Hướng dẫn cho Bác sĩ (`doctor`)

Sau khi đăng nhập, Bác sĩ vào **Doctor Portal (`#/kham-benh`)**:

1. **Hàng đợi trong ngày (`#/kham-benh`):**
   - Xem 4 thẻ KPI nhanh (*Đang khám 0/1 · Đang chờ khám · Chưa đến · Đã hoàn tất*); danh sách tự làm mới mỗi **10 giây**.
   - Banner trên cùng tự ghim **Ca đang khám** (nút *Tiếp tục khám*) hoặc **Bệnh nhân tiếp theo** (nút *Gọi bệnh nhân tiếp theo*).
   - Có thể check-in hộ bệnh nhân (`Đã đến`), đánh dấu `Vắng`, hoặc bấm **Gọi vào khám** để chuyển trạng thái `checked_in` → `in_progress` và mở màn hình khám.
2. **Màn hình Khám bệnh — EMR & Đơn thuốc (`#/kham-benh/ca/:id`):**
   - **Cột trái:** Thông tin bệnh nhân, lý do khám ban đầu, **Banner đỏ cảnh báo dị ứng & bệnh nền** (bấm *Cập nhật dị ứng / bệnh nền* để bổ sung ngay), và danh sách **Lịch sử các lần khám trước** (mở xem sinh hiệu, chẩn đoán, đơn thuốc cũ ngay tại chỗ).
   - **Cột phải (Hồ sơ khám EMR):** Nhập sinh hiệu (*Huyết áp, Nhịp tim, Nhiệt độ, SpO2, Cân nặng, Chiều cao*), *Triệu chứng chính*, *Ghi chú lâm sàng*, *Chẩn đoán*, *Hướng điều trị*, *Ngày hẹn tái khám dự kiến*. Bấm **Lưu nháp hồ sơ** bất cứ lúc nào.
   - **Kê đơn thuốc:** Bấm **Kê đơn thuốc** ngay trong lúc khám (hoặc sau khi hoàn tất nếu đơn chưa phát). Form tự điền sẵn chẩn đoán/dặn dò từ EMR và hiển thị tồn kho từng thuốc.
   - **Đặt lịch tái khám:** Bấm **Đặt lịch tái khám** để chọn luôn ngày/slot trống tiếp theo cho bệnh nhân.
   - **Hoàn tất:** Bấm **Hoàn tất lượt khám** (hệ thống hỏi xác nhận nếu chưa ghi chẩn đoán, tự lưu EMR rồi chuyển sang `completed`).
3. **Danh sách Bệnh nhân (`#/kham-benh/benh-nhan`):** Tìm bệnh nhân đã/đang khám và mở xem hồ sơ lịch sử khám tổng hợp.
4. **Lịch làm việc & Ngày nghỉ (`#/kham-benh/lich`):** Xem lịch làm việc hàng tuần và tự đăng ký/xoá khoảng thời gian nghỉ cá nhân.
5. **Thống kê cá nhân (`#/kham-benh/thong-ke`):** Theo dõi tổng lượt khám, hoàn tất, tỷ lệ vắng/huỷ theo khoảng thời gian.

---

## 5. Hướng dẫn cho Quản trị viên (`admin`)

Trang Quản trị gồm **8 phân hệ** trên thanh điều hướng bên trái:

| Mục | Đường dẫn | Thao tác chính |
| --- | --- | --- |
| **Tổng quan** | `#/tong-quan` | Xem KPI hôm nay, bảng trạng thái live từng phòng khám, số đơn chờ phát và cảnh báo thuốc sắp hết/hết hàng |
| **Bác sĩ** | `#/bac-si` | Thêm bác sĩ kèm tài khoản đăng nhập, sửa chuyên môn/giá khám/BHYT/phòng khám, ngừng nhận lịch an toàn (giữ lịch sử khám, tự huỷ lịch `booked` sắp tới) |
| **Nhân sự** | `#/nhan-su` | Tạo tài khoản `Lễ tân` / `Quản trị`, khoá hoặc mở khoá tài khoản nhân sự (thu hồi phiên ngay lập tức) |
| **Bệnh nhân** | `#/benh-nhan` | Tìm bệnh nhân theo tên/email/SĐT, xem chi tiết lịch sử khám, khoá hoặc mở khoá tài khoản bệnh nhân |
| **Phòng khám** | `#/phong-kham` | Thêm phòng mới, đóng/mở phòng, xoá phòng chưa gắn bác sĩ |
| **Lịch khám** | `#/lich-kham` | Lọc toàn bộ lịch khám, huỷ hộ kèm lý do gửi tới bệnh nhân, quản lý lịch đã huỷ, thiết lập **Giờ làm việc tuần** và **Ngày nghỉ** của từng bác sĩ |
| **Đơn thuốc** | `#/don-thuoc` | Xem danh sách đơn **Chờ phát**, kiểm tra tồn kho từng dòng thuốc (báo đỏ nếu *Thiếu*), bấm **Đã phát thuốc** để trừ tồn kho nguyên tử và chuyển sang tab **Đã phát** |
| **Nhà thuốc** | `#/nha-thuoc` | Thêm/sửa thuốc, đặt ngưỡng cảnh báo tồn thấp, **Nhập kho**, **Kiểm kho** (ghi nhận chênh lệch thực tế) và tra cứu tab **Lịch sử nhập xuất** |
