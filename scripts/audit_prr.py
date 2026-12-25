"""Cross-audit gate for PRR, runbooks, evidence integrity, and manifest compliance (W6).

Fail-closed checks (run in CI without invoking verify-all recursively):
1. All internal markdown links in PRR & docs/releases/README.md resolve to existing files.
2. 100% of Prometheus alert rules in booking-alerts.yml have a valid runbook_url AND
   a matching markdown heading anchor (no orphan alerts).
3. All evidences in docs/evidence/index.json contain required schema fields, existing
   raw_log_path, matching raw_log_sha256, and source_commit is a valid Git ancestor of HEAD.
4. Auto-generated metrics block in production-readiness-review.md matches live output of
   render_prr_metrics_block() byte-for-byte (catches manual number tampering/drift).
5. Legacy 2026-11-23 drill report explicitly carries SUPERSEDED marker referencing
   e11-live-alert-drill.
6. Official manifests under docs/releases/*.json pass validate_manifest_files().
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

from scripts.evidence_lib import REQUIRED_EVIDENCE_FIELDS, sha256_file
from scripts.generate_prr_summary import END_MARKER, START_MARKER, render_prr_metrics_block
from scripts.validate_manifests import validate_manifest_files

REPO_ROOT = Path(__file__).resolve().parents[1]
MD_LINK_RE = re.compile(r"\[[^\]]+\]\(([^)]+)\)")
HEADING_RE = re.compile(r"^#{1,6}\s+(.+?)\s*$", re.MULTILINE)


@dataclass
class AuditIssue:
    code: str
    location: str
    message: str


@dataclass
class AuditReport:
    passed: bool
    issues: list[AuditIssue] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {"passed": self.passed, "issues": [asdict(i) for i in self.issues]}

    def summary_text(self) -> str:
        lines = [f"PRR Cross-Audit Gate: {'PASS' if self.passed else 'FAIL'}", "-" * 60]
        if not self.issues:
            lines.append("All cross-audit invariants satisfied.")
        for issue in self.issues:
            lines.append(f"  [FAIL] ({issue.code}) {issue.location}: {issue.message}")
        return "\n".join(lines)


def _github_anchor(heading_text: str) -> str:
    slug = heading_text.strip().lower()
    slug = re.sub(r"[^\w\s-]", "", slug)
    slug = re.sub(r"\s+", "-", slug)
    return slug


def _is_git_ancestor(commit_sha: str, repo_root: Path) -> bool:
    if not commit_sha:
        return False
    proc = subprocess.run(
        ["git", "merge-base", "--is-ancestor", commit_sha, "HEAD"],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=False,
    )
    return proc.returncode == 0


def _extract_alerts_and_runbooks(rules_path: Path) -> list[tuple[str, str | None]]:
    text = rules_path.read_text(encoding="utf-8")
    alerts: list[tuple[str, str | None]] = []
    current_alert: str | None = None
    current_runbook: str | None = None

    for line in text.splitlines():
        m_alert = re.match(r"^\s*-\s+alert:\s*(\S+)", line)
        if m_alert:
            if current_alert is not None:
                alerts.append((current_alert, current_runbook))
            current_alert = m_alert.group(1)
            current_runbook = None
            continue
        if current_alert is not None:
            m_rb = re.match(r"^\s*runbook_url:\s*(\S+)", line)
            if m_rb:
                current_runbook = m_rb.group(1).strip().strip("'\"")

    if current_alert is not None:
        alerts.append((current_alert, current_runbook))
    return alerts


def run_prr_audit(
    repo_root: Path | str | None = None, *, check_git_ancestry: bool = True
) -> AuditReport:
    root = Path(repo_root).resolve() if repo_root is not None else REPO_ROOT
    issues: list[AuditIssue] = []

    prr_path = root / "docs" / "releases" / "production-readiness-review.md"
    if not prr_path.is_file():
        issues.append(AuditIssue("missing_prr", str(prr_path), "PRR document not found."))
        return AuditReport(passed=False, issues=issues)

    # 1. Internal markdown links check
    for doc_rel in (
        "docs/releases/production-readiness-review.md",
        "docs/releases/README.md",
    ):
        doc_path = root / doc_rel
        if not doc_path.is_file():
            continue
        text = doc_path.read_text(encoding="utf-8")
        for m in MD_LINK_RE.finditer(text):
            raw_target = m.group(1).strip()
            if not raw_target or raw_target.startswith(("http://", "https://", "mailto:", "#")):
                continue
            file_part = raw_target.split("#", 1)[0]
            if not file_part:
                continue
            resolved = (doc_path.parent / file_part).resolve()
            if not resolved.exists():
                issues.append(
                    AuditIssue("broken_link", doc_rel, f"Broken internal link: {raw_target}")
                )

    # 2. Alert rules <-> Runbook anchor 1:1 check
    rules_path = root / "deploy" / "observability" / "prometheus" / "rules" / "booking-alerts.yml"
    if not rules_path.is_file():
        issues.append(AuditIssue("missing_rules", str(rules_path), "Alert rules file missing."))
    else:
        for alert_name, rb_url in _extract_alerts_and_runbooks(rules_path):
            if not rb_url:
                issues.append(
                    AuditIssue(
                        "orphan_alert",
                        alert_name,
                        "Alert rule has no runbook_url annotation.",
                    )
                )
                continue
            if "#" not in rb_url:
                issues.append(
                    AuditIssue(
                        "missing_runbook_anchor",
                        alert_name,
                        f"runbook_url '{rb_url}' must include a heading anchor (#...).",
                    )
                )
                continue
            rb_file_rel, anchor = rb_url.split("#", 1)
            rb_file = root / rb_file_rel
            if not rb_file.is_file():
                issues.append(
                    AuditIssue(
                        "missing_runbook_file",
                        alert_name,
                        f"Runbook file not found: {rb_file_rel}",
                    )
                )
                continue
            headings = {
                _github_anchor(h.group(1))
                for h in HEADING_RE.finditer(rb_file.read_text(encoding="utf-8"))
            }
            if anchor.lower() not in headings:
                issues.append(
                    AuditIssue(
                        "missing_runbook_anchor",
                        alert_name,
                        f"Anchor '#{anchor}' not found in {rb_file_rel}",
                    )
                )

    # 3 & 4. Evidence index schema, raw_log_sha256, and source_commit ancestry
    index_path = root / "docs" / "evidence" / "index.json"
    if not index_path.is_file():
        issues.append(
            AuditIssue("missing_evidence_index", str(index_path), "Evidence index missing.")
        )
    else:
        idx_data = json.loads(index_path.read_text(encoding="utf-8"))
        for item in idx_data.get("evidences", []):
            ev_rel = item.get("path", "")
            ev_path = root / ev_rel
            if not ev_path.is_file():
                issues.append(
                    AuditIssue("missing_evidence_file", ev_rel, "Indexed evidence JSON missing.")
                )
                continue
            ev_data = json.loads(ev_path.read_text(encoding="utf-8"))
            for field_name in REQUIRED_EVIDENCE_FIELDS:
                if field_name not in ev_data or ev_data[field_name] in (None, ""):
                    issues.append(
                        AuditIssue(
                            "missing_evidence_field",
                            ev_rel,
                            f"Missing required schema field '{field_name}'.",
                        )
                    )
            raw_rel = str(ev_data.get("raw_log_path", ""))
            raw_path = root / raw_rel
            if not raw_path.is_file():
                issues.append(
                    AuditIssue("missing_raw_log", ev_rel, f"Raw log missing: {raw_rel}")
                )
            else:
                actual_sha = sha256_file(raw_path)
                expected_sha = str(ev_data.get("raw_log_sha256", ""))
                if actual_sha != expected_sha:
                    issues.append(
                        AuditIssue(
                            "raw_log_sha256_mismatch",
                            ev_rel,
                            f"SHA256 mismatch: expected {expected_sha[:12]}, got {actual_sha[:12]}",
                        )
                    )
            if check_git_ancestry:
                src_sha = str(ev_data.get("source_commit", ""))
                if not _is_git_ancestor(src_sha, root):
                    issues.append(
                        AuditIssue(
                            "invalid_source_commit",
                            ev_rel,
                            f"source_commit '{src_sha}' is not an ancestor of HEAD.",
                        )
                    )

    # 5. Deterministic PRR auto-generated metrics block match
    prr_text = prr_path.read_text(encoding="utf-8")
    block_match = re.search(
        re.escape(START_MARKER) + r".*?" + re.escape(END_MARKER),
        prr_text,
        re.DOTALL,
    )
    if not block_match:
        issues.append(
            AuditIssue(
                "missing_prr_metrics_block",
                str(prr_path),
                "PRR is missing AUTO-GENERATED-SRE-METRICS markers.",
            )
        )
    else:
        expected_block = render_prr_metrics_block(root)
        if block_match.group(0).strip() != expected_block.strip():
            issues.append(
                AuditIssue(
                    "prr_metrics_drift",
                    "docs/releases/production-readiness-review.md",
                    "PRR metrics block drifted from JSON evidence / repo state. "
                    "Re-run python3 -m scripts.generate_prr_summary.",
                )
            )

    # 6. Legacy E11 report must carry SUPERSEDED marker referencing new evidence_id
    legacy_report = root / "docs" / "incidents" / "2026-11-23-official-drill-report.md"
    if legacy_report.is_file():
        legacy_text = legacy_report.read_text(encoding="utf-8")
        if "SUPERSEDED" not in legacy_text or "e11-live-alert-drill" not in legacy_text:
            issues.append(
                AuditIssue(
                    "missing_superseded_notice",
                    "docs/incidents/2026-11-23-official-drill-report.md",
                    "Legacy 78s report must be marked SUPERSEDED referencing e11-live-alert-drill.",
                )
            )

    # 7. Official manifests must pass fail-closed manifest validator
    manifests_dir = root / "docs" / "releases"
    manifest_paths = sorted(manifests_dir.glob("*.json")) if manifests_dir.is_dir() else []
    m_report = validate_manifest_files(
        manifest_paths, repo_root=root, check_git=check_git_ancestry
    )
    if not m_report.valid:
        for m_issue in m_report.issues:
            issues.append(
                AuditIssue(
                    "manifest_gate_failed",
                    m_issue.file,
                    f"{m_issue.code}: {m_issue.message}",
                )
            )

    return AuditReport(passed=len(issues) == 0, issues=issues)


def main() -> None:
    parser = argparse.ArgumentParser(description="Fail-closed cross-audit gate for SRE PRR.")
    parser.add_argument("--repo-root", default=None)
    parser.add_argument("--strict", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    report = run_prr_audit(repo_root=args.repo_root)
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())

    if not report.passed:
        sys.exit(1)


if __name__ == "__main__":
    main()
