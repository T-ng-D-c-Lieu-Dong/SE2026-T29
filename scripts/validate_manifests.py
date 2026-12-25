"""Fail-closed release manifest integrity validator (W1 Supply Chain Gate).

Validates every official release manifest under ``docs/releases/*.json``:
1. Valid JSON schema via ``ReleaseManifest.load`` + ``validate()``.
2. ``commit_sha`` exists as a real commit in Git history (``git cat-file -e``).
3. Every declared image is pinned by an immutable ``sha256:`` digest (no ``:latest``
   or mutable branch tags).
4. ``migration_revision`` and ``compatibility.min_compatible_schema`` both exist in
   the Alembic revision chain under ``backend/alembic/versions/``.
5. No duplicate ``release`` versions across manifests.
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

from scripts.release_manifest import DIGEST_REGEX, ReleaseManifest

MUTABLE_TAGS = frozenset(
    {"latest", "main", "master", "dev", "develop", "edge", "nightly", "stable"}
)
REVISION_ASSIGN_RE = re.compile(
    r"""^revision(?:\s*:\s*[^=]+)?\s*=\s*["']([^"']+)["']""",
    re.MULTILINE,
)


@dataclass
class ManifestValidationIssue:
    file: str
    code: str
    message: str


@dataclass
class ManifestValidationReport:
    valid: bool
    checked_files: list[str] = field(default_factory=list)
    issues: list[ManifestValidationIssue] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "valid": self.valid,
            "checked_files": self.checked_files,
            "issues": [asdict(item) for item in self.issues],
        }

    def summary_text(self) -> str:
        header = f"Manifest Integrity Gate: {'PASS' if self.valid else 'FAIL'}"
        lines = [header, "-" * 60, f"Checked manifests: {len(self.checked_files)}"]
        for path in self.checked_files:
            lines.append(f"  - {path}")
        if self.issues:
            lines.append("Issues:")
            for issue in self.issues:
                lines.append(f"  [FAIL] {issue.file} ({issue.code}): {issue.message}")
        return "\n".join(lines)


def collect_alembic_revisions(repo_root: Path) -> set[str]:
    """Collect all Alembic revision identifiers declared in backend/alembic/versions."""
    versions_dir = repo_root / "backend" / "alembic" / "versions"
    revisions: set[str] = set()
    if not versions_dir.is_dir():
        return revisions
    for py_file in sorted(versions_dir.glob("*.py")):
        if py_file.name == "__init__.py":
            continue
        content = py_file.read_text(encoding="utf-8")
        match = REVISION_ASSIGN_RE.search(content)
        if match:
            revisions.add(match.group(1).strip())
    return revisions


def commit_exists_in_git(commit_sha: str, repo_root: Path) -> bool:
    """Return True iff commit_sha resolves to a real Git commit in repo_root."""
    if not commit_sha or not commit_sha.strip():
        return False
    proc = subprocess.run(
        ["git", "cat-file", "-e", f"{commit_sha.strip()}^{{commit}}"],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=False,
    )
    return proc.returncode == 0


def validate_manifest_files(
    manifest_paths: list[Path],
    *,
    repo_root: Path | None = None,
    check_git: bool = True,
    check_migrations: bool = True,
) -> ManifestValidationReport:
    """Validate one or more release manifest files in fail-closed mode."""
    resolved_root = (
        Path(repo_root).resolve() if repo_root is not None else Path(__file__).resolve().parents[1]
    )
    known_revisions = collect_alembic_revisions(resolved_root) if check_migrations else set()
    issues: list[ManifestValidationIssue] = []
    checked: list[str] = []
    seen_releases: dict[str, str] = {}

    if not manifest_paths:
        issues.append(
            ManifestValidationIssue(
                file="<none>",
                code="no_manifests",
                message="No release manifest JSON files found to validate.",
            )
        )
        return ManifestValidationReport(valid=False, checked_files=[], issues=issues)

    for raw_path in sorted(manifest_paths):
        path = Path(raw_path)
        label = str(path)
        checked.append(label)

        try:
            raw_data = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(raw_data, dict):
                raise ValueError("Manifest JSON root must be an object.")
            manifest = ReleaseManifest.from_dict(raw_data)
        except Exception as exc:  # noqa: BLE001
            issues.append(
                ManifestValidationIssue(
                    file=label,
                    code="schema_error",
                    message=f"Failed to load manifest: {exc}",
                )
            )
            continue

        # 1. Core schema validation
        for err in manifest.validate():
            issues.append(ManifestValidationIssue(file=label, code="schema_invalid", message=err))

        # 2. Duplicate release detection
        if manifest.release in seen_releases:
            issues.append(
                ManifestValidationIssue(
                    file=label,
                    code="duplicate_release",
                    message=(
                        f"Duplicate release '{manifest.release}' "
                        f"(already declared in {seen_releases[manifest.release]})."
                    ),
                )
            )
        else:
            seen_releases[manifest.release] = label

        # 3. Git commit existence check
        if check_git and not commit_exists_in_git(manifest.commit_sha, resolved_root):
            issues.append(
                ManifestValidationIssue(
                    file=label,
                    code="unknown_commit_sha",
                    message=f"Commit SHA '{manifest.commit_sha}' does not exist in Git history.",
                )
            )

        # 4. Strict immutable digest & mutable tag check
        for svc_name, spec in manifest.images.items():
            if spec.tag.strip().lower() in MUTABLE_TAGS:
                issues.append(
                    ManifestValidationIssue(
                        file=label,
                        code="mutable_tag",
                        message=(
                            f"Image '{svc_name}' uses mutable tag '{spec.tag}'; "
                            "immutable release tags are required."
                        ),
                    )
                )
            if ":latest" in spec.repository.lower() or not DIGEST_REGEX.match(spec.digest):
                issues.append(
                    ManifestValidationIssue(
                        file=label,
                        code="unpinned_digest",
                        message=(
                            f"Image '{svc_name}' must be pinned by @sha256:<64-hex> digest "
                            f"(got '{spec.pinned_reference}')."
                        ),
                    )
                )

        # 5. Alembic revision existence check (migration_revision & min_compatible_schema)
        if check_migrations:
            if not known_revisions:
                issues.append(
                    ManifestValidationIssue(
                        file=label,
                        code="missing_alembic_dir",
                        message=(
                            "Could not locate Alembic revisions under backend/alembic/versions."
                        ),
                    )
                )
            else:
                if manifest.migration_revision not in known_revisions:
                    issues.append(
                        ManifestValidationIssue(
                            file=label,
                            code="unknown_migration_revision",
                            message=(
                                f"migration_revision '{manifest.migration_revision}' "
                                "not found in backend/alembic/versions."
                            ),
                        )
                    )
                min_compat = str(
                    (manifest.compatibility or {}).get("min_compatible_schema", "")
                ).strip()
                if not min_compat or min_compat not in known_revisions:
                    issues.append(
                        ManifestValidationIssue(
                            file=label,
                            code="unknown_min_compatible_schema",
                            message=(
                                f"compatibility.min_compatible_schema '{min_compat}' "
                                "not found in backend/alembic/versions."
                            ),
                        )
                    )

    return ManifestValidationReport(valid=len(issues) == 0, checked_files=checked, issues=issues)


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Fail-closed validator for release manifests under docs/releases/."
    )
    parser.add_argument(
        "--manifests-dir",
        default="docs/releases",
        help="Directory containing official release manifest JSON files (default: docs/releases)",
    )
    parser.add_argument(
        "--manifest",
        action="append",
        default=[],
        help="Validate specific manifest file(s) instead of scanning --manifests-dir",
    )
    parser.add_argument(
        "--repo-root",
        default=None,
        help="Repository root for git and Alembic checks (default: auto-detected)",
    )
    parser.add_argument("--json", action="store_true", help="Print structured JSON report")
    args = parser.parse_args()

    if args.manifest:
        paths = [Path(p) for p in args.manifest]
    else:
        manifests_dir = Path(args.manifests_dir)
        paths = sorted(manifests_dir.glob("*.json")) if manifests_dir.is_dir() else []

    report = validate_manifest_files(
        paths,
        repo_root=Path(args.repo_root) if args.repo_root else None,
    )
    if args.json:
        print(json.dumps(report.to_dict(), indent=2))
    else:
        print(report.summary_text())

    if not report.valid:
        sys.exit(1)


if __name__ == "__main__":
    main()
