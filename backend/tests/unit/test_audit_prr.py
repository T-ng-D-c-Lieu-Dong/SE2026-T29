"""Positive and negative tests for PRR Cross-Audit Gate (W6)."""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from scripts.audit_prr import run_prr_audit

REPO_ROOT = Path(__file__).resolve().parents[3]


def _copy_minimal_repo(tmp_path: Path) -> Path:
    for rel in (
        "docs/releases/production-readiness-review.md",
        "docs/releases/README.md",
        "docs/releases/v0.1.0.json",
        "docs/releases/v0.2.1.json",
        "docs/releases/release-notes-v1.0.0.md",
        "docs/releases/release-process.md",
        "docs/releases/migration-policy.md",
        "docs/releases/drill-release.md",
        "docs/releases/examples/v0.2.0-drill.json",
        "docs/runbooks/observability-alerts.md",
        "docs/sre/slo-policy.md",
        "docs/incidents/2026-11-23-official-drill-report.md",
        "docs/evidence/index.json",
        "docs/evidence/e11-live-alert-drill.json",
        "docs/evidence/w3-resilience-e2e-drill.json",
        "docs/evidence/w4-backup-restore-drill.json",
        "docs/evidence/w4-k6-capacity-drill.json",
        "docs/evidence/raw/e11-live-alert-drill.log",
        "docs/evidence/raw/w3-resilience-e2e-drill.log",
        "docs/evidence/raw/w4-backup-restore-drill.log",
        "docs/evidence/raw/w4-k6-capacity-drill.log",
        "deploy/observability/prometheus/rules/booking-alerts.yml",
        "deploy/observability/prometheus/tests/booking-alerts.test.yml",
        "scripts/validate_manifests.py",
        "scripts/check_container_hardening.py",
        "scripts/deploy.py",
        "scripts/rollback.py",
        "scripts/rollback_guard.py",
        "scripts/audit_trail.py",
        "scripts/backup_restore_drill.py",
        "scripts/sre_cli.py",
        "scripts/preflight_check.py",
        "scripts/dora_metrics.py",
        "scripts/audit_prr.py",
        "loadtest/stress_breakpoint.js",
        "loadtest/clinic.js",
        "loadtest/tests/clinic.test.mjs",
        "loadtest/tests/booking.test.mjs",
        ".github/workflows/release.yml",
        "backend/tests/unit/test_validate_manifests.py",
        "backend/tests/unit/test_check_container_hardening.py",
        "backend/tests/unit/test_deploy_and_rollback.py",
        "backend/tests/unit/test_audit_trail_and_resilience.py",
        "backend/tests/unit/test_w5_sre_controls.py",
        "backend/tests/unit/test_sre_cli.py",
        "backend/tests/unit/test_audit_prr.py",
    ):
        src = REPO_ROOT / rel
        if src.is_file():
            dst = tmp_path / rel
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
    shutil.copytree(
        REPO_ROOT / "backend" / "alembic" / "versions",
        tmp_path / "backend" / "alembic" / "versions",
    )
    return tmp_path


def test_real_repo_prr_audit_passes():
    report = run_prr_audit(repo_root=REPO_ROOT)
    assert report.passed is True, report.summary_text()


def test_negative_prr_number_tampering_fails_gate(tmp_path: Path):
    root = _copy_minimal_repo(tmp_path)
    prr = root / "docs" / "releases" / "production-readiness-review.md"
    prr.write_text(prr.read_text(encoding="utf-8").replace("**6**", "**99**", 1), encoding="utf-8")

    report = run_prr_audit(repo_root=root, check_git_ancestry=False)
    assert report.passed is False
    assert any(i.code == "prr_metrics_drift" for i in report.issues)


def test_negative_missing_runbook_anchor_fails_gate(tmp_path: Path):
    root = _copy_minimal_repo(tmp_path)
    rb = root / "docs" / "runbooks" / "observability-alerts.md"
    rb.write_text(
        rb.read_text(encoding="utf-8").replace("## HighErrorRate", "## RenamedHeading"),
        encoding="utf-8",
    )

    report = run_prr_audit(repo_root=root, check_git_ancestry=False)
    assert report.passed is False
    assert any(i.code == "missing_runbook_anchor" for i in report.issues)


def test_negative_corrupted_evidence_checksum_fails_gate(tmp_path: Path):
    root = _copy_minimal_repo(tmp_path)
    ev = root / "docs" / "evidence" / "e11-live-alert-drill.json"
    data = json.loads(ev.read_text(encoding="utf-8"))
    data["raw_log_sha256"] = "0" * 64
    ev.write_text(json.dumps(data, indent=2), encoding="utf-8")

    report = run_prr_audit(repo_root=root, check_git_ancestry=False)
    assert report.passed is False
    assert any(i.code == "raw_log_sha256_mismatch" for i in report.issues)


def test_negative_latest_manifest_digest_fails_gate(tmp_path: Path):
    root = _copy_minimal_repo(tmp_path)
    m = root / "docs" / "releases" / "v0.2.1.json"
    data = json.loads(m.read_text(encoding="utf-8"))
    data["images"]["backend"]["tag"] = "latest"
    m.write_text(json.dumps(data, indent=2), encoding="utf-8")

    report = run_prr_audit(repo_root=root, check_git_ancestry=False)
    assert report.passed is False
    assert any(i.code == "manifest_gate_failed" for i in report.issues)
