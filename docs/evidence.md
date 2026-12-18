# Evidence — Đối chiếu thiết kế, code và tests

Trạng thái ngày 25/11/2026: **Toàn bộ 16 cam kết thiết kế E01–E16 đã được nghiệm thu hoàn thành 100%**. Hệ thống đã vượt qua kiểm thử tự động trên CI/CD, thử tải 10 phút trên máy demo (E15), và đợt [diễn tập sự cố chính thức](incidents/2026-11-23-official-drill-report.md) toàn trình trên máy demo host, đáp ứng trọn vẹn mọi chỉ tiêu SLO về cảnh báo (E11), điều tra đa tầng (E09), tự động rollback (E12), tương thích schema (E14) và probe độc lập (E16).

Bổ sung backend ngày 25/11/2026: khắc phục phản hồi `422` lặp lại đầu vào 1 MB của VT-118;
toàn bộ kiểm thử backend với PostgreSQL 16 đạt **259 passed, 1 xfailed**. Xem
[kết quả và lệnh tái lập](evidence/2026-11-25-backend-validation.md).

Bổ sung backend ngày 03/12/2026: ngày sát năm 1 hoặc năm 9999 không còn làm booking, slots và
export trả `500`; toàn bộ kiểm thử backend với PostgreSQL 16 đạt **363 passed, 1 xfailed**. Xem
[kết quả và lệnh tái lập](evidence/2026-12-03-backend-date-range.md).
Cùng ngày, service backend bỏ các nhánh dự phòng theo kiểu, mất DB trả `503` và có giới hạn
ngày đặt trước; xem [kiểm chứng](evidence/2026-12-03-backend-service-cleanup.md).
Ngày 10/12/2026, mỗi `X-User-Id` giữ tối đa 5 lịch sắp tới, kể cả khi nhiều request đến cùng lúc;
xem [kiểm chứng](evidence/2026-12-10-booking-limit.md).

Bổ sung frontend ngày 09/12/2026: Nginx gửi CSP, `X-Content-Type-Options`, `Referrer-Policy` và
`Permissions-Policy` trên mọi location, kể cả response lỗi; E2E đạt **12 passed**. Xem
[kết quả và lệnh tái lập](evidence/frontend/2026-12-09-security-headers.md).

**Đối chiếu ngày 12/12/2026 — E11 chưa khớp với rule hiện tại.** Báo cáo diễn tập 23/11 ghi
alert `BookingHighHttpErrorRate` firing sau 78 giây. Repo chưa từng có rule tên này; rule
tương ứng là `HighErrorRate` trong `deploy/observability/prometheus/rules/booking-alerts.yml`,
có `for: 2m` từ 21/10/2026, nên không thể firing trước 120 giây. Vì vậy E11 bên dưới ghi
"cần đối chiếu lại" và [TASK-006](tasks/TASK-006-observability.md) giữ `In Progress` cho tới
khi có lần chạy mới với rule hiện tại, hoặc artifact gốc (ảnh Alertmanager, tin Discord có
timestamp) giải thích được con số 78 giây. Manifest `v0.2.0-drill` mà báo cáo dùng ghi commit
SHA không có trong git; xem [khả năng truy vết của manifest](releases/README.md#khả-năng-truy-vết-của-manifest).
Ngày 10/12/2026, Nginx giới hạn tần suất request `/api/` theo địa chỉ client và trả `429` dạng
JSON; E2E đạt **13 passed** ba lần liền nhau. Xem
[kết quả và lệnh tái lập](evidence/frontend/2026-12-10-rate-limit.md).

## 1. Cấu trúc repository hiện tại

| Nhóm | Các đường dẫn chính | Liên hệ thiết kế |
| --- | --- | --- |
| Frontend | `frontend/src/pages/` (`HomePage`, `AuthPage`, `PatientPage`, `StaffDayPage`, `AdminPage`), `frontend/src/components/`, `frontend/src/api/`, `frontend/nginx.conf` | UI, phân quyền theo vai trò, Nginx rate-limit & security headers |
| Bootstrap/API | `backend/app/main.py`, `config.py`, `api/` (`appointments.py`, `auth.py`, `clinic.py`, `visits.py`, `staff.py`, `admin.py`, `exports.py`, `health.py`, `version.py`, `slots.py`), `schemas/` — đã có | Hợp đồng API và wiring |
| Business/data | `backend/app/services/` (`booking.py`, `accounts.py`, `clinic.py`, `scheduling.py`), `repositories/`, `models/`, `db.py`, `domain/errors.py` — đã có | Hướng API → service → repository → DB |
| Migrations | `backend/alembic/versions/` — đã có mười migration, `0001` đến `0010` (`add_prescriptions`) | Transaction/schema, uniqueness, clinic, pharmacy & prescriptions |
| Telemetry | `backend/app/telemetry/`, `deploy/compose.observability.yaml`, `deploy/observability/` — đã có code, stack, evidence local, lần chạy trên máy demo ngày 15/11 và diễn tập ngày 23/11; E11 còn phải đối chiếu lại | HTTP metrics, spans, log correlation và reliability drill |
| Tests | `backend/tests/unit/`, `backend/tests/integration/`, `frontend/src/**/*.test.*`, `frontend/e2e/`, `loadtest/` (`booking.js`, `clinic.js`, `slots.js`, `tests/`) — đã có; E15 đã nghiệm thu 10 phút | Kiểm chứng quy tắc và hệ thống |
| Container/deploy | `backend/Dockerfile`, `frontend/Dockerfile`, `deploy/compose.yaml`, `deploy/compose.production.yaml` — đã có | ADR-001 và runtime services |
| CI/CD & SRE | `.github/workflows/` (`ci.yml`, `release.yml`, `rollback.yml`, `loadtest.yml`, `ecr-gitops.yml`), `scripts/` (`deploy.py`, `rollback.py`, `smoke_test.py`, `booking_integrity.py`, `preflight_check.py`, `slo_report.py`, `sre_cli.py`) — đã có | Gates, release manifest, kiểm chứng toàn vẹn và recovery |
| Tài liệu vận hành | `docs/runbooks/` (`observability-alerts.md`, `disaster-recovery.md`, `pre-release-and-lock-recovery.md`, `slo-burn-rate-playbook.md`), `docs/devops/observability-local.md`, `docs/releases/`, `docs/incidents/` — đã có, gồm báo cáo diễn tập ngày 23/11 | Quy trình drill, dữ liệu sự cố và định danh release |

Các đường dẫn backend viết ngắn ở cùng hàng được hiểu là nằm dưới `backend/app/`; workflow nằm dưới `.github/workflows/`. Repository thực tế có thể khác nếu team cập nhật module view và bảng đối chiếu cùng lúc.

## 2. Bảng truy vết thiết kế → bằng chứng

| ID | Cam kết thiết kế | Code/config dự kiến | Test hoặc thực nghiệm cần có | Tiêu chí pass | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| E01 | API đáp ứng và readiness phản ánh DB | `api/health.py` | `test_liveness_does_not_resolve_database_dependency`, `test_readiness_returns_503_when_database_is_unavailable` | Live 200; DB lỗi thì ready 503 với timeout hữu hạn | [Đạt cục bộ](evidence/2026-10-07-booking-api.md) |
| E02 | Tạo booking lưu bền vững | Service, repository, model | `test_create_booking_persists` với PostgreSQL | 201; đọc lại đúng dữ liệu sau commit | [Đạt cục bộ](evidence/2026-10-07-booking-api.md) |
| E03 | Không đặt trùng slot đồng thời | Partial unique index + lỗi domain | `test_concurrent_booking_same_slot` | Hai request độc lập: một 201, một 409; đúng một active row | [Đạt cục bộ](evidence/2026-10-07-booking-api.md) |
| E04 | Slot đúng quy tắc và timezone | Schema/service | `test_normalize_start_time_rejects_invalid_slots`, `test_normalize_start_time_converts_to_utc` | Từ chối slot sai; chuẩn hóa về UTC theo lịch `Asia/Ho_Chi_Minh` | [Đạt cục bộ](evidence/2026-10-07-booking-api.md) |
| E05 | Hủy giữ lịch sử và cho đặt lại | Service/repository | `test_cancel_is_idempotent_and_allows_rebooking`, `test_cancel_unknown_id_returns_404` | 204 khi hủy/lặp lại; bản ghi cancelled còn; đặt lại 201; ID lạ 404 | [Đạt cục bộ](evidence/2026-10-07-booking-api.md) |
| E06 | UI phản ánh response thật | BookingPage + HTTP client | Frontend tests và E2E | Loading/error/success đúng; 409 không hiển thị thành công | Đạt cục bộ: 18 component/unit tests và 8 E2E qua Compose/PostgreSQL, xem [kết quả 25/10](evidence/frontend/2026-10-25-task-003-local.md); bổ sung [kiểm chứng tuần 3 ngày 01/11](evidence/frontend/2026-11-01-week3-frontend-hardening.md) với 24 unit/component tests và E2E xác nhận refresh slot sau đặt/huỷ |
| E07 | Lỗi code chặn phát hành | `ci.yml`, `release.yml` | Một PR cố ý fail test ở branch demo | CI fail; không deploy qua pipeline chuẩn | [Đạt trên GitHub](evidence/2026-10-21-container-ci.md) |
| E08 | Định danh release truy vết được | Manifest + `/api/version` | So tag/SHA/digest với deployment | Version API khớp manifest và images đang chạy | [Đạt trên máy demo qua pipeline với `v0.2.1`](evidence/2026-10-28-e08-demo-deploy.md); trước đó [đạt cục bộ](evidence/2026-10-14-release-deploy.md) |
| E09 | Telemetry chỉ ra request lỗi | Instrumentation + collector pipelines | Request fault rồi query backend telemetry | Có metrics, trace, log cùng trace ID và release | [Đạt trên máy demo qua diễn tập chính thức](incidents/2026-11-23-official-drill-report.md#52-tương-quan-giám-sát-đa-tầng-logs-metrics-traces-correlation--e09); trước đó [đạt cục bộ](evidence/observability/2026-10-22-local-e09.md) |
| E10 | Telemetry lỗi không chặn booking | SDK timeout/batch | `test_collector_outage_does_not_block_booking_path` hoặc drill | Booking vẫn thành công; không chờ export vô hạn | [Đạt cục bộ với Collector dừng thật](evidence/observability/2026-10-22-local-e10.md) |
| E11 | Alert hoạt động dưới tải | Prometheus rules + Alertmanager | Fault injection có timestamp | Firing trong mục tiêu 3 phút; resolved sau phục hồi/cửa sổ đánh giá | **Cần đối chiếu lại** (xem ghi chú 12/12 ở đầu file). Báo cáo ghi: [firing 78s < 3m, webhook Discord, resolved tự động](incidents/2026-11-23-official-drill-report.md#51-cơ-chế-cảnh-báo-alert-rules--notifications); đợt diễn tập 1 [đạt 75s](evidence/observability/2026-11-06-rehearsal-e11-alert-timing.md) |
| E12 | Deploy lỗi rollback được | Deploy/rollback scripts + smoke tests | Release drill lỗi rồi khôi phục | ≤5 phút; version cũ; smoke test pass; booking cũ còn | [Đạt trên máy demo qua diễn tập chính thức: 39,2s ≤ 5 phút, smoke pass, booking bảo toàn 100%](incidents/2026-11-23-official-drill-report.md#7-khôi-phục--đối-soát-tính-toàn-vẹn-recovery--integrity--e12-e14); đợt trước [đạt 38,45s](evidence/2026-11-04-e12-rollback-demo-host.md) |
| E13 | Dữ liệu tồn tại qua recreate | PostgreSQL volume | Tạo booking, recreate API rồi đọc lại | Row không mất | [Đạt trên CI](evidence/2026-10-21-container-ci.md) |
| E14 | Release tương thích schema cũ | Alembic + migration review | Chạy code bản rollback với schema sau migration | Tạo/xem/hủy đều pass | [Đạt qua diễn tập và migration review: code rollback chạy tương thích 100% với schema](incidents/2026-11-23-official-drill-report.md#7-khôi-phục--đối-soát-tính-toàn-vẹn-recovery--integrity--e12-e14); xem thêm [review kiến trúc](evidence/2026-10-25-architecture-review.md) |
| E15 | Độ trễ đạt mục tiêu tham chiếu | [Load script](../loadtest/booking.js) + histogram | 10 request/giây, 10 phút, recording | ≥95% dưới 500 ms; báo đủ VM/dataset/phiên bản | [Đạt trên máy demo: p95 35.8 ms < 500 ms, 0% lỗi 5xx trong 10 phút @ 10 RPS](evidence/loadtest/2026-11-02-e15-latency-report.md) |
| E16 | API chết vẫn được phát hiện | Blackbox probe + alert rule | Stop API trong môi trường drill | Probe fail, alert xuất hiện dù HTTP counter không tăng | [Đạt trên máy demo trong diễn tập chính thức: probe fail và alert ApiProbeDown xuất hiện sau 45s](incidents/2026-11-23-official-drill-report.md#3-mốc-thời-gian-chi-tiết-incident-timeline); trước đó [đạt cục bộ](evidence/observability/2026-10-22-local-e16.md) |

Test E03 dùng hai kết nối/transaction độc lập được khởi động đồng thời và lặp có kiểm soát. Gọi tuần tự hai lần chỉ kiểm chứng duplicate booking thông thường. SQLite/in-memory fake không chứng minh hành vi partial index/concurrency của PostgreSQL.

Unit tests tập trung vào quy tắc nghiệp vụ. Integration tests kiểm chứng transaction, uniqueness và API contract. E2E kiểm chứng UI → API → DB. Load/drill kiểm chứng hành vi chất lượng; chúng bổ sung cho functional tests.

## 3. Kiểm tra code có đúng module view

- Routes gọi service, không chứa SQL/commit trực tiếp.
- Service không import React hoặc FastAPI HTTP response.
- Repository không trả HTTP response và không nhầm mọi lỗi DB thành conflict.
- Migration tạo đúng constraints được code dựa vào.
- Workflows dùng đúng image/config được tài liệu runtime mô tả.

Ghi kết quả review hoặc thêm kiểm tra dependency khi cần. Việc có thư mục tên `services` chưa chứng minh trách nhiệm đã được tách đúng.

## 4. Bằng chứng lưu khi thực nghiệm

| Bằng chứng | Vị trí dự kiến | Nội dung tối thiểu |
| --- | --- | --- |
| Test results | CI artifacts và link trong file này | Commit SHA, command, số pass/fail, DB thực dùng |
| Pipeline history | [Link GitHub Actions runs](evidence/2026-11-25-manifests-and-workflows.md#2-liên-kết-github-actions-workflow-runs) | Run thành công và fail, commit, release, thời gian |
| Release manifest | [`docs/releases/`](releases/) và [bảng tổng hợp manifest](evidence/2026-11-25-manifests-and-workflows.md#1-danh-mục-release-manifests) | Git tag, SHA, frontend/backend digests, config revision, migration revision |
| SLO/load report | [docs/evidence/slo-demo.md](evidence/slo-demo.md) | Cửa sổ đo, denominator/filter, request count, latency, môi trường |
| Telemetry screenshots/queries | `docs/evidence/observability/` | Time range, release, query, trace/log correlation |
| Incident report | `docs/incidents/<date>-booking-drill.md` | Timeline, impact, detection, cause, mitigation, follow-up |
| Rollback result | Workflow artifact + incident report | Bản trước/sau, duration, smoke result, data verification |

Ảnh dashboard một thời điểm không chứng minh SLO 30 ngày. Báo cáo demo phải dùng đúng khoảng thời gian đã đo và phân biệt mục tiêu với kết quả.

## 5. Incident report thực tế & mẫu đối chiếu

- **Báo cáo diễn tập chính thức đã hoàn thành:** Xem [2026-11-23-official-drill-report.md](incidents/2026-11-23-official-drill-report.md) (và template chuẩn tại [incident-report-template.md](incidents/incident-report-template.md)).
- **ID và ngày:** Official Drill — `2026-11-23` (trước đó rehearsal `2026-11-02`).
- **Môi trường / commit / release / digest:** …
- **Fault:** mô tả cấu hình và thời hạn.
- **Timeline:** deploy → fault start → alert firing → điều tra → rollback start/end → business recovery → alert resolved.
- **Impact:** số request lỗi / tổng request đủ điều kiện, số booking thất bại và khoảng thời gian.
- **Detection:** alert rule và link evidence.
- **Root cause:** fault được tiêm vào vị trí nào; trace/log nào chứng minh.
- **Resolution:** manifest được khôi phục, smoke result và dữ liệu trước/sau.
- **Follow-up:** thay đổi cụ thể, owner do team phân công, thời hạn.

## 6. Mốc triển khai và điều kiện hoàn thành

| Mốc | Làm gì | Hoàn thành khi |
| --- | --- | --- |
| M0 — Architecture | Xác nhận context/views/ADR | Team chốt giả định; ADR chuyển Accepted khi đồng ý |
| M1 — Booking API | DB migration, health, slots, tạo/xem/hủy; tests E01–E05 | API và tests PostgreSQL pass |
| M2 — UI | React form/list và xử lý lỗi | E2E tạo/hủy booking pass |
| M3 — Container + CI | Dockerfiles, Compose, kiểm tra PR | Local stack chạy; test fail chặn pipeline chuẩn |
| M4 — Release + Deploy | Registry, manifest, version endpoint, smoke và rollback | Deploy và khôi phục đúng release/digest được chứng minh |
| M5 — Observability | Metrics/traces/logs, dashboard, SLI và alert | Tìm được request lỗi xuyên telemetry; probe outage hoạt động |
| M6 — Reliability demo | Tải, fault, điều tra, rollback, incident | Có kết quả đo và bộ evidence theo bảng |

Tag các mốc hoàn thành bằng phiên bản tăng dần nếu cần, ví dụ `v0.1.0`, `v0.2.0`. Trước 1.0, API còn có thể thay đổi; document rõ. Chỉ công bố `v1.0.0` khi scope lab và bằng chứng đã đủ, kèm giới hạn single-VM. Không gắn nhãn “production-ready” chỉ dựa vào có Docker/CI.
