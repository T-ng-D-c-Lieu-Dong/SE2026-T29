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
        budget_file=args.budget_file,
        enforce_budget_gate=args.enforce_budget_gate,
        emergency_override=args.emergency_override,
        override_reason=args.reason,
    )
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())
    return 0 if report.ready else 1


def cmd_deploy(args: argparse.Namespace) -> int:
    from scripts.deploy import Deployer

    deployer = Deployer(
        manifest_path=args.manifest,
        compose_file=args.compose_file,
        state_dir=args.state_dir,
        base_url=args.base_url,
        dry_run=args.dry_run,
        skip_container_ops=args.skip_container_ops,
    )
    deployer.run()
    return 0


def cmd_verify_manifests(args: argparse.Namespace) -> int:
    import json

    from scripts.validate_manifests import validate_manifest_files

    manifests_dir = Path(args.manifests_dir)
    paths = sorted(manifests_dir.glob("*.json")) if manifests_dir.is_dir() else []
    report = validate_manifest_files(paths)
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())
    return 0 if report.valid else 1


def cmd_backup_drill(args: argparse.Namespace) -> int:
    from scripts.backup_restore_drill import run_backup_restore_drill

    return run_backup_restore_drill(project=args.project, backend_port=args.backend_port)


def cmd_dora(args: argparse.Namespace) -> int:
    import json

    from scripts.dora_metrics import collect_dora_metrics

    report = collect_dora_metrics()
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print(f"DORA status: {report['statistical_status']}")
        print(f"Official semver tags (n): {report['production_release_sample_size']}")
        mttr = report["metrics"]["mttr_seconds"]["drill_auto_rollback_seconds"]
        print(f"Drill Auto-Rollback MTTR: {mttr}s")
    return 0


def collect_sre_stats(repo_root: Path | None = None) -> dict[str, object]:
    import json
    import re

    root = repo_root or Path(__file__).resolve().parents[1]
    manifests = sorted((root / "docs" / "releases").glob("*.json"))
    rules_path = root / "deploy" / "observability" / "prometheus" / "rules" / "booking-alerts.yml"
    alert_names = (
        re.findall(r"^\s*-\s+alert:\s*(\S+)", rules_path.read_text(encoding="utf-8"), re.M)
        if rules_path.is_file()
        else []
    )
    evidence_ids = (
        "e11-live-alert-drill",
        "w3-resilience-e2e-drill",
        "w4-backup-restore-drill",
        "w4-k6-capacity-drill",
    )
    evidences: dict[str, object] = {}
    for eid in evidence_ids:
        epath = root / "docs" / "evidence" / f"{eid}.json"
        if epath.is_file():
            data = json.loads(epath.read_text(encoding="utf-8"))
            evidences[eid] = {
                "status": data.get("status"),
                "source_commit": data.get("source_commit"),
                "run_id": data.get("run_id"),
                "metrics": data.get("metrics", {}),
            }
        else:
            evidences[eid] = {"status": "NOT_VERIFIED"}

    return {
        "official_manifest_count": len(manifests),
        "official_manifests": [p.name for p in manifests],
        "alert_rule_count": len(alert_names),
        "alert_rules": alert_names,
        "runtime_evidences": evidences,
    }


def cmd_stats(args: argparse.Namespace) -> int:
    import json

    stats = collect_sre_stats()
    if args.json:
        print(json.dumps(stats, indent=2))
    else:
        print(f"Official manifests: {stats['official_manifest_count']}")
        print(f"Alert rules: {stats['alert_rule_count']} ({', '.join(stats['alert_rules'])})")
        for eid, info in stats["runtime_evidences"].items():
            print(f"  - {eid}: {info.get('status')}")
    return 0


def cmd_verify_all(args: argparse.Namespace) -> int:
    import json

    from scripts.check_container_hardening import run_hardening_checks
    from scripts.dora_metrics import collect_dora_metrics
    from scripts.evidence_lib import sha256_file
    from scripts.validate_manifests import validate_manifest_files

    root = Path(__file__).resolve().parents[1]
    manifests = sorted((root / "docs" / "releases").glob("*.json"))
    manifest_rep = validate_manifest_files(manifests, repo_root=root)
    hardening_rep = run_hardening_checks(repo_root=root)
    dora_rep = collect_dora_metrics(repo_root=root)

    # Check PRR cross-audit if available (without invoking verify-all recursively)
    prr_check: dict[str, object] = {"status": "NOT_VERIFIED", "passed": True}
    audit_module = root / "scripts" / "audit_prr.py"
    if audit_module.is_file():
        from scripts.audit_prr import run_prr_audit

        prr_rep = run_prr_audit(repo_root=root)
        prr_check = {
            "status": "PASS" if prr_rep.passed else "FAIL",
            "passed": prr_rep.passed,
            "issues": len(prr_rep.issues),
        }

    # Verify committed runtime evidence artifacts (target_application_sut)
    sut_checks: dict[str, dict[str, object]] = {}
    for eid in (
        "e11-live-alert-drill",
        "w3-resilience-e2e-drill",
        "w4-backup-restore-drill",
        "w4-k6-capacity-drill",
    ):
        epath = root / "docs" / "evidence" / f"{eid}.json"
        if not epath.is_file():
            sut_checks[eid] = {"status": "NOT_VERIFIED", "passed": not args.strict}
            continue
        edata = json.loads(epath.read_text(encoding="utf-8"))
        raw_log = root / str(edata.get("raw_log_path", ""))
        hash_ok = raw_log.is_file() and sha256_file(raw_log) == edata.get("raw_log_sha256")
        ok = edata.get("status") == "PASS" and edata.get("exit_code") == 0 and hash_ok
        sut_checks[eid] = {
            "status": "PASS" if ok else "FAIL",
            "passed": ok,
            "source_commit": edata.get("source_commit"),
            "raw_log_sha256_match": hash_ok,
        }

    cp_passed = manifest_rep.valid and hardening_rep.passed and bool(prr_check["passed"])
    sut_passed = all(bool(item["passed"]) for item in sut_checks.values())
    overall_ok = cp_passed and sut_passed

    report = {
        "strict": bool(args.strict),
        "overall_status": "PASS" if overall_ok else "FAIL",
        "sre_control_plane": {
            "status": "PASS" if cp_passed else "FAIL",
            "manifest_validation": {
                "passed": manifest_rep.valid,
                "checked": len(manifest_rep.checked_files),
            },
            "container_hardening": {
                "passed": hardening_rep.passed,
                "checked": len(hardening_rep.checked_files),
            },
            "prr_audit": prr_check,
            "dora_status": dora_rep["statistical_status"],
        },
        "target_application_sut": {
            "status": "PASS" if sut_passed else "FAIL",
            "runtime_evidences": sut_checks,
        },
    }

    artifacts_dir = root / ".artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    (artifacts_dir / "verify-all-report.json").write_text(
        json.dumps(report, indent=2) + "\n", encoding="utf-8"
    )

    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("=" * 60)
        print(f"SRE Verify-All (strict={args.strict}): {report['overall_status']}")
        print(f"  [sre_control_plane]      {report['sre_control_plane']['status']}")
        print(f"  [target_application_sut] {report['target_application_sut']['status']}")
        print("=" * 60)
    return 0 if overall_ok else 1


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
    pf.add_argument("--budget-file", default=None, help="Optional Error Budget JSON file")
    pf.add_argument(
        "--enforce-budget-gate",
        action="store_true",
        help="Fail-closed if Error Budget file is missing, exhausted, or SEV1 is open",
    )
    pf.add_argument("--emergency-override", action="store_true")
    pf.add_argument("--reason", default=None, help="Audit reason required for emergency override")
    pf.add_argument("--json", action="store_true", help="Output report as JSON")

    # deploy
    dp = sub.add_parser("deploy", help="Execute manifest-driven deployment")
    dp.add_argument("--manifest", required=True, help="Target release manifest JSON path")
    dp.add_argument("--compose-file", default="deploy/compose.production.yaml")
    dp.add_argument("--dry-run", action="store_true")
    dp.add_argument("--skip-container-ops", action="store_true")

    # verify-manifests
    vm = sub.add_parser("verify-manifests", help="Validate official release manifests")
    vm.add_argument("--manifests-dir", default="docs/releases")
    vm.add_argument("--json", action="store_true")

    # backup-drill
    bd = sub.add_parser("backup-drill", help="Run isolated PostgreSQL backup/restore DR drill")
    bd.add_argument("--project", default="sre-drill-dr")
    bd.add_argument("--backend-port", type=int, default=18002)

    # dora
    dr = sub.add_parser("dora", help="Collect traceable DORA metrics from repo")
    dr.add_argument("--json", action="store_true")

    # stats
    st = sub.add_parser("stats", help="Collect deterministic SRE stats from evidence and repo")
    st.add_argument("--json", action="store_true")

    # verify-all
    va = sub.add_parser("verify-all", help="Run unified SRE control-plane and SUT verification")
    va.add_argument("--strict", action="store_true")
    va.add_argument("--json", action="store_true")

    return parser


def main() -> None:
    parser = build_parser()
    args = parser.parse_args()

    handlers = {
        "status": cmd_status,
        "doctor": cmd_doctor,
        "health": cmd_health,
        "deploy": cmd_deploy,
        "rollback": cmd_rollback,
        "budget": cmd_budget,
        "history": cmd_history,
        "preflight": cmd_preflight,
        "verify-manifests": cmd_verify_manifests,
        "backup-drill": cmd_backup_drill,
        "dora": cmd_dora,
        "stats": cmd_stats,
        "verify-all": cmd_verify_all,
    }
    handler = handlers.get(args.command)
    if handler:
        sys.exit(handler(args))


if __name__ == "__main__":
    main()
