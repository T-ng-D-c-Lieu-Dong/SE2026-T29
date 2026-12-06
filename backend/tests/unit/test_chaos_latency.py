"""Unit tests for chaos_latency safety bounds and dry-run behavior."""

import pytest
from scripts.chaos_latency import (
    MAX_DELAY_MS,
    MAX_DURATION_SECONDS,
    MAX_JITTER_MS,
    NetworkChaosController,
)


def test_apply_latency_dry_run_returns_true(capsys):
    controller = NetworkChaosController(interface="lo", dry_run=True)
    assert controller.apply_latency(delay_ms=100, jitter_ms=20, loss_percent=1.5) is True
    out = capsys.readouterr().out
    assert "[CHAOS DRY-RUN]" in out
    assert "100ms" in out


@pytest.mark.parametrize(
    ("kwargs", "pattern"),
    [
        ({"delay_ms": -1}, "non-negative"),
        ({"jitter_ms": -5}, "non-negative"),
        ({"delay_ms": MAX_DELAY_MS + 1}, "delay_ms must not exceed"),
        ({"jitter_ms": MAX_JITTER_MS + 1}, "jitter_ms must not exceed"),
        ({"loss_percent": 101.0}, "loss_percent"),
    ],
)
def test_apply_latency_rejects_out_of_bounds_params(kwargs: dict, pattern: str):
    controller = NetworkChaosController(interface="lo", dry_run=True)
    with pytest.raises(ValueError, match=pattern):
        controller.apply_latency(**kwargs)


def test_run_timed_rejects_excessive_duration():
    controller = NetworkChaosController(interface="lo", dry_run=True)
    with pytest.raises(ValueError, match="duration_seconds"):
        controller.run_timed(duration_seconds=MAX_DURATION_SECONDS + 1)


def test_run_timed_dry_run_clears_latency(capsys):
    controller = NetworkChaosController(interface="lo", dry_run=True)
    assert controller.run_timed(delay_ms=50, jitter_ms=10, duration_seconds=5.0) is True
    out = capsys.readouterr().out
    assert "Would hold chaos for 5.0s" in out
    assert "Would clear network chaos" in out
