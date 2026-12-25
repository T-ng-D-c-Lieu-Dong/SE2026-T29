"""Unit tests for unified SRE operational CLI (TASK-005 / TASK-007 Hardening)."""

from pathlib import Path

import pytest
from scripts.deploy_lock import DeploymentLock, LockMetadata
from scripts.release_manifest import ReleaseManifest
from scripts.sre_cli import build_parser, cmd_budget, cmd_doctor, cmd_status


def test_sre_cli_parser_commands():
    parser = build_parser()

    args_status = parser.parse_args(["status"])
    assert args_status.command == "status"

    args_budget = parser.parse_args(["budget", "--total", "1000", "--errors", "5"])
    assert args_budget.command == "budget"
    assert args_budget.total == 1000
    assert args_budget.errors == 5

    args_rollback = parser.parse_args(["rollback", "--dry-run"])
    assert args_rollback.command == "rollback"
    assert args_rollback.dry_run is True


def test_cmd_status_with_manifest(tmp_path: Path, capsys):
    state_dir = tmp_path
    manifest_path = state_dir / "current-manifest.json"
    manifest = ReleaseManifest.load(Path("docs/releases/v0.2.1.json"))
    manifest_path.write_text(manifest.to_json(), encoding="utf-8")

    parser = build_parser()
    args = parser.parse_args(["--state-dir", str(state_dir), "status"])
    code = cmd_status(args)

    assert code == 0
    out = capsys.readouterr().out
    assert "Active Release:     v0.2.1" in out
    assert "Deployment Lock:    UNLOCKED" in out


def test_cmd_budget_nominal_and_violation(capsys):
    parser = build_parser()

    # OK scenario
    args_ok = parser.parse_args(["budget", "--total", "1000", "--errors", "2"])
    code_ok = cmd_budget(args_ok)
    assert code_ok == 0
    out_ok = capsys.readouterr().out
    assert "Status: [OK]" in out_ok

    # Critical scenario
    args_crit = parser.parse_args(["budget", "--total", "1000", "--errors", "150"])
    code_crit = cmd_budget(args_crit)
    assert code_crit == 1
    out_crit = capsys.readouterr().out
    assert "Status: [CRITICAL]" in out_crit


def test_cmd_status_with_active_lock(tmp_path: Path, capsys):
    lock = DeploymentLock(lock_dir=tmp_path / ".deploy.lock", operation="drill_deploy")
    lock.acquire()
    try:
        parser = build_parser()
        args = parser.parse_args(["--state-dir", str(tmp_path), "status"])
        code = cmd_status(args)
        assert code == 0
        out = capsys.readouterr().out
        assert "LOCKED" in out
        assert "drill_deploy" in out
    finally:
        lock.release()


def test_cmd_doctor_healthy_and_stale_lock(tmp_path: Path, capsys):
    parser = build_parser()
    args = parser.parse_args(["--state-dir", str(tmp_path), "doctor"])
    assert cmd_doctor(args) == 0
    out = capsys.readouterr().out
    assert "SRE Environment Doctor" in out

    # Simulate stale lock
    lock_dir = tmp_path / ".deploy.lock"
    lock_dir.mkdir()
    stale_meta = LockMetadata(
        pid=99999999,
        operation="crashed",
        acquired_at="2026-01-01T00:00:00Z",
    )
    (lock_dir / "lock_metadata.json").write_text(stale_meta.to_json(), encoding="utf-8")
    assert cmd_doctor(args) == 1
    out_stale = capsys.readouterr().out
    assert "Stale lock detected" in out_stale


def test_sre_cli_invalid_subcommand():
    parser = build_parser()
    with pytest.raises(SystemExit):
        parser.parse_args(["unknown-cmd"])


def test_sre_cli_health_clinic_options():
    parser = build_parser()
    args = parser.parse_args(
        [
            "health",
            "--user-id",
            "probe-1",
            "--patient-email",
            "pat@example.com",
            "--patient-password",
            "pw",
            "--skip-clinic-check",
        ]
    )
    assert args.command == "health"
    assert args.user_id == "probe-1"
    assert args.patient_email == "pat@example.com"
    assert args.patient_password == "pw"
    assert args.skip_clinic_check is True


def test_cmd_history_filtering_limit_and_json(tmp_path: Path, capsys):
    import json

    from scripts.deploy_history import DeploymentHistory, HistoryEntry
    from scripts.sre_cli import cmd_history

    parser = build_parser()
    empty_args = parser.parse_args(["--state-dir", str(tmp_path), "history"])
    assert cmd_history(empty_args) == 0
    assert "No deployment/rollback history entries found." in capsys.readouterr().out

    history = DeploymentHistory(state_dir=tmp_path)
    for i, op in enumerate(("deploy", "rollback", "deploy")):
        history.append_entry(
            HistoryEntry(
                operation=op,
                release=f"v0.1.{i}",
                commit_sha=f"sha{i}",
                status="success",
                started_at="2026-12-06T08:00:00+00:00",
                ended_at="2026-12-06T08:00:05+00:00",
                duration_seconds=5.0 + i,
            )
        )

    args = parser.parse_args(
        ["--state-dir", str(tmp_path), "history", "--operation", "deploy", "--limit", "1", "--json"]
    )
    assert cmd_history(args) == 0
    items = json.loads(capsys.readouterr().out)
    assert len(items) == 1
    assert items[0]["release"] == "v0.1.2"


def test_cmd_preflight_ready_and_blocked(tmp_path: Path, capsys):
    import json

    from scripts.sre_cli import cmd_preflight

    parser = build_parser()
    ok_args = parser.parse_args(["--state-dir", str(tmp_path), "preflight", "--json"])
    assert cmd_preflight(ok_args) == 0
    payload = json.loads(capsys.readouterr().out)
    assert payload["ready"] is True

    bad_args = parser.parse_args(["--state-dir", str(tmp_path / "missing"), "preflight", "--json"])
    assert cmd_preflight(bad_args) == 1
    bad_payload = json.loads(capsys.readouterr().out)
    assert bad_payload["ready"] is False

    sub_args = parser.parse_args(
        ["preflight", "--state-dir", str(tmp_path), "--target", "eks", "--json"]
    )
    assert cmd_preflight(sub_args) == 0
    eks_payload = json.loads(capsys.readouterr().out)
    assert eks_payload["ready"] is True
    assert any(c["name"] == "gitops_workflow" and c["passed"] for c in eks_payload["checks"])
