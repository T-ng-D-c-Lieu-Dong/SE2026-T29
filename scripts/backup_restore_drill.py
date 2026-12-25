"""Live PostgreSQL Backup & Restore DR Drill measuring real RTO and RPO (W4).

Runs on an isolated Docker Compose stack (`sre-drill-dr`) with dedicated volume:
1. Seeds pre-backup canary appointments and computes deterministic SHA-256 checksum
   over `ORDER BY id`.
2. Runs `pg_dump -Fc` to a temporary file (never committed) and records size + SHA-256.
3. Inserts `post_backup_canary` AFTER the backup timestamp to prove real RPO behavior.
4. Destroys and recreates a completely empty database, runs `pg_restore`, and runs
   `SmokeTestRunner` against the live backend.
5. Measures RTO (restore start -> smoke PASS), verifies 100% pre-backup checksum match,
   and verifies `post_backup_canary` is absent (proving non-zero RPO without WAL archiving).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from scripts.evidence_lib import (
    enforce_isolated_drill_project,
    sha256_file,
    utc_now_iso,
    write_evidence_record,
)
from scripts.smoke_test import SmokeTestRunner

REPO_ROOT = Path(__file__).resolve().parents[1]

DR_COMPOSE_TEMPLATE = """services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: booking
      POSTGRES_PASSWORD: booking
      POSTGRES_DB: booking
    volumes:
      - dr_pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U booking -d booking"]
      interval: 3s
      timeout: 3s
      retries: 10
    networks:
      - dr_net

  migrate:
    image: booking-backend:sre-drill
    command: ["alembic", "upgrade", "head"]
    restart: "no"
    depends_on:
      db:
        condition: service_healthy
    environment:
      BOOKING_DATABASE_URL: postgresql+asyncpg://booking:booking@db:5432/booking
    networks:
      - dr_net

  backend:
    image: booking-backend:sre-drill
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
      migrate:
        condition: service_completed_successfully
    environment:
      BOOKING_DATABASE_URL: postgresql+asyncpg://booking:booking@db:5432/booking
      BOOKING_RELEASE: dr-drill
      BOOKING_COMMIT_SHA: dr-drill
      BOOKING_DEPLOYMENT_ENVIRONMENT: drill
      BOOKING_TELEMETRY_ENABLED: "false"
    ports:
      - "127.0.0.1:${DR_BACKEND_PORT:-18002}:8000"
    healthcheck:
      test:
        - "CMD"
        - "python"
        - "-c"
        - "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health/ready', timeout=2)"
      interval: 3s
      timeout: 3s
      retries: 10
    networks:
      - dr_net

networks:
  dr_net:
    driver: bridge

volumes:
  dr_pg_data:
"""


def _post_appointment(base_url: str, customer_name: str, starts_at: str, caller_id: str) -> str:
    payload = json.dumps({"customer_name": customer_name, "starts_at": starts_at}).encode("utf-8")
    req = urllib.request.Request(  # noqa: S310
        f"{base_url}/api/appointments",
        data=payload,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json",
            "X-User-Id": caller_id,
        },
    )
    with urllib.request.urlopen(req, timeout=5.0) as resp:  # noqa: S310
        body = json.loads(resp.read().decode("utf-8"))
        return str(body["id"])


def _query_db_checksum(
    project: str, compose_path: Path, env: dict[str, str]
) -> tuple[str, list[str]]:
    sql = (
        "SELECT id::text || '|' || customer_name || '|' || status "
        "FROM appointments ORDER BY id;"
    )
    out = subprocess.check_output(
        [
            "docker",
            "compose",
            "-p",
            project,
            "-f",
            str(compose_path),
            "exec",
            "-T",
            "db",
            "psql",
            "-U",
            "booking",
            "-d",
            "booking",
            "-At",
            "-c",
            sql,
        ],
        env=env,
        text=True,
    )
    rows = [line.strip() for line in out.splitlines() if line.strip()]
    digest = hashlib.sha256("\n".join(rows).encode("utf-8")).hexdigest()
    return digest, rows


def run_backup_restore_drill(
    *,
    project: str = "sre-drill-dr",
    backend_port: int = 18002,
    evidence_out: Path = REPO_ROOT / "docs/evidence/w4-backup-restore-drill.json",
    raw_log_out: Path = REPO_ROOT / "docs/evidence/raw/w4-backup-restore-drill.log",
) -> int:
    enforce_isolated_drill_project(project)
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
    os.environ["BOOKING_PROBE_USER_ID"] = "sre-drill-dr-probe"

    work_dir = Path(tempfile.mkdtemp(prefix="sre-drill-dr-"))
    compose_path = work_dir / "compose.dr.yaml"
    compose_path.write_text(DR_COMPOSE_TEMPLATE, encoding="utf-8")
    dump_file = work_dir / "booking-backup.dump"
    base_url = f"http://127.0.0.1:{backend_port}"

    metrics: dict[str, Any] = {}
    details: dict[str, Any] = {"project": project}
    exit_code = 1
    status_label = "FAIL"

    try:
        log(f"Starting isolated DR stack (project={project})")
        up = subprocess.run(
            ["docker", "compose", "-p", project, "-f", str(compose_path), "up", "-d", "--wait"],
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        if up.returncode != 0:
            raise RuntimeError(f"Failed to start DR stack: {up.stderr[-600:]}")

        # 1. Seed 3 pre-backup canaries
        day = (datetime.now(UTC) + timedelta(days=3)).strftime("%Y-%m-%d")
        pre_ids = [
            _post_appointment(base_url, "DR-Canary-1", f"{day}T09:00:00+07:00", "dr-canary-1"),
            _post_appointment(base_url, "DR-Canary-2", f"{day}T09:30:00+07:00", "dr-canary-2"),
            _post_appointment(base_url, "DR-Canary-3", f"{day}T10:00:00+07:00", "dr-canary-3"),
        ]
        pre_checksum, pre_rows = _query_db_checksum(project, compose_path, env)
        log(f"Seeded {len(pre_ids)} pre-backup canaries; checksum={pre_checksum[:16]}...")

        # 2. Run pg_dump -Fc -> record size & SHA-256
        t_dump = time.monotonic()
        with dump_file.open("wb") as out_f:
            dump_proc = subprocess.run(
                [
                    "docker",
                    "compose",
                    "-p",
                    project,
                    "-f",
                    str(compose_path),
                    "exec",
                    "-T",
                    "db",
                    "pg_dump",
                    "-U",
                    "booking",
                    "-d",
                    "booking",
                    "-Fc",
                ],
                env=env,
                stdout=out_f,
                stderr=subprocess.PIPE,
                check=False,
            )
        if dump_proc.returncode != 0:
            raise RuntimeError(f"pg_dump failed: {dump_proc.stderr.decode('utf-8', 'ignore')}")
        dump_elapsed = round(time.monotonic() - t_dump, 2)
        dump_size = dump_file.stat().st_size
        dump_sha = sha256_file(dump_file)
        log(f"Backup completed in {dump_elapsed}s (size={dump_size} bytes, sha256={dump_sha[:16]})")

        # 3. Insert post_backup_canary AFTER backup to measure real RPO
        post_id = _post_appointment(
            base_url, "post_backup_canary", f"{day}T11:00:00+07:00", "dr-post-backup"
        )
        _, rows_with_post = _query_db_checksum(project, compose_path, env)
        if not any("post_backup_canary" in r for r in rows_with_post):
            raise RuntimeError("post_backup_canary was not persisted before disaster simulation")
        log(f"Inserted post_backup_canary (id={post_id}) after backup for RPO proof")

        # 4. Simulate total DB destruction -> create completely empty DB -> pg_restore -> smoke
        log("Simulating total DB loss: dropping and recreating empty database...")
        subprocess.run(
            ["docker", "compose", "-p", project, "-f", str(compose_path), "stop", "backend"],
            env=env,
            check=True,
            capture_output=True,
        )
        t_rto_start = time.monotonic()
        subprocess.run(
            [
                "docker",
                "compose",
                "-p",
                project,
                "-f",
                str(compose_path),
                "exec",
                "-T",
                "db",
                "psql",
                "-U",
                "booking",
                "-d",
                "postgres",
                "-c",
                "DROP DATABASE IF EXISTS booking WITH (FORCE);",
            ],
            env=env,
            check=True,
            capture_output=True,
        )
        subprocess.run(
            [
                "docker",
                "compose",
                "-p",
                project,
                "-f",
                str(compose_path),
                "exec",
                "-T",
                "db",
                "psql",
                "-U",
                "booking",
                "-d",
                "postgres",
                "-c",
                "CREATE DATABASE booking OWNER booking;",
            ],
            env=env,
            check=True,
            capture_output=True,
        )

        with dump_file.open("rb") as in_f:
            restore_proc = subprocess.run(
                [
                    "docker",
                    "compose",
                    "-p",
                    project,
                    "-f",
                    str(compose_path),
                    "exec",
                    "-T",
                    "db",
                    "pg_restore",
                    "-U",
                    "booking",
                    "-d",
                    "booking",
                    "--no-owner",
                    "--role=booking",
                ],
                env=env,
                stdin=in_f,
                capture_output=True,
                check=False,
            )
        if restore_proc.returncode != 0:
            raise RuntimeError(
                f"pg_restore failed: {restore_proc.stderr.decode('utf-8', 'ignore')[-500:]}"
            )

        subprocess.run(
            [
                "docker",
                "compose",
                "-p",
                project,
                "-f",
                str(compose_path),
                "start",
                "backend",
            ],
            env=env,
            check=True,
            capture_output=True,
        )

        # 5. Verify checksum (100% pre-backup preserved + post_backup_canary absent) & smoke PASS
        post_checksum, restored_rows = _query_db_checksum(project, compose_path, env)
        checksum_matched = post_checksum == pre_checksum
        post_canary_lost = not any("post_backup_canary" in r for r in restored_rows)

        smoke_results = SmokeTestRunner(base_url=base_url, readiness_timeout_seconds=30.0).run_all()
        smoke_ok = all(r.success for r in smoke_results)
        rto_seconds = round(time.monotonic() - t_rto_start, 2)

        log(
            f"Restore verified: RTO={rto_seconds}s, checksum_match={checksum_matched}, "
            f"post_backup_canary_lost={post_canary_lost}, smoke_ok={smoke_ok}"
        )
        if not (checksum_matched and post_canary_lost and smoke_ok):
            raise RuntimeError("DR verification invariants failed")

        metrics = {
            "rto_seconds": rto_seconds,
            "backup_duration_seconds": dump_elapsed,
            "backup_size_bytes": dump_size,
            "backup_sha256": dump_sha,
            "pre_backup_canary_count": len(pre_ids),
            "pre_backup_checksum_match": checksum_matched,
            "post_backup_canary_lost": post_canary_lost,
            "rpo_assessment": (
                "non-zero (logical pg_dump snapshot without WAL archiving; "
                "writes after last snapshot are lost)"
            ),
        }
        details.update(
            {
                "pre_backup_checksum": pre_checksum,
                "post_restore_checksum": post_checksum,
                "restored_row_count": len(restored_rows),
                "smoke_steps_passed": sum(1 for r in smoke_results if r.success),
            }
        )
        exit_code = 0
        status_label = "PASS"
    except Exception as exc:  # noqa: BLE001
        log(f"DR DRILL FAILED: {exc}")
        exit_code = 1
        status_label = "FAIL"
    finally:
        log(f"Cleaning up isolated DR stack, volumes, and temp dump (project={project})")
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

    write_evidence_record(
        repo_root=REPO_ROOT,
        evidence_path=evidence_out,
        raw_log_path=raw_log_out,
        evidence_id="w4-backup-restore-drill",
        command=f"python3 -m scripts.backup_restore_drill --project {project}",
        exit_code=exit_code,
        started_at=started_at,
        finished_at=utc_now_iso(),
        status=status_label,
        metrics=metrics,
        details=details,
    )
    return exit_code


def main() -> None:
    parser = argparse.ArgumentParser(description="Run isolated live PostgreSQL DR drill.")
    parser.add_argument("--project", default="sre-drill-dr")
    parser.add_argument("--backend-port", type=int, default=18002)
    args = parser.parse_args()
    sys.exit(run_backup_restore_drill(project=args.project, backend_port=args.backend_port))


if __name__ == "__main__":
    main()
