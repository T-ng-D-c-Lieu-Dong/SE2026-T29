"""Generate docs/evidence/index.json and auto-sync quantitative tables in PRR (W6).

Ensures Zero Fake Data (Rule 1.1): every quantitative table inside
`docs/releases/production-readiness-review.md` between the AUTO-GENERATED markers
is deterministically rendered from committed Evidence JSON files and repository state.
"""

from __future__ import annotations

import argparse
import json
import re
from pathlib import Path
from typing import Any

from scripts.dora_metrics import collect_dora_metrics
from scripts.sre_cli import collect_sre_stats

REPO_ROOT = Path(__file__).resolve().parents[1]
START_MARKER = "<!-- AUTO-GENERATED-SRE-METRICS:START -->"
END_MARKER = "<!-- AUTO-GENERATED-SRE-METRICS:END -->"

EVIDENCE_FILES = (
    "docs/evidence/e11-live-alert-drill.json",
    "docs/evidence/w3-resilience-e2e-drill.json",
    "docs/evidence/w4-backup-restore-drill.json",
    "docs/evidence/w4-k6-capacity-drill.json",
)


def build_evidence_index(repo_root: Path = REPO_ROOT) -> dict[str, Any]:
    entries: list[dict[str, Any]] = []
    for rel in EVIDENCE_FILES:
        path = repo_root / rel
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        entries.append(
            {
                "evidence_id": data["evidence_id"],
                "path": rel,
                "run_id": data["run_id"],
                "status": data["status"],
                "exit_code": data["exit_code"],
                "source_commit": data["source_commit"],
                "raw_log_path": data["raw_log_path"],
                "raw_log_sha256": data["raw_log_sha256"],
                "started_at": data["started_at"],
                "finished_at": data["finished_at"],
            }
        )
    return {
        "schema_version": "1.0.0",
        "evidence_count": len(entries),
        "evidences": entries,
    }


def render_prr_metrics_block(repo_root: Path = REPO_ROOT) -> str:
    stats = collect_sre_stats(repo_root=repo_root)
    dora = collect_dora_metrics(repo_root=repo_root)
    evidences: dict[str, dict[str, Any]] = {}
    for rel in EVIDENCE_FILES:
        path = repo_root / rel
        if path.is_file():
            data = json.loads(path.read_text(encoding="utf-8"))
            evidences[data["evidence_id"]] = data

    e11 = evidences.get("e11-live-alert-drill", {})
    e11_m = e11.get("metrics", {})
    w3 = evidences.get("w3-resilience-e2e-drill", {})
    w3_m = w3.get("metrics", {})
    w4_dr = evidences.get("w4-backup-restore-drill", {})
    w4_dr_m = w4_dr.get("metrics", {})
    w4_k6 = evidences.get("w4-k6-capacity-drill", {})
    w4_k6_m = w4_k6.get("metrics", {})
    rps_s = w4_k6_m.get("achieved_rps", {})
    p95_s = w4_k6_m.get("p95_ms", {})
    err_s = w4_k6_m.get("error_rate", {})

    lines = [
        START_MARKER,
        "### Thống kê tất định (Auto-generated from repo state)",
        "",
        "| Chỉ số tất định | Giá trị thực tế | Nguồn xác minh |",
        "| :--- | :---: | :--- |",
        (
            f"| Official release manifests (`docs/releases/*.json`) "
            f"| **{stats['official_manifest_count']}** | `scripts/validate_manifests.py` |"
        ),
        (
            f"| Prometheus alert rules (`booking-alerts.yml`) "
            f"| **{stats['alert_rule_count']}** "
            "| `deploy/observability/prometheus/rules/booking-alerts.yml` |"
        ),
        (
            f"| Committed live runtime evidences (`docs/evidence/index.json`) "
            f"| **{len(evidences)}** | `docs/evidence/index.json` |"
        ),
        (
            f"| Official semver tags (`n`, DORA sample size) "
            f"| **{dora['production_release_sample_size']}** (`{dora['statistical_status']}`) "
            "| `scripts/dora_metrics.py` |"
        ),
        "",
        "### Kết quả đo thực tế từ Runtime Evidence JSON (Auto-generated)",
        "",
        "| Evidence ID | Trạng thái | `source_commit` | `run_id` | Chỉ số đo được |",
        "| :--- | :---: | :--- | :--- | :--- |",
        (
            f"| `e11-live-alert-drill` | `{e11.get('status', 'NOT_VERIFIED')}` "
            f"| `{str(e11.get('source_commit', ''))[:10]}` | `{e11.get('run_id', '-')}` "
            f"| pending={e11_m.get('time_to_pending_seconds')}s, "
            f"firing(MTTD)={e11_m.get('mttd_seconds')}s (>=120s), "
            f"resolved={e11_m.get('time_to_resolved_seconds')}s |"
        ),
        (
            f"| `w3-resilience-e2e-drill` | `{w3.get('status', 'NOT_VERIFIED')}` "
            f"| `{str(w3.get('source_commit', ''))[:10]}` | `{w3.get('run_id', '-')}` "
            f"| {w3_m.get('scenarios_passed')}/{w3_m.get('scenarios_total')} scenarios PASS, "
            f"auto-rollback={w3_m.get('auto_rollback_duration_seconds')}s, "
            f"SIGTERM={w3_m.get('sigterm_shutdown_seconds')}s |"
        ),
        (
            f"| `w4-backup-restore-drill` | `{w4_dr.get('status', 'NOT_VERIFIED')}` "
            f"| `{str(w4_dr.get('source_commit', ''))[:10]}` | `{w4_dr.get('run_id', '-')}` "
            f"| RTO={w4_dr_m.get('rto_seconds')}s, "
            f"pre_backup_checksum_match={w4_dr_m.get('pre_backup_checksum_match')}, "
            f"post_backup_canary_lost={w4_dr_m.get('post_backup_canary_lost')} (RPO non-zero) |"
        ),
        (
            f"| `w4-k6-capacity-drill` | `{w4_k6.get('status', 'NOT_VERIFIED')}` "
            f"| `{str(w4_k6.get('source_commit', ''))[:10]}` | `{w4_k6.get('run_id', '-')}` "
            f"| 3 runs: median RPS={rps_s.get('median')} ({rps_s.get('min')}-{rps_s.get('max')}), "
            f"p95={p95_s.get('median')}ms ({p95_s.get('min')}-{p95_s.get('max')}ms), "
            f"5xx={err_s.get('median')}, dropped_max={w4_k6_m.get('dropped_iterations_max')} |"
        ),
        END_MARKER,
    ]
    return "\n".join(lines)


def sync_prr_and_index(repo_root: Path = REPO_ROOT) -> None:
    index_path = repo_root / "docs" / "evidence" / "index.json"
    index_data = build_evidence_index(repo_root)
    index_path.write_text(json.dumps(index_data, indent=2) + "\n", encoding="utf-8")

    prr_path = repo_root / "docs" / "releases" / "production-readiness-review.md"
    if prr_path.is_file():
        content = prr_path.read_text(encoding="utf-8")
        pattern = re.compile(
            re.escape(START_MARKER) + r".*?" + re.escape(END_MARKER),
            re.DOTALL,
        )
        rendered = render_prr_metrics_block(repo_root)
        if pattern.search(content):
            updated = pattern.sub(rendered, content)
            prr_path.write_text(updated, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync docs/evidence/index.json and PRR tables.")
    parser.add_argument("--repo-root", default=None)
    args = parser.parse_args()
    root = Path(args.repo_root).resolve() if args.repo_root else REPO_ROOT
    sync_prr_and_index(root)
    print("Synced docs/evidence/index.json and PRR auto-generated metrics block.")


if __name__ == "__main__":
    main()
