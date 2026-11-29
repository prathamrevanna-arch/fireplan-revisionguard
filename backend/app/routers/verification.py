from __future__ import annotations

import json
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from backend.app.ai.agnes_client import (
    AgnesClient,
    AgnesResponseError,
    AgnesTerminalError,
    AgnesTransientError,
)
from backend.app.ai.context_builder import (
    MAX_PRIOR_ATTEMPTS,
    PriorAttempt,
    build_proposal_context,
)
from backend.app.db import connect
from backend.app.engine.applier import apply_proposal
from backend.app.engine.verifier import RulesRunner, evaluate_verification
from backend.app.models.layout import LayoutDocument, RuleConfig, RuleFinding
from backend.app.models.verification import ProposalAction, VerificationResult

router = APIRouter()
MAX_VERIFICATION_ITERATIONS = MAX_PRIOR_ATTEMPTS


class ProposeResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    proposal_id: str
    finding_id: str
    iteration: int
    proposal: ProposalAction
    model: str
    usage: dict[str, int] = Field(default_factory=dict)
    cost_status: str


class VerifyResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    verification_id: str
    proposal_id: str
    finding_id: str
    iteration: int
    verification: VerificationResult
    working_copy: LayoutDocument
    before_findings: list[RuleFinding]
    after_findings: list[RuleFinding]


class ApprovalCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: Literal["APPROVED", "REJECTED"]
    reviewer_note: str = ""


class ApprovalRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    approval_id: str
    verification_id: str
    decision: Literal["APPROVED", "REJECTED"]
    reviewer_note: str
    decided_at: str


def get_agnes_client() -> AgnesClient:
    return AgnesClient()


def get_rules_runner() -> RulesRunner:
    from backend.app.engine.rules import run_all_rules

    return run_all_rules


def _load_prior_attempts(db, finding_id: str) -> tuple[list[PriorAttempt], int, int]:
    rows = db.execute(
        """
        SELECT p.proposal_id, p.proposal_json, v.verification_json
        FROM proposals p
        LEFT JOIN verifications v ON v.proposal_id = p.proposal_id
        WHERE p.finding_id = ?
        ORDER BY p.created_at ASC, p.proposal_id ASC
        """,
        (finding_id,),
    ).fetchall()

    attempts: list[PriorAttempt] = []
    verified_count = 0
    for row in rows:
        if row["verification_json"] is None:
            continue
        verified_count += 1
        proposal = ProposalAction.model_validate_json(row["proposal_json"])
        v_data = json.loads(row["verification_json"])
        verification = VerificationResult.model_validate(v_data["verification"])
        attempts.append(
            PriorAttempt(
                iteration=verified_count,
                proposal=proposal,
                verification_status=verification.status,
                summary=verification.summary,
                new_fail_keys=verification.new_fail_keys,
            )
        )
    proposal_count = db.execute(
        "SELECT COUNT(*) FROM proposals WHERE finding_id = ?", (finding_id,)
    ).fetchone()[0]
    return attempts, verified_count, proposal_count


@router.post("/findings/{finding_id}/propose", status_code=201, response_model=ProposeResponse)
def propose_for_finding(
    finding_id: str,
    agnes_client: Annotated[AgnesClient, Depends(get_agnes_client)],
):
    with connect() as db:
        finding_row = db.execute(
            "SELECT * FROM rule_findings WHERE finding_id = ?", (finding_id,)
        ).fetchone()
        if finding_row is None:
            raise HTTPException(404, "Finding not found")

        layout_row = db.execute(
            "SELECT * FROM layout_versions WHERE layout_version_id = ?",
            (finding_row["layout_version_id"],),
        ).fetchone()
        if layout_row is None:
            raise HTTPException(404, "Source layout version not found")

        project_row = db.execute(
            "SELECT * FROM projects WHERE project_id = ?",
            (finding_row["project_id"],),
        ).fetchone()
        if project_row is None:
            raise HTTPException(404, "Project not found")

        prior_attempts, _verified_count, proposal_count = _load_prior_attempts(
            db, finding_id
        )

    if proposal_count >= MAX_VERIFICATION_ITERATIONS:
        raise HTTPException(
            422,
            f"Maximum proposal iterations ({MAX_VERIFICATION_ITERATIONS}) reached for this finding",
        )

    finding = RuleFinding.model_validate_json(finding_row["finding_json"])
    layout = LayoutDocument.model_validate_json(layout_row["layout_json"])
    rule_config = RuleConfig.model_validate_json(project_row["rule_config_json"])

    context = build_proposal_context(
        layout=layout,
        finding=finding,
        rule_config=rule_config,
        prior_attempts=prior_attempts,
    )

    try:
        agnes_resp = agnes_client.propose_fix(context)
        apply_result = apply_proposal(layout, agnes_resp.proposal)
        if not apply_result.valid:
            first_usage = agnes_resp.usage
            rejected_proposal = agnes_resp.proposal
            validation_feedback = apply_result.error or "the proposed geometry was invalid"
            agnes_resp = agnes_client.propose_fix(
                context,
                rejected_proposal=rejected_proposal,
                validation_feedback=validation_feedback,
            )
            apply_result = apply_proposal(layout, agnes_resp.proposal)
            combined_usage = dict(first_usage)
            for key, value in agnes_resp.usage.items():
                combined_usage[key] = combined_usage.get(key, 0) + value
            if not apply_result.valid:
                element_ids = {element.id for element in layout.elements}
                fallback_target = (
                    rejected_proposal.element_id
                    if rejected_proposal.element_id in element_ids
                    else next(
                        (element_id for element_id in finding.affected_elements if element_id in element_ids),
                        None,
                    )
                )
                if fallback_target is None:
                    raise AgnesResponseError(
                        "Agnes could not identify a valid plan item for designer review."
                    )
                fallback = ProposalAction(
                    action="flag_for_manual_redesign",
                    element_id=fallback_target,
                    reason=(
                        "Agnes could not produce an in-bounds automatic change after one correction. "
                        "Please review this item manually."
                    ),
                )
                if not apply_proposal(layout, fallback).valid:
                    raise AgnesResponseError(
                        "Agnes could not create a safe change for designer review."
                    )
                agnes_resp = agnes_resp.model_copy(
                    update={"proposal": fallback, "usage": combined_usage}
                )
            else:
                agnes_resp = agnes_resp.model_copy(update={"usage": combined_usage})
    except AgnesResponseError as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    except AgnesTerminalError as exc:
        raise HTTPException(502, detail=str(exc)) from exc
    except AgnesTransientError as exc:
        raise HTTPException(503, detail=str(exc)) from exc

    proposal_id = str(uuid.uuid4())
    with connect() as db:
        db.execute(
            "INSERT INTO proposals(proposal_id, finding_id, proposal_json, iteration) VALUES(?,?,?,?)",
            (
                proposal_id,
                finding_id,
                agnes_resp.proposal.model_dump_json(),
                proposal_count + 1,
            ),
        )

    return ProposeResponse(
        proposal_id=proposal_id,
        finding_id=finding_id,
        iteration=proposal_count + 1,
        proposal=agnes_resp.proposal,
        model=agnes_resp.model,
        usage=agnes_resp.usage,
        cost_status=agnes_resp.cost_status,
    )


@router.post("/proposals/{proposal_id}/verify", status_code=201, response_model=VerifyResponse)
def verify_saved_proposal(
    proposal_id: str,
    rules_runner: Annotated[RulesRunner, Depends(get_rules_runner)],
):
    with connect() as db:
        proposal_row = db.execute(
            "SELECT * FROM proposals WHERE proposal_id = ?", (proposal_id,)
        ).fetchone()
        if proposal_row is None:
            raise HTTPException(404, "Proposal not found")

        finding_id = proposal_row["finding_id"]
        finding_row = db.execute(
            "SELECT * FROM rule_findings WHERE finding_id = ?", (finding_id,)
        ).fetchone()
        if finding_row is None:
            raise HTTPException(404, "Finding not found")

        layout_row = db.execute(
            "SELECT * FROM layout_versions WHERE layout_version_id = ?",
            (finding_row["layout_version_id"],),
        ).fetchone()
        if layout_row is None:
            raise HTTPException(404, "Source layout version not found")

        project_row = db.execute(
            "SELECT * FROM projects WHERE project_id = ?",
            (finding_row["project_id"],),
        ).fetchone()
        if project_row is None:
            raise HTTPException(404, "Project not found")

        _, verified_count, _ = _load_prior_attempts(db, finding_id)

    if verified_count >= MAX_VERIFICATION_ITERATIONS:
        raise HTTPException(
            422,
            f"Maximum verification iterations ({MAX_VERIFICATION_ITERATIONS}) reached for this finding",
        )

    proposal = ProposalAction.model_validate_json(proposal_row["proposal_json"])
    if proposal.action == "flag_for_manual_redesign":
        raise HTTPException(
            422,
            detail=(
                "MANUAL_REDESIGN_REQUIRED: this proposal contains no geometric action "
                "and cannot be evaluated by the deterministic rule engine."
            ),
        )
    finding = RuleFinding.model_validate_json(finding_row["finding_json"])
    layout = LayoutDocument.model_validate_json(layout_row["layout_json"])
    rule_config = RuleConfig.model_validate_json(project_row["rule_config_json"])

    apply_result = apply_proposal(layout, proposal)
    if not apply_result.valid or apply_result.working_copy is None:
        raise HTTPException(
            422,
            detail=f"INVALID_PROPOSAL: {apply_result.error or 'Proposal failed validation.'}",
        )

    before_findings = rules_runner(layout, rule_config)
    after_findings = rules_runner(apply_result.working_copy, rule_config)
    verification = evaluate_verification(
        target_finding_key=finding.finding_key,
        before_findings=before_findings,
        after_findings=after_findings,
        working_copy_version_id=apply_result.working_copy.layout_version_id,
    )

    verification_id = str(uuid.uuid4())
    record_payload: dict[str, Any] = {
        "verification": verification.model_dump(mode="json"),
        "working_copy": apply_result.working_copy.model_dump(mode="json"),
        "before_findings": [f.model_dump(mode="json") for f in before_findings],
        "after_findings": [f.model_dump(mode="json") for f in after_findings],
    }

    with connect() as db:
        db.execute(
            "INSERT INTO verifications(verification_id, proposal_id, verification_json) VALUES(?,?,?)",
            (verification_id, proposal_id, json.dumps(record_payload)),
        )

    return VerifyResponse(
        verification_id=verification_id,
        proposal_id=proposal_id,
        finding_id=finding_id,
        iteration=proposal_row["iteration"],
        verification=verification,
        working_copy=apply_result.working_copy,
        before_findings=before_findings,
        after_findings=after_findings,
    )


@router.post("/verifications/{ver_id}/approve", status_code=201, response_model=ApprovalRecord)
def approve_verification(ver_id: str, payload: ApprovalCreate):
    with connect() as db:
        ver_row = db.execute(
            "SELECT verification_json FROM verifications WHERE verification_id = ?",
            (ver_id,),
        ).fetchone()
        if ver_row is None:
            raise HTTPException(404, "Verification not found")

        ver_data = json.loads(ver_row["verification_json"])
        v_status = ver_data.get("verification", {}).get("status")
        if (
            payload.decision == "APPROVED"
            and v_status != "RESOLVED"
            and (not payload.reviewer_note or not payload.reviewer_note.strip())
        ):
            raise HTTPException(
                422,
                detail=(
                    f"A non-empty reviewer_note is required when approving a verification "
                    f"with status '{v_status}' (administrative override)."
                ),
            )

        approval_id = str(uuid.uuid4())
        decided_at = datetime.now(UTC).isoformat()
        db.execute(
            "INSERT INTO approvals(approval_id, verification_id, decision, reviewer_note, decided_at) VALUES(?,?,?,?,?)",
            (approval_id, ver_id, payload.decision, payload.reviewer_note.strip(), decided_at),
        )

    return ApprovalRecord(
        approval_id=approval_id,
        verification_id=ver_id,
        decision=payload.decision,
        reviewer_note=payload.reviewer_note.strip(),
        decided_at=decided_at,
    )


@router.get("/projects/{project_id}/report")
def get_project_report(project_id: str):
    with connect() as db:
        project_row = db.execute(
            "SELECT * FROM projects WHERE project_id = ?", (project_id,)
        ).fetchone()
        if project_row is None:
            raise HTTPException(404, "Project not found")

        version_rows = db.execute(
            "SELECT version_label, layout_version_id FROM layout_versions WHERE project_id = ?",
            (project_id,),
        ).fetchall()
        finding_rows = db.execute(
            "SELECT finding_id, finding_json FROM rule_findings WHERE project_id = ? ORDER BY created_at ASC, finding_id ASC",
            (project_id,),
        ).fetchall()
        proposal_rows = db.execute(
            """
            SELECT p.proposal_id, p.finding_id, p.proposal_json, p.created_at
            FROM proposals p
            JOIN rule_findings f ON f.finding_id = p.finding_id
            WHERE f.project_id = ?
            ORDER BY p.created_at ASC, p.proposal_id ASC
            """,
            (project_id,),
        ).fetchall()
        verification_rows = db.execute(
            """
            SELECT v.verification_id, v.proposal_id, v.verification_json, v.created_at
            FROM verifications v
            JOIN proposals p ON p.proposal_id = v.proposal_id
            JOIN rule_findings f ON f.finding_id = p.finding_id
            WHERE f.project_id = ?
            ORDER BY v.created_at ASC, v.verification_id ASC
            """,
            (project_id,),
        ).fetchall()
        approval_rows = db.execute(
            """
            SELECT a.approval_id, a.verification_id, a.decision, a.reviewer_note, a.decided_at
            FROM approvals a
            JOIN verifications v ON v.verification_id = a.verification_id
            JOIN proposals p ON p.proposal_id = v.proposal_id
            JOIN rule_findings f ON f.finding_id = p.finding_id
            WHERE f.project_id = ?
            ORDER BY a.decided_at ASC, a.approval_id ASC
            """,
            (project_id,),
        ).fetchall()

    latest_versions = {
        row["version_label"]: row["layout_version_id"] for row in version_rows
    }
    return {
        "project_id": project_row["project_id"],
        "name": project_row["name"],
        "rule_config": json.loads(project_row["rule_config_json"]),
        "layout_a_version_id": latest_versions.get("A"),
        "layout_b_version_id": latest_versions.get("B"),
        "findings": [json.loads(r["finding_json"]) for r in finding_rows],
        "proposals": [
            {
                "proposal_id": r["proposal_id"],
                "finding_id": r["finding_id"],
                "proposal": json.loads(r["proposal_json"]),
                "created_at": r["created_at"],
            }
            for r in proposal_rows
        ],
        "verifications": [
            {
                "verification_id": r["verification_id"],
                "proposal_id": r["proposal_id"],
                **json.loads(r["verification_json"]),
                "created_at": r["created_at"],
            }
            for r in verification_rows
        ],
        "approvals": [
            {
                "approval_id": r["approval_id"],
                "verification_id": r["verification_id"],
                "decision": r["decision"],
                "reviewer_note": r["reviewer_note"],
                "decided_at": r["decided_at"],
            }
            for r in approval_rows
        ],
    }
