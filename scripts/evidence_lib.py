"""Standardized SRE Evidence JSON writer, verifier, and drill safety guards."""

from __future__ import annotations

import hashlib
import json
import os
import platform
import subprocess
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REQUIRED_EVIDENCE_FIELDS = (
    "evidence_id",
    "run_id",
    "command",
    "exit_code",
    "started_at",
    "finished_at",
    "source_commit",
    "environment",
    "status",
    "raw_log_path",
    "raw_log_sha256",
)
VALID_STATUSES = frozenset({"PASS", "FAIL", "BLOCKED", "NOT_VERIFIED"})
DRILL_PROJECT_PREFIX = "sre-drill-"


def enforce_isolated_drill_project(project_name: str) -> str:
    """Fail-closed guard: destructive drills must run under an isolated Compose project."""
    cleaned = project_name.strip()
    if not cleaned.startswith(DRILL_PROJECT_PREFIX):
        raise ValueError(
            f"Refusing to run destructive drill on non-isolated project '{project_name}'. "
            f"Compose project name MUST start with '{DRILL_PROJECT_PREFIX}'."
        )
    return cleaned


def utc_now_iso() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def current_git_commit(repo_root: Path) -> str:
    proc = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=True,
    )
    return proc.stdout.strip()


def collect_environment_metadata() -> dict[str, Any]:
    """Capture host OS, CPU, RAM, Python, and Docker versions without PII."""
    docker_ver = "unavailable"
    try:
        proc = subprocess.run(
            ["docker", "--version"],
            capture_output=True,
            text=True,
            check=False,
        )
        if proc.returncode == 0:
            docker_ver = proc.stdout.strip()
    except OSError:
        pass

    ram_bytes: int | None = None
    try:
        page_size = os.sysconf("SC_PAGE_SIZE")
        phys_pages = os.sysconf("SC_PHYS_PAGES")
        if isinstance(page_size, int) and isinstance(phys_pages, int):
            ram_bytes = page_size * phys_pages
    except (AttributeError, ValueError, OSError):
        pass

    return {
        "os": f"{platform.system()} {platform.release()} ({platform.machine()})",
        "cpu_count": os.cpu_count(),
        "ram_gb": round(ram_bytes / (1024**3), 2) if ram_bytes else None,
        "python_version": platform.python_version(),
        "docker_version": docker_ver,
    }


def write_evidence_record(
    *,
    repo_root: Path,
    evidence_path: Path,
    raw_log_path: Path,
    evidence_id: str,
    command: str,
    exit_code: int,
    started_at: str,
    finished_at: str,
    status: str,
    metrics: dict[str, Any] | None = None,
    details: dict[str, Any] | None = None,
    run_id: str | None = None,
    source_commit: str | None = None,
) -> dict[str, Any]:
    """Build and persist a schema-compliant Evidence JSON record."""
    if status not in VALID_STATUSES:
        raise ValueError(f"Invalid evidence status '{status}'. Must be in {sorted(VALID_STATUSES)}")
    if not raw_log_path.is_file():
        raise FileNotFoundError(f"Raw log file missing: {raw_log_path}")

    rel_log = raw_log_path.resolve().relative_to(repo_root.resolve()).as_posix()
    payload: dict[str, Any] = {
        "evidence_id": evidence_id,
        "run_id": run_id or f"{evidence_id}-{uuid.uuid4().hex[:8]}",
        "command": command,
        "exit_code": exit_code,
        "started_at": started_at,
        "finished_at": finished_at,
        "source_commit": source_commit or current_git_commit(repo_root),
        "environment": collect_environment_metadata(),
        "status": status,
        "raw_log_path": rel_log,
        "raw_log_sha256": sha256_file(raw_log_path),
        "metrics": metrics or {},
        "details": details or {},
    }
    evidence_path.parent.mkdir(parents=True, exist_ok=True)
    evidence_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return payload
