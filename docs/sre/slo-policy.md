# Chính sách SLI, SLO & Error Budget — Booking API

- **Phạm vi áp dụng:** Dịch vụ `booking-api` (`service_name="booking-api"`)
- **Cửa sổ tuân thủ (Compliance Window):** 30 ngày trượt (`30d`)
- **Tài liệu quy tắc cảnh báo:** [`deploy/observability/prometheus/rules/booking-alerts.yml`](../../deploy/observability/prometheus/rules/booking-alerts.yml)

## 1. Định nghĩa SLI & SLO Target

| Chỉ số | Định nghĩa SLI | SLO Target (30 ngày) | Error Budget (30 ngày) |
| :--- | :--- | :--- | :--- |
| **Availability (5xx-free)** | Tỷ lệ HTTP request không trả `5xx` trên tổng HTTP request hợp lệ từ OTel metric `http_server_duration_milliseconds_count{service_name="booking-api"}` | **99.0%** | **1.0%** (`0.01`) |
| **Latency (p95)** | Độ trễ phân vị 95 (`p95`) tính trên cửa sổ 5 phút từ `http_server_duration_milliseconds_bucket` | **p95 < 500 ms** | Cảnh báo khi vi phạm liên tục ≥ 5 phút với ≥ 100 requests |
| **External Readiness** | Tỷ lệ thăm dò thành công `probe_success{job="booking-api-readiness"}` qua Blackbox Exporter | **> 99.0%** | Cảnh báo `ApiProbeDown` khi `probe_success == 0` liên tục 1 phút |

## 2. Công thức Error Budget & Multi-Burn-Rate (Google SRE Workbook)

Với SLO Availability `99.0%` (`error_budget = 1 - 0.99 = 0.01`):

$$\text{Burn Rate} = \frac{\text{Observed 5xx Ratio}}{0.01}$$

| Alert Rule | Mức độ | Burn Rate | Ngưỡng 5xx Ratio | Cửa sổ dài & ngắn | Thời gian giữ (`for`) | Ý nghĩa tiêu thụ ngân sách |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `ErrorBudgetBurnRateCritical1h` | `critical` (Page) | **14.4x** | `> 14.4%` (`0.144`) | `1h` & `5m` | `2m` | Cạn 2% ngân sách 30 ngày trong 1 giờ |
| `ErrorBudgetBurnRateCritical6h` | `critical` (Page) | **6x** | `> 6.0%` (`0.06`) | `6h` & `30m` | `5m` | Cạn 5% ngân sách 30 ngày trong 6 giờ |
| `ErrorBudgetBurnRateWarning3d` | `warning` (Ticket) | **1x** | `> 1.0%` (`0.01`) | `3d` & `6h` | `1h` | Cạn 10% ngân sách 30 ngày trong 3 ngày |
| `HighErrorRate` *(legacy/E11)* | `critical` (Page) | — | `> 5.0%` (`0.05`) | `1m` (≥ 100 req) | `2m` | Phát hiện nhanh sự cố tăng 5xx đột biến trong lab/drill |
| `ApiProbeDown` *(E16)* | `critical` (Page) | — | `probe_success == 0` | tức thời | `1m` | Phát hiện API chết kể cả khi không có HTTP metric |

## 3. Xử lý Zero-Traffic & Mất Metric

- Tất cả recording rule tỷ lệ lỗi (`booking:http_5xx_ratio:rate5m`, `rate30m`, `rate1h`, `rate6h`, `rate3d`) đều ràng buộc mẫu số `sum(rate(...)) > 0` để tránh chia cho 0 (`NaN`) khi không có lưu lượng.
- Mỗi alert burn-rate đều có thêm điều kiện lưu lượng tối thiểu (`increase(...[window]) >= N`) để không tạo cảnh báo giả khi traffic quá thấp.
- Trường hợp dịch vụ chết hoàn toàn (mất metric HTTP) được phát hiện độc lập bởi `ApiProbeDown` thông qua Blackbox Exporter.

## 4. Giới hạn kiểm chứng trong phạm vi Lab

- Drill E11 trên Docker Observability stack cô lập xác minh thực tế pipeline thu thập metric, trạng thái scrape `up`, và chu kỳ `inactive -> pending -> firing -> resolved` của `HighErrorRate` (`for: 2m`).
- Các cửa sổ dài (`6h`, `3d`) được kiểm chứng bằng unit test quy tắc (`promtool test rules`), **chưa** kiểm chứng thực tế liên tục 72 giờ trong phạm vi lab.
