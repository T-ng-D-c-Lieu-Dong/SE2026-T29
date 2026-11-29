# SLO Error Budget & Burn-Rate Alert Playbook

Tài liệu này mô tả quy trình phản ứng khi hệ thống Booking API tiêu thụ error budget vượt ngưỡng SLO mục tiêu (`99.0%` availability trong chu kỳ 30 ngày).

## 1. Ngưỡng Burn-Rate & Phân loại Mức độ

| Mức độ | Burn Rate | Tốc độ tiêu thụ Error Budget | Hành động yêu cầu |
| :--- | :--- | :--- | :--- |
| `OK` | `< 6.0x` | Trong ngân sách an toàn | Tiếp tục theo dõi bình thường |
| `WARNING` | `>= 6.0x` | 5% budget trong 6 giờ | Điều tra trace/log trên Grafana, chuẩn bị phương án rollback |
| `CRITICAL` | `>= 14.4x` | 2% budget trong 1 giờ | Kích hoạt incident drill/rollback ngay để giữ MTTR <= 5 phút |

## 2. Đánh giá nhanh bằng SRE CLI

Xuất kết quả tính toán burn-rate dạng JSON để kiểm tra hoặc ghi nhận vào incident report:

```bash
python3 -m scripts.calculate_error_budget --total 1000 --errors 20 --window-hours 1 --json
```

Hoặc kiểm tra nhanh qua `sre_cli`:

```bash
python3 -m scripts.sre_cli budget --total 1000 --errors 20 --window-hours 1
```

## 3. Quy trình Phản ứng khi `CRITICAL`

1. **Ghi nhận mốc bắt đầu sự cố:**
   ```bash
   make drill-start
   make drill-alert
   ```
2. **Kiểm tra điều kiện rollback (dry-run, không ghi state):**
   ```bash
   python3 -m scripts.sre_cli rollback --target-manifest deploy/previous-manifest.json --dry-run
   ```
3. **Thực hiện rollback và kiểm tra smoke test:**
   ```bash
   make drill-rollback
   make rollback
   make drill-complete
   ```
4. **Xuất báo cáo timeline kiểm tra SLO <= 300s:**
   ```bash
   python3 -m scripts.drill_timeline report --json --fail-on-slo
   ```

