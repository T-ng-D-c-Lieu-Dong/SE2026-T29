"""Traceable DORA metrics collector from real Git tags and evidence artifacts (W5).

Strictly separates real release tags (`vX.Y.Z`, excluding `*-drill`) from local/CI drills.
When sample size `n < 5`, explicitly reports `"insufficient_data"` alongside the raw
observed records instead of extrapolating misleading DORA tiers.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
from pathlib import Path
from typing import Any

RELEASE_TAG_RE = re.compile(r"^v\d+\.\d+\.\d+$")
MIN_STATISTICAL_SAMPLE_SIZE = 5


def _git_lines(repo_root: Path, *args: str) -> list[str]:
    proc = subprocess.run(
        ["git", *args],
        cwd=repo_root,
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        return []
    return [line.strip() for line in proc.stdout.splitlines() if line.strip()]


def collect_dora_metrics(repo_root: Path | str | None = None) -> dict[str, Any]:
    root = (
        Path(repo_root).resolve() if repo_root is not None else Path(__file__).resolve().parents[1]
    )
    raw_tags = _git_lines(
        root,
        "for-each-ref",
        "--sort=creatordate",
        "--format=%(refname:short)|%(creatordate:iso-strict)|%(objectname:short)",
        "refs/tags",
    )
    release_tags: list[dict[str, str]] = []
    excluded_tags: list[str] = []
    for line in raw_tags:
        parts = line.split("|")
        if len(parts) != 3:
            continue
        tag, created_at, sha = parts
        if RELEASE_TAG_RE.match(tag):
            release_tags.append({"tag": tag, "created_at": created_at, "sha": sha})
        else:
            excluded_tags.append(tag)

    # Read observed drill MTTR from live resilience evidence (clearly labeled as drill, not prod)
    w3_path = root / "docs" / "evidence" / "w3-resilience-e2e-drill.json"
    drill_auto_rollback_s: float | None = None
    if w3_path.is_file():
        w3_data = json.loads(w3_path.read_text(encoding="utf-8"))
        drill_auto_rollback_s = w3_data.get("metrics", {}).get("auto_rollback_duration_seconds")

    sample_n = len(release_tags)
    sufficient = sample_n >= MIN_STATISTICAL_SAMPLE_SIZE
    stat_status = "measured" if sufficient else "insufficient_data"

    return {
        "statistical_status": stat_status,
        "min_required_sample_size": MIN_STATISTICAL_SAMPLE_SIZE,
        "production_release_sample_size": sample_n,
        "scope_note": (
            "Local drills and CI runs are excluded from production deployment frequency. "
            "With n < 5 production tags, DORA tier classification is marked 'insufficient_data'."
        ),
        "metrics": {
            "deployment_frequency": {
                "definition": "Count of official semver release tags (vX.Y.Z, excluding *-drill).",
                "status": stat_status,
                "sample_size": sample_n,
                "source": "git for-each-ref refs/tags",
                "raw_records": release_tags,
                "excluded_non_release_tags": excluded_tags,
            },
            "lead_time_for_changes": {
                "definition": "Elapsed time between commit merge and tagged production release.",
                "status": "insufficient_data",
                "sample_size": sample_n,
                "source": "git tag history (single-VM lab, no multi-release prod telemetry)",
            },
            "change_failure_rate": {
                "definition": "Fraction of official production releases causing degraded service.",
                "status": "insufficient_data",
                "sample_size": sample_n,
                "source": "docs/incidents/ (only controlled drills executed, 0 prod incidents)",
            },
            "mttr_seconds": {
                "definition": "Mean time to recover from failed deployment via automated rollback.",
                "status": "drill_measured_only",
                "sample_size": 1 if drill_auto_rollback_s is not None else 0,
                "drill_auto_rollback_seconds": drill_auto_rollback_s,
                "source": "docs/evidence/w3-resilience-e2e-drill.json",
            },
        },
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Collect traceable DORA metrics from repo.")
    parser.add_argument("--repo-root", default=None)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()

    report = collect_dora_metrics(repo_root=args.repo_root)
    if args.json:
        print(json.dumps(report, indent=2))
    else:
        print("=" * 60)
        print(f"DORA Metrics Summary (status={report['statistical_status']})")
        print("=" * 60)
        print(f"Official semver tags (n): {report['production_release_sample_size']}")
        for item in report["metrics"]["deployment_frequency"]["raw_records"]:
            print(f"  - {item['tag']} ({item['sha']}) @ {item['created_at']}")
        mttr = report["metrics"]["mttr_seconds"]["drill_auto_rollback_seconds"]
        print(f"Drill Auto-Rollback MTTR: {mttr}s (drill_measured_only)")
        print(f"Note: {report['scope_note']}")
        print("=" * 60)


if __name__ == "__main__":
    main()
