"""Run 3-iteration k6 Stress/Breakpoint Capacity Drill via Docker grafana/k6 (W4).

Runs against an isolated Docker Compose stack (`sre-drill-k6`) and computes
median and min-max range across 3 independent runs for achieved RPS, p95 latency,
and HTTP 5xx error rate. Explicitly records co-located host limitations.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

from scripts.backup_restore_drill import DR_COMPOSE_TEMPLATE
from scripts.evidence_lib import (
    enforce_isolated_drill_project,
    utc_now_iso,
    write_evidence_record,
)

REPO_ROOT = Path(__file__).resolve().parents[1]
K6_IMAGE = "grafana/k6:0.55.0"


def _stats_summary(values: list[float]) -> dict[str, float]:
    return {
        "median": round(statistics.median(values), 3),
        "min": round(min(values), 3),
        "max": round(max(values), 3),
    }


def run_k6_capacity_drill(
    *,
    project: str = "sre-drill-k6",
    backend_port: int = 18003,
    iterations: int = 3,
    evidence_out: Path = REPO_ROOT / "docs/evidence/w4-k6-capacity-drill.json",
    raw_log_out: Path = REPO_ROOT / "docs/evidence/raw/w4-k6-capacity-drill.log",
) -> int:
    enforce_isolated_drill_project(project)
    if iterations < 3:
        raise ValueError("Capacity drill requires at least 3 runs to report median and min-max.")

    started_at = utc_now_iso()
    raw_log_out.parent.mkdir(parents=True, exist_ok=True)
    log_lines: list[str] = []

    def log(msg: str) -> None:
        line = f"[{utc_now_iso()}] {msg}"
        print(line, flush=True)
        log_lines.append(line)

    env = os.environ.copy()
    cfg = Path("/tmp/sre-drill-docker-config")
    cfg.mkdir(parents=True, exist_ok=True)
    env["DOCKER_CONFIG"] = str(cfg)
    env["DR_BACKEND_PORT"] = str(backend_port)

    work_dir = Path(tempfile.mkdtemp(prefix="sre-drill-k6-"))
    compose_path = work_dir / "compose.k6.yaml"
    compose_path.write_text(DR_COMPOSE_TEMPLATE, encoding="utf-8")

    runs: list[dict[str, Any]] = []
    exit_code = 1
    status_label = "FAIL"

    try:
        log(f"Starting isolated k6 SUT stack (project={project}, port={backend_port})")
        up = subprocess.run(
            ["docker", "compose", "-p", project, "-f", str(compose_path), "up", "-d", "--wait"],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        if up.returncode != 0:
            raise RuntimeError(f"Failed to start k6 SUT stack: {up.stderr[-600:]}")

        for idx in range(1, iterations + 1):
            summary_host = work_dir / f"run-{idx}.json"
            log(f"Running k6 stress_breakpoint iteration {idx}/{iterations} using {K6_IMAGE}...")
            proc = subprocess.run(
                [
                    "docker",
                    "run",
                    "--rm",
                    "--user",
                    f"{os.getuid()}:{os.getgid()}",
                    "--network",
                    "host",
                    "-v",
                    f"{REPO_ROOT / 'loadtest'}:/scripts:ro",
                    "-v",
                    f"{work_dir}:/out",
                    "-e",
                    f"BASE_URL=http://127.0.0.1:{backend_port}",
                    "-e",
                    f"SUMMARY_OUT=/out/run-{idx}.json",
                    K6_IMAGE,
                    "run",
                    "/scripts/stress_breakpoint.js",
                ],
                env=env,
                capture_output=True,
                text=True,
                check=False,
            )
            if not summary_host.is_file():
                raise RuntimeError(
                    f"k6 iteration {idx} failed (rc={proc.returncode}): {proc.stderr[-500:]}"
                )
            run_data = json.loads(summary_host.read_text(encoding="utf-8"))
            run_data["iteration"] = idx
            run_data["k6_exit_code"] = proc.returncode
            runs.append(run_data)
            log(
                f"Iteration {idx}: rps={run_data['achieved_rps']:.2f}, "
                f"p95={run_data['p95_ms']:.2f}ms, err={run_data['error_rate']:.4f}, "
                f"dropped={run_data['dropped_iterations']}"
            )

        exit_code = 0
        status_label = "PASS"
    except Exception as exc:  # noqa: BLE001
        log(f"K6 CAPACITY DRILL FAILED: {exc}")
        exit_code = 1
        status_label = "FAIL"
    finally:
        log(f"Cleaning up isolated k6 stack and volumes (project={project})")
        subprocess.run(
            [
                "docker",
                "compose",
                "-p",
                project,
                "-f",
                str(compose_path),
                "down",
                "-v",
                "--remove-orphans",
            ],
            env=env,
            check=False,
            capture_output=True,
        )
        shutil.rmtree(work_dir, ignore_errors=True)
        raw_log_out.write_text("\n".join(log_lines) + "\n", encoding="utf-8")

    metrics: dict[str, Any] = {}
    if runs:
        metrics = {
            "iterations": len(runs),
            "achieved_rps": _stats_summary([float(r["achieved_rps"]) for r in runs]),
            "p95_ms": _stats_summary([float(r["p95_ms"]) for r in runs]),
            "error_rate": _stats_summary([float(r["error_rate"]) for r in runs]),
            "dropped_iterations_max": max(int(r["dropped_iterations"]) for r in runs),
        }

    write_evidence_record(
        repo_root=REPO_ROOT,
        evidence_path=evidence_out,
        raw_log_path=raw_log_out,
        evidence_id="w4-k6-capacity-drill",
        command=f"python3 -m scripts.run_k6_capacity_drill --project {project}",
        exit_code=exit_code,
        started_at=started_at,
        finished_at=utc_now_iso(),
        status=status_label,
        metrics=metrics,
        details={
            "project": project,
            "k6_image": K6_IMAGE,
            "runs": runs,
            "experimental_caveat": (
                "Load generator (grafana/k6) runs co-located on the same host as the "
                "single-host Docker Compose SUT. Measurements reflect local lab capacity "
                "and must NOT be extrapolated as multi-AZ production throughput."
            ),
        },
    )
    return exit_code


def main() -> None:
    parser = argparse.ArgumentParser(description="Run 3-iteration k6 capacity drill.")
    parser.add_argument("--project", default="sre-drill-k6")
    parser.add_argument("--backend-port", type=int, default=18003)
    parser.add_argument("--iterations", type=int, default=3)
    args = parser.parse_args()
    sys.exit(
        run_k6_capacity_drill(
            project=args.project,
            backend_port=args.backend_port,
            iterations=args.iterations,
        )
    )


if __name__ == "__main__":
    main()
