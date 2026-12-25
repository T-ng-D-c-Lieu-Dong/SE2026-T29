"""Unit tests for JSONL AuditTrail, drill isolation guard, and resilience failure paths (W3)."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import patch

import pytest
from scripts.audit_trail import AuditTrail
from scripts.evidence_lib import enforce_isolated_drill_project
from scripts.release_manifest import ReleaseManifest
from scripts.rollback import Rollbacker


def test_audit_trail_records_and_rejects_unknown_event(tmp_path: Path):
    trail = AuditTrail(state_dir=tmp_path)
    trail.record("preflight", release="v0.2.1", status="pass")
    trail.record("emergency_override", release="v0.2.1", details={"reason": "SEV1 hotfix"})
    events = trail.read_events()
    assert [e["event"] for e in events] == ["preflight", "emergency_override"]
    assert events[1]["details"]["reason"] == "SEV1 hotfix"

    with pytest.raises(ValueError, match="Unsupported audit event"):
        trail.record("not_a_real_event")


def test_enforce_isolated_drill_project_blocks_production_names():
    assert enforce_isolated_drill_project("sre-drill-w3") == "sre-drill-w3"
    for forbidden in ("booking", "production", "default", ""):
        with pytest.raises(ValueError, match="sre-drill-"):
            enforce_isolated_drill_project(forbidden)


def test_rollback_failure_records_audit_and_releases_lock(tmp_path: Path):
    manifest = ReleaseManifest.load(Path("docs/releases/v0.2.1.json"))
    target = tmp_path / "previous-manifest.json"
    manifest.save(target)

    rb = Rollbacker(
        target_manifest=target,
        state_dir=tmp_path,
        skip_container_ops=False,
        enforce_guard=False,
    )
    with (
        patch.object(rb, "recreate_containers", side_effect=RuntimeError("compose crash")),
        pytest.raises(RuntimeError, match="compose crash"),
    ):
        rb.run()

    events = [e["event"] for e in AuditTrail(tmp_path).read_events()]
    assert "lock_acquired" in events
    assert "rollback_failed" in events
    assert "lock_released" in events
    assert not (tmp_path / ".deploy.lock").exists()
