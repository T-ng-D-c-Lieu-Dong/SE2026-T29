# Pre-Release Checklist & Stale-Lock Recovery Runbook

Tài liệu này hướng dẫn quy trình kiểm tra trước khi release/drill và cách xử lý khi deployment lock bị kẹt do process trước đó dừng đột ngột.

## 1. Pre-Release Checklist

Trước khi chạy deploy hoặc incident drill (`TASK-005` / `TASK-007`), thực hiện lần lượt các bước sau:

1. **Kiểm tra môi trường SRE:**
   ```bash
   make sre-doctor
   ```
   Đảm bảo `disk_space`, `state_dir`, và `deploy_lock` đều ở trạng thái `OK`.

2. **Kiểm tra release hiện tại và trạng thái lock:**
   ```bash
   make sre-status
   ```

3. **Chụp baseline và dọn dẹp snapshot cũ:**
   ```bash
   make snapshot-db
   make snapshot-prune
   ```

4. **Chạy bộ kiểm thử SRE & Loadtest:**
   ```bash
   make test
   ```

## 2. Xử lý Stale Deployment Lock

Khi `make sre-status` hoặc `make sre-doctor` báo `[STALE]` tại `deploy/.deploy.lock`:

1. **Kiểm tra thông tin lock hiện tại:**
   ```bash
   python3 -c "import json; from scripts.deploy_lock import DeploymentLock; print(json.dumps(DeploymentLock().inspect_status(), indent=2))"
   ```

2. **Xác nhận không có job deploy/rollback nào đang chạy trên GitHub Actions runner.**

3. **Giải phóng lock an toàn (chỉ cho phép nếu lock đã stale hoặc cũ hơn ngưỡng an toàn, ví dụ 600 giây):**
   ```bash
   python3 -c "from scripts.deploy_lock import DeploymentLock; print(DeploymentLock().force_release(min_age_seconds=600))"
   ```

4. **Kiểm tra lại trạng thái:**
   ```bash
   make sre-status
   ```
   Kết quả phải hiển thị `Deployment Lock: UNLOCKED (Ready)`.

