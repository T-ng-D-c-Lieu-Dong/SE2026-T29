# Example & Historical Drill Manifests

Thư mục này lưu các tệp manifest **mẫu / lịch sử diễn tập** dùng cho tài liệu và thử nghiệm cục bộ.
Các tệp trong thư mục này **không** được dùng làm release artifact chính thức trên production:

- `v0.2.0-drill.json`: Manifest lịch sử gắn cấu hình fault injection (`BOOKING_FAULT_MODE=error`, `rate=0.2`)
  dùng trong tài liệu diễn tập ngày 23/11/2026 (`commit_sha` giữ nguyên trạng thái lịch sử để truy vết,
  không khớp commit thật trong git).

Mọi release chính thức tại `docs/releases/*.json` đều phải vượt qua cổng kiểm định bắt buộc
`python3 -m scripts.validate_manifests --manifests-dir docs/releases`.
