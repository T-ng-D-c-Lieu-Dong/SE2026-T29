"""Aggregate SRE SLO compliance report (Error Budget + Rollback SLO + History)."""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from scripts.calculate_error_budget import BurnRateResult, ErrorBudgetCalculator
from scripts.deploy_history import DeploymentHistory
from scripts.verify_rollback_slo import RollbackSloResult, evaluate_rollback_slo


@dataclass
class SloAggregateReport:
    generated_at: str
    error_budget: BurnRateResult
    rollback_slo: RollbackSloResult | None
    latest_deploy: dict[str, Any] | None
    latest_rollback: dict[str, Any] | None
    overall_healthy: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "generated_at": self.generated_at,
            "overall_healthy": self.overall_healthy,
            "error_budget": self.error_budget.to_dict(),
            "rollback_slo": self.rollback_slo.to_dict() if self.rollback_slo else None,
            "latest_deploy": self.latest_deploy,
            "latest_rollback": self.latest_rollback,
        }

    def to_markdown(self) -> str:
        eb = self.error_budget
        lines = [
            "# SRE SLO Compliance Report",
            "",
            f"- Generated at (UTC): `{self.generated_at}`",
            f"- Overall Status: **{'HEALTHY' if self.overall_healthy else 'ATTENTION REQUIRED'}**",
            "",
            "## 1. Error Budget",
            f"- SLO Target: `{eb.slo_target * 100:.2f}%`",
            f"- Observed Error Rate: `{eb.observed_error_rate * 100:.4f}%` "
            f"({eb.error_requests}/{eb.total_requests})",
            f"- Burn Rate: `{eb.burn_rate:.2f}x` ({eb.status})",
            "",
            "## 2. Rollback SLO (<= 300s)",
        ]
        if self.rollback_slo:
            rb = self.rollback_slo
            lines.extend(
                [
                    f"- Status: **{'PASS' if rb.slo_met else 'FAIL'}**",
                    f"- Last Release Restored: `{rb.release}` (`{rb.commit_sha[:8]}`)",
                    (
                        f"- Duration: `{rb.duration_seconds:.2f}s` "
                        f"(margin `{rb.margin_seconds:+.2f}s`)"
                    ),
                ]
            )
        else:
            lines.append("- Status: `NO DATA` (no rollback recorded yet)")

        lines.extend(["", "## 3. Recent History"])
        if self.latest_deploy:
            lines.append(
                f"- Latest Deploy: `{self.latest_deploy.get('release')}` "
                f"({self.latest_deploy.get('status')}, "
                f"{self.latest_deploy.get('duration_seconds')}s)"
            )
        else:
            lines.append("- Latest Deploy: `None`")

        if self.latest_rollback:
            lines.append(
                f"- Latest Rollback: `{self.latest_rollback.get('release')}` "
                f"({self.latest_rollback.get('status')}, "
                f"{self.latest_rollback.get('duration_seconds')}s)"
            )
        else:
            lines.append("- Latest Rollback: `None`")

        return "\n".join(lines) + "\n"


def generate_slo_report(
    state_dir: Path | str = "deploy",
    total_requests: int = 1000,
    error_requests: int = 0,
    window_hours: float = 1.0,
    slo_target: float = 0.99,
    rollback_target_seconds: float = 300.0,
    now: datetime | None = None,
) -> SloAggregateReport:
    """Build an aggregated SLO report from local state and request counters."""
    ts = (now or datetime.now(UTC)).isoformat()
    eb = ErrorBudgetCalculator(slo_target=slo_target).calculate(
        total_requests=total_requests,
        error_requests=error_requests,
        window_hours=window_hours,
    )

    history = DeploymentHistory(state_dir=state_dir)
    latest_deploy = history.latest_entry("deploy")
    latest_rollback = history.latest_entry("rollback")

    rollback_slo: RollbackSloResult | None = None
    try:
        rollback_slo = evaluate_rollback_slo(
            state_dir=state_dir,
            target_seconds=rollback_target_seconds,
        )
    except ValueError:
        rollback_slo = None

    rollback_ok = rollback_slo.slo_met if rollback_slo is not None else True
    overall_healthy = (not eb.is_violating) and rollback_ok
    return SloAggregateReport(
        generated_at=ts,
        error_budget=eb,
        rollback_slo=rollback_slo,
        latest_deploy=latest_deploy,
        latest_rollback=latest_rollback,
        overall_healthy=overall_healthy,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate aggregated SRE SLO compliance report.")
    parser.add_argument(
        "--state-dir",
        default=os.getenv("BOOKING_STATE_DIR", "deploy"),
        help="Deployment state directory",
    )
    parser.add_argument("--total-requests", type=int, default=1000)
    parser.add_argument("--error-requests", type=int, default=0)
    parser.add_argument("--window-hours", type=float, default=1.0)
    parser.add_argument("--format", choices=["markdown", "json"], default="markdown")
    parser.add_argument("--fail-on-unhealthy", action="store_true")
    args = parser.parse_args()

    report = generate_slo_report(
        state_dir=args.state_dir,
        total_requests=args.total_requests,
        error_requests=args.error_requests,
        window_hours=args.window_hours,
    )
    if args.format == "json":
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.to_markdown())

    if args.fail_on_unhealthy and not report.overall_healthy:
        sys.exit(1)


if __name__ == "__main__":
    main()
