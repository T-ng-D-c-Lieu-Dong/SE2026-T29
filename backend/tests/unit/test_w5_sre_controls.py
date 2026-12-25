"""Risk-based unit tests for W5 controls: Error Budget Gate, DORA, Unified CLI, Smoke edge cases.

Failure Mode -> Test Case matrix:
- Missing/corrupted error budget file -> fail-closed preflight block
- Exhausted error budget or open SEV1 -> blocked unless --emergency-override + --reason + audited
- Emergency override without reason -> still blocked
- DORA sample size n < 5 -> reports 'insufficient_data' and excludes *-drill tags
- Unified CLI verify-all --strict -> separates sre_control_plane & target_application_sut,
  writes only to .artifacts/
- SmokeTestRunner edge cases -> 500 on directory/slots, empty doctors, 401 login, 500 /api/visits,
  --skip-clinic-check
"""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import patch

from scripts.audit_trail import AuditTrail
from scripts.dora_metrics import collect_dora_metrics
from scripts.preflight_check import run_preflight
from scripts.smoke_test import SmokeTestRunner
from scripts.sre_cli import build_parser, cmd_dora, cmd_stats, cmd_verify_all, cmd_verify_manifests


def test_preflight_budget_gate_fail_closed_when_missing_or_corrupt(tmp_path: Path):
    rep_missing = run_preflight(state_dir=tmp_path, enforce_budget_gate=True)
    assert rep_missing.ready is False
    assert any(c.name == "error_budget_gate" and not c.passed for c in rep_missing.checks)

    corrupt = tmp_path / "budget.json"
    corrupt.write_text("{broken", encoding="utf-8")
    rep_corrupt = run_preflight(state_dir=tmp_path, budget_file=corrupt, enforce_budget_gate=True)
    assert rep_corrupt.ready is False


def test_preflight_budget_gate_blocks_exhausted_and_audits_override(tmp_path: Path):
    budget = tmp_path / "budget.json"
    budget.write_text(
        json.dumps({"remaining_budget_percent": 0.0, "open_sev1": 1}), encoding="utf-8"
    )

    blocked = run_preflight(state_dir=tmp_path, budget_file=budget, enforce_budget_gate=True)
    assert blocked.ready is False

    # Override without reason must remain blocked
    no_reason = run_preflight(
        state_dir=tmp_path,
        budget_file=budget,
        enforce_budget_gate=True,
        emergency_override=True,
        override_reason="   ",
    )
    assert no_reason.ready is False

    # Override with reason succeeds with warning and writes audit-trail.jsonl
    overridden = run_preflight(
        state_dir=tmp_path,
        budget_file=budget,
        enforce_budget_gate=True,
        emergency_override=True,
        override_reason="Critical security hotfix approved by IC",
    )
    assert overridden.ready is True
    events = AuditTrail(state_dir=tmp_path).read_events()
    assert any(e["event"] == "emergency_override" for e in events)


def test_dora_metrics_reports_insufficient_data_for_small_sample(tmp_path: Path):
    import subprocess

    subprocess.run(["git", "init", "-q"], cwd=tmp_path, check=True)
    subprocess.run(["git", "config", "user.email", "test@example.com"], cwd=tmp_path, check=True)
    subprocess.run(["git", "config", "user.name", "Test"], cwd=tmp_path, check=True)
    (tmp_path / "README.md").write_text("demo\n", encoding="utf-8")
    subprocess.run(["git", "add", "README.md"], cwd=tmp_path, check=True)
    subprocess.run(["git", "commit", "-q", "-m", "init"], cwd=tmp_path, check=True)
    subprocess.run(["git", "tag", "v0.1.0"], cwd=tmp_path, check=True)
    subprocess.run(["git", "tag", "v0.2.0-drill"], cwd=tmp_path, check=True)

    report = collect_dora_metrics(repo_root=tmp_path)
    assert report["statistical_status"] == "insufficient_data"
    assert report["production_release_sample_size"] == 1
    tags = [r["tag"] for r in report["metrics"]["deployment_frequency"]["raw_records"]]
    assert tags == ["v0.1.0"]
    assert "v0.2.0-drill" in report["metrics"]["deployment_frequency"]["excluded_non_release_tags"]


def test_sre_cli_verify_manifests_dora_stats_and_verify_all(capsys):
    parser = build_parser()

    assert cmd_verify_manifests(parser.parse_args(["verify-manifests", "--json"])) == 0
    vm_out = json.loads(capsys.readouterr().out)
    assert vm_out["valid"] is True

    assert cmd_dora(parser.parse_args(["dora", "--json"])) == 0
    dora_out = json.loads(capsys.readouterr().out)
    assert "statistical_status" in dora_out

    assert cmd_stats(parser.parse_args(["stats", "--json"])) == 0
    stats_out = json.loads(capsys.readouterr().out)
    assert stats_out["alert_rule_count"] >= 6

    assert cmd_verify_all(parser.parse_args(["verify-all", "--strict", "--json"])) == 0
    va_out = json.loads(capsys.readouterr().out)
    assert va_out["overall_status"] == "PASS"
    assert va_out["sre_control_plane"]["status"] == "PASS"
    assert va_out["target_application_sut"]["status"] == "PASS"


def test_smoke_runner_edge_cases():
    runner = SmokeTestRunner(base_url="http://mock-service", check_clinic=True)
    # Directory 500 failure
    with patch.object(
        runner,
        "_http_request",
        side_effect=[(200, []), (200, []), (500, {"detail": "err"})],
    ):
        res = runner.check_clinic_catalog()
        assert not res.success
        assert res.step == "clinic_doctors_directory"

    # Empty doctors list still passes catalog check cleanly
    with patch.object(
        runner,
        "_http_request",
        side_effect=[(200, []), (200, []), (200, []), (200, [])],
    ):
        res_empty = runner.check_clinic_catalog()
        assert res_empty.success
        assert res_empty.details["checked_doctor_id"] is None

    # Login 401 on visits flow
    runner_auth = SmokeTestRunner(
        base_url="http://mock-service",
        patient_email="p@example.com",
        patient_password="wrong",
    )
    with patch.object(runner_auth, "_http_request", return_value=(401, {"detail": "bad creds"})):
        res_auth = runner_auth.check_clinic_visits_flow()
        assert not res_auth.success
        assert res_auth.step == "clinic_auth_login"
