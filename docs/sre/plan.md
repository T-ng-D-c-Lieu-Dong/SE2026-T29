# Kế hoạch hoàn thiện Release Engineering & SRE — PR #90

- **Phụ trách:** Nguyễn Việt Anh (23001827) — Release Engineering & SRE (`TASK-005`, `TASK-007`)
- **Nhánh:** `feat/sre-final-sync` (PR #90)
- **Baseline Commit SHA:** `32fc6e961552edf1d16a486334d367dd4a273427`
- **Ngày khảo sát:** 2026-12-25 (UTC+7)
- **Môi trường kiểm chứng local:** Linux 7.3.0-15-generic x86_64, 16 vCPU, 14 GiB RAM (4.2 GiB available), Docker 29.10.2, Docker Compose v5.8.1, Python 3.14.8, Node v26.13.0, gh 2.46.0.

## 1. Baseline thực tế (Phase 0)

| Hạng mục | Kết quả đo thật tại `32fc6e9` | Ghi chú |
| :--- | :--- | :--- |
| Python SRE unit tests (20 files) | `176 passed, 0 failed, 0 skipped` | Chạy qua `PYTHONPATH=. pytest ... -q` |
| Node.js loadtest unit tests (3 files) | `33 passed, 0 failed, 0 skipped` | Chạy qua `node --experimental-vm-modules --test loadtest/tests/*.test.mjs` |
| PR #90 CI checks (`gh pr checks 90`) | `22 successful, 0 failing, 1 skipped` | `ecr-gitops/deploy-dev` chỉ chạy trên `push` vào `main` |
| Manifest SHA check (`git cat-file -e`) | 2/4 hợp lệ (`v0.1.0`, `v0.2.1`); 2/4 SHA giả (`v0.2.0-drill`, `v1.0.0`) | Cần dọn & thêm CI gate fail-closed |
| `.gitignore` cho `.artifacts/` | Chưa có | Cần thêm để `verify-all --strict` giữ `git status` sạch 100% |

## 2. Bảng khảo sát Yêu cầu → Hiện trạng → Rủi ro → Cách chứng minh

| Wave | Yêu cầu | Đã có | Thiếu | Rủi ro | Cách chứng minh |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **W1** | Supply Chain, Manifest Integrity & CI Hardening | `release_manifest.py`, `release.yml`, `ci.yml`, `v0.1.0`/`v0.2.1` | Chưa gỡ `v1.0.0.json` giả; chưa chuyển `v0.2.0-drill.json` sang `examples/`; chưa có `validate_manifests.py`, `check_container_hardening.py`; `release.yml` chưa sinh SBOM/Provenance/SHA256SUMS; chưa có `actionlint` | Release manifest giả trùng tên tag `v1.0.0`; image `:latest` hoặc SHA giả lọt CI; workflow thiếu hardening | Chạy `validate_manifests.py`, `check_container_hardening.py` + negative tests (exit != 0) + CI xanh trên PR #90 |
| **W2** | SLO, Multi-Burn-Rate & Observability (`E11`) | `booking-alerts.yml` (`HighErrorRate` `for: 2m`, `ApiProbeDown` `for: 1m`, `HighLatencyP95`), `promtool` trong CI | Chưa có Multi-Burn-Rate alerts (14.4x, 6x, 1x); chưa xử lý rõ no-traffic; báo cáo E11 cũ ghi 78s mâu thuẫn `for: 2m` | Alert giả khi no-traffic (`NaN`); thiếu bằng chứng runtime `FIRING -> RESOLVED` khớp `for: 2m` | `promtool check/test rules` (case dương/âm/zero-traffic) + Drill E11 thật trên Docker Observability stack cô lập xuất raw JSON 4 pha |
| **W3** | Auto-Rollback, Lock Safety & Resilience E2E | `deploy.py`, `rollback.py`, `deploy_lock.py`, `rollback_guard.py`, `test_migration_clinic.py` | Chưa có JSONL audit trail; chưa có E2E runtime thật trên Docker Compose cô lập (auto-rollback, lock contention, stale lock, DB stop/start, SIGTERM, rollback fail, incompatible migration) | Auto-rollback và lock mới chỉ chứng minh bằng mock | Script drill cô lập + evidence JSON + raw log thật + unit/integration tests |
| **W4** | DR Backup/Restore (RTO/RPO) & Capacity (k6) | `db_snapshot.py`, `booking.js`, `clinic.js` | Chưa có `backup_restore_drill.py` đo RTO & RPO thật (có `post_backup_canary`); `clinic.js` thiếu `dropped_iterations==0`; chưa có `stress_breakpoint.js` chạy 3 lần | Không chứng minh được khả năng khôi phục DB trống & ngưỡng chịu tải thực | Chạy `backup_restore_drill.py` trên Postgres cô lập + 3 lần `grafana/k6` stress test -> evidence JSON |
| **W5** | Unified CLI, Error Budget Gate, DORA & Risk-Based Tests | `sre_cli.py` (status/doctor/health/rollback/budget/history/preflight) | Thiếu `deploy`, `verify-manifests`, `backup-drill`, `dora`, `stats`, `verify-all --strict`; `preflight` chưa có Error Budget fail-closed gate + emergency override audit | Không có 1 lệnh tự kiểm chứng toàn bộ; không có số liệu DORA thật | Chạy `sre_cli.py` đầy đủ subcommands + bảng Failure Mode -> Test Case |
| **W6** | Clean-Clone README, PRR, Runbooks & Cross-Audit | `README.md`, 4 runbooks, `evidence.md` | Thiếu `production-readiness-review.md`, `docs/evidence/index.json`, `audit_prr.py`; runbook chưa khớp 1:1 với mọi alert mới | Báo cáo lệch số với evidence; link/anchor chết | `audit_prr.py` pass trong CI + negative tests phá số/anchor/checksum bắt lỗi ngay |
| **W7** | Red-Team độc lập trên clone sạch | — | Chưa kiểm chứng từ bản clone sạch ở `/tmp` | Phụ thuộc ẩn vào máy dev / file tạm | Clone sạch sang `/tmp/pr90-clean-audit`, chạy đúng README + `verify-all --strict` + thử phá gate |

## 3. Giả định & Ranh giới phạm vi (Luật 1.5 & 1.6)

- **Không sửa code ứng dụng của thành viên khác** (`backend/app/`, `frontend/src/`, `backend/Dockerfile`, `frontend/Dockerfile`). Các cảnh báo linter (nếu có) liên quan đến Dockerfile/workflow của thành viên khác sẽ được ghi nhận minh bạch trong PRR hoặc khoanh phạm vi đúng phần SRE.
- **Cô lập dữ liệu drill:** Vì `deploy/compose.production.yaml` khai báo volume cố định `name: booking_postgres_data`, mọi script drill phá dữ liệu BẮT BUỘC dùng Docker Compose project name có tiền tố `sre-drill-` và file compose/overlay riêng dùng anonymous/project-scoped volume; script từ chối (exit khác 0) nếu project name không bắt đầu bằng `sre-drill-`.
- **Phạm vi kết luận môi trường:** Mọi bằng chứng trên Docker Compose single-host chỉ kết luận cho **Staging / Single-Host Lab**, tuyệt đối không gọi là multi-AZ production-ready.
- **Release `v1.0.0` thật:** Không tạo tag trong PR #90; các bước chỉ chạy khi push tag (`release.yml`: SBOM CycloneDX, provenance attestation, `SHA256SUMS`, GitHub Release) sẽ ghi rõ `NOT_VERIFIED` kèm checklist xác minh sau khi merge và cắt tag `v1.0.0`.
