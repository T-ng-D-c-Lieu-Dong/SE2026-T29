"""Pre-release readiness check for SRE deployments (TASK-005 / Week 7 Hardening).

Verifies that no active deploy lock is blocking release, the target release
manifest is valid, and required operational directories/tools are ready.
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from scripts.audit_trail import AuditTrail
from scripts.deploy_lock import DeploymentLock
from scripts.release_manifest import ReleaseManifest


@dataclass
class PreflightCheckItem:
    name: str
    passed: bool
    message: str
    severity: str = "error"  # "error" or "warn"


@dataclass
class PreflightReport:
    ready: bool
    checks: list[PreflightCheckItem] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "ready": self.ready,
            "checks": [asdict(item) for item in self.checks],
        }

    def summary_text(self) -> str:
        lines = [
            f"Pre-release Preflight: {'READY' if self.ready else 'BLOCKED'}",
            "-" * 56,
        ]
        for item in self.checks:
            tag = "PASS" if item.passed else ("WARN" if item.severity == "warn" else "FAIL")
            lines.append(f"[{tag}] {item.name}: {item.message}")
        return "\n".join(lines)


def run_preflight(
    state_dir: Path | str = "deploy",
    manifest_path: Path | str | None = None,
    require_tools: tuple[str, ...] = ("python3",),
    target: str = "compose",
    repo_root: Path | str | None = None,
    budget_file: Path | str | None = None,
    enforce_budget_gate: bool = False,
    emergency_override: bool = False,
    override_reason: str | None = None,
) -> PreflightReport:
    """Execute pre-release readiness checks and return a structured report."""
    checks: list[PreflightCheckItem] = []
    resolved_state = Path(state_dir).resolve()
    resolved_root = (
        Path(repo_root).resolve() if repo_root is not None else Path(__file__).resolve().parents[1]
    )

    # 1. State directory writable check
    if resolved_state.exists() and os.access(resolved_state, os.W_OK):
        checks.append(
            PreflightCheckItem("state_dir", True, f"Writable state directory: {resolved_state}")
        )
    else:
        checks.append(
            PreflightCheckItem(
                "state_dir",
                False,
                f"State directory missing or not writable: {resolved_state}",
            )
        )

    # 2. Deploy lock check
    lock = DeploymentLock(lock_dir=resolved_state / "deploy.lock", operation="preflight")
    lock_status = lock.inspect_status()
    if lock_status.get("locked"):
        op = lock_status.get("operation", "unknown")
        age = lock_status.get("age_seconds", "unknown")
        checks.append(
            PreflightCheckItem(
                "deploy_lock",
                False,
                f"Active deploy lock held by operation '{op}' (age={age}s)",
            )
        )
    else:
        checks.append(PreflightCheckItem("deploy_lock", True, "No active deploy lock"))

    # 3. Release manifest validation (optional if manifest_path provided)
    if manifest_path is not None:
        m_path = Path(manifest_path)
        if not m_path.is_file():
            checks.append(
                PreflightCheckItem("release_manifest", False, f"Manifest not found: {m_path}")
            )
        else:
            try:
                manifest = ReleaseManifest.load(m_path)
                checks.append(
                    PreflightCheckItem(
                        "release_manifest",
                        True,
                        f"Valid manifest {manifest.release} ({manifest.commit_sha[:8]})",
                    )
                )
            except Exception as exc:
                checks.append(
                    PreflightCheckItem("release_manifest", False, f"Invalid manifest: {exc}")
                )

    # 4. Required CLI tools
    for tool in require_tools:
        found = shutil.which(tool)
        if found:
            checks.append(PreflightCheckItem(f"tool:{tool}", True, f"Available at {found}"))
        else:
            checks.append(
                PreflightCheckItem(f"tool:{tool}", False, f"Required tool '{tool}' not found")
            )

    # 5. EKS GitOps checks (when target == "eks")
    if target == "eks":
        gitops_wf = resolved_root / ".github" / "workflows" / "ecr-gitops.yml"
        if gitops_wf.is_file():
            checks.append(
                PreflightCheckItem(
                    "gitops_workflow", True, f"Found ECR GitOps workflow: {gitops_wf.name}"
                )
            )
        else:
            checks.append(
                PreflightCheckItem(
                    "gitops_workflow", False, f"Missing ECR GitOps workflow: {gitops_wf}"
                )
            )
        for eks_tool in ("aws", "kubectl"):
            found = shutil.which(eks_tool)
            if found:
                checks.append(
                    PreflightCheckItem(f"eks_tool:{eks_tool}", True, f"Available at {found}")
                )
            else:
                checks.append(
                    PreflightCheckItem(
                        f"eks_tool:{eks_tool}",
                        False,
                        f"Optional EKS tool '{eks_tool}' not found in PATH",
                        severity="warn",
                    )
                )

    # 6. Error Budget & Open SEV1 Release Gate (fail-closed when enforced)
    if enforce_budget_gate or budget_file is not None:
        if budget_file is None or not Path(budget_file).is_file():
            checks.append(
                PreflightCheckItem(
                    "error_budget_gate",
                    False,
                    f"Fail-closed: Error Budget file missing or unreadable ({budget_file})",
                )
            )
        else:
            try:
                bdata = json.loads(Path(budget_file).read_text(encoding="utf-8"))
                remaining = float(bdata["remaining_budget_percent"])
                open_sev1 = int(bdata.get("open_sev1", 0))
            except Exception as exc:  # noqa: BLE001
                checks.append(
                    PreflightCheckItem(
                        "error_budget_gate",
                        False,
                        f"Fail-closed: invalid Error Budget JSON ({exc})",
                    )
                )
            else:
                if remaining > 0.0 and open_sev1 == 0:
                    checks.append(
                        PreflightCheckItem(
                            "error_budget_gate",
                            True,
                            f"Error budget healthy ({remaining:.1f}% remaining, 0 open SEV1)",
                        )
                    )
                elif emergency_override and override_reason and override_reason.strip():
                    AuditTrail(state_dir=resolved_state).record(
                        "emergency_override",
                        status="warning",
                        details={
                            "reason": override_reason.strip(),
                            "remaining_budget_percent": remaining,
                            "open_sev1": open_sev1,
                        },
                    )
                    checks.append(
                        PreflightCheckItem(
                            "error_budget_gate",
                            False,
                            (
                                f"EMERGENCY OVERRIDE audited: remaining={remaining:.1f}%, "
                                f"open_sev1={open_sev1}, reason='{override_reason.strip()}'"
                            ),
                            severity="warn",
                        )
                    )
                else:
                    checks.append(
                        PreflightCheckItem(
                            "error_budget_gate",
                            False,
                            (
                                f"Release blocked by Error Budget Gate "
                                f"(remaining={remaining:.1f}%, open_sev1={open_sev1}). "
                                "Use --emergency-override --reason '...' to override."
                            ),
                        )
                    )

    ready = all(c.passed or c.severity == "warn" for c in checks)
    return PreflightReport(ready=ready, checks=checks)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run SRE pre-release readiness checks.")
    parser.add_argument(
        "--state-dir",
        default=os.getenv("BOOKING_STATE_DIR", "deploy"),
        help="Deployment state directory",
    )
    parser.add_argument("--manifest", help="Optional release manifest JSON path to validate")
    parser.add_argument(
        "--target",
        choices=("compose", "eks"),
        default="compose",
        help="Deployment target profile (compose or eks)",
    )
    parser.add_argument("--json", action="store_true", help="Output report as JSON")
    args = parser.parse_args()

    report = run_preflight(
        state_dir=args.state_dir,
        manifest_path=args.manifest,
        target=args.target,
    )
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())

    if not report.ready:
        sys.exit(1)


if __name__ == "__main__":
    main()
