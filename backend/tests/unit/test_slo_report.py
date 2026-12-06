"""Unit tests for scripts.slo_report."""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from scripts.deploy_history import DeploymentHistory, HistoryEntry
from scripts.slo_report import generate_slo_report, main

T0 = datetime(2026, 12, 6, 10, 0, 0, tzinfo=UTC)


def test_generate_slo_report_healthy_with_history(tmp_path: Path):
    history = DeploymentHistory(state_dir=tmp_path)
    history.append_entry(
        HistoryEntry(
            operation="deploy",
            release="v0.3.0",
            commit_sha="aaaabbbbcccc",
            status="success",
            started_at=T0.isoformat(),
            ended_at=(T0 + timedelta(seconds=12)).isoformat(),
            duration_seconds=12.0,
        )
    )
    history.append_entry(
        HistoryEntry(
            operation="rollback",
            release="v0.2.9",
            commit_sha="111122223333",
            status="success",
            started_at=T0.isoformat(),
            ended_at=(T0 + timedelta(seconds=42)).isoformat(),
            duration_seconds=42.0,
            slo_met=True,
        )
    )

    report = generate_slo_report(
        state_dir=tmp_path,
        total_requests=1000,
        error_requests=2,
        now=T0,
    )
    assert report.overall_healthy is True
    assert report.rollback_slo is not None
    assert report.rollback_slo.slo_met is True
    assert report.latest_deploy is not None
    assert report.latest_rollback is not None

    md = report.to_markdown()
    assert "HEALTHY" in md
    assert "v0.3.0" in md
    assert "42.00s" in md


def test_generate_slo_report_unhealthy_on_high_burn_rate(tmp_path: Path):
    report = generate_slo_report(
        state_dir=tmp_path,
        total_requests=1000,
        error_requests=200,
        window_hours=1.0,
        now=T0,
    )
    assert report.overall_healthy is False
    assert report.rollback_slo is None
    data = report.to_dict()
    assert data["overall_healthy"] is False
    assert data["error_budget"]["is_violating"] is True


def test_slo_report_cli_json_and_fail_flag(tmp_path: Path, monkeypatch, capsys):
    monkeypatch.setattr(
        "sys.argv",
        [
            "slo_report.py",
            "--state-dir",
            str(tmp_path),
            "--total-requests",
            "1000",
            "--error-requests",
            "0",
            "--format",
            "json",
        ],
    )
    main()
    payload = json.loads(capsys.readouterr().out)
    assert payload["overall_healthy"] is True

    monkeypatch.setattr(
        "sys.argv",
        [
            "slo_report.py",
            "--state-dir",
            str(tmp_path),
            "--total-requests",
            "100",
            "--error-requests",
            "50",
            "--fail-on-unhealthy",
        ],
    )
    with pytest.raises(SystemExit) as exc_info:
        main()
    assert exc_info.value.code == 1
