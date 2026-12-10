"""Unit tests for scripts.preflight_check."""

import json
from pathlib import Path

import pytest
from scripts.deploy_lock import DeploymentLock
from scripts.preflight_check import PreflightReport, main, run_preflight

REFERENCE_MANIFEST = Path(__file__).resolve().parents[3] / "docs" / "releases" / "v0.1.0.json"


def test_preflight_ready_with_valid_manifest(tmp_path: Path):
    report = run_preflight(state_dir=tmp_path, manifest_path=REFERENCE_MANIFEST)
    assert isinstance(report, PreflightReport)
    assert report.ready is True
    assert "READY" in report.summary_text()
    names = {item.name for item in report.checks}
    assert {"state_dir", "deploy_lock", "release_manifest", "tool:python3"}.issubset(names)


def test_preflight_blocked_when_lock_active(tmp_path: Path):
    lock = DeploymentLock(lock_dir=tmp_path / "deploy.lock", operation="ci-runner")
    with lock:
        report = run_preflight(state_dir=tmp_path)
        assert report.ready is False
        lock_check = next(c for c in report.checks if c.name == "deploy_lock")
        assert lock_check.passed is False
        assert "ci-runner" in lock_check.message


def test_preflight_blocked_when_manifest_missing_or_tool_absent(tmp_path: Path):
    report = run_preflight(
        state_dir=tmp_path,
        manifest_path=tmp_path / "missing.json",
        require_tools=("nonexistent_sre_tool_xyz",),
    )
    assert report.ready is False
    failed = {c.name for c in report.checks if not c.passed}
    assert "release_manifest" in failed
    assert "tool:nonexistent_sre_tool_xyz" in failed


def test_preflight_cli_json_and_exit_code(tmp_path: Path, monkeypatch, capsys):
    monkeypatch.setattr(
        "sys.argv",
        ["preflight_check.py", "--state-dir", str(tmp_path), "--json"],
    )
    main()
    payload = json.loads(capsys.readouterr().out)
    assert payload["ready"] is True

    monkeypatch.setattr(
        "sys.argv",
        [
            "preflight_check.py",
            "--state-dir",
            str(tmp_path / "does-not-exist"),
            "--json",
        ],
    )
    with pytest.raises(SystemExit) as exc_info:
        main()
    assert exc_info.value.code == 1


def test_preflight_eks_target_checks_gitops_workflow(tmp_path: Path):
    report = run_preflight(state_dir=tmp_path, target="eks")
    assert report.ready is True
    names = {item.name for item in report.checks}
    assert {"gitops_workflow", "eks_tool:aws", "eks_tool:kubectl"}.issubset(names)

    missing_root_report = run_preflight(state_dir=tmp_path, target="eks", repo_root=tmp_path)
    assert missing_root_report.ready is False
    wf_check = next(c for c in missing_root_report.checks if c.name == "gitops_workflow")
    assert wf_check.passed is False
