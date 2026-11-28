from __future__ import annotations

import json
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from backend.app.db import connect
from backend.app.engine.diff import compare_revisions
from backend.app.engine.geometry import GeometryValidationError
from backend.app.engine.rules import run_all_rules
from backend.app.models.layout import LayoutDocument, RuleConfig, RuleFinding

router = APIRouter()


class CompareRequest(BaseModel):
    layout_a_version_id: str | None = Field(default=None, min_length=1)
    layout_b_version_id: str | None = Field(default=None, min_length=1)


class CheckRequest(BaseModel):
    layout_version_id: str | None = Field(default=None, min_length=1)


def _project(project_id: str):
    with connect() as db:
        row = db.execute("SELECT * FROM projects WHERE project_id=?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Project not found")
    return row


def _version(project_id: str, version_id: str | None, label: str | None = None):
    with connect() as db:
        if version_id is None:
            if label is None:
                raise ValueError("A version label or ID is required")
            row = db.execute(
                "SELECT * FROM layout_versions WHERE project_id=? AND version_label=? ORDER BY rowid DESC LIMIT 1",
                (project_id, label),
            ).fetchone()
        else:
            row = db.execute(
                "SELECT * FROM layout_versions WHERE project_id=? AND layout_version_id=?",
                (project_id, version_id),
            ).fetchone()
    if row is None:
        if version_id is None:
            raise HTTPException(422, f"Version {label} has not been uploaded")
        raise HTTPException(404, "Saved layout version not found in this project")
    if label and row["version_label"] != label:
        raise HTTPException(422, f"Expected a Version {label} layout")
    try:
        return LayoutDocument.model_validate_json(row["layout_json"])
    except ValueError as exc:
        raise HTTPException(422, f"Saved layout is invalid: {exc}") from exc


def _indeterminate(layout: LayoutDocument, message: str) -> RuleFinding:
    return RuleFinding(
        finding_id=uuid.uuid4(), finding_key=f"ENGINE:LAYOUT:{layout.layout_version_id}",
        rule_id="ENGINE", status="INDETERMINATE", severity="warning",
        affected_elements=[], measured_value=None, required_value=None, unit="m",
        pinch_point=None, explanation=message, layout_version_id=layout.layout_version_id,
    )


@router.post("/projects/{project_id}/compare")
def compare_project(project_id: str, payload: CompareRequest | None = None):
    _project(project_id)
    request = payload or CompareRequest()
    try:
        layout_a = _version(project_id, request.layout_a_version_id, "A")
        layout_b = _version(project_id, request.layout_b_version_id, "B")
        diff = compare_revisions(layout_a, layout_b)
    except (GeometryValidationError, ValueError) as exc:
        raise HTTPException(422, f"Could not compare layouts: {exc}") from exc
    diff_id = str(uuid.uuid4())
    with connect() as db:
        db.execute(
            "INSERT INTO revision_diffs VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)",
            (diff_id, project_id, diff.layout_a_version_id,
             diff.layout_b_version_id, diff.model_dump_json()),
        )
    return {"diff_id": diff_id, **diff.model_dump(mode="json")}


@router.post("/projects/{project_id}/check")
def check_project(project_id: str, payload: CheckRequest | None = None):
    project = _project(project_id)
    request = payload or CheckRequest()
    layout = _version(project_id, request.layout_version_id, "B" if request.layout_version_id is None else None)
    config = RuleConfig.model_validate(json.loads(project["rule_config_json"]))
    status = "COMPLETE"
    warnings: list[str] = []
    try:
        findings = run_all_rules(layout, config)
    except Exception as exc:  # noqa: BLE001 - engine defects must never be reported as a pass
        # An engine failure is surfaced as an auditable indeterminate result,
        # rather than a false PASS or an opaque server error.
        findings = [_indeterminate(layout, f"Rule analysis could not be completed: {type(exc).__name__}: {exc}")]
        status = "INDETERMINATE"
        warnings.append("Rule engine failed; this result is not a safety pass.")
    saved = []
    with connect() as db:
        for finding in findings:
            persisted = finding.model_copy(update={"finding_id": uuid.uuid4()})
            db.execute(
                "INSERT INTO rule_findings VALUES(?,?,?,?,?,CURRENT_TIMESTAMP)",
                (str(persisted.finding_id), persisted.finding_key, project_id,
                 persisted.layout_version_id, persisted.model_dump_json()),
            )
            saved.append(persisted.model_dump(mode="json"))
    return {"status": status, "layout_version_id": layout.layout_version_id,
            "findings": saved, "warnings": warnings}


@router.get("/projects/{project_id}/findings")
def get_findings(project_id: str, layout_version_id: str | None = None):
    _project(project_id)
    if layout_version_id:
        with connect() as db:
            exists = db.execute(
                "SELECT 1 FROM layout_versions WHERE project_id=? AND layout_version_id=?",
                (project_id, layout_version_id),
            ).fetchone()
        if exists is None:
            raise HTTPException(404, "Saved layout version not found in this project")
    with connect() as db:
        if layout_version_id:
            rows = db.execute(
                "SELECT finding_json FROM rule_findings WHERE project_id=? AND layout_version_id=? ORDER BY created_at,rowid",
                (project_id, layout_version_id),
            ).fetchall()
        else:
            rows = db.execute(
                "SELECT finding_json FROM rule_findings WHERE project_id=? ORDER BY created_at,rowid",
                (project_id,),
            ).fetchall()
    return {"project_id": project_id,
            "findings": [json.loads(row["finding_json"]) for row in rows]}
