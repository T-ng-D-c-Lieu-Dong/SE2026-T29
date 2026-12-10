"""Unit tests for scripts.validate_alert_webhook."""

import json
from pathlib import Path

import pytest
from scripts.validate_alert_webhook import main, validate_alertmanager_payload


def test_valid_firing_critical_alert_triggers_rollback():
    payload = {
        "status": "firing",
        "alerts": [
            {"status": "firing", "labels": {"alertname": "HighErrorRate", "severity": "critical"}}
        ],
    }
    res = validate_alertmanager_payload(payload)
    assert res.valid is True
    assert res.should_trigger_rollback is True
    assert res.firing_alerts == ["HighErrorRate"]


def test_valid_resolved_or_non_critical_does_not_trigger():
    resolved = {
        "status": "resolved",
        "alerts": [{"status": "resolved", "labels": {"alertname": "HighErrorRate"}}],
    }
    res_resolved = validate_alertmanager_payload(resolved)
    assert res_resolved.valid is True
    assert res_resolved.should_trigger_rollback is False

    non_crit = {
        "status": "firing",
        "alerts": [{"status": "firing", "labels": {"alertname": "HighLatencyP95"}}],
    }
    res_non_crit = validate_alertmanager_payload(non_crit)
    assert res_non_crit.valid is True
    assert res_non_crit.should_trigger_rollback is False


def test_invalid_payload_structure_reports_errors():
    res = validate_alertmanager_payload({"status": "unknown", "alerts": [{"labels": {}}]})
    assert res.valid is False
    assert res.should_trigger_rollback is False
    assert len(res.errors) == 2


def test_cli_validates_payload_file(tmp_path: Path, monkeypatch, capsys):
    payload_file = tmp_path / "alert.json"
    payload_file.write_text(
        json.dumps(
            {
                "status": "firing",
                "alerts": [{"status": "firing", "labels": {"alertname": "ApiProbeDown"}}],
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setattr(
        "sys.argv",
        ["validate_alert_webhook.py", "--payload-file", str(payload_file), "--json"],
    )
    main()
    out = json.loads(capsys.readouterr().out)
    assert out["valid"] is True
    assert out["should_trigger_rollback"] is True

    bad_file = tmp_path / "missing.json"
    monkeypatch.setattr(
        "sys.argv",
        ["validate_alert_webhook.py", "--payload-file", str(bad_file), "--json"],
    )
    with pytest.raises(SystemExit) as exc_info:
        main()
    assert exc_info.value.code == 1
