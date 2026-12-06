"""Alertmanager webhook payload validator for auto-heal rollback triggers."""

from __future__ import annotations

import argparse
import json
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

DEFAULT_CRITICAL_ALERTS = frozenset({"HighErrorRate", "ApiProbeDown"})


@dataclass
class WebhookValidationResult:
    valid: bool
    should_trigger_rollback: bool
    firing_alerts: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def validate_alertmanager_payload(
    payload: Any,
    critical_alerts: frozenset[str] = DEFAULT_CRITICAL_ALERTS,
) -> WebhookValidationResult:
    """Validate an Alertmanager webhook JSON payload and evaluate rollback trigger."""
    errors: list[str] = []
    if not isinstance(payload, dict):
        return WebhookValidationResult(
            valid=False,
            should_trigger_rollback=False,
            errors=["Payload must be a JSON object"],
        )

    status = payload.get("status")
    if status not in ("firing", "resolved"):
        errors.append("Field 'status' must be 'firing' or 'resolved'")

    alerts = payload.get("alerts")
    if not isinstance(alerts, list):
        errors.append("Field 'alerts' must be a list")
        return WebhookValidationResult(
            valid=False,
            should_trigger_rollback=False,
            errors=errors,
        )

    firing_alerts: list[str] = []
    for idx, alert in enumerate(alerts):
        if not isinstance(alert, dict):
            errors.append(f"alerts[{idx}] must be an object")
            continue
        labels = alert.get("labels")
        if not isinstance(labels, dict) or not labels.get("alertname"):
            errors.append(f"alerts[{idx}].labels.alertname is required")
            continue
        alert_status = alert.get("status", status)
        if alert_status == "firing":
            firing_alerts.append(str(labels["alertname"]))

    valid = len(errors) == 0
    should_trigger = (
        valid and status == "firing" and any(name in critical_alerts for name in firing_alerts)
    )
    return WebhookValidationResult(
        valid=valid,
        should_trigger_rollback=should_trigger,
        firing_alerts=firing_alerts,
        errors=errors,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate Alertmanager webhook payload JSON.")
    parser.add_argument("--payload-file", required=True, help="Path to Alertmanager JSON payload")
    parser.add_argument("--json", action="store_true", help="Output validation result as JSON")
    args = parser.parse_args()

    path = Path(args.payload_file)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        err_res = WebhookValidationResult(
            valid=False,
            should_trigger_rollback=False,
            errors=[f"Failed to read JSON payload: {exc}"],
        )
        if args.json:
            print(json.dumps(err_res.to_dict(), indent=2))
        else:
            print(f"[FAIL] {err_res.errors[0]}", file=sys.stderr)
        sys.exit(1)

    res = validate_alertmanager_payload(data)
    if args.json:
        print(json.dumps(res.to_dict(), indent=2))
    else:
        print(
            f"Valid={res.valid} TriggerRollback={res.should_trigger_rollback} "
            f"Firing={res.firing_alerts}"
        )
    if not res.valid:
        sys.exit(1)


if __name__ == "__main__":
    main()
