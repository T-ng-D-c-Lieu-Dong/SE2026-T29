# Truy cập máy demo từ xa bằng Tailscale

Mục tiêu: để cả nhóm và giảng viên xem được UI, Grafana và chạy workflow demo trên máy demo mà
**không mở cổng ra Internet** và không cần IP public. Tailscale tạo một mạng riêng (tailnet);
máy demo chỉ lộ ra với các thiết bị đã được mời vào tailnet.

Đây là hướng mặc định cho demo. Nếu không dùng Tailscale, phương án thay thế là chung một mạng
LAN, hoặc Cloudflare Tunnel (không nằm trong phạm vi tài liệu này).

## 1. Mô hình

- Các cổng quản trị (Grafana `3000`, Prometheus `9090`, Alertmanager `9093`) bind vào
  `127.0.0.1` theo mặc định (`OBS_BIND_ADDRESS`, xem [observability-local.md](observability-local.md)).
  Chúng **không** nghe trên Tailscale IP, nên không tự lộ ra tailnet.
- Người xem truy cập các cổng đó qua **Tailscale IP của máy demo** (`100.x.y.z`), tức là vẫn đi
  qua loopback/tailnet của chính máy demo, không mở ra Internet.
- GitHub self-hosted runner nhãn `demo` kết nối **ra ngoài** tới GitHub, nên deploy/rollback
  chạy được mà không cần Tailscale; Tailscale chỉ phục vụ việc **xem** khi demo.

## 2. Cài trên máy demo (một lần)

```bash
# Cài Tailscale (Debian/Ubuntu)
curl -fsSL https://tailscale.com/install.sh | sh

# Đăng nhập; mở link hiện ra bằng tài khoản tailnet của nhóm
sudo tailscale up --hostname booking-demo

# Ghi lại Tailscale IP để chia sẻ cho người xem
tailscale ip -4
```

Tuỳ chọn khoá chặt hơn:

- `sudo tailscale up --hostname booking-demo --shields-up` chặn mọi kết nối đến trừ khi mở ACL.
- Dùng ACL của tailnet để chỉ cho nhóm + giảng viên tới cổng `3000/9090/9093/80`.

## 3. Thiết bị người xem

1. Cài Tailscale và đăng nhập cùng tailnet (được mời qua email, hoặc dùng tài khoản nhóm).
2. Mở trình duyệt tới Tailscale IP của máy demo:
   - UI đặt lịch: `http://100.x.y.z/`
   - Grafana: `http://100.x.y.z:3000/`
   - Prometheus: `http://100.x.y.z:9090/` · Alertmanager: `http://100.x.y.z:9093/`

Muốn các cổng quản trị nghe trên Tailscale IP thay vì chỉ loopback: đặt
`OBS_BIND_ADDRESS=100.x.y.z` (Tailscale IP của máy demo) trong `observability.env` rồi recreate
stack. **Không** đặt `0.0.0.0` trừ khi đã có `--shields-up`/ACL, vì sẽ lộ cả trên LAN.

## 4. Kiểm tra nhanh

```bash
tailscale status            # thấy máy demo + thiết bị người xem
tailscale ping booking-demo # kiểm tra đường tailnet
curl -fsS http://localhost/health/ready   # trên máy demo: app sống
```

## 5. Giới hạn

- Probe readiness chạy **cùng máy demo**: nếu cả máy demo chết, probe cũng chết — không thay thế
  được giám sát từ ngoài. Ghi rõ giới hạn này trong báo cáo incident (xem
  [runtime-view mục 3](../architecture/runtime-view.md)).
- Tailscale cần đăng nhập tài khoản; chuẩn bị trước buổi demo để không mất thời gian mời thiết bị.
