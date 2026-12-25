# Releases — Quản lý Phiên bản và Triển khai

Thư mục này chứa tài liệu và quy định liên quan đến quy trình phát hành (release), triển khai (deploy), tương thích cơ sở dữ liệu và khôi phục sự cố (rollback) của hệ thống Booking Service.

## Tài liệu trong mục này

- [Quy trình Release và Deploy (release-process.md)](release-process.md): Hướng dẫn chi tiết về cấu trúc manifest, cấu hình `BOOKING_STATE_DIR`, luồng deploy/rollback, và tệp kiểm toán lịch sử `history.json`.
- [Chính sách Migration tương thích Rollback (migration-policy.md)](migration-policy.md): Nguyên tắc thiết kế schema theo mô hình Expand / Contract, đảm bảo an toàn dữ liệu trong cửa sổ rollback.
- [Manifest tham chiếu v0.1.0 (v0.1.0.json)](v0.1.0.json): Tệp release manifest mẫu cho phiên bản v0.1.0.
- [Release drill và fault config](drill-release.md): Workflow k6 trên demo, fault có thời hạn
  trong manifest, duyệt deploy và khôi phục cấu hình khi rollback.

## Khả năng truy vết của manifest

Đối chiếu ngày 12/12/2026 giữa `commit_sha` trong từng manifest, lịch sử git và tag trên
remote. Digest image chưa được đối chiếu với GHCR.

| Manifest | Commit SHA có trong git | Tag trên remote | Ghi chú |
| --- | --- | --- | --- |
| [`v0.1.0.json`](v0.1.0.json) | Có (`e0426ba`) | Không có `v0.1.0` | Manifest tham chiếu |
| [`v0.2.1.json`](v0.2.1.json) | Có (`8e9af63`) | `v0.2.1` trỏ đúng commit này | Đích rollback trong diễn tập |
| [`v0.2.0-drill.json`](v0.2.0-drill.json) | **Không** (`d2dffaf000…000`) | Không có `v0.2.0-drill` | Dùng trong diễn tập 23/11 |
| [`v1.0.0.json`](v1.0.0.json) | **Không** (`61c190a…`) | Không có `v1.0.0` | [Release notes v1.0.0](release-notes-v1.0.0.md) dựa vào manifest này |

Tag `v0.3.0` có trên remote nhưng chưa có manifest trong thư mục này. Ghi chú để ở đây thay vì
trong file JSON, vì manifest phải đúng schema của `scripts/release_manifest.py` (unit test đọc
`v0.1.0.json` và `v0.2.1.json`). Khi có release thật, thay manifest bằng artifact
`release-manifest-<tag>` do workflow `release.yml` sinh ra.

## Đồng bộ phát hành sau `v0.3.0` (Clinic, Doctor Portal/EMR, Auth & Rate Limit)

- **Migration mới nhất:** `20261224_0013` (`20261224_0013_add_patient_booking_experience.py`,
  tiếp nối `20261216_0010_add_prescriptions.py`, `20261218_0011_add_emr_queue_walkin.py` và
  `20261224_0012_add_slot_holds_and_notifications.py`).
- **Smoke test sau deploy:** `scripts/smoke_test.py` mặc định kiểm tra thêm `/api/specialties`,
  `/api/doctors`, `/api/doctors/directory`, `/api/clinic/live-status`, `/api/doctors/{id}/slots`
  và hỗ trợ `--patient-email` / `--patient-password` để kiểm tra `/api/auth/login` → `/api/visits`.
- **Đối soát toàn vẹn dữ liệu:** `scripts/booking_integrity.py` hỗ trợ `--patient-email` và
  `--patient-password` để snapshot/verify cả lịch khám của bệnh nhân qua `/api/visits`.
- **Pre-release Preflight:** `python3 -m scripts.sre_cli --state-dir deploy preflight --target compose|eks`
  kiểm tra khóa triển khai, manifest và điều kiện sẵn sàng trước khi phát hành.
