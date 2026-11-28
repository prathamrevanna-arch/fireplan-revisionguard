from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.app.models.layout import Point2D

FindingStatus = Literal["PASS", "FAIL", "INDETERMINATE", "NOT_APPLICABLE"]


class RuleFinding(BaseModel):
    """Deterministic fire-safety rule evaluation result for one layout version."""

    model_config = ConfigDict(extra="forbid")

    finding_id: str = Field(min_length=1)
    finding_key: str = Field(min_length=1)
    rule_id: str = Field(min_length=1)
    status: FindingStatus
    severity: str = "HIGH"
    affected_elements: list[str] = Field(default_factory=list)
    measured_value: float | None = None
    required_value: float | None = None
    unit: Literal["m"] = "m"
    pinch_point: Point2D | None = None
    explanation: str = ""
    layout_version_id: str = Field(min_length=1)
