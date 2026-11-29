"""Unit tests for database snapshot manager (TASK-005 / TASK-007 Hardening)."""

import os
from pathlib import Path

import pytest

from scripts.db_snapshot import DatabaseSnapshotManager


def test_db_snapshot_dry_run(tmp_path: Path):
    mgr = DatabaseSnapshotManager(backup_dir=tmp_path)
    output = mgr.create_dump(prefix="test_snap", dry_run=True)

    assert output.is_file()
    assert "test_snap" in output.name
    content = output.read_text(encoding="utf-8")
    assert "DRY-RUN DUMP" in content


def test_db_snapshot_list_and_verify(tmp_path: Path):
    mgr = DatabaseSnapshotManager(backup_dir=tmp_path)
    file1 = tmp_path / "snap1.sql"
    file1.write_text("-- PostgreSQL database dump\nSELECT 1;\n", encoding="utf-8")

    items = mgr.list_snapshots()
    assert len(items) == 1
    assert items[0].filename == "snap1.sql"
    assert items[0].size_bytes > 0

    assert mgr.verify_dump(file1) is True

    # Empty file
    empty_file = tmp_path / "empty.sql"
    empty_file.write_text("", encoding="utf-8")
    assert mgr.verify_dump(empty_file) is False
    assert mgr.verify_dump(tmp_path / "missing.sql") is False


def test_db_snapshot_prune_keeps_newest(tmp_path: Path):
    mgr = DatabaseSnapshotManager(backup_dir=tmp_path)
    files = []
    for idx in range(4):
        p = tmp_path / f"snap_{idx}.sql"
        p.write_text(f"-- dump {idx}\n", encoding="utf-8")
        os.utime(p, (1000 + idx * 10, 1000 + idx * 10))
        files.append(p)

    dry_removed = mgr.prune_snapshots(keep=2, dry_run=True)
    assert len(dry_removed) == 2
    assert all(p.exists() for p in files)

    removed = mgr.prune_snapshots(keep=2, dry_run=False)
    assert {p.name for p in removed} == {"snap_0.sql", "snap_1.sql"}
    assert [s.filename for s in mgr.list_snapshots()] == ["snap_3.sql", "snap_2.sql"]


def test_db_snapshot_prune_invalid_keep_raises(tmp_path: Path):
    mgr = DatabaseSnapshotManager(backup_dir=tmp_path)
    with pytest.raises(ValueError, match="non-negative"):
        mgr.prune_snapshots(keep=-1)
