from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DiffStatus = Literal["ADDED", "REMOVED", "MODIFIED", "RELOCATED", "UNCHANGED", "UNCERTAIN"]


class DiffEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: DiffStatus
    before_element_id: str | None = None
    after_element_id: str | None = None
    element_type: str
    confidence: float = Field(ge=0.0, le=1.0)
    reason: str
    candidate_ids: list[str] = Field(default_factory=list)


class RevisionDiff(BaseModel):
    model_config = ConfigDict(extra="forbid")
    layout_a_version_id: str
    layout_b_version_id: str
    changes: list[DiffEntry]


class RuleImpact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rule_id: str
    changed_element_ids: list[str]
    reasons: list[str]


class RevisionImpactTrace(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changed_element_ids: list[str]
    potentially_affected_rules: list[RuleImpact]
    full_evaluation_note: str = (
        "The impact trace is explanatory. Every enabled applicable rule is run "
        "against the complete current plan."
    )
