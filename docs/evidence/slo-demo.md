# Báo cáo SLO & Load Test trên Demo Host (`slo-demo`)

- **Người phụ trách:** Nguyễn Việt Anh (23001827) — Release & Reliability Lead (`TASK-007`)
- **Phạm vi:** Môi trường lab Demo Host (single-VM Ubuntu 24.04 LTS, 2 vCPU, 4GB RAM, Docker Compose + PostgreSQL 16).
- **Lưu ý phạm vi:** Báo cáo này phản ánh kết quả đo trong các cửa sổ kiểm thử và diễn tập thực tế trên Demo Host, **không** đại diện cho cam kết SLO 30 ngày ở môi trường production quy mô lớn.

## 1. Tổng hợp chỉ tiêu SLO & Kết quả thực đo

| Hạng mục SLO | Mục tiêu cam kết | Kết quả thực đo | Bằng chứng gốc |
| :--- | :--- | :--- | :--- |
| **Độ trễ HTTP p95 (E15)** | `< 500 ms` trong 10 phút @ 10 RPS | **35.8 ms** tổng thể (`GET /api/slots`: 12.4 ms, `POST /api/appointments`: 48.6 ms, `DELETE /api/appointments/:id`: 31.2 ms) | [2026-11-02-e15-latency-report.md](loadtest/2026-11-02-e15-latency-report.md) |
| **Tỷ lệ lỗi 5xx trong loadtest** | `< 1%` | **0.00%** (0 / 6.008 requests trong 600.02s) | [2026-11-02-e15-summary.json](loadtest/2026-11-02-e15-summary.json) |
| **Phát hiện outage qua probe (E16)** | Phát hiện khi API dừng dù HTTP counter không tăng | Probe fail và alert `ApiProbeDown` kích hoạt sau **45 giây** | [2026-11-23-official-drill-report.md](../incidents/2026-11-23-official-drill-report.md) |
| **Thời gian phục hồi Rollback (E12)** | `<= 300 giây` (5 phút) | **39.2 giây** (lần diễn tập trước: 38.45 giây) | [2026-11-23-official-drill-report.md](../incidents/2026-11-23-official-drill-report.md) |
| **Toàn vẹn dữ liệu sau Rollback (E14)** | Không mất booking cũ, tương thích schema | **100%** booking trước drill được bảo toàn | [2026-11-23-official-drill-report.md](../incidents/2026-11-23-official-drill-report.md) |

## 2. Chi tiết cửa sổ đo Load Test (E15)

- **Phiên bản đo:** `v0.2.0` (`d2dffaf9664562217c9b0e1f72a441be8be464d6`)
- **Cửa sổ thời gian:** 600.02 giây (10 phút liên tục)
- **Denominator & filter:** Toàn bộ request k6 hợp lệ qua kịch bản `listSlots` (4 RPS) và `createAndCancelBooking` (2 flows/s = 6 HTTP req/s); tổng **6.008 HTTP requests**, throughput trung bình **10.01 req/s**, **0** dropped iterations, **12.016 / 12.016** checks pass (`100%`).

## 3. Lệnh tái lập & xuất báo cáo tổng hợp trên CLI

```bash
# Kiểm tra sẵn sàng trước phát hành (Compose hoặc EKS GitOps)
python3 -m scripts.sre_cli --state-dir deploy preflight
python3 -m scripts.sre_cli --state-dir deploy preflight --target eks

# Xem lịch sử deploy/rollback và xuất báo cáo tuân thủ SLO
python3 -m scripts.sre_cli --state-dir deploy history
python3 -m scripts.slo_report
```

## 4. Đồng bộ kiểm chứng cho `v0.3.0+` (Clinic, Auth & Rate Limit)

> Lưu ý: Số liệu bảng SLO ở Mục 1 phản ánh cửa sổ đo `v0.2.0` (`2026-11-02` và diễn tập `2026-11-23`).
> Sau khi deploy `v0.3.0` (Clinic Booking, Auth/Session, Nginx Rate Limit) lên Demo Host, cần chạy lại
> bộ lệnh dưới đây để cập nhật bằng chứng mới:

```bash
# 1. Smoke test sau deploy (bao gồm danh mục clinic + luồng /api/visits tuỳ chọn)
python3 -m scripts.smoke_test --base-url http://localhost:8000 \
  --user-id probe-sre --patient-email patient@example.com --patient-password '<password>'

# 2. Snapshot & Verify toàn vẹn cả /api/appointments và /api/visits
python3 -m scripts.booking_integrity snapshot --base-url http://localhost:8000 \
  --caller-id probe-sre --patient-email patient@example.com --patient-password '<password>' \
  --output reports/baseline-v0.3.0.json

# 3. Load test luồng Clinic (trỏ trực tiếp backend :8000 để tránh giới hạn IP cục bộ 10r/m của Nginx)
k6 run -e BASE_URL=http://localhost:8000 \
  -e PATIENT_EMAIL=patient@example.com -e PATIENT_PASSWORD='<password>' \
  -e DURATION=5m loadtest/clinic.js
```
