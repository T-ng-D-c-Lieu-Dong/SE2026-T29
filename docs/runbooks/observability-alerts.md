# Runbook — Booking API Observability & Multi-Burn-Rate Alerts

Runbook 1:1 cho toàn bộ 6 cảnh báo trong [`deploy/observability/prometheus/rules/booking-alerts.yml`](../../deploy/observability/prometheus/rules/booking-alerts.yml). Mọi lệnh chẩn đoán dưới đây đã được kiểm chứng cú pháp thực tế.

---

## HighErrorRate

1. **Triệu chứng & SLO impact:** Tỷ lệ HTTP 5xx vượt 5% trên tối thiểu 100 request trong cửa sổ 1 phút, kéo dài liên tục `for: 2m` (nguy cơ cạn kiệt Error Budget 30 ngày nếu không xử lý).
2. **Lệnh chẩn đoán:**
   ```bash
   python3 -m scripts.sre_cli --state-dir deploy status
   python3 -m scripts.sre_cli --state-dir deploy history --limit 5
   ```
3. **Giảm nhẹ / Rollback:** Nếu vừa triển khai bản mới hoặc bật fault injection, thực thi rollback về manifest lành gần nhất:
   ```bash
   python3 -m scripts.sre_cli --state-dir deploy rollback --dry-run
   python3 -m scripts.rollback --state-dir deploy --verify-slo
   ```
4. **Xác minh phục hồi:** Chạy smoke test và kiểm tra `HighErrorRate` chuyển về `resolved` trên Prometheus:
   ```bash
   python3 -m scripts.sre_cli --base-url http://localhost:8000 health
   ```
5. **Leo thang (Escalation):** Nếu lỗi vẫn tiếp diễn sau rollback (> 5 phút), leo thang ngay cho Backend Owner (Phạm Minh Cương) và Incident Commander (Nguyễn Việt Anh) kèm Trace ID mẫu từ Tempo/Loki.

---

## ErrorBudgetBurnRateCritical1h

1. **Triệu chứng & SLO impact:** Tốc độ đốt Error Budget đạt **14.4x** (`> 14.4%` lỗi 5xx đồng thời trên cửa sổ `1h` và `5m`, tối thiểu 20 requests, `for: 2m`). Tiếp diễn sẽ đốt hết 2% ngân sách 30 ngày chỉ trong 1 giờ.
2. **Lệnh chẩn đoán:**
   ```bash
   python3 -m scripts.sre_cli --state-dir deploy status
   python3 -m scripts.sre_cli budget --total 1000 --errors 150 --window-hours 1
   ```
3. **Giảm nhẹ / Rollback:** Đóng băng mọi phát hành mới (Error Budget Gate tự chặn) và rollback khẩn cấp về manifest trước đó:
   ```bash
   python3 -m scripts.rollback --state-dir deploy --verify-slo
   ```
4. **Xác minh phục hồi:** Chạy `python3 -m scripts.sre_cli --base-url http://localhost:8000 health` và xác nhận 5xx ratio cửa sổ `5m` giảm dưới `1%`.
5. **Leo thang (Escalation):** Kích hoạt SEV-1, triệu tập Incident Commander (SRE) + Backend Lead + DevOps Lead.

---

## ErrorBudgetBurnRateCritical6h

1. **Triệu chứng & SLO impact:** Tốc độ đốt Error Budget duy trì **6x** (`> 6.0%` lỗi 5xx đồng thời trên cửa sổ `6h` và `30m`, tối thiểu 50 requests, `for: 5m`). Tiêu thụ 5% ngân sách 30 ngày trong 6 giờ.
2. **Lệnh chẩn đoán:**
   ```bash
   python3 -m scripts.sre_cli --state-dir deploy history --limit 10
   python3 -m scripts.sre_cli budget --total 1000 --errors 65 --window-hours 6
   ```
3. **Giảm nhẹ / Rollback:** Kiểm tra các thay đổi gần đây trong 6 giờ qua; rollback nếu lỗi xuất hiện sau đợt phát hành mới hoặc tắt tính năng/fault gây lỗi.
4. **Xác minh phục hồi:** Xác nhận `booking:http_5xx_ratio:rate30m < 0.01` và smoke test pass (`python3 -m scripts.sre_cli --base-url http://localhost:8000 health`).
5. **Leo thang (Escalation):** Nếu lỗi bắt nguồn từ DB hoặc hạ tầng, leo thang sang DevOps (Nguyễn Mai Hoàng Anh) và Backend Lead để phân tích nguyên nhân gốc.

---

## ErrorBudgetBurnRateWarning3d

1. **Triệu chứng & SLO impact:** Tốc độ đốt Error Budget ở mức **1x** (`> 1.0%` lỗi 5xx trên cửa sổ `3d` và `6h`, tối thiểu 100 requests, `for: 1h`). Mức độ Ticket (Warning), báo hiệu rò rỉ độ tin cậy kéo dài có thể làm cạn ngân sách cuối chu kỳ 30 ngày.
2. **Lệnh chẩn đoán:**
   ```bash
   python3 -m scripts.sre_cli stats
   python3 -m scripts.sre_cli dora
   ```
3. **Giảm nhẹ / Rollback:** Không bắt buộc rollback khẩn cấp trong đêm; tạo ticket khắc phục ưu tiên cao trong sprint và rà soát log lỗi lặp lại trên Loki.
4. **Xác minh phục hồi:** Theo dõi `booking:http_5xx_ratio:rate6h` hạ xuống `< 0.01` sau khi triển khai bản vá.
5. **Leo thang (Escalation):** Nếu xu hướng tăng lên ngưỡng `6x` hoặc `14.4x`, nâng mức xử lý theo runbook Critical tương ứng.

---

## ApiProbeDown

1. **Triệu chứng & SLO impact:** Blackbox Exporter bên ngoài ghi nhận `probe_success{job="booking-api-readiness"} == 0` liên tục `for: 1m`. Cảnh báo này vẫn hoạt động ngay cả khi API chết hoàn toàn không gửi HTTP metric.
2. **Lệnh chẩn đoán:**
   ```bash
   python3 -m scripts.sre_cli --state-dir deploy doctor
   python3 -m scripts.sre_cli --base-url http://localhost:8000 health
   ```
3. **Giảm nhẹ / Rollback:** Kiểm tra container `db`, `backend`, `web`; khởi động lại dịch vụ phụ thuộc bị dừng hoặc rollback về bản ổn định trước đó nếu container crash-loop.
4. **Xác minh phục hồi:** Xác nhận `/health/ready` trả `200 OK`, `probe_success == 1` và `ApiProbeDown` chuyển về `resolved`.
5. **Leo thang (Escalation):** Nếu PostgreSQL hỏng dữ liệu không lên được, chuyển sang quy trình khôi phục thảm họa tại [`docs/runbooks/disaster-recovery.md`](disaster-recovery.md) và gọi Incident Commander.

---

## HighLatencyP95

1. **Triệu chứng & SLO impact:** Độ trễ `p95` của ít nhất một route vượt `500 ms` liên tục trong `5m` với tối thiểu 100 requests (`severity: warning`). Ảnh hưởng trải nghiệm đặt lịch của người dùng.
2. **Lệnh chẩn đoán:**
   ```bash
   python3 -m scripts.sre_cli --state-dir deploy status
   python3 -m scripts.sre_cli --state-dir deploy doctor
   ```
3. **Giảm nhẹ / Rollback:** Kiểm tra CPU/RAM/Disk trên Grafana và xem có đang bật `BOOKING_FAULT_MODE=latency` không; tắt fault hoặc rollback nếu bản mới gây truy vấn chậm.
4. **Xác minh phục hồi:** Xác nhận `booking:http_request_duration_seconds:p95_5m < 0.5` và chạy lại kiểm tra tải nhanh khi cần.
5. **Leo thang (Escalation):** Leo thang cho Backend Lead để kiểm tra slow query PostgreSQL và trace span trên Tempo.
