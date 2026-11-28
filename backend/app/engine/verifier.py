from __future__ import annotations

from collections.abc import Callable
from typing import Any, Literal

from backend.app.engine.applier import apply_proposal
from backend.app.models.findings import RuleFinding
from backend.app.models.layout import LayoutDocument, RuleConfig
from backend.app.models.verification import ProposalAction, VerificationResult

RulesRunner = Callable[[LayoutDocument, RuleConfig], list[RuleFinding]]

# Explicit rule-specific improvement directions for numeric measured_value.
# Rules absent from this mapping (e.g. boolean reachability) are never marked
# PARTIALLY_RESOLVED.
IMPROVEMENT_DIRECTION: dict[str, Literal["higher", "lower"]] = {
    "CORRIDOR_CLEARANCE": "higher",
    "DOOR_WIDTH": "higher",
    "EXIT_OBSTRUCTION": "higher",
}

_IMPROVEMENT_EPSILON = 1e-9


def _find_by_key(
    findings: list[RuleFinding], finding_key: str
) -> RuleFinding | None:
    return next((f for f in findings if f.finding_key == finding_key), None)


def _measured_value_improved(
    before_finding: RuleFinding | None,
    after_finding: RuleFinding | None,
) -> bool:
    if before_finding is None or after_finding is None:
        return False
    direction = IMPROVEMENT_DIRECTION.get(after_finding.rule_id)
    if direction is None:
        return False
    if before_finding.measured_value is None or after_finding.measured_value is None:
        return False
    if direction == "higher":
        return after_finding.measured_value > before_finding.measured_value + _IMPROVEMENT_EPSILON
    return after_finding.measured_value < before_finding.measured_value - _IMPROVEMENT_EPSILON


def evaluate_verification(
    target_finding_key: str,
    before_findings: list[RuleFinding],
    after_findings: list[RuleFinding],
    working_copy_version_id: str | None = None,
) -> VerificationResult:
    """Evaluate verification status from before/after rule findings.

    Precedence:
    1. Any INDETERMINATE finding after proposal -> INDETERMINATE
    2. Any new failing finding key -> REGRESSION
    3. Target key absent from after failures -> RESOLVED
    4. Target still failing, no new failures, comparable measure improved -> PARTIALLY_RESOLVED
    5. Otherwise -> UNRESOLVED
    """
    before_fails = {f.finding_key for f in before_findings if f.status == "FAIL"}
    after_fails = {f.finding_key for f in after_findings if f.status == "FAIL"}
    new_fail_keys = sorted(after_fails - before_fails)
    indeterminate_keys = sorted(
        {f.finding_key for f in after_findings if f.status == "INDETERMINATE"}
    )

    before_fail_list = sorted(before_fails)
    after_fail_list = sorted(after_fails)

    if indeterminate_keys:
        return VerificationResult(
            status="INDETERMINATE",
            target_finding_key=target_finding_key,
            before_fail_keys=before_fail_list,
            after_fail_keys=after_fail_list,
            new_fail_keys=new_fail_keys,
            indeterminate_keys=indeterminate_keys,
            working_copy_version_id=working_copy_version_id,
            summary=f"Indeterminate finding(s) after proposal: {', '.join(indeterminate_keys)}",
        )

    if new_fail_keys:
        return VerificationResult(
            status="REGRESSION",
            target_finding_key=target_finding_key,
            before_fail_keys=before_fail_list,
            after_fail_keys=after_fail_list,
            new_fail_keys=new_fail_keys,
            working_copy_version_id=working_copy_version_id,
            summary=f"New failing finding(s) introduced: {', '.join(new_fail_keys)}",
        )

    if target_finding_key not in after_fails:
        return VerificationResult(
            status="RESOLVED",
            target_finding_key=target_finding_key,
            before_fail_keys=before_fail_list,
            after_fail_keys=after_fail_list,
            working_copy_version_id=working_copy_version_id,
            summary=f"Target finding {target_finding_key} resolved with no regressions.",
        )

    before_target = _find_by_key(before_findings, target_finding_key)
    after_target = _find_by_key(after_findings, target_finding_key)
    if _measured_value_improved(before_target, after_target):
        return VerificationResult(
            status="PARTIALLY_RESOLVED",
            target_finding_key=target_finding_key,
            before_fail_keys=before_fail_list,
            after_fail_keys=after_fail_list,
            working_copy_version_id=working_copy_version_id,
            summary=(
                f"Target finding {target_finding_key} improved from "
                f"{before_target.measured_value} to {after_target.measured_value}."
            ),
        )

    return VerificationResult(
        status="UNRESOLVED",
        target_finding_key=target_finding_key,
        before_fail_keys=before_fail_list,
        after_fail_keys=after_fail_list,
        working_copy_version_id=working_copy_version_id,
        summary=f"Target finding {target_finding_key} remains unresolved.",
    )


def verify_proposal(
    layout: LayoutDocument,
    proposal: ProposalAction | dict[str, Any],
    target_finding_key: str,
    config: RuleConfig,
    rules_runner: RulesRunner,
    before_findings: list[RuleFinding] | None = None,
) -> VerificationResult:
    """Apply a proposal to a working copy and deterministically verify it."""
    apply_result = apply_proposal(layout, proposal)
    if not apply_result.valid or apply_result.working_copy is None:
        return VerificationResult(
            status="INVALID_PROPOSAL",
            target_finding_key=target_finding_key,
            summary=apply_result.error or "Proposal failed validation.",
        )

    baseline_findings = (
        before_findings
        if before_findings is not None
        else rules_runner(layout, config)
    )
    after_findings = rules_runner(apply_result.working_copy, config)
    return evaluate_verification(
        target_finding_key=target_finding_key,
        before_findings=baseline_findings,
        after_findings=after_findings,
        working_copy_version_id=apply_result.working_copy.layout_version_id,
    )
