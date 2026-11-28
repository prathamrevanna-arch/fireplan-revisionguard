from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from backend.app.models.layout import LayoutDocument

ProposalActionType = Literal[
    "move_element",
    "rotate_element",
    "remove_element",
    "widen_opening",
    "flag_for_manual_redesign",
]

VerificationStatus = Literal[
    "RESOLVED",
    "PARTIALLY_RESOLVED",
    "UNRESOLVED",
    "REGRESSION",
    "INVALID_PROPOSAL",
    "INDETERMINATE",
]


class ProposalAction(BaseModel):
    """Explicit, whitelisted proposal action targeting a single layout element."""

    model_config = ConfigDict(extra="forbid")

    action: ProposalActionType
    element_id: str = Field(min_length=1)
    dx: float | None = None
    dy: float | None = None
    angle_deg: float | None = None
    target_width_m: float | None = None
    reason: str = ""


class ApplyResult(BaseModel):
    """Outcome of applying a proposal to a deep copy of a layout."""

    model_config = ConfigDict(extra="forbid")

    valid: bool
    working_copy: LayoutDocument | None = None
    warnings: list[str] = Field(default_factory=list)
    error: str | None = None


class VerificationResult(BaseModel):
    """Deterministic verification outcome comparing before/after rule findings."""

    model_config = ConfigDict(extra="forbid")

    status: VerificationStatus
    target_finding_key: str = Field(min_length=1)
    before_fail_keys: list[str] = Field(default_factory=list)
    after_fail_keys: list[str] = Field(default_factory=list)
    new_fail_keys: list[str] = Field(default_factory=list)
    indeterminate_keys: list[str] = Field(default_factory=list)
    working_copy_version_id: str | None = None
    summary: str = ""
