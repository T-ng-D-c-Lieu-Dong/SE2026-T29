"""Live E11 Alert Detection Drill on an isolated Docker Observability stack (W2).

Runs a real end-to-end alerting drill against the repository's own Prometheus rules
(`deploy/observability/prometheus/rules/booking-alerts.yml`):
1. Verifies compose project isolation (`sre-drill-*`).
2. Starts isolated app + observability containers (`db`, `migrate`, `backend`, `web`,
   `otel-collector`, `prometheus`, `alertmanager`, `blackbox-exporter`).
3. Confirms Prometheus `/api/v1/targets` shows `otel-collector` and `booking-api-readiness` UP.
4. Captures `inactive` state from `/api/v1/alerts`.
5. Injects real HTTP 5xx faults via `BOOKING_FAULT_MODE=error` + sustained traffic (>=100 req/min)
   past the `for: 2m` hold window, recording `pending` and `firing` transitions with raw JSON.
6. Disables fault injection and continues healthy traffic until `HighErrorRate` returns to
   `resolved` (absent from active alerts), recording exact MTTD and recovery duration.
7. Tears down the isolated stack and volumes completely (`docker compose down -v`).
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from scripts.evidence_lib import (
    enforce_isolated_drill_project,
    utc_now_iso,
    write_evidence_record,
)

REPO_ROOT = Path(__file__).resolve().parents[1]


def _http_json(url: str, timeout: float = 5.0) -> tuple[int, Any]:
    req = urllib.request.Request(url, headers={"Accept": "application/json"})  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, {}
    except Exception:  # noqa: BLE001
        return 0, {}


def _send_booking_request(base_url: str, slot_iso: str, caller_id: str) -> int:
    body = json.dumps({"customer_name": "E11 Drill", "starts_at": slot_iso}).encode("utf-8")
    req = urllib.request.Request(  # noqa: S310
        f"{base_url}/api/appointments",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-User-Id": caller_id,
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=5.0) as resp:  # noqa: S310
            return resp.status
    except urllib.error.HTTPError as exc:
        return exc.code
    except Exception:  # noqa: BLE001
        return 0


def _send_slots_request(base_url: str, target_date: str) -> int:
    req = urllib.request.Request(  # noqa: S310
        f"{base_url}/api/slots?date={target_date}",
        headers={"Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=5.0) as resp:  # noqa: S310
            return resp.status
    except urllib.error.HTTPError as exc:
        return exc.code
    except Exception:  # noqa: BLE001
        return 0


def _poll_high_error_rate_alert(prom_url: str) -> tuple[str, dict[str, Any]]:
    status, data = _http_json(f"{prom_url}/api/v1/alerts")
    if status != 200:
        return "unknown", {"http_status": status}
    alerts = data.get("data", {}).get("alerts", [])
    for alert in alerts:
        if alert.get("labels", {}).get("alertname") == "HighErrorRate":
            return str(alert.get("state", "unknown")), data
    return "inactive", data


def _run_compose(
    project: str, env: dict[str, str], extra_args: list[str]
) -> subprocess.CompletedProcess[str]:
    cmd = [
        "docker",
        "compose",
        "-p",
        project,
        "-f",
        "deploy/compose.yaml",
        "-f",
        "deploy/compose.observability.yaml",
        *extra_args,
    ]
    return subprocess.run(cmd, cwd=REPO_ROOT, env=env, capture_output=True, text=True, check=False)


def run_e11_drill(
    *,
    project: str = "sre-drill-e11",
    evidence_out: Path = REPO_ROOT / "docs/evidence/e11-live-alert-drill.json",
    raw_log_out: Path = REPO_ROOT / "docs/evidence/raw/e11-live-alert-drill.log",
    backend_port: int = 18000,
    web_port: int = 18080,
    postgres_port: int = 15432,
    prom_port: int = 19090,
    alertmanager_port: int = 19093,
    grafana_port: int = 13000,
) -> int:
    enforce_isolated_drill_project(project)
    started_at = utc_now_iso()
    raw_log_out.parent.mkdir(parents=True, exist_ok=True)
    log_lines: list[str] = []

    def log(msg: str) -> None:
        line = f"[{utc_now_iso()}] {msg}"
        print(line, flush=True)
        log_lines.append(line)

    base_env = os.environ.copy()
    # Avoid broken local desktop credential helper when pulling public images.
    empty_docker_cfg = Path("/tmp/sre-drill-docker-config")
    empty_docker_cfg.mkdir(parents=True, exist_ok=True)
    base_env["DOCKER_CONFIG"] = str(empty_docker_cfg)
    base_env.update(
        {
            "POSTGRES_PORT": str(postgres_port),
            "BACKEND_PORT": str(backend_port),
            "WEB_PORT": str(web_port),
            "PROMETHEUS_PORT": str(prom_port),
            "ALERTMANAGER_PORT": str(alertmanager_port),
            "GRAFANA_PORT": str(grafana_port),
            "OBS_BIND_ADDRESS": "127.0.0.1",
            "BOOKING_RELEASE": "drill-e11",
            "BOOKING_TELEMETRY_ENABLED": "true",
            "BOOKING_FAULT_MODE": "off",
            "BOOKING_FAULT_RATE": "0.0",
            "BOOKING_FAULT_UNTIL": "",
        }
    )

    backend_url = f"http://127.0.0.1:{backend_port}"
    prom_url = f"http://127.0.0.1:{prom_port}"
    services = [
        "db",
        "migrate",
        "otel-collector",
        "tempo",
        "loki",
        "backend",
        "web",
        "blackbox-exporter",
        "alertmanager",
        "prometheus",
    ]
    phases: dict[str, Any] = {}
    targets_snapshot: dict[str, Any] = {}
    t0_mono: float | None = None
    t_pending_mono: float | None = None
    t_firing_mono: float | None = None
    t_fault_off_mono: float | None = None
    t_resolved_mono: float | None = None
    http_5xx_count = 0
    http_total_count = 0
    exit_code = 1
    status_label = "FAIL"

    try:
        log(f"Starting isolated E11 observability stack (project={project})")
        up = _run_compose(project, base_env, ["up", "-d", "--build", "--wait", *services])
        if up.returncode != 0:
            log(f"Compose up failed: {up.stderr[-1000:]}")
            raise RuntimeError("Failed to start isolated E11 stack")

        # Wait for Prometheus targets (otel-collector & booking-api-readiness) to be UP
        log("Waiting for Prometheus targets to become UP...")
        targets_ok = False
        for _ in range(30):
            code, tdata = _http_json(f"{prom_url}/api/v1/targets")
            if code == 200:
                active = tdata.get("data", {}).get("activeTargets", [])
                by_job = {t.get("labels", {}).get("job"): t.get("health") for t in active}
                if (
                    by_job.get("otel-collector") == "up"
                    and by_job.get("booking-api-readiness") == "up"
                ):
                    targets_snapshot = by_job
                    targets_ok = True
                    log(f"Prometheus targets UP: {json.dumps(by_job)}")
                    break
            time.sleep(2)
        if not targets_ok:
            raise RuntimeError("Prometheus targets did not reach UP state in time")

        # Phase 1: Inactive
        state, snap = _poll_high_error_rate_alert(prom_url)
        phases["inactive"] = {"timestamp": utc_now_iso(), "state": state, "raw_alerts": snap}
        log(f"Phase 1 (inactive): state={state}")

        # Enable fault injection on backend (BOOKING_FAULT_MODE=error, rate=0.50)
        fault_until = (datetime.now(UTC) + timedelta(minutes=6)).strftime("%Y-%m-%dT%H:%M:%SZ")
        fault_env = {
            **base_env,
            "BOOKING_FAULT_MODE": "error",
            "BOOKING_FAULT_RATE": "0.5",
            "BOOKING_FAULT_UNTIL": fault_until,
        }
        log(f"Enabling fault injection (error rate=0.5, until={fault_until}) on backend")
        recreate = _run_compose(
            project, fault_env, ["up", "-d", "--no-deps", "--force-recreate", "--wait", "backend"]
        )
        if recreate.returncode != 0:
            raise RuntimeError(f"Failed to recreate backend with fault: {recreate.stderr[-500:]}")

        target_date = (datetime.now(UTC) + timedelta(days=2)).strftime("%Y-%m-%d")
        slot_iso = f"{target_date}T10:00:00+07:00"
        t0_mono = time.monotonic()
        t0_iso = utc_now_iso()
        log(f"T0={t0_iso}: Starting live 5xx traffic generation (>=120 req/min)")

        # Phase 2 & 3: Pump traffic until HighErrorRate transitions pending -> firing
        deadline = time.monotonic() + 260
        req_seq = 0
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            while time.monotonic() < deadline:
                futures = []
                for _ in range(12):
                    req_seq += 1
                    futures.append(
                        pool.submit(
                            _send_booking_request, backend_url, slot_iso, f"e11-{req_seq}"
                        )
                    )
                    futures.append(pool.submit(_send_slots_request, backend_url, target_date))
                for fut in futures:
                    code = fut.result()
                    http_total_count += 1
                    if code >= 500:
                        http_5xx_count += 1

                state, snap = _poll_high_error_rate_alert(prom_url)
                elapsed = time.monotonic() - t0_mono
                if state == "pending" and t_pending_mono is None:
                    t_pending_mono = time.monotonic()
                    phases["pending"] = {
                        "timestamp": utc_now_iso(),
                        "elapsed_seconds": round(elapsed, 2),
                        "state": state,
                        "raw_alerts": snap,
                    }
                    log(f"Phase 2 (pending) reached at T0+{elapsed:.1f}s")
                elif state == "firing" and t_firing_mono is None:
                    t_firing_mono = time.monotonic()
                    phases["firing"] = {
                        "timestamp": utc_now_iso(),
                        "elapsed_seconds": round(elapsed, 2),
                        "state": state,
                        "raw_alerts": snap,
                    }
                    log(f"Phase 3 (firing) reached at T0+{elapsed:.1f}s (5xx={http_5xx_count})")
                    break
                time.sleep(2.5)

        if t_firing_mono is None:
            raise RuntimeError("HighErrorRate did not reach FIRING within 260s")

        # Phase 4: Disable fault injection and send healthy traffic until resolved
        log("Disabling fault injection on backend and driving healthy traffic for RESOLVED...")
        heal = _run_compose(
            project, base_env, ["up", "-d", "--no-deps", "--force-recreate", "--wait", "backend"]
        )
        if heal.returncode != 0:
            raise RuntimeError(f"Failed to restore healthy backend: {heal.stderr[-500:]}")
        t_fault_off_mono = time.monotonic()

        resolve_deadline = time.monotonic() + 180
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            while time.monotonic() < resolve_deadline:
                futs = [
                    pool.submit(_send_slots_request, backend_url, target_date) for _ in range(8)
                ]
                for fut in futs:
                    fut.result()
                state, snap = _poll_high_error_rate_alert(prom_url)
                if state == "inactive":
                    t_resolved_mono = time.monotonic()
                    rec_sec = round(t_resolved_mono - t_fault_off_mono, 2)
                    phases["resolved"] = {
                        "timestamp": utc_now_iso(),
                        "recovery_seconds": rec_sec,
                        "state": "resolved",
                        "raw_alerts": snap,
                    }
                    log(f"Phase 4 (resolved) reached {rec_sec:.1f}s after fault disabled")
                    break
                time.sleep(3)

        if t_resolved_mono is None:
            raise RuntimeError("HighErrorRate did not resolve within 180s after recovery")

        exit_code = 0
        status_label = "PASS"
    except Exception as exc:  # noqa: BLE001
        log(f"DRILL FAILED: {exc}")
        exit_code = 1
        status_label = "FAIL"
    finally:
        log(f"Tearing down isolated E11 stack and volumes (project={project})")
        _run_compose(project, base_env, ["down", "-v", "--remove-orphans"])
        raw_log_out.write_text("\n".join(log_lines) + "\n", encoding="utf-8")

    mttd_sec = (
        round(t_firing_mono - t0_mono, 2) if (t_firing_mono and t0_mono) else None
    )
    pending_sec = (
        round(t_pending_mono - t0_mono, 2) if (t_pending_mono and t0_mono) else None
    )
    resolve_sec = (
        round(t_resolved_mono - t_fault_off_mono, 2)
        if (t_resolved_mono and t_fault_off_mono)
        else None
    )

    write_evidence_record(
        repo_root=REPO_ROOT,
        evidence_path=evidence_out,
        raw_log_path=raw_log_out,
        evidence_id="e11-live-alert-drill",
        command=f"python3 -m scripts.drill_e11_live --project {project}",
        exit_code=exit_code,
        started_at=started_at,
        finished_at=utc_now_iso(),
        status=status_label,
        metrics={
            "mttd_seconds": mttd_sec,
            "time_to_pending_seconds": pending_sec,
            "time_to_resolved_seconds": resolve_sec,
            "http_total_requests": http_total_count,
            "http_5xx_requests": http_5xx_count,
            "rule_for_seconds": 120,
            "mttd_consistent_with_for_2m": bool(mttd_sec is not None and mttd_sec >= 120.0),
        },
        details={
            "project": project,
            "rule_name": "HighErrorRate",
            "targets": targets_snapshot,
            "phases_observed": list(phases.keys()),
            "phases": phases,
            "scope_note": (
                "Verifies live OTel->Prometheus scraping and short-window HighErrorRate "
                "(for: 2m) lifecycle (inactive -> pending -> firing -> resolved). "
                "Long-window burn-rate alerts (6h/3d) are verified via promtool unit tests."
            ),
        },
    )
    return exit_code


def main() -> None:
    parser = argparse.ArgumentParser(description="Run isolated live E11 Prometheus alert drill.")
    parser.add_argument("--project", default="sre-drill-e11", help="Isolated Compose project name")
    args = parser.parse_args()
    sys.exit(run_e11_drill(project=args.project))


if __name__ == "__main__":
    main()
