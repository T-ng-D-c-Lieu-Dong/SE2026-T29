# Releases — Quản lý Phiên bản và Triển khai

Thư mục này chứa tài liệu và quy định liên quan đến quy trình phát hành (release), triển khai (deploy), tương thích cơ sở dữ liệu và khôi phục sự cố (rollback) của hệ thống Booking Service.

## Tài liệu trong mục này

- [Quy trình Release và Deploy (release-process.md)](release-process.md): Hướng dẫn chi tiết về cấu trúc manifest, cấu hình `BOOKING_STATE_DIR`, luồng deploy/rollback, và tệp kiểm toán lịch sử `history.json`.
- [Chính sách Migration tương thích Rollback (migration-policy.md)](migration-policy.md): Nguyên tắc thiết kế schema theo mô hình Expand / Contract, đảm bảo an toàn dữ liệu trong cửa sổ rollback.
- [Manifest tham chiếu v0.1.0 (v0.1.0.json)](v0.1.0.json): Tệp release manifest mẫu cho phiên bản v0.1.0.
- [Release drill và fault config](drill-release.md): Workflow k6 trên demo, fault có thời hạn
  trong manifest, duyệt deploy và khôi phục cấu hình khi rollback.

## Đồng bộ phát hành `v0.3.0+` (Clinic, Auth & Rate Limit)

- **Migration mới nhất:** `20261210_0004` (`20261210_0004_add_clinic_and_accounts.py`).
- **Release manifest:** Manifest của bản phát hành có digest GHCR thật được sinh tự động bởi
  workflow `.github/workflows/release.yml` khi đẩy tag (không điền digest thủ công).
- **Smoke test sau deploy:** `scripts/smoke_test.py` mặc định kiểm tra thêm `/api/specialties`,
  `/api/doctors`, `/api/doctors/{id}/slots` và hỗ trợ `--patient-email` / `--patient-password`
  để kiểm tra `/api/auth/login` → `/api/visits`.
- **Đối soát toàn vẹn dữ liệu:** `scripts/booking_integrity.py` hỗ trợ `--patient-email` và
  `--patient-password` để snapshot/verify cả lịch khám của bệnh nhân qua `/api/visits`.
