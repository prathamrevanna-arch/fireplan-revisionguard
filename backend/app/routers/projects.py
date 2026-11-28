from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from backend.app.db import connect
from backend.app.engine.geometry import GeometryValidationError, validate_geometry
from backend.app.models.layout import LayoutDocument, RuleConfig

router = APIRouter()


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1)
    rule_config: RuleConfig = Field(default_factory=RuleConfig)


class LayoutUpload(BaseModel):
    layout: LayoutDocument


@router.post("/projects", status_code=201)
def create_project(payload: ProjectCreate):
    pid = str(uuid.uuid4())
    with connect() as db:
        db.execute(
            "INSERT INTO projects(project_id,name,rule_config_json) VALUES(?,?,?)",
            (pid, payload.name, payload.rule_config.model_dump_json()),
        )
    return {
        "project_id": pid,
        "name": payload.name,
        "rule_config": payload.rule_config,
        "created_at": datetime.now(UTC).isoformat(),
    }


@router.get("/projects/{project_id}")
def get_project(project_id: str):
    with connect() as db:
        p = db.execute(
            "SELECT * FROM projects WHERE project_id=?", (project_id,)
        ).fetchone()
        if p is None:
            raise HTTPException(404, "Project not found")
        versions = db.execute(
            "SELECT version_label,layout_version_id FROM layout_versions WHERE project_id=?",
            (project_id,),
        ).fetchall()
    latest = {row["version_label"]: row["layout_version_id"] for row in versions}
    return {
        "project_id": p["project_id"],
        "name": p["name"],
        "rule_config": json.loads(p["rule_config_json"]),
        "layout_a_version_id": latest.get("A"),
        "layout_b_version_id": latest.get("B"),
    }


@router.post("/projects/{project_id}/layouts", status_code=201)
def upload_layout(project_id: str, payload: LayoutUpload):
    with connect() as db:
        if (
            db.execute(
                "SELECT 1 FROM projects WHERE project_id=?", (project_id,)
            ).fetchone()
            is None
        ):
            raise HTTPException(404, "Project not found")
    try:
        normalized, warnings = validate_geometry(payload.layout)
    except (GeometryValidationError, ValueError) as exc:
        raise HTTPException(422, detail=str(exc)) from exc
    if normalized.version_label == "WORKING_COPY":
        raise HTTPException(
            422, "Working copies cannot be uploaded as immutable versions"
        )
    try:
        with connect() as db:
            db.execute(
                "INSERT INTO layout_versions VALUES(?,?,?,?,CURRENT_TIMESTAMP)",
                (
                    normalized.layout_version_id,
                    project_id,
                    normalized.version_label,
                    normalized.model_dump_json(),
                ),
            )
    except sqlite3.IntegrityError as exc:
        raise HTTPException(409, "This layout_version_id is already saved") from exc
    return {
        "layout_version_id": normalized.layout_version_id,
        "version_label": normalized.version_label,
        "warnings": warnings,
    }

