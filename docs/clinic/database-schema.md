# Thiết kế Cơ sở Dữ liệu (Database Schema & ERD)

Hệ thống sử dụng **PostgreSQL 16** với **18 bảng** được quản lý hoàn toàn qua **13 bản Alembic
migration** (`20261007_0001` → `20261224_0013`). Mọi khóa chính nghiệp vụ đều dùng `UUID`, mọi dấu
thời gian dùng `TIMESTAMPTZ` (chuẩn hóa UTC), và các bất biến dữ liệu quan trọng đều được bảo vệ
trực tiếp bằng `UNIQUE`, `CHECK` và partial unique index ở tầng DB.

---

## 1. Sơ đồ Thực thể – Quan hệ (ERD)

```mermaid
erDiagram
    users ||--o{ user_sessions : "has active sessions"
    users ||--o| patients : "self profile (user_id)"
    users ||--o{ patients : "manages family (managed_by_user_id)"
    users ||--o| doctors : "staff account"
    users ||--o{ notifications : "receives"
    users ||--o{ slot_waitlists : "subscribes"
    users ||--o{ slot_holds : "temporarily holds"

    specialties ||--o{ rooms : "groups"
    specialties ||--o{ doctors : "categorizes"
    rooms ||--o{ doctors : "assigned room"

    doctors ||--o{ doctor_schedules : "weekly hours"
    doctors ||--o{ doctor_time_off : "time off"
    doctors ||--o{ appointments : "serves"
    doctors ||--o{ slot_holds : "held slots"
    doctors ||--o{ slot_waitlists : "waitlist"
    doctors ||--o{ doctor_reviews : "rated by"

    patients ||--o{ appointments : "attends"
    appointments ||--o| medical_records : "1-1 EMR"
    appointments ||--o| prescriptions : "1-1 Rx"
    appointments ||--o| doctor_reviews : "1-1 verified review"
    appointments ||--o{ notifications : "references"

    prescriptions ||--|{ prescription_items : "contains lines"
    medicines ||--o{ prescription_items : "prescribed in"
    medicines ||--o{ stock_movements : "ledger"
    prescriptions ||--o{ stock_movements : "dispense ref"

    users {
        uuid id PK
        varchar email UK
        varchar password_hash
        varchar full_name
        varchar role
        boolean is_active
        timestamptz created_at
    }

    user_sessions {
        varchar token_hash PK
        uuid user_id FK
        timestamptz created_at
        timestamptz expires_at
    }

    patients {
        uuid id PK
        uuid user_id FK
        uuid managed_by_user_id FK
        varchar relationship
        varchar full_name
        date date_of_birth
        varchar gender
        varchar phone
        text allergies
        text chronic_conditions
    }

    specialties {
        uuid id PK
        varchar code UK
        varchar name
        varchar description
        boolean is_active
    }

    rooms {
        uuid id PK
        varchar code UK
        varchar name
        smallint floor
        uuid specialty_id FK
        boolean is_active
    }

    doctors {
        uuid id PK
        uuid specialty_id FK
        uuid user_id FK
        uuid room_id FK
        varchar full_name
        varchar title
        smallint slot_minutes
        integer consultation_fee
        smallint experience_years
        boolean accepts_insurance
        boolean is_active
        timestamptz removed_at
    }

    doctor_schedules {
        uuid id PK
        uuid doctor_id FK
        smallint weekday
        smallint start_minute
        smallint end_minute
    }

    doctor_time_off {
        uuid id PK
        uuid doctor_id FK
        timestamptz starts_at
        timestamptz ends_at
        varchar reason
    }

    appointments {
        uuid id PK
        uuid doctor_id FK
        uuid patient_id FK
        varchar owner_id
        varchar booking_code UK
        timestamptz starts_at
        timestamptz ends_at
        varchar status
        integer queue_number
        date queue_date
        varchar booking_source
        boolean is_deleted
    }

    medical_records {
        uuid id PK
        uuid appointment_id UK
        uuid doctor_id FK
        uuid patient_id FK
        text chief_complaint
        jsonb vitals
        text clinical_notes
        text diagnosis
        text treatment_plan
        date follow_up_date
    }

    prescriptions {
        uuid id PK
        uuid appointment_id UK
        uuid doctor_id FK
        varchar diagnosis
        varchar advice
        varchar status
        timestamptz dispensed_at
        uuid dispensed_by FK
    }

    prescription_items {
        uuid id PK
        uuid prescription_id FK
        smallint position
        uuid medicine_id FK
        integer unit_price
        integer quantity
        varchar usage
        smallint days
    }

    medicines {
        uuid id PK
        varchar name
        varchar strength
        varchar unit
        integer price
        integer stock
        integer low_stock_at
        boolean is_active
    }

    stock_movements {
        uuid id PK
        uuid medicine_id FK
        varchar kind
        integer quantity
        integer stock_after
        uuid prescription_id FK
        uuid actor_id FK
    }

    slot_holds {
        uuid id PK
        uuid doctor_id FK
        timestamptz starts_at
        timestamptz ends_at
        varchar holder_token
        uuid user_id FK
        timestamptz expires_at
    }

    notifications {
        uuid id PK
        uuid user_id FK
        varchar kind
        varchar title
        varchar body
        uuid visit_id FK
        boolean is_read
    }

    doctor_reviews {
        uuid id PK
        uuid appointment_id UK
        uuid doctor_id FK
        uuid patient_id FK
        smallint rating
        jsonb tags
        varchar comment
    }

    slot_waitlists {
        uuid id PK
        uuid doctor_id FK
        uuid user_id FK
        date desired_date
        varchar period
        varchar status
        timestamptz notified_at
    }
```

---

## 2. Chi tiết 18 Bảng Dữ liệu & Ràng buộc

### 2.1. Nhóm Tài khoản, Phiên & Hồ sơ Bệnh nhân

| Bảng | Cột chính | Ràng buộc & Index quan trọng |
| --- | --- | --- |
| **`users`** (7 cột) | `id` (PK), `email`, `password_hash`, `full_name`, `role`, `is_active`, `created_at` | `uq_users_email(email)`; `ck_users_role` (`patient`, `receptionist`, `doctor`, `admin`). |
| **`user_sessions`** (4 cột) | `token_hash` (PK, SHA-256 64 ký tự), `user_id` (FK → `users.id`), `created_at`, `expires_at` | `ix_user_sessions_user_id(user_id)`. Xoá toàn bộ theo `user_id` khi khoá tài khoản hoặc đổi mật khẩu. |
| **`patients`** (11 cột) | `id` (PK), `user_id` (FK nullable — `NULL` cho khách walk-in hoặc người thân), `managed_by_user_id` (FK → `users.id`), `relationship`, `full_name`, `date_of_birth`, `gender`, `phone`, `allergies`, `chronic_conditions`, `created_at` | `uq_patients_user_id(user_id)`; `ix_patients_phone(phone)` (tìm nhanh tại quầy); `ix_patients_managed_by_user_id`; `ck_patients_gender` (`male`, `female`, `other`); `ck_patients_relationship` (`parent`, `child`, `spouse`, `sibling`, `other`). |

### 2.2. Nhóm Danh mục Phòng khám & Lịch Bác sĩ

| Bảng | Cột chính | Ràng buộc & Index quan trọng |
| --- | --- | --- |
| **`specialties`** (6 cột) | `id` (PK), `code`, `name`, `description`, `is_active`, `created_at` | `uq_specialties_code(code)`. |
| **`rooms`** (7 cột) | `id` (PK), `code`, `name`, `floor`, `specialty_id` (FK), `is_active`, `created_at` | `uq_rooms_code(code)`; `ck_rooms_floor`. |
| **`doctors`** (17 cột) | `id` (PK), `specialty_id` (FK), `user_id` (FK), `full_name`, `title`, `room`, `room_id` (FK), `slot_minutes`, `consultation_fee`, `experience_years`, `bio`, `languages`, `accepts_insurance`, `avatar_url`, `is_active`, `removed_at`, `created_at` | `uq_doctors_user_id(user_id)`; `ix_doctors_room_id(room_id)`; `ck_doctors_slot_minutes`, `ck_doctors_consultation_fee`, `ck_doctors_experience_years`. |
| **`doctor_schedules`** (5 cột) | `id` (PK), `doctor_id` (FK), `weekday` (0–6), `start_minute`, `end_minute` | `uq_doctor_schedules_start`; `ck_doctor_schedules_weekday`; `ck_doctor_schedules_minutes`. |
| **`doctor_time_off`** (6 cột) | `id` (PK), `doctor_id` (FK), `starts_at`, `ends_at`, `reason`, `created_at` | `ix_doctor_time_off_doctor_starts_at(doctor_id, starts_at)`; `ck_doctor_time_off_range` (`ends_at > starts_at`). |

### 2.3. Nhóm Đặt lịch, Hàng đợi & Hồ sơ Khám (EMR)

| Bảng | Cột chính | Ràng buộc & Index quan trọng |
| --- | --- | --- |
| **`appointments`** (23 cột) | `id` (PK), `customer_name`, `owner_id` (nullable cho walk-in), `owner_access_enabled`, `doctor_id` (FK), `patient_id` (FK), `starts_at`, `ends_at`, `reason`, `booking_code`, `status`, `is_deleted`, `created_at`, `checked_in_at`, `started_at`, `completed_at`, `queue_number`, `queue_date`, `booking_source`, `cancelled_at`, `cancelled_by`, `cancel_reason`, `deleted_at` | **Partial unique index** `uq_appointments_active_starts_at(doctor_id, starts_at)` (chống double-booking cho lịch chưa huỷ/chưa xoá mềm); `uq_appointments_booking_code`; `uq_appointment_doctor_queue_day(doctor_id, queue_date, queue_number)`; `ix_appointments_doctor_status_starts_at`; `ix_appointments_status_ends_at`; `ck_appointments_status` (`booked`, `checked_in`, `in_progress`, `completed`, `no_show`, `cancelled`); `ck_appointments_booking_source` (`online`, `walk_in`); `ck_appointments_cancelled_by`. |
| **`medical_records`** (12 cột) | `id` (PK), `appointment_id` (FK, UNIQUE), `doctor_id` (FK), `patient_id` (FK), `chief_complaint`, `vitals` (`JSONB`: `blood_pressure`, `heart_rate`, `temperature`, `weight_kg`, `height_cm`, `spo2`), `clinical_notes`, `diagnosis`, `treatment_plan`, `follow_up_date`, `created_at`, `updated_at` | `uq_medical_records_appointment_id(appointment_id)` bảo đảm quan hệ 1–1 chặt với `appointments`. |

### 2.4. Nhóm Nhà thuốc & Đơn thuốc

| Bảng | Cột chính | Ràng buộc & Index quan trọng |
| --- | --- | --- |
| **`medicines`** (9 cột) | `id` (PK), `name`, `strength`, `unit`, `price`, `stock`, `low_stock_at`, `is_active`, `created_at` | `uq_medicines_name_strength`; `ck_medicines_price` (≥ 0), `ck_medicines_stock` (≥ 0), `ck_medicines_low_stock_at` (≥ 0). |
| **`prescriptions`** (10 cột) | `id` (PK), `appointment_id` (FK, UNIQUE), `doctor_id` (FK), `diagnosis`, `advice`, `status`, `created_at`, `updated_at`, `dispensed_at`, `dispensed_by` (FK → `users.id`) | `uq_prescriptions_appointment_id`; `ix_prescriptions_status_created_at`; `ck_prescriptions_status` (`pending`, `dispensed`). |
| **`prescription_items`** (11 cột) | `id` (PK), `prescription_id` (FK), `position`, `medicine_id` (FK), `medicine_name`, `strength`, `unit`, `unit_price`, `quantity`, `usage`, `days` | `uq_prescription_items_medicine(prescription_id, medicine_id)`; lưu snapshot tên/hàm lượng/đơn giá tại thời điểm kê để lịch sử đơn thuốc không biến dạng khi giá thuốc thay đổi. |
| **`stock_movements`** (9 cột) | `id` (PK), `medicine_id` (FK), `kind`, `quantity`, `stock_after`, `note`, `prescription_id` (FK), `actor_id` (FK → `users.id`), `created_at` | Sổ cái kiểm toán bất biến cho mọi biến động kho (`import`, `dispense`, `adjust`); `ix_stock_movements_medicine_id_created_at`, `ix_stock_movements_prescription_id`; `ck_stock_movements_stock_after` (≥ 0). |

### 2.5. Nhóm Trải nghiệm Thời gian thực & Tương tác Bệnh nhân

| Bảng | Cột chính | Ràng buộc & Index quan trọng |
| --- | --- | --- |
| **`slot_holds`** (8 cột) | `id` (PK), `doctor_id` (FK), `starts_at`, `ends_at`, `holder_token`, `user_id` (FK nullable), `expires_at`, `created_at` | `ix_slot_holds_doctor_starts_at`, `ix_slot_holds_expires_at`. Dọn bản ghi hết hạn trước mỗi thao tác giữ/đặt lịch. |
| **`notifications`** (8 cột) | `id` (PK), `user_id` (FK), `kind`, `title`, `body`, `visit_id` (FK nullable), `is_read`, `created_at` | `ix_notifications_user_read_created(user_id, is_read, created_at)` tối ưu chuông thông báo và đếm chưa đọc. |
| **`doctor_reviews`** (8 cột) | `id` (PK), `appointment_id` (FK, UNIQUE), `doctor_id` (FK), `patient_id` (FK), `rating` (1–5), `tags` (`JSONB`), `comment`, `created_at` | `uq_doctor_reviews_appointment_id`; `ix_doctor_reviews_doctor_created`; `ck_doctor_reviews_rating` (`1 <= rating <= 5`). |
| **`slot_waitlists`** (8 cột) | `id` (PK), `doctor_id` (FK), `user_id` (FK), `desired_date`, `period`, `status`, `created_at`, `notified_at` | `ix_slot_waitlists_doctor_date_status`, `ix_slot_waitlists_user_status`; `ck_slot_waitlists_period` (`any`, `morning`, `afternoon`); `ck_slot_waitlists_status` (`waiting`, `notified`, `cancelled`). |

---

## 3. Lịch sử 13 Bản Alembic Migration (`0001..0013`)

Mọi migration đều hỗ trợ đầy đủ `upgrade()` và `downgrade()` và tuân thủ chính sách tương thích
ngược ([migration-policy.md](../releases/migration-policy.md)):

| Revision | Tên file | Nội dung thay đổi schema |
| --- | --- | --- |
| `20261007_0001` | `create_appointments.py` | Bảng `appointments` nền tảng + partial unique index chống trùng slot |
| `20261109_0002` | `add_soft_delete_and_owner.py` | Thêm `owner_id`, `is_deleted`, `deleted_at` cho xoá mềm & định danh |
| `20261109_0003` | `quarantine_existing_ownership.py` | Thêm `owner_access_enabled` để cách ly dữ liệu cũ không có chủ |
| `20261210_0004` | `add_clinic_and_accounts.py` | Thêm `users`, `user_sessions`, `patients`, `specialties`, `doctors`, `doctor_schedules`, `doctor_time_off` và mở rộng `appointments` |
| `20261213_0005` | `add_clinic_specialties.py` | Nạp danh mục chuyên khoa chuẩn ban đầu |
| `20261215_0006` | `add_doctor_removed_at.py` | Thêm `doctors.removed_at` cho ngừng công tác an toàn giữ lịch sử |
| `20261216_0007` | `add_visit_cancel_reason.py` | Thêm `appointments.cancel_reason` khi huỷ lịch |
| `20261216_0008` | `add_rooms.py` | Thêm bảng `rooms` và khóa ngoại `doctors.room_id` |
| `20261216_0009` | `add_pharmacy.py` | Thêm `medicines` và sổ cái `stock_movements` |
| `20261216_0010` | `add_prescriptions.py` | Thêm `prescriptions` và `prescription_items` |
| `20261218_0011` | `add_emr_queue_walkin.py` | Thêm `in_progress`, `queue_number`, `queue_date`, `started_at`, `booking_source`, `patients.allergies`/`chronic_conditions`, nullable `owner_id`/`user_id` và bảng `medical_records` |
| `20261224_0012` | `add_slot_holds_and_notifications.py` | Thêm bảng `slot_holds` (giữ chỗ 5 phút) và `notifications` (thông báo in-app) |
| `20261224_0013` | `add_patient_booking_experience.py` | Mở rộng hồ sơ chuyên môn `doctors` (giá khám, kinh nghiệm, bio, BHYT, ngôn ngữ, avatar), hồ sơ người thân trên `patients`, bảng `doctor_reviews` và `slot_waitlists` |
