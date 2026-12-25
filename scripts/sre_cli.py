"""Unified SRE Operational CLI (TASK-005 / TASK-007 Hardening).

Centralizes all SRE and Reliability operations into a single developer-friendly CLI:
- sre status: Displays active manifest, container health, and deploy lock status.
- sre health: Performs instant readiness probe and smoke test verification.
- sre rollback: Triggers guarded rollback to a target release manifest.
- sre snapshot: Manages database and booking integrity snapshots.
- sre budget: Calculates rolling SLO error budget consumption and burn rate.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path


def cmd_status(args: argparse.Namespace) -> int:
    from scripts.deploy_lock import DeploymentLock
    from scripts.release_manifest import ReleaseManifest

    state_dir = Path(args.state_dir)
    curr_manifest_file = state_dir / "current-manifest.json"
    print("=" * 60)
    print("SE2026-T29 Operational Status")
    print("=" * 60)

    if curr_manifest_file.is_file():
        try:
            m = ReleaseManifest.load(curr_manifest_file)
            print(f"Active Release:     {m.release}")
            print(f"Commit SHA:         {m.commit_sha}")
            print(f"Migration Revision: {m.migration_revision}")
            print(f"Manifest Integrity: {m.compute_checksum()[:16]}...")
        except Exception as exc:
            print(f"Active Release:     CORRUPTED ({exc})")
    else:
        print("Active Release:     None (current-manifest.json absent)")

    lock = DeploymentLock(lock_dir=state_dir / ".deploy.lock")
    lock_info = lock.inspect_status()
    if lock_info.get("locked"):
        op = lock_info.get("operation", "unknown")
        at = lock_info.get("acquired_at", "unknown")
        stale_flag = " [STALE]" if lock_info.get("stale") else ""
        print(f"Deployment Lock:    LOCKED{stale_flag} (by {op} since {at})")
    else:
        print("Deployment Lock:    UNLOCKED (Ready)")

    print("=" * 60)
    return 0


def cmd_health(args: argparse.Namespace) -> int:
    from scripts.smoke_test import SmokeTestRunner

    runner = SmokeTestRunner(
        base_url=args.base_url,
        user_id=args.user_id,
        patient_email=args.patient_email,
        patient_password=args.patient_password,
        check_clinic=not args.skip_clinic_check,
    )
    results = runner.run_all()
    all_ok = True
    print("=" * 60)
    print(f"Running System Health & Business Smoke Tests ({args.base_url})")
    print("=" * 60)
    for r in results:
        status = "PASS" if r.success else "FAIL"
        print(f"[{status}] ({r.duration_seconds:.2f}s) {r.step}: {r.message}")
        if not r.success:
            all_ok = False
    return 0 if all_ok else 1


def cmd_rollback(args: argparse.Namespace) -> int:
    from scripts.rollback import Rollbacker

    rollbacker = Rollbacker(
        target_manifest=args.target_manifest,
        state_dir=args.state_dir,
        base_url=args.base_url,
        dry_run=args.dry_run,
        skip_container_ops=args.skip_container_ops,
        enforce_guard=not args.no_guard,
    )
    rollbacker.run()
    return 0


def cmd_budget(args: argparse.Namespace) -> int:
    from scripts.calculate_error_budget import ErrorBudgetCalculator

    calc = ErrorBudgetCalculator(slo_target=args.slo)
    res = calc.calculate(args.total, args.errors, window_hours=args.window_hours)
    print("=" * 60)
    print(f"SLO Target: {res.slo_target * 100:.1f}%")
    print(f"Observed Error Rate: {res.observed_error_rate * 100:.2f}%")
    print(f"Burn Rate: {res.burn_rate}x (Budget consumed: {res.consumed_budget_percent}%)")
    print(f"Status: [{res.status}]")
    print("=" * 60)
    return 1 if res.is_violating else 0


def cmd_doctor(args: argparse.Namespace) -> int:
    import shutil

    from scripts.deploy_lock import DeploymentLock
    from scripts.rollback_guard import RollbackGuard

    state_dir = Path(args.state_dir)
    guard = RollbackGuard(state_dir=state_dir)
    disk = guard.check_disk_space()
    writable = guard.check_state_dir_writable(dry_run=True)
    lock_status = DeploymentLock(lock_dir=state_dir / ".deploy.lock").inspect_status()

    checks = [
        ("disk_space", disk.passed, disk.detail),
        ("state_dir", writable.passed, writable.detail),
        (
            "deploy_lock",
            not lock_status.get("stale", False),
            "Stale lock detected" if lock_status.get("stale") else "Lock state healthy",
        ),
        ("tool:python3", shutil.which("python3") is not None, "python3 available"),
        ("tool:docker", shutil.which("docker") is not None, "docker CLI check"),
        ("tool:k6", shutil.which("k6") is not None, "k6 loadtest CLI check"),
    ]

    print("=" * 60)
    print("SE2026-T29 SRE Environment Doctor")
    print("=" * 60)
    critical_ok = True
    for name, ok, detail in checks:
        tag = "OK" if ok else ("WARN" if name.startswith("tool:") else "FAIL")
        print(f"[{tag:<4}] {name:<15} {detail}")
        if not ok and not name.startswith("tool:"):
            critical_ok = False
    print("=" * 60)
    return 0 if critical_ok else 1


def cmd_history(args: argparse.Namespace) -> int:
    import json

    from scripts.deploy_history import DeploymentHistory

    history = DeploymentHistory(state_dir=args.state_dir)
    entries = history.filter_by_operation(operation=args.operation)
    if args.limit > 0:
        entries = entries[-args.limit :]

    if args.json:
        print(json.dumps(entries, indent=2))
        return 0

    if not entries:
        print("No deployment/rollback history entries found.")
        return 0

    print("=" * 60)
    print(f"SE2026-T29 Deployment History (showing {len(entries)})")
    print("=" * 60)
    for item in entries:
        op = str(item.get("operation", "?")).upper()
        rel = item.get("release", "unknown")
        status = item.get("status", "unknown")
        dur = item.get("duration_seconds", "?")
        ended = item.get("ended_at", "")
        print(f"- [{op:<8}] {rel:<14} status={status:<7} duration={dur}s ({ended})")
    print("=" * 60)
    return 0


def cmd_preflight(args: argparse.Namespace) -> int:
    import json

    from scripts.preflight_check import run_preflight

    report = run_preflight(
        state_dir=args.state_dir,
        manifest_path=args.manifest,
        target=args.target,
    )
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())
    return 0 if report.ready else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="sre",
        description="Unified SRE Operational CLI for SE2026-T29 Booking Platform",
    )
    parser.add_argument("--state-dir", default="deploy", help="State directory (default: deploy)")
    parser.add_argument("--base-url", default="http://localhost:8000", help="Booking API Base URL")

    sub = parser.add_subparsers(dest="command", required=True)

    # status
    sub.add_parser("status", help="Show system release and lock status")

    # doctor
    sub.add_parser("doctor", help="Run SRE environment and pre-flight diagnostics")

    # health
    hl = sub.add_parser("health", help="Run health and smoke tests")
    hl.add_argument("--user-id", default=None, help="Probe identity for /api/appointments")
    hl.add_argument("--patient-email", default=None, help="Patient email for /api/visits check")
    hl.add_argument(
        "--patient-password", default=None, help="Patient password for /api/visits check"
    )
    hl.add_argument(
        "--skip-clinic-check",
        action="store_true",
        help="Skip clinic catalog smoke checks (/api/specialties, /api/doctors)",
    )

    # rollback
    rb = sub.add_parser("rollback", help="Execute guarded rollback")
    rb.add_argument("--target-manifest", default="deploy/previous-manifest.json")
    rb.add_argument("--dry-run", action="store_true")
    rb.add_argument("--skip-container-ops", action="store_true")
    rb.add_argument("--no-guard", action="store_true")

    # budget
    bg = sub.add_parser("budget", help="Calculate SLO error budget burn rate")
    bg.add_argument("--total", type=int, required=True)
    bg.add_argument("--errors", type=int, required=True)
    bg.add_argument("--window-hours", type=float, default=1.0)
    bg.add_argument("--slo", type=float, default=0.99)

    # history
    hs = sub.add_parser("history", help="Show recent deployment and rollback history")
    hs.add_argument("--operation", choices=["deploy", "rollback"], default=None)
    hs.add_argument("--limit", type=int, default=10)
    hs.add_argument("--json", action="store_true")

    # preflight
    pf = sub.add_parser("preflight", help="Run pre-release readiness checks")
    pf.add_argument(
        "--state-dir",
        default=argparse.SUPPRESS,
        help="State directory override (defaults to global --state-dir)",
    )
    pf.add_argument("--manifest", default=None, help="Optional release manifest JSON path")
    pf.add_argument(
        "--target",
        choices=("compose", "eks"),
        default="compose",
        help="Deployment target profile (compose or eks)",
    )
    pf.add_argument("--json", action="store_true", help="Output report as JSON")

    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()

    handlers = {
        "status": cmd_status,
        "doctor": cmd_doctor,
        "health": cmd_health,
        "rollback": cmd_rollback,
        "budget": cmd_budget,
        "history": cmd_history,
        "preflight": cmd_preflight,
    }
    handler = handlers.get(args.command)
    if handler:
        sys.exit(handler(args))


if __name__ == "__main__":
    main()
