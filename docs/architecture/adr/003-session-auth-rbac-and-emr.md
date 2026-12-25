# ADR-003 — Xác thực Phiên Cookie `HttpOnly`, Phân quyền 4 Vai trò (RBAC) & Cách ly Dữ liệu Lâm sàng

- Ngày: 25/12/2026
- Trạng thái: **Accepted** — thay thế phạm vi danh tính trình duyệt của
  [ADR-002](002-caller-identity-at-the-edge.md) cho toàn bộ luồng Phòng khám (`/api/auth/*`,
  `/api/visits/*`, `/api/staff/*`, `/api/doctor/*`, `/api/admin/*`), đồng thời giữ tương thích
  ngược `/api/appointments` (`X-User-Id`) cho smoke test và load test SRE.
- Phạm vi: xác thực tài khoản, quản lý phiên, chống CSRF cross-site, phân quyền RBAC 4 vai trò và
  bảo vệ quyền riêng tư hồ sơ khám (EMR) / đơn thuốc.

## Context

Khi hệ thống mở rộng từ bài toán đặt lịch 1 phòng dùng chung sang **Hệ thống Phòng khám Đa khoa
đầy đủ** (bệnh nhân đặt hộ người thân, lễ tân tiếp đón & walk-in, bác sĩ ghi EMR & kê đơn, quản
trị vận hành kho thuốc & phát thuốc):

1. Định danh `X-User-Id` lưu trong `localStorage` của ADR-002 không phải bằng chứng xác thực và
   không thể phân vai trò (`patient`, `receptionist`, `doctor`, `admin`) hay thu hồi phiên tức thì.
2. Dữ liệu y tế mới phát sinh (lý do khám, tiền sử dị ứng, bệnh nền, sinh hiệu EMR, chẩn đoán,
   đơn thuốc) mang tính nhạy cảm cao, đòi hỏi tách biệt nghiêm ngặt giữa thông tin hành chính (Lễ
   tân) và thông tin lâm sàng (Bác sĩ) cũng như chống truy cập chéo (IDOR).
3. Công cụ SRE hiện có (`scripts/smoke_test.py`, `scripts/booking_integrity.py`, `loadtest/`) vẫn
   cần tiếp tục hoạt động mà không gãy pipeline CI/CD và diễn tập sự cố.

## Decision

1. **Cookie phiên `HttpOnly` lưu trên server (`user_sessions`):**
   - Đăng nhập/đăng ký cấp token ngẫu nhiên qua cookie `booking_session` (`HttpOnly`, `SameSite`,
     `Secure` cấu hình được qua `BOOKING_SESSION_COOKIE_SECURE`), lưu trong DB dưới dạng `SHA-256`
     `token_hash` kèm `expires_at` (`BOOKING_SESSION_TTL_HOURS`, mặc định 12 giờ).
   - JavaScript phía trình duyệt không đọc được token phiên (chống đánh cắp phiên qua XSS, kết hợp
     CSP `script-src 'self'`).
2. **Bảo vệ ghi khác nguồn (`CrossSiteWriteGuard`):**
   - Middleware kiểm tra `Origin`/`Referer`/`Sec-Fetch-Site` cho mọi method ghi trước khi vào
     router và trả `403` cho request cross-site giả mạo.
3. **Thu hồi phiên tức thì (Immediate Session Revocation):**
   - `get_current_user` kiểm tra `user.is_active is True` trên mọi request.
   - Khoá tài khoản bệnh nhân/nhân sự hoặc đổi mật khẩu xoá toàn bộ `user_sessions` cũ trong cùng
     transaction PostgreSQL.
4. **Phân quyền 4 vai trò + Cách ly dữ liệu (RBAC & Privacy Isolation):**
   - `patient`: chỉ truy cập lịch, EMR (`completed`), đơn thuốc, hồ sơ người thân và danh sách chờ
     do chính mình sở hữu.
   - `receptionist`: check-in, `no_show`, đặt walk-in; API tuyệt đối lược bỏ `reason`, `allergies`,
     `chronic_conditions`, `medical_record`, `prescription`.
   - `doctor`: chỉ đọc/ghi EMR, kê đơn và xem lịch sử bệnh nhân thuộc ca khám do chính bác sĩ phụ
     trách (chặn IDOR chéo bác sĩ `403`); ẩn SĐT bệnh nhân trên hàng đợi/lịch sử.
   - `admin`: toàn quyền vận hành danh mục, nhân sự, kho thuốc và phát thuốc.
   - Tra cứu công khai (`POST /api/public/visits/lookup`) chỉ trả phiếu check-in khi khớp đồng thời
     `booking_code` + `phone`, không lộ dữ liệu lâm sàng.
5. **Tách biệt định danh cũ (`X-User-Id`):**
   - `/api/appointments` vẫn phục vụ smoke test/loadtest với `X-User-Id`, nhưng **từ chối (`401`)**
     mọi header giả mạo tiền tố tài khoản thật (`user:<uuid>`).

## Alternatives

| Phương án | Lợi ích | Nhược điểm / Lý do không chọn |
| --- | --- | --- |
| JWT stateless lưu ở `localStorage` | Không cần bảng session | Không thu hồi tức thì khi Admin khoá tài khoản hay đổi mật khẩu; dễ bị đọc nếu dính XSS |
| External IdP / OIDC (`oauth2-proxy`, Keycloak) | Chuẩn doanh nghiệp lớn | Tăng nặng hạ tầng vận hành trên single-VM lab; khó mô hình hóa quan hệ chặt giữa `User`, `Doctor`, `Patient` và walk-in không có tài khoản |
| **Cookie phiên `HttpOnly` + `user_sessions` trong PostgreSQL (Đã chọn)** | Thu hồi tức thì trong cùng transaction ACID, không thêm dịch vụ runtime, tương thích hoàn toàn với CSP nghiêm ngặt | Mỗi request xác thực tốn 1 lookup nhẹ trên PK `token_hash` (đã tối ưu bằng index PK, p95 vẫn ~35 ms) |

## Consequences

- **Tích cực:** Đạt kiểm soát truy cập thật cho 4 vai trò; khoá tài khoản và đổi mật khẩu có hiệu
  lực ngay lập tức; giữ 100% tương thích ngược cho toàn bộ công cụ SRE/smoke test.
- **Đánh đổi:** Cần duy trì `CrossSiteWriteGuard` và tách route hash giữa Cổng Bệnh nhân, Doctor
  Portal (`#/kham-benh`) và Admin (`#/bac-si`).

## Validation

- Backend integration tests (`test_auth_and_clinic_api.py`, `test_p0_clinic_ops.py`,
  `test_patient_experience_api.py`): kiểm chứng chống IDOR giữa bác sĩ A/B, chống IDOR bệnh nhân,
  ẩn trường nhạy cảm với Lễ tân, thu hồi phiên khi khoá tài khoản và khi đổi mật khẩu, chặn giả mạo
  `X-User-Id: user:<id>`.
- Playwright E2E (`auth.spec.ts`, `admin-patients.spec.ts`, `doctor-visit.spec.ts`,
  `admin-prescriptions.spec.ts`): xác nhận `document.cookie` không chứa `booking_session`, khoá tài
  khoản làm bệnh nhân bị đăng xuất ngay khi reload.

## Khi xem lại quyết định

Xem lại khi hệ thống mở rộng sang nhiều phòng khám/chuỗi cơ sở cần SSO tập trung (OIDC/SAML) hoặc
ứng dụng di động native (cần thêm OAuth2 Authorization Code + PKCE).
