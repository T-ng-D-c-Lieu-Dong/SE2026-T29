"""Container & CI workflow hardening gate (W1 Supply Chain Hardening).

Fail-closed static checks within the SRE/Release scope:
1. Compose files (`deploy/compose.production.yaml`, `deploy/compose.observability.yaml`):
   - Forbid `:latest` image tags (outside comments).
   - Require `healthcheck:` and `restart:` on core production services (`db`, `backend`, `web`).
2. Quality-gate workflows (`.github/workflows/ci.yml`, `.github/workflows/release.yml`,
   `.github/workflows/deploy.yml`, `.github/workflows/rollback.yml`):
   - Require explicit `permissions:` block.
   - Forbid `continue-on-error: true`.
   - Forbid shell error masking (`|| true`) in CI/release quality-gate commands.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

IMAGE_LATEST_RE = re.compile(r"^\s*image\s*:\s*[^#\n]*:latest(?:\s|#|$)", re.IGNORECASE)
CONTINUE_ON_ERROR_RE = re.compile(r"^\s*continue-on-error\s*:\s*true(?:\s|#|$)", re.IGNORECASE)
OR_TRUE_RE = re.compile(r"\|\|\s*true(?:\s|;|&|\)|$)")
PERMISSIONS_RE = re.compile(r"^permissions\s*:", re.MULTILINE)

DEFAULT_COMPOSE_FILES = (
    "deploy/compose.production.yaml",
    "deploy/compose.observability.yaml",
)
DEFAULT_WORKFLOW_FILES = (
    ".github/workflows/ci.yml",
    ".github/workflows/release.yml",
    ".github/workflows/deploy.yml",
    ".github/workflows/rollback.yml",
)
REQUIRED_PROD_SERVICES = ("db", "backend", "web")


@dataclass
class HardeningIssue:
    file: str
    line: int | None
    code: str
    message: str


@dataclass
class HardeningReport:
    passed: bool
    checked_files: list[str] = field(default_factory=list)
    issues: list[HardeningIssue] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "passed": self.passed,
            "checked_files": self.checked_files,
            "issues": [asdict(item) for item in self.issues],
        }

    def summary_text(self) -> str:
        lines = [
            f"Container & Workflow Hardening Gate: {'PASS' if self.passed else 'FAIL'}",
            "-" * 60,
            f"Checked files: {len(self.checked_files)}",
        ]
        for issue in self.issues:
            loc = f":{issue.line}" if issue.line is not None else ""
            lines.append(f"  [FAIL] {issue.file}{loc} ({issue.code}): {issue.message}")
        return "\n".join(lines)


def _extract_compose_service_blocks(text: str) -> dict[str, str]:
    """Extract top-level service blocks under `services:` without external YAML deps."""
    blocks: dict[str, list[str]] = {}
    in_services = False
    current_service: str | None = None

    for raw_line in text.splitlines():
        if re.match(r"^services\s*:\s*$", raw_line):
            in_services = True
            current_service = None
            continue
        if in_services and re.match(r"^[a-zA-Z0-9_-]+\s*:", raw_line):
            # Reached another top-level YAML key (networks:, volumes:, etc.)
            break
        if not in_services:
            continue
        svc_match = re.match(r"^  ([a-zA-Z0-9_-]+)\s*:\s*(?:#.*)?$", raw_line)
        if svc_match:
            current_service = svc_match.group(1)
            blocks[current_service] = []
        elif current_service is not None:
            blocks[current_service].append(raw_line)

    return {name: "\n".join(lines) for name, lines in blocks.items()}


def check_compose_file(path: Path, *, require_prod_services: bool = False) -> list[HardeningIssue]:
    issues: list[HardeningIssue] = []
    if not path.is_file():
        return [
            HardeningIssue(
                file=str(path),
                line=None,
                code="missing_file",
                message=f"Required compose file not found: {path}",
            )
        ]

    text = path.read_text(encoding="utf-8")
    for idx, line in enumerate(text.splitlines(), start=1):
        stripped = line.lstrip()
        if stripped.startswith("#"):
            continue
        if IMAGE_LATEST_RE.search(line):
            issues.append(
                HardeningIssue(
                    file=str(path),
                    line=idx,
                    code="forbidden_latest_tag",
                    message="Mutable ':latest' image tag is forbidden in Compose definitions.",
                )
            )

    if require_prod_services:
        service_blocks = _extract_compose_service_blocks(text)
        for svc in REQUIRED_PROD_SERVICES:
            block = service_blocks.get(svc)
            if block is None:
                issues.append(
                    HardeningIssue(
                        file=str(path),
                        line=None,
                        code="missing_service",
                        message=f"Production compose file is missing service '{svc}'.",
                    )
                )
                continue
            if not re.search(r"^\s+healthcheck\s*:", block, re.MULTILINE):
                issues.append(
                    HardeningIssue(
                        file=str(path),
                        line=None,
                        code="missing_healthcheck",
                        message=f"Service '{svc}' must declare a healthcheck.",
                    )
                )
            if not re.search(r"^\s+restart\s*:", block, re.MULTILINE):
                issues.append(
                    HardeningIssue(
                        file=str(path),
                        line=None,
                        code="missing_restart_policy",
                        message=f"Service '{svc}' must declare a restart policy.",
                    )
                )

    return issues


QUALITY_GATE_WORKFLOWS = frozenset({"ci.yml", "release.yml"})


def check_workflow_file(path: Path, *, forbid_or_true: bool = True) -> list[HardeningIssue]:
    issues: list[HardeningIssue] = []
    if not path.is_file():
        return [
            HardeningIssue(
                file=str(path),
                line=None,
                code="missing_file",
                message=f"Required workflow file not found: {path}",
            )
        ]

    text = path.read_text(encoding="utf-8")
    if not PERMISSIONS_RE.search(text):
        issues.append(
            HardeningIssue(
                file=str(path),
                line=None,
                code="missing_permissions",
                message="Workflow must declare an explicit least-privilege top-level permissions.",
            )
        )

    for idx, line in enumerate(text.splitlines(), start=1):
        stripped = line.lstrip()
        if stripped.startswith("#"):
            continue
        if CONTINUE_ON_ERROR_RE.search(line):
            issues.append(
                HardeningIssue(
                    file=str(path),
                    line=idx,
                    code="forbidden_continue_on_error",
                    message="continue-on-error: true is forbidden in quality-gate workflows.",
                )
            )
        if forbid_or_true and OR_TRUE_RE.search(line):
            issues.append(
                HardeningIssue(
                    file=str(path),
                    line=idx,
                    code="forbidden_error_masking",
                    message="Shell error masking ('|| true') is forbidden in quality gates.",
                )
            )

    return issues


def run_hardening_checks(
    repo_root: Path | str | None = None,
    *,
    compose_files: tuple[str, ...] = DEFAULT_COMPOSE_FILES,
    workflow_files: tuple[str, ...] = DEFAULT_WORKFLOW_FILES,
) -> HardeningReport:
    root = (
        Path(repo_root).resolve() if repo_root is not None else Path(__file__).resolve().parents[1]
    )
    checked: list[str] = []
    issues: list[HardeningIssue] = []

    for rel in compose_files:
        path = root / rel
        checked.append(rel)
        issues.extend(
            check_compose_file(path, require_prod_services=rel.endswith("compose.production.yaml"))
        )

    for rel in workflow_files:
        path = root / rel
        checked.append(rel)
        issues.extend(
            check_workflow_file(path, forbid_or_true=path.name in QUALITY_GATE_WORKFLOWS)
        )

    return HardeningReport(passed=len(issues) == 0, checked_files=checked, issues=issues)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Check container Compose files and SRE CI workflows for hardening rules."
    )
    parser.add_argument(
        "--repo-root",
        default=None,
        help="Repository root path (default: auto-detected)",
    )
    parser.add_argument(
        "--strict",
        action="store_true",
        help="Exit with non-zero status on any violation (default behavior, kept for CLI parity)",
    )
    parser.add_argument("--json", action="store_true", help="Output JSON report")
    args = parser.parse_args()

    report = run_hardening_checks(repo_root=args.repo_root)
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())

    if not report.passed:
        sys.exit(1)


if __name__ == "__main__":
    main()
