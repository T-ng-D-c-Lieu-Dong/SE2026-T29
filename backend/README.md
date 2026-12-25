# Booking API — Backend Phòng khám & Đặt lịch

Backend FastAPI + SQLAlchemy (async) + PostgreSQL 16 phục vụ hệ thống đặt lịch khám và quản lý
phòng khám đa khoa (**105 HTTP endpoints**, **18 bảng dữ liệu**, **13 bản Alembic migration**
`0001..0013`). Hệ thống dùng transaction + PostgreSQL advisory locks / `SELECT ... FOR UPDATE` /
partial unique index để chống trùng lịch, chống trùng số thứ tự và chống âm tồn kho thuốc khi có
nhiều request đồng thời.

> Xem chi tiết thiết kế CSDL tại [database-schema.md](../docs/clinic/database-schema.md) và toàn bộ
> hợp đồng API tại [api-reference.md](../docs/clinic/api-reference.md).

---

## 1. Yêu cầu & Cài đặt cục bộ

- **Python 3.12+**
- **PostgreSQL 16** (hoặc Docker Compose)

```bash
cd backend
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install -e ".[dev]"
```

Sao chép `.env.example` thành `.env` hoặc khai báo các biến môi trường tương ứng. Không commit file
`.env`.

```bash
# Chạy toàn bộ migration lên bản mới nhất (20261224_0013)
alembic upgrade head

# Khởi chạy dev server (OpenAPI tại http://localhost:8000/docs)
uvicorn app.main:app --reload
```

---

## 2. Cấu trúc Mã nguồn

```text
backend/
├── alembic/versions/            # 13 migrations (20261007_0001 .. 20261224_0013)
├── app/
│   ├── api/                     # 19 FastAPI routers + CrossSiteWriteGuard + error handlers
│   │   ├── auth.py              # Đăng ký, đăng nhập, đổi mật khẩu, cập nhật hồ sơ (/api/auth/*)
│   │   ├── clinic.py            # Chuyên khoa, danh bạ bác sĩ, chi tiết bác sĩ, slots, đánh giá
│   │   ├── visits.py            # Đặt/xem/đổi/huỷ lịch khám của bệnh nhân (/api/visits/*)
│   │   ├── live.py              # Trạng thái phòng khám live, sơ đồ slot, giữ chỗ 5 phút, thông báo
│   │   ├── patient_experience.py# Hồ sơ người thân, tra cứu phiếu công khai, danh sách chờ huỷ lịch
│   │   ├── staff.py             # Tiếp nhận trong ngày, check-in/STT, start/complete/no-show, walk-in
│   │   ├── doctor.py            # Lịch làm việc, ngày nghỉ cá nhân, thống kê & tái khám cho bác sĩ
│   │   ├── medical_records.py   # Hồ sơ khám EMR nhẹ, tiền sử dị ứng/bệnh nền, lịch sử bệnh nhân
│   │   ├── prescriptions.py     # Kê/sửa/xem đơn thuốc (bác sĩ & bệnh nhân)
│   │   ├── admin*.py            # Dashboard, bác sĩ, nhân sự, bệnh nhân, phòng khám, kho thuốc, phát thuốc
│   │   ├── appointments.py      # API đặt lịch nền tảng (X-User-Id, smoke test & loadtest tương thích ngược)
│   │   ├── slots.py, exports.py, health.py, version.py
│   ├── models/                  # 18 bảng SQLAlchemy 2.0 (account, appointment, clinic, live, medical_record, patient_experience, pharmacy, prescription)
│   ├── repositories/            # Tầng truy vấn DB + PostgreSQL advisory locks + FOR UPDATE
│   ├── schemas/                 # Pydantic v2 schemas (validation chặt chẽ, sinh hiệu, đánh giá...)
│   ├── services/                # Tầng nghiệp vụ tách khỏi HTTP/FastAPI
│   ├── telemetry/               # OpenTelemetry traces, metrics, log bridge
│   ├── cli.py                   # Công cụ quản trị dòng lệnh
│   ├── config.py                # Đọc cấu hình từ biến môi trường BOOKING_*
│   └── main.py                  # Composition root, lifespan (auto no-show loop), middleware
└── tests/
    ├── unit/                    # 367 unit tests (không cần DB)
    └── integration/             # 216 integration tests chạy trên PostgreSQL 16 thật
```

---

## 3. Công cụ Quản trị CLI (`python -m app.cli`)

| Lệnh | Công dụng |
| --- | --- |
| `python -m app.cli create-staff --role admin\|receptionist --email <mail> --full-name "<tên>"` | Tạo tài khoản `admin` hoặc `receptionist`. Đọc mật khẩu từ biến `BOOKING_NEW_USER_PASSWORD` (hoặc hỏi tương tác, tối thiểu 8 ký tự). |
| `python -m app.cli seed-clinic` | Nạp dữ liệu phòng khám demo **idempotent**: 6 chuyên khoa, 6 phòng, 6 bác sĩ kèm tài khoản, lịch làm việc cả tuần và đánh giá xác thực mẫu. |
| `python -m app.cli mark-no-show --grace-minutes 30` | Chuyển các lịch `booked` đã quá giờ kết thúc quá `grace-minutes` sang `no_show` (dùng advisory lock chống chạy chồng chéo). |
| `python -m app.cli remove-demo-doctors [--apply]` | Gỡ nhóm bác sĩ demo đời cũ (`--apply` để thực thi; mặc định chỉ dry-run). |

---

## 4. Biến Môi trường Chính (`BOOKING_*`)

| Nhóm | Biến môi trường | Mặc định | Ý nghĩa |
| --- | --- | --- | --- |
| **Cơ sở dữ liệu** | `BOOKING_DATABASE_URL` | `postgresql+asyncpg://booking:booking@localhost:5432/booking` | Chuỗi kết nối PostgreSQL async |
| | `BOOKING_DB_TIMEOUT_SECONDS` | `3.0` | Timeout truy vấn readiness |
| **Nghiệp vụ lịch** | `BOOKING_MAX_DAYS_AHEAD` | `365` | Số ngày tối đa được phép đặt trước (1–3650) |
| | `BOOKING_MAX_UPCOMING_PER_OWNER` | `5` | Số lịch sắp tới tối đa mỗi bệnh nhân/định danh |
| | `BOOKING_CANCEL_DEADLINE_MINUTES` | `120` | Hạn cuối tự huỷ/đổi lịch trước giờ hẹn (phút) |
| | `BOOKING_CANCEL_GRACE_MINUTES` | `15` | Cửa sổ ân hạn tự huỷ ngay sau khi vừa đặt (phút) |
| | `BOOKING_CHECK_IN_OPENS_MINUTES` | `120` | Mở check-in trước giờ hẹn (phút) |
| | `BOOKING_LATE_ARRIVAL_MINUTES` | `30` | Ngưỡng trễ để đánh dấu `no_show` |
| **Phiên & Bảo mật** | `BOOKING_SESSION_TTL_HOURS` | `12` | Thời hạn cookie phiên `HttpOnly` (`booking_session`) |
| | `BOOKING_SESSION_COOKIE_SECURE` | `true` | Đặt `false` khi chạy HTTP local không TLS |
| | `BOOKING_EXPORT_API_KEYS` | `""` | Danh sách API key cho `/api/exports/appointments` |
| **Auto No-Show** | `BOOKING_AUTO_NOSHOW_ENABLED` | `true` | Bật/tắt vòng lặp nền chuyển lịch quá hạn sang `no_show` (tự tắt trong `pytest`) |
| | `BOOKING_AUTO_NOSHOW_INTERVAL_SECONDS` | `600` | Chu kỳ chạy nền (giây) |
| | `BOOKING_AUTO_NOSHOW_GRACE_MINUTES` | `30` | Độ trễ sau `ends_at` trước khi đánh dấu `no_show` |
| **Phiên bản** | `BOOKING_RELEASE`, `BOOKING_COMMIT_SHA` | `dev`, `unknown` | Hiển thị qua `/api/version`, logs và telemetry |
| **Fault Injection** | `BOOKING_FAULT_MODE` (`off\|error\|latency`) | `off` | Chỉ bật trong reliability drill có hạn `BOOKING_FAULT_UNTIL` |
| | `BOOKING_FAULT_RATE`, `BOOKING_FAULT_LATENCY_SECONDS` | `1.0`, `3.0` | Tỷ lệ lỗi (0.0–1.0) và độ trễ tiêm (giây) |
| **Telemetry** | `BOOKING_TELEMETRY_ENABLED` | `false` | Bật export OpenTelemetry (traces, metrics, logs) qua OTLP/gRPC |
| | `BOOKING_OTLP_ENDPOINT`, `BOOKING_DEPLOYMENT_ENVIRONMENT` | `http://otel-collector:4317`, `local` | Đích OTel Collector và nhãn môi trường |

---

## 5. Bảo mật, Kiểm soát Đồng thời & Hợp đồng Lỗi

### Xác thực, Phân quyền & Bảo vệ Phiên

- Xác thực dùng **cookie phiên `HttpOnly` (`booking_session`)**, lưu `SHA-256` hash trong bảng `user_sessions` (mật khẩu băm bằng Argon2/scrypt theo `security.py`).
- **Cross-site write protection (`CrossSiteWriteGuard`):** chặn các request ghi khác origin (`Origin`/`Referer`/`Sec-Fetch-Site`).
- **Session revocation tức thì:**
  - `get_current_user` luôn kiểm tra `user.is_active is True`.
  - Khi Admin khoá tài khoản nhân sự hoặc bệnh nhân → xoá toàn bộ `user_sessions` của người dùng đó trong cùng transaction.
  - Khi đổi mật khẩu (`POST /api/auth/change-password`) → thu hồi mọi phiên cũ trên các thiết bị khác.
- **Cách ly quyền riêng tư (Anti-IDOR & Privacy Isolation):**
  - Lễ tân không được trả về `reason`, `allergies`, `chronic_conditions`, `medical_record` hay `prescription`.
  - Bác sĩ chỉ được đọc/ghi EMR và lịch sử của các bệnh nhân thuộc ca khám do chính mình phụ trách (chống IDOR giữa bác sĩ A và bác sĩ B).
  - Tra cứu công khai (`POST /api/public/visits/lookup`) yêu cầu khớp đồng thời `booking_code` + `phone` và chỉ trả về thông tin phiếu check-in, tuyệt đối lược bỏ chẩn đoán/EMR/đơn thuốc.

### Kiểm soát Đồng thời (PostgreSQL Concurrency)

- **Chống trùng lịch & vượt giới hạn:** `pg_advisory_xact_lock` theo bác sĩ + bệnh nhân/định danh kết hợp partial unique index `uq_appointments_active_starts_at(doctor_id, starts_at)` và kiểm tra `slot_holds` (giữ chỗ tạm 5 phút).
- **Cấp số thứ tự (STT):** `pg_advisory_xact_lock` theo `(doctor_id, queue_date)` kết hợp ràng buộc `uq_appointment_doctor_queue_day`.
- **Phát thuốc chống âm kho & chống deadlock:** khoá đơn thuốc bằng `SELECT ... FOR UPDATE`, tổng hợp số lượng theo từng `medicine_id`, sắp xếp `medicine_id` tăng dần rồi mới `SELECT ... FROM medicines WHERE id IN (...) ORDER BY id FOR UPDATE` trong 1 transaction duy nhất.
- **Auto no-show:** dùng `pg_try_advisory_xact_lock` để nhiều worker không xử lý chồng chéo.

### Phản hồi Lỗi Validation (`422`) & Nghiệp vụ (`409`)

- Request sai schema/JSON/query/path trả HTTP `422` với mảng `detail` chỉ giữ `type`, `loc`, `msg` (bỏ `input` và `ctx` để không phản hồi lại payload lớn từ client).
- Lỗi nghiệp vụ trả `422` (`detail` dạng chuỗi) hoặc `409` kèm mã `code` có cấu trúc (ví dụ: `booking_limit_reached`, `patient_time_conflict`, `specialty_daily_limit`, `doctor_unavailable`, `cancellation_closed`, `stock_short` kèm danh sách `lacking`...). Trùng slot thuần trả `409` không có `code`.

---

## 6. Chạy Kiểm thử & Linter

```bash
# Kiểm tra lint & format
python -m ruff check .
python -m ruff format --check .

# Chạy 367 unit tests (không cần DB)
pytest -v backend/tests/unit

# Khởi động PostgreSQL test và chạy 216 integration tests
docker compose -f backend/compose.test.yaml up -d
export TEST_DATABASE_URL="postgresql+asyncpg://booking:booking@localhost:55432/booking_test"
pytest -v backend/tests/integration
```

> Database integration test bắt buộc có tên kết thúc bằng `_test` để tránh ghi đè dữ liệu phát triển.

---

## 7. Fault Injection & OpenTelemetry

- **Fault injection** mặc định tắt (`BOOKING_FAULT_MODE=off`), chỉ áp dụng ở đường dẫn tạo booking trước khi ghi DB và bắt buộc có `BOOKING_FAULT_UNTIL` (ISO 8601 có múi giờ) để tự tắt sau drill.
- **Structured logging & OTel:** mỗi request xuất 1 dòng JSON trên stdout (`method`, route template, `status`, `duration_ms`, `release`, `commit_sha`, `trace_id`, `span_id`), không ghi body/mật khẩu/PII. Khi bật `BOOKING_TELEMETRY_ENABLED=true`, ứng dụng export spans (`booking.create`, `booking.update`, `booking.cancel`, ...), metrics (`booking_conflicts_total`) và logs theo batch với queue/timeout hữu hạn để lỗi Collector không ảnh hưởng tới luồng đặt lịch.
