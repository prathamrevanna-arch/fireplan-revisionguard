"""Deterministic C03 rules mock for Phase 1 development and testing."""

from __future__ import annotations

from backend.app.engine.geometry import to_shapely
from backend.app.models.findings import RuleFinding
from backend.app.models.layout import LayoutDocument, LayoutElement, RuleConfig

_AREA_EPSILON = 1e-6


def _find_element(layout: LayoutDocument, element_id: str) -> LayoutElement | None:
    return next((el for el in layout.elements if el.id == element_id), None)


def _min_corridor_clearance(corridor_geom, obstacle_geom) -> float:
    """Estimate remaining clear width in CORR-01 around an obstacle."""
    _, cy0, _, cy1 = corridor_geom.bounds
    _, oy0, _, oy1 = obstacle_geom.bounds
    above = max(0.0, cy1 - oy1)
    below = max(0.0, oy0 - cy0)
    return round(max(above, below), 3)


def run_all_rules(layout: LayoutDocument, config: RuleConfig) -> list[RuleFinding]:
    """Deterministic mock of run_all_rules for the agreed C03 scenario.

    Outcomes for C03:
    - FURN-012 overlapping ROUTE-01 -> EXIT_OBSTRUCTION:ROUTE-01:FURN-012 FAIL.
    - FURN-012 moved into CORR-01 (without overlapping ROUTE-01) -> CORRIDOR_CLEARANCE:CORR-01 FAIL.
    - FURN-012 moved into ROOM-02 (or removed) -> all findings PASS.
    """
    findings: list[RuleFinding] = []
    version_id = layout.layout_version_id

    furn = _find_element(layout, "FURN-012")
    route = _find_element(layout, "ROUTE-01")
    corr = _find_element(layout, "CORR-01")

    furn_geom = to_shapely(furn.geometry) if furn is not None else None
    route_geom = to_shapely(route.geometry) if route is not None else None
    corr_geom = to_shapely(corr.geometry) if corr is not None else None

    overlaps_route = False
    if furn_geom is not None and route_geom is not None:
        route_zone = (
            route_geom.buffer(config.exit_route_buffer_m)
            if config.exit_route_buffer_m > 0
            else route_geom
        )
        overlaps_route = furn_geom.intersection(route_zone).area > _AREA_EPSILON

        if overlaps_route:
            centroid = furn_geom.intersection(route_zone).centroid
            findings.append(
                RuleFinding(
                    finding_id=f"{version_id}:EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                    finding_key="EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                    rule_id="EXIT_OBSTRUCTION",
                    status="FAIL",
                    severity="CRITICAL",
                    affected_elements=["ROUTE-01", "FURN-012"],
                    measured_value=0.0,
                    required_value=config.exit_route_buffer_m,
                    pinch_point=(round(centroid.x, 3), round(centroid.y, 3)),
                    explanation="FURN-012 overlaps exit access route ROUTE-01.",
                    layout_version_id=version_id,
                )
            )
        else:
            clearance = round(float(furn_geom.distance(route_zone)), 3)
            findings.append(
                RuleFinding(
                    finding_id=f"{version_id}:EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                    finding_key="EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                    rule_id="EXIT_OBSTRUCTION",
                    status="PASS",
                    severity="INFO",
                    affected_elements=["ROUTE-01", "FURN-012"],
                    measured_value=clearance,
                    required_value=config.exit_route_buffer_m,
                    explanation="FURN-012 does not obstruct ROUTE-01.",
                    layout_version_id=version_id,
                )
            )

    if corr_geom is not None:
        in_corridor_only = (
            furn_geom is not None
            and not overlaps_route
            and furn_geom.intersection(corr_geom).area > _AREA_EPSILON
        )
        if in_corridor_only:
            clearance = _min_corridor_clearance(corr_geom, furn_geom)
            status = "FAIL" if clearance < config.min_corridor_clearance_m else "PASS"
            findings.append(
                RuleFinding(
                    finding_id=f"{version_id}:CORRIDOR_CLEARANCE:CORR-01",
                    finding_key="CORRIDOR_CLEARANCE:CORR-01",
                    rule_id="CORRIDOR_CLEARANCE",
                    status=status,
                    severity="HIGH" if status == "FAIL" else "INFO",
                    affected_elements=["CORR-01", "FURN-012"],
                    measured_value=clearance,
                    required_value=config.min_corridor_clearance_m,
                    explanation=(
                        f"CORR-01 clear width is {clearance} m (required {config.min_corridor_clearance_m} m)."
                    ),
                    layout_version_id=version_id,
                )
            )
        else:
            _, cy0, _, cy1 = corr_geom.bounds
            full_width = round(cy1 - cy0, 3)
            findings.append(
                RuleFinding(
                    finding_id=f"{version_id}:CORRIDOR_CLEARANCE:CORR-01",
                    finding_key="CORRIDOR_CLEARANCE:CORR-01",
                    rule_id="CORRIDOR_CLEARANCE",
                    status="PASS",
                    severity="INFO",
                    affected_elements=["CORR-01"],
                    measured_value=full_width,
                    required_value=config.min_corridor_clearance_m,
                    explanation=f"CORR-01 clear width is {full_width} m.",
                    layout_version_id=version_id,
                )
            )

    for room_id in ("ROOM-01", "ROOM-02"):
        if _find_element(layout, room_id) is not None:
            findings.append(
                RuleFinding(
                    finding_id=f"{version_id}:EXIT_REACHABILITY:{room_id}",
                    finding_key=f"EXIT_REACHABILITY:{room_id}",
                    rule_id="EXIT_REACHABILITY",
                    status="PASS",
                    severity="INFO",
                    affected_elements=[room_id, "EXIT-01"],
                    explanation=f"{room_id} can reach EXIT-01.",
                    layout_version_id=version_id,
                )
            )

    return findings
