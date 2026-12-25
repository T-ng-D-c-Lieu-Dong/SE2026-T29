# Production Readiness Review (PRR) — Release Engineering & SRE

- **Phụ trách (Owner):** Nguyễn Việt Anh (23001827) — Release Engineering & SRE (`TASK-005`, `TASK-007`)
- **Lệnh tự kiểm chứng 1 dòng:** `python3 -m scripts.sre_cli verify-all --strict`
- **Danh mục Evidence chuẩn máy đọc:** [`docs/evidence/index.json`](../evidence/index.json)

---

## 1. Kết luận Scoped Go / No-Go

| Phạm vi môi trường | Thành phần | Kết luận | Lý do & Điều kiện |
| :--- | :--- | :---: | :--- |
| **Staging / Single-Host Lab** (Docker Compose) | **SRE Control Plane** (manifests, hardening, alert rules, PRR audit, CLI) | **GO (`PASS`)** | Toàn bộ cổng kiểm định tĩnh, `promtool`, `actionlint`, `audit_prr`, `verify-all --strict` đều `PASS`. |
| **Staging / Single-Host Lab** (Docker Compose) | **Application SUT** (live E11, 7-scenario resilience, DR backup/restore, 3-run k6) | **GO — CONDITIONAL** | 4/4 live runtime drills trên Docker Compose cô lập đều `PASS`. Điều kiện còn lại: chạy `.github/workflows/release.yml` khi cắt tag `v1.0.0` thật (`NOT_VERIFIED` trước khi push tag). |
| **Multi-AZ Production** | **Toàn bộ hệ thống** | **NO-GO** | Mô hình single-host Docker Compose có downtime khi recreate container, chưa có WAL archiving/PITR (RPO > 0), chưa có chứng minh tải đa vùng hay HA database. |

---

## 2. Ranh giới Sở hữu (Ownership Boundary — Nguyễn Việt Anh)

Mọi tệp trong bảng dưới đây có thể đối chiếu trực tiếp bằng `git log --author="anhzxje"`:

| Phạm vi | Thành phần sở hữu | Ranh giới tách biệt |
| :--- | :--- | :--- |
| **SRE Control Plane & Release Engineering** *(Sở hữu trực tiếp)* | `scripts/` (`deploy.py`, `rollback.py`, `release_manifest.py`, `validate_manifests.py`, `check_container_hardening.py`, `deploy_lock.py`, `rollback_guard.py`, `audit_trail.py`, `smoke_test.py`, `booking_integrity.py`, `preflight_check.py`, `dora_metrics.py`, `backup_restore_drill.py`, `drill_e11_live.py`, `drill_resilience_e2e.py`, `run_k6_capacity_drill.py`, `generate_prr_summary.py`, `audit_prr.py`, `sre_cli.py`), `loadtest/`, `docs/releases/`, `docs/sre/`, `docs/runbooks/observability-alerts.md`, `deploy/observability/prometheus/rules/booking-alerts.yml`, `deploy/observability/prometheus/tests/booking-alerts.test.yml`, các job SRE trong `.github/workflows/ci.yml` & `release.yml`. | Không can thiệp logic nghiệp vụ ứng dụng BE/FE. |
| **Application SUT & Infra của thành viên khác** *(Không tự ý sửa)* | `backend/app/` (Phạm Minh Cương), `frontend/src/` & `frontend/nginx.conf` (Lê Văn Cường), `backend/Dockerfile` & `deploy/compose*.yaml` & `ecr-gitops.yml` (Nguyễn Mai Hoàng Anh), `backend/app/telemetry/` & Grafana dashboard (Vũ Thành Công). | Nếu phát hiện lỗi từ SUT/hạ tầng, ghi nhận khách quan (blameless) ở mục Upstream Defects / Known Limitations. |

---

## 3. Bảng Số liệu Định lượng (Tự động đồng bộ từ Evidence JSON)

<!-- AUTO-GENERATED-SRE-METRICS:START -->
### Thống kê tất định (Auto-generated from repo state)

| Chỉ số tất định | Giá trị thực tế | Nguồn xác minh |
| :--- | :---: | :--- |
| Official release manifests (`docs/releases/*.json`) | **2** | `scripts/validate_manifests.py` |
| Prometheus alert rules (`booking-alerts.yml`) | **6** | `deploy/observability/prometheus/rules/booking-alerts.yml` |
| Committed live runtime evidences (`docs/evidence/index.json`) | **4** | `docs/evidence/index.json` |
| DORA statistical status (`n < 5` threshold) | **`insufficient_data`** | `python3 -m scripts.sre_cli dora` |

### Kết quả đo thực tế từ Runtime Evidence JSON (Auto-generated)

| Evidence ID | Trạng thái | `source_commit` | `run_id` | Chỉ số đo được |
| :--- | :---: | :--- | :--- | :--- |
| `e11-live-alert-drill` | `PASS` | `f600785ec6` | `e11-live-alert-drill-6eba1feb` | pending=45.34s, firing(MTTD)=163.57s (>=120s), resolved=51.87s |
| `w3-resilience-e2e-drill` | `PASS` | `8d8cbaaeee` | `w3-resilience-e2e-drill-89d4779b` | 7/7 scenarios PASS, auto-rollback=20.32s, SIGTERM=1.57s |
| `w4-backup-restore-drill` | `PASS` | `c45f2d866c` | `w4-backup-restore-drill-aa3a0076` | RTO=7.57s, pre_backup_checksum_match=True, post_backup_canary_lost=True (RPO non-zero) |
| `w4-k6-capacity-drill` | `PASS` | `018e19b8da` | `w4-k6-capacity-drill-cd30803c` | 3 runs: median RPS=47.848 (47.847-47.848), p95=5.396ms (5.386-5.461ms), 5xx=0.0, dropped_max=0 |
<!-- AUTO-GENERATED-SRE-METRICS:END -->

---

## 4. Ma trận Truy vết PRR (Code → Tests → CI → Evidence → Lệnh tái lập)

| Trụ cột PRR | Mã nguồn / Config | Unit & Negative Tests | CI Job | Evidence JSON | Lệnh tái lập |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **W1: Supply Chain & Manifest Gate** | [`validate_manifests.py`](../../scripts/validate_manifests.py), [`check_container_hardening.py`](../../scripts/check_container_hardening.py), [`release.yml`](../../.github/workflows/release.yml) | [`test_validate_manifests.py`](../../backend/tests/unit/test_validate_manifests.py), [`test_check_container_hardening.py`](../../backend/tests/unit/test_check_container_hardening.py) | `sre-supply-chain-gates` | [`docs/releases/README.md`](README.md) | `python3 -m scripts.validate_manifests --manifests-dir docs/releases` |
| **W2: SLO, Multi-Burn-Rate & E11** | [`slo-policy.md`](../sre/slo-policy.md), [`booking-alerts.yml`](../../deploy/observability/prometheus/rules/booking-alerts.yml) | [`booking-alerts.test.yml`](../../deploy/observability/prometheus/tests/booking-alerts.test.yml) | `observability-config` | [`e11-live-alert-drill.json`](../evidence/e11-live-alert-drill.json) | `python3 -m scripts.drill_e11_live --project sre-drill-e11` |
| **W3: Auto-Rollback, Lock & Resilience** | [`deploy.py`](../../scripts/deploy.py), [`rollback.py`](../../scripts/rollback.py), [`rollback_guard.py`](../../scripts/rollback_guard.py), [`audit_trail.py`](../../scripts/audit_trail.py) | [`test_deploy_and_rollback.py`](../../backend/tests/unit/test_deploy_and_rollback.py), [`test_audit_trail_and_resilience.py`](../../backend/tests/unit/test_audit_trail_and_resilience.py) | `sre-unit-tests` | [`w3-resilience-e2e-drill.json`](../evidence/w3-resilience-e2e-drill.json) | `python3 -m scripts.drill_resilience_e2e --project sre-drill-resilience` |
| **W4: DR Backup/Restore & k6 Capacity** | [`backup_restore_drill.py`](../../scripts/backup_restore_drill.py), [`stress_breakpoint.js`](../../loadtest/stress_breakpoint.js), [`clinic.js`](../../loadtest/clinic.js) | [`clinic.test.mjs`](../../loadtest/tests/clinic.test.mjs), [`booking.test.mjs`](../../loadtest/tests/booking.test.mjs) | `loadtest-unit-tests` | [`w4-backup-restore-drill.json`](../evidence/w4-backup-restore-drill.json), [`w4-k6-capacity-drill.json`](../evidence/w4-k6-capacity-drill.json) | `python3 -m scripts.backup_restore_drill --project sre-drill-dr` |
| **W5: Unified CLI, Budget Gate & DORA** | [`sre_cli.py`](../../scripts/sre_cli.py), [`preflight_check.py`](../../scripts/preflight_check.py), [`dora_metrics.py`](../../scripts/dora_metrics.py) | [`test_w5_sre_controls.py`](../../backend/tests/unit/test_w5_sre_controls.py), [`test_sre_cli.py`](../../backend/tests/unit/test_sre_cli.py) | `sre-unit-tests` | `.artifacts/verify-all-report.json` *(ephemeral)* | `python3 -m scripts.sre_cli verify-all --strict` |
| **W6: Runbooks 1:1 & PRR Cross-Audit** | [`observability-alerts.md`](../runbooks/observability-alerts.md), [`audit_prr.py`](../../scripts/audit_prr.py) | [`test_audit_prr.py`](../../backend/tests/unit/test_audit_prr.py) | `sre-supply-chain-gates` | [`docs/evidence/index.json`](../evidence/index.json) | `python3 -m scripts.audit_prr --strict` |

---

## 5. Known Limitations, `NOT_VERIFIED` Items & Production Blockers

1. **Tag-Triggered Supply Chain (`NOT_VERIFIED` trước khi push tag `v1.0.0`):**
   - Các bước sinh **CycloneDX SBOM** (`anchore/syft`), **SLSA Build Provenance Attestation** (`actions/attest-build-provenance@v2`), `SHA256SUMS` và **GitHub Release** trong `.github/workflows/release.yml` chỉ chạy khi push tag `v*` lên GitHub.
   - **Checklist xác minh sau khi merge PR #90 & cắt tag `v1.0.0`:**
     - [ ] `gh run watch` xác nhận workflow `Release and Publish Manifest` pass 100%.
     - [ ] Tải về `v1.0.0.json`, `sbom-backend.cdx.json`, `sbom-frontend.cdx.json`, `SHA256SUMS` từ GitHub Release và chạy `sha256sum -c SHA256SUMS`.
     - [ ] Xác minh provenance bằng `gh attestation verify`.
2. **Cửa sổ SLO dài hạn (`6h`, `3d`):** Các rule Multi-Burn-Rate `ErrorBudgetBurnRateCritical6h` và `ErrorBudgetBurnRateWarning3d` đã kiểm chứng bằng `promtool test rules`, chưa chạy thực nghiệm liên tục 72 giờ trong phạm vi lab.
3. **RPO khác 0:** Hệ thống hiện dùng `pg_dump` định kỳ (không có WAL archiving / PITR). Drill `w4-backup-restore-drill` đã chứng minh thực tế `post_backup_canary` mất sau khi khôi phục.
4. **DORA Statistical Status (`insufficient_data`):** Repo mới có 3 official semver tags (`v0.2.0`, `v0.2.1`, `v0.3.0`, cỡ mẫu `n = 3 < 5`), chưa đủ cỡ mẫu thống kê cho DORA production tier.
5. **Co-located Load Test:** Bài đo k6 (`w4-k6-capacity-drill`) chạy load generator trên cùng máy host với SUT single-host; không suy diễn thành năng lực chịu tải Multi-AZ production.
6. **Lịch sử E11 23/11 (`SUPERSEDED`):** Báo cáo lịch sử [`2026-11-23-official-drill-report.md`](../incidents/2026-11-23-official-drill-report.md) từng ghi 78s (mâu thuẫn với `for: 2m`), đã được gắn nhãn `SUPERSEDED` và thay thế bởi [`e11-live-alert-drill.json`](../evidence/e11-live-alert-drill.json) (`163.57s >= 120s`).
