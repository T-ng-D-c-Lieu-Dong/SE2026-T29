"""Positive and negative tests for fail-closed release manifest integrity gate (W1)."""

from __future__ import annotations

import json
from pathlib import Path

from scripts.validate_manifests import validate_manifest_files

REPO_ROOT = Path(__file__).resolve().parents[3]
REAL_COMMIT_SHA = "e0426ba69da49d4f2bd56718a0f7a6392d8dcae2"
VALID_DIGEST = "sha256:" + "a" * 64


def _write_manifest(path: Path, payload: dict) -> Path:
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return path


def _base_manifest(**overrides) -> dict:
    data = {
        "schema_version": "1.0.0",
        "release": "v0.9.0",
        "commit_sha": REAL_COMMIT_SHA,
        "migration_revision": "20261007_0001",
        "created_at": "2026-12-25T00:00:00Z",
        "compatibility": {
            "min_compatible_schema": "20261007_0001",
            "rollback_window_supported": True,
        },
        "images": {
            "backend": {
                "repository": "ghcr.io/t-ng-d-c-lieu-dong/booking-backend",
                "tag": "v0.9.0",
                "digest": VALID_DIGEST,
            }
        },
    }
    data.update(overrides)
    return data


def test_official_manifests_in_repo_pass():
    paths = sorted((REPO_ROOT / "docs" / "releases").glob("*.json"))
    report = validate_manifest_files(paths, repo_root=REPO_ROOT)
    assert report.valid is True, report.summary_text()
    assert len(report.checked_files) >= 2


def test_rejects_fake_commit_sha(tmp_path: Path):
    m = _write_manifest(tmp_path / "bad-sha.json", _base_manifest(commit_sha="f" * 40))
    report = validate_manifest_files([m], repo_root=REPO_ROOT)
    assert report.valid is False
    assert any(i.code == "unknown_commit_sha" for i in report.issues)


def test_rejects_latest_tag_and_invalid_digest(tmp_path: Path):
    bad = _base_manifest(
        images={
            "backend": {
                "repository": "ghcr.io/org/booking-backend",
                "tag": "latest",
                "digest": "sha256:short",
            }
        }
    )
    m = _write_manifest(tmp_path / "latest.json", bad)
    report = validate_manifest_files([m], repo_root=REPO_ROOT)
    assert report.valid is False
    codes = {i.code for i in report.issues}
    assert "mutable_tag" in codes
    assert "unpinned_digest" in codes


def test_rejects_unknown_min_compatible_schema(tmp_path: Path):
    bad = _base_manifest(
        compatibility={
            "min_compatible_schema": "99999999_9999",
            "rollback_window_supported": True,
        }
    )
    m = _write_manifest(tmp_path / "bad-mig.json", bad)
    report = validate_manifest_files([m], repo_root=REPO_ROOT)
    assert report.valid is False
    assert any(i.code == "unknown_min_compatible_schema" for i in report.issues)


def test_rejects_duplicate_release_versions(tmp_path: Path):
    m1 = _write_manifest(tmp_path / "a.json", _base_manifest(release="v0.9.9"))
    m2 = _write_manifest(tmp_path / "b.json", _base_manifest(release="v0.9.9"))
    report = validate_manifest_files([m1, m2], repo_root=REPO_ROOT)
    assert report.valid is False
    assert any(i.code == "duplicate_release" for i in report.issues)


def test_rejects_corrupted_json(tmp_path: Path):
    bad = tmp_path / "corrupt.json"
    bad.write_text("{not-json", encoding="utf-8")
    report = validate_manifest_files([bad], repo_root=REPO_ROOT)
    assert report.valid is False
    assert any(i.code == "schema_error" for i in report.issues)
