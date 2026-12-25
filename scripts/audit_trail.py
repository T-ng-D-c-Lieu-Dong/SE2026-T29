"""Structured JSONL audit trail for SRE deployment, lock, and rollback events (W3)."""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

AUDIT_EVENTS = frozenset(
    {
        "preflight",
        "lock_acquired",
        "deploy_started",
        "smoke_failed",
        "auto_rollback_triggered",
        "rollback_succeeded",
        "rollback_failed",
        "lock_released",
        "stale_lock_recovered",
        "emergency_override",
    }
)


class AuditTrail:
    """Append-only structured JSONL audit log stored under state_dir."""

    def __init__(self, state_dir: Path | str | None = None) -> None:
        resolved = state_dir or os.getenv("BOOKING_STATE_DIR", "deploy")
        self.state_dir = Path(resolved).resolve()
        self.audit_file = self.state_dir / "audit-trail.jsonl"

    def record(
        self,
        event: str,
        *,
        release: str | None = None,
        status: str = "info",
        details: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if event not in AUDIT_EVENTS:
            raise ValueError(f"Unsupported audit event '{event}'. Allowed: {sorted(AUDIT_EVENTS)}")
        ts = datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
        entry: dict[str, Any] = {
            "timestamp": ts,
            "event": event,
            "pid": os.getpid(),
            "status": status,
        }
        if release is not None:
            entry["release"] = release
        if details:
            entry["details"] = details

        self.state_dir.mkdir(parents=True, exist_ok=True)
        with self.audit_file.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry, sort_keys=True) + "\n")
        return entry

    def read_events(self) -> list[dict[str, Any]]:
        if not self.audit_file.is_file():
            return []
        events: list[dict[str, Any]] = []
        for raw_line in self.audit_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if line:
                events.append(json.loads(line))
        return events
