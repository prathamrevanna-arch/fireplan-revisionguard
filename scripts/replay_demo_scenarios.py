"""Repeatable deterministic replay for SafeRev's frozen demo scenarios.

Runs strictly locally (zero network or live Agnes API calls), validates scenarios
against their pinned profile (`saferev-demo-illustrative-v1`), checks diff output
for A/B flows, and compares actual `AssessmentResult` outputs against the frozen
expected JSON files in `fixtures/expected/` without modifying snapshots.
"""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from backend.app.engine.diff import compare_revisions
from backend.app.engine.profiles import get_demo_profile
from backend.app.engine.rules import assess_layout
from backend.app.engine.scenarios import get_demo_scenario, list_demo_scenarios
from backend.app.models.layout import AssessmentResult

EXPECTED_FILES: dict[str, Path] = {
    "c03-single-plan": REPO_ROOT / "fixtures" / "expected" / "c03_single_plan.assessment.json",
    "c03-ab-revision": REPO_ROOT / "fixtures" / "expected" / "c03_ab_revision_b.assessment.json",
    "scn-10-regression": REPO_ROOT / "fixtures" / "expected" / "scn10_regression_b.assessment.json",
}


def _normalized_payload(result: AssessmentResult) -> dict:
    """Normalize per-run random UUIDs to deterministic UUIDv5 values for snapshot comparison."""
    det_evals = []
    for ev in result.rule_evaluations:
        det_findings = [
            f.model_copy(
                update={
                    "finding_id": uuid.uuid5(
                        uuid.NAMESPACE_URL,
                        f"{f.layout_version_id}:{f.rule_id}:{f.finding_key}",
                    )
                }
            )
            for f in ev.findings
        ]
        det_evals.append(ev.model_copy(update={"findings": det_findings}))
    det_findings_all = [f for ev in det_evals for f in ev.findings]
    return result.model_copy(
        update={"rule_evaluations": det_evals, "findings": det_findings_all}
    ).model_dump(mode="json")


def replay_all() -> tuple[list[dict], bool]:
    """Replay every curated scenario and compare against frozen expected assessments."""
    rows: list[dict] = []
    all_matched = True

    for summary in list_demo_scenarios():
        detail = get_demo_scenario(summary.scenario_id)
        if detail is None:
            raise RuntimeError(f"Missing scenario detail for {summary.scenario_id}")

        profile = get_demo_profile(detail.profile_version_id)
        if profile is None:
            raise RuntimeError(f"Unknown profile {detail.profile_version_id}")

        expected_path = EXPECTED_FILES.get(detail.scenario_id)
        if expected_path is None or not expected_path.is_file():
            raise RuntimeError(
                f"Frozen expected assessment missing for {detail.scenario_id}: {expected_path}"
            )
        expected = AssessmentResult.model_validate_json(
            expected_path.read_text(encoding="utf-8")
        )

        diff_summary = "N/A (single_plan)"
        if detail.supported_flow == "ab_revision":
            if detail.layout_a is None:
                raise RuntimeError(f"Scenario {detail.scenario_id} missing layout_a")
            diff = compare_revisions(detail.layout_a, detail.layout_b)
            changed = [c.status for c in diff.changes if c.status != "UNCHANGED"]
            diff_summary = f"{len(diff.changes)} total ({len(changed)} non-unchanged)"

        actual = assess_layout(detail.layout_b, profile)
        matched = _normalized_payload(actual) == expected.model_dump(mode="json")
        if not matched:
            all_matched = False

        eval_statuses = {ev.rule_id: ev.status for ev in actual.rule_evaluations}
        fail_keys = [f.finding_key for f in actual.findings if f.status == "FAIL"]
        indet_keys = [f.finding_key for f in actual.findings if f.status == "INDETERMINATE"]
        not_eval_rules = [
            ev.rule_id for ev in actual.rule_evaluations if ev.status == "NOT_EVALUATED"
        ]

        rows.append(
            {
                "scenario_id": detail.scenario_id,
                "supported_flow": detail.supported_flow,
                "profile_version_id": detail.profile_version_id,
                "enabled_rules": list(profile.enabled_rule_ids),
                "deferred_rules": list(detail.deferred_rule_ids),
                "outcome": actual.outcome,
                "rules_applicable": len(profile.enabled_rule_ids),
                "rules_evaluated": len(profile.enabled_rule_ids) - len(not_eval_rules),
                "rules_indeterminate": sum(
                    1 for ev in actual.rule_evaluations if ev.status == "INDETERMINATE"
                ),
                "rules_not_evaluated": len(not_eval_rules),
                "findings_pass": sum(1 for f in actual.findings if f.status == "PASS"),
                "findings_fail": len(fail_keys),
                "fail_keys": fail_keys,
                "indeterminate_keys": indet_keys,
                "diff_summary": diff_summary,
                "rule_statuses": eval_statuses,
                "matches_frozen_expected": matched,
                "expected_file": str(expected_path.relative_to(REPO_ROOT)).replace("\\", "/"),
            }
        )

    return rows, all_matched


def _format_markdown(rows: list[dict]) -> str:
    lines = [
        "| Scenario | Flow | Profile | Outcome | Rules (eval/app) | Fail keys | Diff | Matches frozen expected |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for row in rows:
        fail_display = ", ".join(f"`{k}`" for k in row["fail_keys"]) or "None"
        lines.append(
            "| `{scenario_id}` | `{supported_flow}` | `{profile_version_id}` | "
            "`{outcome}` | {rules_evaluated}/{rules_applicable} | {fails} | {diff} | {match} |".format(
                scenario_id=row["scenario_id"],
                supported_flow=row["supported_flow"],
                profile_version_id=row["profile_version_id"],
                outcome=row["outcome"],
                rules_evaluated=row["rules_evaluated"],
                rules_applicable=row["rules_applicable"],
                fails=fail_display,
                diff=row["diff_summary"],
                match="PASS" if row["matches_frozen_expected"] else "FAIL",
            )
        )
    return "\n".join(lines)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--format",
        choices=("markdown", "json"),
        default="markdown",
        help="Output format (default: markdown).",
    )
    args = parser.parse_args()

    rows, all_matched = replay_all()
    if args.format == "json":
        print(json.dumps({"all_matched": all_matched, "scenarios": rows}, indent=2))
    else:
        print(_format_markdown(rows))
    return 0 if all_matched else 1


if __name__ == "__main__":
    raise SystemExit(main())
