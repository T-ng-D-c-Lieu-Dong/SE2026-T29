"""Positive and negative tests for container & workflow hardening gate (W1)."""

from __future__ import annotations

from pathlib import Path

from scripts.check_container_hardening import (
    check_compose_file,
    check_workflow_file,
    run_hardening_checks,
)

REPO_ROOT = Path(__file__).resolve().parents[3]


def test_repo_hardening_gate_passes():
    report = run_hardening_checks(repo_root=REPO_ROOT)
    assert report.passed is True, report.summary_text()


def test_compose_rejects_latest_tag_and_missing_healthcheck(tmp_path: Path):
    compose = tmp_path / "compose.production.yaml"
    compose.write_text(
        """services:
  db:
    image: postgres:latest
    restart: unless-stopped
  backend:
    image: ghcr.io/org/backend@sha256:abc
    healthcheck:
      test: ["CMD", "true"]
  web:
    image: ghcr.io/org/web@sha256:def
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "true"]
""",
        encoding="utf-8",
    )
    issues = check_compose_file(compose, require_prod_services=True)
    codes = {i.code for i in issues}
    assert "forbidden_latest_tag" in codes
    assert "missing_healthcheck" in codes
    assert "missing_restart_policy" in codes


def test_workflow_rejects_continue_on_error_and_or_true_and_missing_permissions(tmp_path: Path):
    wf = tmp_path / "ci.yml"
    wf.write_text(
        """name: Bad CI
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - name: Masked test
        continue-on-error: true
        run: pytest || true
""",
        encoding="utf-8",
    )
    issues = check_workflow_file(wf, forbid_or_true=True)
    codes = {i.code for i in issues}
    assert "missing_permissions" in codes
    assert "forbidden_continue_on_error" in codes
    assert "forbidden_error_masking" in codes
