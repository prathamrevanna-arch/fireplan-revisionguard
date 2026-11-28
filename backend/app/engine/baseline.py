from __future__ import annotations

import math

from backend.app.engine.applier import apply_proposal
from backend.app.engine.geometry import to_shapely
from backend.app.models.layout import LayoutDocument, LayoutElement, RuleFinding
from backend.app.models.verification import ProposalAction

# Explicit step distance (in meters) used by the Approach A normal-vector heuristic.
DEFAULT_SHIFT_DISTANCE_M = 0.5
_VECTOR_EPSILON = 1e-9


def _find_element(layout: LayoutDocument, element_id: str) -> LayoutElement | None:
    return next((el for el in layout.elements if el.id == element_id), None)


def propose_baseline_fix(
    layout: LayoutDocument,
    finding: RuleFinding,
    step_distance_m: float = DEFAULT_SHIFT_DISTANCE_M,
) -> ProposalAction:
    """Approach A: deterministic normal-vector shift heuristic.

    Computes a unit vector from the reference geometry centroid toward the
    movable obstacle centroid, translates by ``step_distance_m`` (0.5 m by
    default), and validates the candidate against a working copy. Falls back
    to ``flag_for_manual_redesign`` if no safe, deterministic direction exists.
    Never mutates the input layout.
    """
    affected = [
        el
        for eid in finding.affected_elements
        if (el := _find_element(layout, eid)) is not None
    ]

    obstacle = next(
        (
            el
            for el in affected
            if el.type in ("furniture", "equipment") and el.properties.movable is True
        ),
        None,
    )
    if obstacle is None:
        fallback_id = affected[0].id if affected else (
            finding.affected_elements[0] if finding.affected_elements else "UNKNOWN"
        )
        return ProposalAction(
            action="flag_for_manual_redesign",
            element_id=fallback_id,
            reason="No movable obstacle found in affected elements for baseline shift.",
        )

    reference = next((el for el in affected if el.id != obstacle.id), None)
    if reference is None:
        return ProposalAction(
            action="flag_for_manual_redesign",
            element_id=obstacle.id,
            reason="No reference element available to determine normal-vector shift direction.",
        )

    obs_centroid = to_shapely(obstacle.geometry).centroid
    ref_centroid = to_shapely(reference.geometry).centroid
    vx = obs_centroid.x - ref_centroid.x
    vy = obs_centroid.y - ref_centroid.y
    norm = math.hypot(vx, vy)
    if norm <= _VECTOR_EPSILON:
        return ProposalAction(
            action="flag_for_manual_redesign",
            element_id=obstacle.id,
            reason="Obstacle and reference centroids coincide; no deterministic shift direction.",
        )

    dx = round((vx / norm) * step_distance_m, 6)
    dy = round((vy / norm) * step_distance_m, 6)
    candidate = ProposalAction(
        action="move_element",
        element_id=obstacle.id,
        dx=dx,
        dy=dy,
        reason=(
            f"Baseline normal-vector shift of {step_distance_m} m away from {reference.id}."
        ),
    )

    check = apply_proposal(layout, candidate)
    if not check.valid:
        return ProposalAction(
            action="flag_for_manual_redesign",
            element_id=obstacle.id,
            reason=f"Baseline shift rejected by geometry validator: {check.error}",
        )

    return candidate
