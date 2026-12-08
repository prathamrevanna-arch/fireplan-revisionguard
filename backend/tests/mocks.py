"""Deterministic C03 rules mock for Phase 1 development and testing."""

from __future__ import annotations

from uuid import NAMESPACE_URL, UUID, uuid5

from shapely.ops import nearest_points

from backend.app.engine.geometry import to_shapely
from backend.app.engine.profiles import SAFEREV_DEMO_ILLUSTRATIVE_V1
from backend.app.models.layout import (
    LayoutDocument,
    LayoutElement,
    RuleConfig,
    RuleFinding,
)

_AREA_EPSILON = 1e-6


def default_rule_config(**overrides) -> RuleConfig:
    return SAFEREV_DEMO_ILLUSTRATIVE_V1.rule_config.model_copy(update=overrides, deep=True)


def _finding_uuid(version_id: str, finding_key: str) -> UUID:
    return uuid5(NAMESPACE_URL, f"{version_id}:{finding_key}")


def _find_element(layout: LayoutDocument, element_id: str) -> LayoutElement | None:
    return next((el for el in layout.elements if el.id == element_id), None)


def _min_corridor_clearance(corridor_geom, obstacle_geom) -> float:
    """Estimate remaining clear width in CORR-01 around an obstacle."""
    _, cy0, _, cy1 = corridor_geom.bounds
    _, oy0, _, oy1 = obstacle_geom.bounds
    above = max(0.0, cy1 - oy1)
    below = max(0.0, oy0 - cy0)
    return round(max(above, below), 3)


def _exit_obstruction_findings(
    layout: LayoutDocument, config: RuleConfig
) -> list[RuleFinding]:
    """Evaluate EXIT_OBSTRUCTION in stable ID order.

    Uses shortest obstacle-to-route distance in meters; falls back to exit
    elements only when no exit_route exists. Touching/overlap has distance 0.
    Fails when measured_value <= exit_route_buffer_m (no 0.01 m diff epsilon).
    """
    routes = sorted(
        (el for el in layout.elements if el.type == "exit_route"),
        key=lambda el: el.id,
    )
    targets = (
        routes
        if routes
        else sorted(
            (el for el in layout.elements if el.type == "exit"),
            key=lambda el: el.id,
        )
    )
    obstacles = sorted(
        (el for el in layout.elements if el.type in ("furniture", "equipment")),
        key=lambda el: el.id,
    )

    findings: list[RuleFinding] = []
    version_id = layout.layout_version_id
    for target in targets:
        target_geom = to_shapely(target.geometry)
        for obstacle in obstacles:
            obstacle_geom = to_shapely(obstacle.geometry)
            distance = float(obstacle_geom.distance(target_geom))
            is_fail = distance <= config.exit_route_buffer_m
            finding_key = f"EXIT_OBSTRUCTION:{target.id}:{obstacle.id}"

            pinch_point = None
            if is_fail:
                if distance == 0.0:
                    overlap = target_geom.intersection(obstacle_geom)
                    pt = overlap.centroid if not overlap.is_empty else target_geom.centroid
                else:
                    pt, _ = nearest_points(target_geom, obstacle_geom)
                pinch_point = (round(float(pt.x), 3), round(float(pt.y), 3))

            findings.append(
                RuleFinding(
                    finding_id=_finding_uuid(version_id, finding_key),
                    finding_key=finding_key,
                    rule_id="EXIT_OBSTRUCTION",
                    status="FAIL" if is_fail else "PASS",
                    severity="CRITICAL" if is_fail else "INFO",
                    affected_elements=[target.id, obstacle.id],
                    measured_value=distance,
                    required_value=config.exit_route_buffer_m,
                    unit="m",
                    pinch_point=pinch_point,
                    evidence_geometry=[],
                    evidence_metrics={},
                    explanation=(
                        f"{obstacle.id} is {distance:.3f} m from {target.id} "
                        f"(must exceed {config.exit_route_buffer_m:.3f} m)."
                        if is_fail
                        else f"{obstacle.id} clears {target.id} by {distance:.3f} m."
                    ),
                    layout_version_id=version_id,
                )
            )
    return findings


def run_all_rules(layout: LayoutDocument, config: RuleConfig) -> list[RuleFinding]:
    """Deterministic mock of run_all_rules for the agreed C03 scenario.

    Outcomes for C03:
    - FURN-012 overlapping ROUTE-01 -> EXIT_OBSTRUCTION:ROUTE-01:FURN-012 FAIL.
    - FURN-012 moved into CORR-01 (without overlapping ROUTE-01) -> CORRIDOR_CLEARANCE:CORR-01 FAIL.
    - FURN-012 moved into ROOM-02 (or removed) -> all findings PASS.
    """
    findings = _exit_obstruction_findings(layout, config)
    version_id = layout.layout_version_id

    furn = _find_element(layout, "FURN-012")
    route = _find_element(layout, "ROUTE-01")
    corr = _find_element(layout, "CORR-01")

    furn_geom = to_shapely(furn.geometry) if furn is not None else None
    route_geom = to_shapely(route.geometry) if route is not None else None
    corr_geom = to_shapely(corr.geometry) if corr is not None else None

    overlaps_route = (
        furn_geom is not None
        and route_geom is not None
        and float(furn_geom.distance(route_geom)) <= config.exit_route_buffer_m
    )

    if corr_geom is not None:
        in_corridor_only = (
            furn_geom is not None
            and not overlaps_route
            and furn_geom.intersection(corr_geom).area > _AREA_EPSILON
        )
        finding_key = "CORRIDOR_CLEARANCE:CORR-01"
        if in_corridor_only:
            clearance = _min_corridor_clearance(corr_geom, furn_geom)
            status = "FAIL" if clearance < config.min_corridor_clearance_m else "PASS"
            findings.append(
                RuleFinding(
                    finding_id=_finding_uuid(version_id, finding_key),
                    finding_key=finding_key,
                    rule_id="CORRIDOR_CLEARANCE",
                    status=status,
                    severity="HIGH" if status == "FAIL" else "INFO",
                    affected_elements=["CORR-01", "FURN-012"],
                    measured_value=clearance,
                    required_value=config.min_corridor_clearance_m,
                    unit="m",
                    pinch_point=None,
                    evidence_geometry=[],
                    evidence_metrics={},
                    explanation=(
                        f"CORR-01 clear width is {clearance} m "
                        f"(required {config.min_corridor_clearance_m} m)."
                    ),
                    layout_version_id=version_id,
                )
            )
        else:
            _, cy0, _, cy1 = corr_geom.bounds
            full_width = round(cy1 - cy0, 3)
            findings.append(
                RuleFinding(
                    finding_id=_finding_uuid(version_id, finding_key),
                    finding_key=finding_key,
                    rule_id="CORRIDOR_CLEARANCE",
                    status="PASS",
                    severity="INFO",
                    affected_elements=["CORR-01"],
                    measured_value=full_width,
                    required_value=config.min_corridor_clearance_m,
                    unit="m",
                    pinch_point=None,
                    evidence_geometry=[],
                    evidence_metrics={},
                    explanation=f"CORR-01 clear width is {full_width} m.",
                    layout_version_id=version_id,
                )
            )

    for room_id in ("ROOM-01", "ROOM-02"):
        if _find_element(layout, room_id) is not None:
            finding_key = f"EXIT_REACHABILITY:{room_id}"
            findings.append(
                RuleFinding(
                    finding_id=_finding_uuid(version_id, finding_key),
                    finding_key=finding_key,
                    rule_id="EXIT_REACHABILITY",
                    status="PASS",
                    severity="INFO",
                    affected_elements=[room_id, "EXIT-01"],
                    measured_value=None,
                    required_value=None,
                    unit="m",
                    pinch_point=None,
                    evidence_geometry=[],
                    evidence_metrics={},
                    explanation=f"{room_id} can reach EXIT-01.",
                    layout_version_id=version_id,
                )
            )

    return findings
