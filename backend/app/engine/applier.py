from __future__ import annotations

import math
from typing import Any
from uuid import uuid4

from pydantic import ValidationError
from shapely.affinity import rotate, scale, translate

from backend.app.engine.geometry import (
    GeometryValidationError,
    from_shapely,
    to_shapely,
    validate_geometry,
)
from backend.app.models.layout import GeometrySpec, LayoutDocument, LayoutElement
from backend.app.models.verification import ApplyResult, ProposalAction


def _has_extra_params(action: ProposalAction, allowed: set[str]) -> str | None:
    optional_fields = ("dx", "dy", "angle_deg", "target_width_m")
    unexpected = [
        name
        for name in optional_fields
        if name not in allowed and getattr(action, name) is not None
    ]
    if unexpected:
        return f"Unexpected parameter(s) for {action.action}: {', '.join(unexpected)}"
    return None


def _require_finite(name: str, value: float | None) -> float:
    if value is None or isinstance(value, bool) or not math.isfinite(value):
        raise ValueError(f"Parameter '{name}' must be a finite number")
    return float(value)


def _widen_door(element: LayoutElement, target_width_m: float) -> None:
    if element.geometry.kind == "linestring":
        coords = element.geometry.coordinates
        x0, y0 = float(coords[0][0]), float(coords[0][1])
        x1, y1 = float(coords[-1][0]), float(coords[-1][1])
        dx = x1 - x0
        dy = y1 - y0
        length = math.hypot(dx, dy)
        if length <= 1e-9:
            raise ValueError(f"Door '{element.id}' has zero-length centerline")
        mx = (x0 + x1) / 2.0
        my = (y0 + y1) / 2.0
        half = target_width_m / 2.0
        ux = dx / length
        uy = dy / length
        element.geometry = GeometrySpec(
            kind="linestring",
            coordinates=[
                [round(mx - half * ux, 6), round(my - half * uy, 6)],
                [round(mx + half * ux, 6), round(my + half * uy, 6)],
            ],
        )
        element.properties.width_m = target_width_m
        return

    if element.geometry.kind == "polygon":
        geom = to_shapely(element.geometry)
        min_x, min_y, max_x, max_y = geom.bounds
        span_x = max_x - min_x
        span_y = max_y - min_y
        if span_x >= span_y:
            if span_x <= 1e-9:
                raise ValueError(f"Door '{element.id}' has degenerate width")
            widened = scale(geom, xfact=target_width_m / span_x, yfact=1.0, origin="centroid")
        else:
            if span_y <= 1e-9:
                raise ValueError(f"Door '{element.id}' has degenerate width")
            widened = scale(geom, xfact=1.0, yfact=target_width_m / span_y, origin="centroid")
        element.geometry = from_shapely(widened)
        element.properties.width_m = target_width_m
        return

    raise ValueError(
        f"Door '{element.id}' must have linestring or polygon geometry to widen"
    )


def apply_proposal(
    layout: LayoutDocument,
    proposal: ProposalAction | dict[str, Any],
) -> ApplyResult:
    """Apply a whitelisted proposal action to a deep copy of a layout.

    Never mutates the input layout (Version A or Version B). Runs
    validate_geometry after any geometry modification.
    """
    try:
        action = (
            proposal
            if isinstance(proposal, ProposalAction)
            else ProposalAction.model_validate(proposal)
        )
    except ValidationError as exc:
        return ApplyResult(valid=False, error=f"Invalid proposal: {exc}")

    working_copy = layout.model_copy(deep=True)
    working_copy.version_label = "WORKING_COPY"
    working_copy.layout_version_id = f"{layout.layout_version_id}--wc-{uuid4().hex[:8]}"

    target_index = next(
        (i for i, el in enumerate(working_copy.elements) if el.id == action.element_id),
        None,
    )
    if target_index is None:
        return ApplyResult(
            valid=False,
            error=f"Element '{action.element_id}' not found in layout",
        )
    target = working_copy.elements[target_index]

    try:
        if action.action == "move_element":
            if err := _has_extra_params(action, {"dx", "dy"}):
                return ApplyResult(valid=False, error=err)
            dx = _require_finite("dx", action.dx)
            dy = _require_finite("dy", action.dy)
            if math.hypot(dx, dy) < 1e-4:
                return ApplyResult(
                    valid=False,
                    error="move_element displacement (dx, dy) cannot be zero",
                )
            moved = translate(to_shapely(target.geometry), xoff=dx, yoff=dy)
            target.geometry = from_shapely(moved)

        elif action.action == "rotate_element":
            if err := _has_extra_params(action, {"angle_deg"}):
                return ApplyResult(valid=False, error=err)
            angle_deg = _require_finite("angle_deg", action.angle_deg)
            if abs(angle_deg) < 1e-4:
                return ApplyResult(
                    valid=False,
                    error="rotate_element angle_deg cannot be zero",
                )
            rotated = rotate(
                to_shapely(target.geometry),
                angle_deg,
                origin="centroid",
                use_radians=False,
            )
            target.geometry = from_shapely(rotated)

        elif action.action == "remove_element":
            if err := _has_extra_params(action, set()):
                return ApplyResult(valid=False, error=err)
            if target.properties.movable is not True:
                return ApplyResult(
                    valid=False,
                    error=f"Element '{target.id}' is not movable and cannot be removed",
                )
            working_copy.elements.pop(target_index)

        elif action.action == "widen_opening":
            if err := _has_extra_params(action, {"target_width_m"}):
                return ApplyResult(valid=False, error=err)
            if target.type != "door":
                return ApplyResult(
                    valid=False,
                    error=f"widen_opening is only permitted on door elements, got '{target.type}'",
                )
            target_width_m = _require_finite("target_width_m", action.target_width_m)
            if target_width_m <= 0:
                return ApplyResult(
                    valid=False,
                    error="Parameter 'target_width_m' must be greater than 0",
                )
            _widen_door(target, target_width_m)

        elif action.action == "flag_for_manual_redesign":
            if err := _has_extra_params(action, set()):
                return ApplyResult(valid=False, error=err)
            if action.reason:
                working_copy.warnings.append(
                    f"Element {target.id} flagged for manual redesign: {action.reason}"
                )
            return ApplyResult(
                valid=True,
                working_copy=working_copy,
                warnings=list(working_copy.warnings),
            )

        else:
            return ApplyResult(valid=False, error=f"Unsupported action: {action.action}")

    except (ValueError, GeometryValidationError) as exc:
        return ApplyResult(valid=False, error=str(exc))

    try:
        validated, warnings = validate_geometry(working_copy)
    except GeometryValidationError as exc:
        return ApplyResult(valid=False, error=str(exc))

    return ApplyResult(valid=True, working_copy=validated, warnings=warnings)
