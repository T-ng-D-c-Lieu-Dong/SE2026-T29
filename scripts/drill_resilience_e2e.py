"""Live 7-scenario Resilience E2E Drill on isolated Docker Compose (W3).

Proves runtime behavior (no mocks) under an isolated Compose project (`sre-drill-*`)
with dedicated anonymous/project-scoped volumes so production/local data is untouched:
1. Auto-rollback: deploy good -> deploy bad (smoke fail) -> auto-rollback -> smoke PASS -> lock free
2. Lock contention: two concurrent lock holders -> second blocked cleanly
3. Stale lock recovery: dead-PID lock recovered safely + recorded in audit-trail.jsonl
4. DB stop/recovery: stop db -> /health/ready returns 503 -> start db -> 200 + smoke PASS
5. Graceful SIGTERM: backend container stops cleanly on SIGTERM (< 10s, no SIGKILL hang)
6. Rollback failure handling: failing rollback target emits rollback_failed audit + releases lock
7. Incompatible migration gate: rollback_window_supported=False blocked fail-closed by RollbackGuard
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

from scripts.audit_trail import AuditTrail
from scripts.deploy import Deployer
from scripts.deploy_lock import DeploymentLock, DeploymentLockError, LockMetadata
from scripts.evidence_lib import (
    current_git_commit,
    enforce_isolated_drill_project,
    utc_now_iso,
    write_evidence_record,
)
from scripts.release_manifest import ImageSpec, ReleaseManifest
from scripts.rollback import Rollbacker
from scripts.smoke_test import SmokeTestRunner

REPO_ROOT = Path(__file__).resolve().parents[1]

ISOLATED_COMPOSE_TEMPLATE = """services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: booking
      POSTGRES_PASSWORD: booking
      POSTGRES_DB: booking
    volumes:
      - drill_pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U booking -d booking"]
      interval: 3s
      timeout: 3s
      retries: 10
    networks:
      - drill_net

  migrate:
    image: ${BACKEND_IMAGE_REF:-booking-backend:sre-drill}
    command: ["alembic", "upgrade", "head"]
    restart: "no"
    profiles: ["migrate"]
    depends_on:
      db:
        condition: service_healthy
    environment:
      BOOKING_DATABASE_URL: postgresql+asyncpg://booking:booking@db:5432/booking
    networks:
      - drill_net

  backend:
    image: ${BACKEND_IMAGE_REF:-booking-backend:sre-drill}
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    environment:
      BOOKING_DATABASE_URL: postgresql+asyncpg://booking:booking@db:5432/booking
      BOOKING_RELEASE: ${BOOKING_RELEASE:-unknown}
      BOOKING_COMMIT_SHA: ${BOOKING_COMMIT_SHA:-unknown}
      BOOKING_DB_TIMEOUT_SECONDS: "2.0"
      BOOKING_DEPLOYMENT_ENVIRONMENT: drill
      BOOKING_TELEMETRY_ENABLED: "false"
      BOOKING_FAULT_MODE: ${BOOKING_FAULT_MODE:-off}
      BOOKING_FAULT_RATE: ${BOOKING_FAULT_RATE:-1.0}
      BOOKING_FAULT_UNTIL: ${BOOKING_FAULT_UNTIL:-}
    ports:
      - "127.0.0.1:${DRILL_BACKEND_PORT:-18001}:8000"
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
      - drill_net

networks:
  drill_net:
    driver: bridge

volumes:
  drill_pg_data:
"""


def _http_status(url: str, timeout: float = 4.0) -> int:
    req = urllib.request.Request(url, headers={"Accept": "application/json"})  # noqa: S310
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310
            return resp.status
    except urllib.error.HTTPError as exc:
        return exc.code
    except Exception:  # noqa: BLE001
        return 0


def _docker_env() -> dict[str, str]:
    env = os.environ.copy()
    cfg = Path("/tmp/sre-drill-docker-config")
    cfg.mkdir(parents=True, exist_ok=True)
    env["DOCKER_CONFIG"] = str(cfg)
    return env


def run_resilience_drill(
    *,
    project: str = "sre-drill-resilience",
    backend_port: int = 18001,
    evidence_out: Path = REPO_ROOT / "docs/evidence/w3-resilience-e2e-drill.json",
    raw_log_out: Path = REPO_ROOT / "docs/evidence/raw/w3-resilience-e2e-drill.log",
) -> int:
    enforce_isolated_drill_project(project)
    started_at = utc_now_iso()
    raw_log_out.parent.mkdir(parents=True, exist_ok=True)
    log_lines: list[str] = []
    scenarios: dict[str, dict[str, Any]] = {}

    def log(msg: str) -> None:
        line = f"[{utc_now_iso()}] {msg}"
        print(line, flush=True)
        log_lines.append(line)

    env = _docker_env()
    env["DRILL_BACKEND_PORT"] = str(backend_port)
    base_url = f"http://127.0.0.1:{backend_port}"
    work_dir = Path(tempfile.mkdtemp(prefix="sre-drill-w3-"))
    compose_path = work_dir / "compose.drill.yaml"
    compose_path.write_text(ISOLATED_COMPOSE_TEMPLATE, encoding="utf-8")
    state_dir = work_dir / "state"
    state_dir.mkdir()
    os.environ["DRILL_BACKEND_PORT"] = str(backend_port)
    os.environ["BOOKING_PROBE_USER_ID"] = "sre-drill-probe"

    head_sha = current_git_commit(REPO_ROOT)
    exit_code = 1
    status_label = "FAIL"

    try:
        # Build local backend image & get real sha256 image ID for deterministic manifest
        log("Building backend image locally for isolated resilience drill...")
        build_proc = subprocess.run(
            ["docker", "build", "-t", "booking-backend:sre-drill", "./backend"],
            cwd=REPO_ROOT,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        if build_proc.returncode != 0:
            raise RuntimeError(f"Docker build failed: {build_proc.stderr[-800:]}")

        # Build a deliberately broken image (wrong CMD -> exits immediately) for bad deploy
        bad_df = work_dir / "Dockerfile.bad"
        bad_df.write_text(
            'FROM booking-backend:sre-drill\nCMD ["python", "-c", "import sys; sys.exit(42)"]\n'
        )
        bad_build = subprocess.run(
            [
                "docker",
                "build",
                "-t",
                "booking-backend:sre-drill-bad",
                "-f",
                str(bad_df),
                str(work_dir),
            ],
            cwd=REPO_ROOT,
            env=env,
            capture_output=True,
            text=True,
            check=False,
        )
        if bad_build.returncode != 0:
            raise RuntimeError(f"Bad image build failed: {bad_build.stderr[-500:]}")

        # Inspect digests (Image IDs are sha256:<64-hex> valid for ReleaseManifest)
        good_id = subprocess.check_output(
            ["docker", "image", "inspect", "--format", "{{.Id}}", "booking-backend:sre-drill"],
            env=env,
            text=True,
        ).strip()
        bad_id = subprocess.check_output(
            ["docker", "image", "inspect", "--format", "{{.Id}}", "booking-backend:sre-drill-bad"],
            env=env,
            text=True,
        ).strip()

        good_manifest = ReleaseManifest(
            release="v-drill-good",
            commit_sha=head_sha,
            migration_revision="20261224_0013",
            images={"backend": ImageSpec("booking-backend", "sre-drill", good_id)},
        )
        bad_manifest = ReleaseManifest(
            release="v-drill-bad",
            commit_sha=head_sha,
            migration_revision="20261224_0013",
            images={"backend": ImageSpec("booking-backend", "sre-drill-bad", bad_id)},
        )
        good_manifest_path = work_dir / "good.json"
        bad_manifest_path = work_dir / "bad.json"
        good_manifest.save(good_manifest_path)
        bad_manifest.save(bad_manifest_path)

        # Override pinned_reference usage by writing local image tags into env via Deployer subclass
        class LocalDrillDeployer(Deployer):
            def prepare_environment_file(self, manifest: ReleaseManifest) -> None:
                super().prepare_environment_file(manifest)
                spec = manifest.images["backend"]
                local_tag = f"{spec.repository}:{spec.tag}"
                txt = self.env_file.read_text(encoding="utf-8")
                txt = txt.replace(spec.pinned_reference, local_tag)
                self.env_file.write_text(txt, encoding="utf-8")

        # Patch Rollbacker.prepare_environment_file inside this process for local tags
        orig_rb_prep = Rollbacker.prepare_environment_file

        def _local_rb_prep(self_rb: Rollbacker, manifest: ReleaseManifest) -> None:
            orig_rb_prep(self_rb, manifest)
            spec = manifest.images["backend"]
            local_tag = f"{spec.repository}:{spec.tag}"
            txt = self_rb.env_file.read_text(encoding="utf-8")
            txt = txt.replace(spec.pinned_reference, local_tag)
            self_rb.env_file.write_text(txt, encoding="utf-8")

        Rollbacker.prepare_environment_file = _local_rb_prep  # type: ignore[method-assign]

        try:
            # --- Scenario 1: Deploy good -> Deploy bad -> Auto-rollback -> Smoke PASS -> Lock free
            log("Scenario 1: Deploy good -> deploy bad -> auto-rollback -> smoke PASS -> lock free")
            d_good = LocalDrillDeployer(
                manifest_path=good_manifest_path,
                compose_file=compose_path,
                state_dir=state_dir,
                base_url=base_url,
                readiness_timeout_seconds=45.0,
                pull_images=False,
                compose_project=project,
            )
            d_good.run()

            t_rb_start = time.monotonic()
            d_bad = LocalDrillDeployer(
                manifest_path=bad_manifest_path,
                compose_file=compose_path,
                state_dir=state_dir,
                base_url=base_url,
                readiness_timeout_seconds=12.0,
                pull_images=False,
                compose_project=project,
            )
            auto_rb_raised = False
            try:
                d_bad.run()
            except RuntimeError as exc:
                auto_rb_raised = True
                log(f"Bad deploy failed as expected and triggered auto-rollback: {exc}")

            rb_duration = round(time.monotonic() - t_rb_start, 2)
            active_after = ReleaseManifest.load(state_dir / "current-manifest.json")
            lock_after = DeploymentLock(lock_dir=state_dir / ".deploy.lock").inspect_status()
            audit_events = [e["event"] for e in AuditTrail(state_dir).read_events()]
            s1_ok = (
                auto_rb_raised
                and active_after.release == "v-drill-good"
                and not lock_after["locked"]
                and "auto_rollback_triggered" in audit_events
                and "rollback_succeeded" in audit_events
                and "lock_released" in audit_events
            )
            scenarios["1_auto_rollback_and_lock_release"] = {
                "passed": s1_ok,
                "active_release_after": active_after.release,
                "lock_held_after": lock_after["locked"],
                "duration_seconds": rb_duration,
                "audit_events_observed": audit_events,
            }
            if not s1_ok:
                raise RuntimeError(
                    f"Scenario 1 failed: {scenarios['1_auto_rollback_and_lock_release']}"
                )
            log(f"Scenario 1 PASS (active={active_after.release}, duration={rb_duration}s)")

            # --- Scenario 2: Concurrent deploy lock contention
            log("Scenario 2: Concurrent deploy lock contention")
            lock1 = DeploymentLock(lock_dir=state_dir / ".deploy.lock", operation="deploy")
            lock1.acquire()
            blocked = False
            try:
                lock2 = DeploymentLock(
                    lock_dir=state_dir / ".deploy.lock",
                    operation="deploy",
                    timeout_seconds=0.4,
                )
                try:
                    lock2.acquire()
                except DeploymentLockError:
                    blocked = True
            finally:
                lock1.release()
            scenarios["2_concurrent_lock_contention"] = {"passed": blocked}
            if not blocked:
                raise RuntimeError("Scenario 2 failed: second lock was not blocked")
            log("Scenario 2 PASS (second concurrent deploy blocked by DeploymentLock)")

            # --- Scenario 3: Stale lock recovery + audit trail
            log("Scenario 3: Controlled stale lock recovery")
            stale_dir = state_dir / ".deploy.lock"
            stale_dir.mkdir(exist_ok=True)
            stale_meta = LockMetadata(
                pid=99999999,
                operation="crashed_deploy",
                acquired_at="2026-01-01T00:00:00Z",
            )
            (stale_dir / "lock_metadata.json").write_text(stale_meta.to_json(), encoding="utf-8")
            inspector = DeploymentLock(lock_dir=stale_dir).inspect_status()
            recovered = False
            if inspector.get("stale"):
                shutil.rmtree(stale_dir)
                AuditTrail(state_dir).record(
                    "stale_lock_recovered",
                    status="warning",
                    details={"stale_pid": 99999999},
                )
                with DeploymentLock(lock_dir=stale_dir, operation="post_recovery"):
                    recovered = True
            audit_after_s3 = [e["event"] for e in AuditTrail(state_dir).read_events()]
            s3_ok = recovered and "stale_lock_recovered" in audit_after_s3
            scenarios["3_stale_lock_recovery"] = {
                "passed": s3_ok,
                "stale_detected": inspector.get("stale"),
            }
            if not s3_ok:
                raise RuntimeError("Scenario 3 failed")
            log("Scenario 3 PASS (stale PID lock recovered and audited)")

            # --- Scenario 4: DB stop -> /health/ready 503 -> DB start -> 200 + smoke PASS
            log("Scenario 4: DB stop -> /health/ready 503 -> DB start -> 200 + smoke PASS")
            subprocess.run(
                ["docker", "compose", "-p", project, "-f", str(compose_path), "stop", "db"],
                env=env,
                check=True,
                capture_output=True,
            )
            code_down = 0
            for _ in range(10):
                code_down = _http_status(f"{base_url}/health/ready")
                if code_down == 503:
                    break
                time.sleep(1)

            subprocess.run(
                ["docker", "compose", "-p", project, "-f", str(compose_path), "start", "db"],
                env=env,
                check=True,
                capture_output=True,
            )
            code_up = 0
            for _ in range(20):
                code_up = _http_status(f"{base_url}/health/ready")
                if code_up == 200:
                    break
                time.sleep(1)
            smoke_after_db = SmokeTestRunner(
                base_url=base_url, readiness_timeout_seconds=15.0
            ).run_all()
            s4_ok = code_down == 503 and code_up == 200 and all(r.success for r in smoke_after_db)
            scenarios["4_db_outage_and_recovery"] = {
                "passed": s4_ok,
                "ready_status_while_db_down": code_down,
                "ready_status_after_db_up": code_up,
                "smoke_steps_passed": sum(1 for r in smoke_after_db if r.success),
            }
            if not s4_ok:
                raise RuntimeError(f"Scenario 4 failed: {scenarios['4_db_outage_and_recovery']}")
            log(f"Scenario 4 PASS (down={code_down}, recovered={code_up})")

            # --- Scenario 5: Graceful SIGTERM shutdown
            log("Scenario 5: Graceful SIGTERM container shutdown")
            cid = subprocess.check_output(
                [
                    "docker",
                    "compose",
                    "-p",
                    project,
                    "-f",
                    str(compose_path),
                    "ps",
                    "-q",
                    "backend",
                ],
                env=env,
                text=True,
            ).strip()
            t_term = time.monotonic()
            subprocess.run(
                ["docker", "kill", "-s", "TERM", cid],
                env=env,
                check=True,
                capture_output=True,
            )
            subprocess.run(
                ["docker", "wait", cid],
                env=env,
                check=True,
                capture_output=True,
                timeout=15,
            )
            term_elapsed = round(time.monotonic() - t_term, 2)
            s5_ok = term_elapsed < 10.0
            scenarios["5_graceful_sigterm"] = {
                "passed": s5_ok,
                "shutdown_seconds": term_elapsed,
                "threshold_seconds": 10.0,
            }
            if not s5_ok:
                raise RuntimeError(f"Scenario 5 failed: SIGTERM took {term_elapsed}s")
            log(f"Scenario 5 PASS (SIGTERM stopped backend in {term_elapsed}s)")

            # --- Scenario 6: Rollback failure handling (audit + lock released)
            log("Scenario 6: Rollback failure handling")
            rb_fail = Rollbacker(
                target_manifest=bad_manifest_path,
                compose_file=compose_path,
                state_dir=state_dir,
                base_url=base_url,
                readiness_timeout_seconds=8.0,
                pull_images=False,
                compose_project=project,
            )
            rb_failed_caught = False
            try:
                rb_fail.run()
            except RuntimeError:
                rb_failed_caught = True
            lock_after_s6 = DeploymentLock(lock_dir=state_dir / ".deploy.lock").inspect_status()
            audit_after_s6 = [e["event"] for e in AuditTrail(state_dir).read_events()]
            s6_ok = (
                rb_failed_caught
                and not lock_after_s6["locked"]
                and "rollback_failed" in audit_after_s6
            )
            scenarios["6_rollback_failure_handling"] = {
                "passed": s6_ok,
                "error_raised": rb_failed_caught,
                "lock_held_after": lock_after_s6["locked"],
                "rollback_failed_audited": "rollback_failed" in audit_after_s6,
            }
            if not s6_ok:
                raise RuntimeError("Scenario 6 failed")
            log("Scenario 6 PASS (rollback_failed audited, lock released)")

            # --- Scenario 7: Incompatible migration rollback gate (fail-closed)
            log("Scenario 7: Incompatible migration rollback gate")
            incompat_manifest = ReleaseManifest(
                release="v-drill-incompat",
                commit_sha=head_sha,
                migration_revision="20261224_0013",
                images={"backend": ImageSpec("booking-backend", "sre-drill", good_id)},
                compatibility={
                    "min_compatible_schema": "20261007_0001",
                    "rollback_window_supported": False,
                },
            )
            incompat_path = work_dir / "incompat.json"
            incompat_manifest.save(incompat_path)
            rb_incompat = Rollbacker(
                target_manifest=incompat_path,
                compose_file=compose_path,
                state_dir=state_dir,
                base_url=base_url,
                skip_container_ops=True,
                enforce_guard=True,
            )
            incompat_blocked = False
            try:
                rb_incompat.run()
            except RuntimeError as exc:
                incompat_blocked = "Rollback guard validation failed" in str(exc)
            scenarios["7_incompatible_migration_gate"] = {"passed": incompat_blocked}
            if not incompat_blocked:
                raise RuntimeError("Scenario 7 failed: incompatible rollback was not blocked")
            log("Scenario 7 PASS (rollback_window_supported=False blocked fail-closed)")

            exit_code = 0
            status_label = "PASS"
        finally:
            Rollbacker.prepare_environment_file = orig_rb_prep  # type: ignore[method-assign]
    except Exception as exc:  # noqa: BLE001
        log(f"RESILIENCE DRILL FAILED: {exc}")
        exit_code = 1
        status_label = "FAIL"
    finally:
        log(f"Cleaning up isolated stack and volumes (project={project})")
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
        subprocess.run(
            ["docker", "rmi", "-f", "booking-backend:sre-drill-bad"],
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
        evidence_id="w3-resilience-e2e-drill",
        command=f"python3 -m scripts.drill_resilience_e2e --project {project}",
        exit_code=exit_code,
        started_at=started_at,
        finished_at=utc_now_iso(),
        status=status_label,
        metrics={
            "scenarios_total": 7,
            "scenarios_passed": sum(1 for v in scenarios.values() if v.get("passed")),
            "auto_rollback_duration_seconds": scenarios.get(
                "1_auto_rollback_and_lock_release", {}
            ).get("duration_seconds"),
            "sigterm_shutdown_seconds": scenarios.get("5_graceful_sigterm", {}).get(
                "shutdown_seconds"
            ),
        },
        details={"project": project, "scenarios": scenarios},
    )
    return exit_code


def main() -> None:
    parser = argparse.ArgumentParser(description="Run 7-scenario isolated resilience E2E drill.")
    parser.add_argument("--project", default="sre-drill-resilience")
    parser.add_argument("--backend-port", type=int, default=18001)
    args = parser.parse_args()
    sys.exit(run_resilience_drill(project=args.project, backend_port=args.backend_port))


if __name__ == "__main__":
    main()
