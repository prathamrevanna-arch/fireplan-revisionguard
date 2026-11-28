from __future__ import annotations

import math
import uuid
from collections.abc import Iterable

import networkx as nx
from shapely.geometry import LineString, Point, Polygon
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from backend.app.engine.geometry import (
    GeometryValidationError,
    to_shapely,
    validate_geometry,
)
from backend.app.models.layout import (
    LayoutDocument,
    LayoutElement,
    RuleConfig,
    RuleFinding,
)

SAMPLE_STEP_M = 0.25
DOOR_CONNECT_TOLERANCE_M = 0.2
RULE_IDS = {"CORRIDOR_CLEARANCE", "EXIT_OBSTRUCTION", "EXIT_REACHABILITY"}


def _finding(layout: LayoutDocument, key: str, rule: str, status: str,
             affected: list[str], measured: float | None, required: float | None,
             explanation: str, pinch: tuple[float, float] | None = None,
             severity: str | None = None) -> RuleFinding:
    return RuleFinding(
        finding_id=uuid.uuid4(), finding_key=key, rule_id=rule, status=status,
        severity=severity or {"PASS": "info", "FAIL": "high", "INDETERMINATE": "warning"}.get(status, "info"),
        affected_elements=affected, measured_value=measured, required_value=required,
        unit="m", explanation=explanation, pinch_point=pinch,
        layout_version_id=layout.layout_version_id,
    )


def _obstacles(layout: LayoutDocument) -> list[tuple[LayoutElement, BaseGeometry]]:
    return [(e, to_shapely(e.geometry)) for e in layout.elements if e.type in {"furniture", "equipment"}]


def _corridor_spine(element: LayoutElement, geom: BaseGeometry) -> LineString:
    raw = element.properties.spine
    if raw:
        return LineString(raw)
    if not isinstance(geom, Polygon) or not geom.equals(geom.convex_hull):
        raise GeometryValidationError("non-rectangular corridor needs properties.spine")
    rect = list(geom.minimum_rotated_rectangle.exterior.coords)[:4]
    edges = [(Point(rect[i]).distance(Point(rect[(i + 1) % 4])), i) for i in range(4)]
    long_i = max(edges)[1]
    a, b = Point(rect[long_i]), Point(rect[(long_i + 1) % 4])
    dx, dy = b.x - a.x, b.y - a.y
    length = math.hypot(dx, dy)
    ux, uy = dx / length, dy / length
    center = geom.centroid
    half = length / 2
    return LineString([(center.x - ux * half, center.y - uy * half), (center.x + ux * half, center.y + uy * half)])


def _sample_line(line: LineString) -> Iterable[Point]:
    length = line.length
    if length <= 0:
        return
    # Ignore the end transitions into rooms/exits; those polygon boundaries are
    # not representative of the corridor's running clearance.
    margin = min(1.0, length / 2)
    d = margin
    while d < length - margin - 1e-9:
        yield line.interpolate(d)
        d += SAMPLE_STEP_M


def _corridor_findings(layout: LayoutDocument, config: RuleConfig) -> list[RuleFinding]:
    obstacles = _obstacles(layout)
    result = []
    corridors = [(e, to_shapely(e.geometry)) for e in layout.elements if e.type == "corridor"]
    # Overlapping corridor polygons make their navigable width ambiguous; abutting is OK.
    for i, (a, ga) in enumerate(corridors):
        for b, gb in corridors[i + 1:]:
            if ga.intersection(gb).area > 1e-9:
                result.append(_finding(layout, f"CORRIDOR_CLEARANCE:{a.id}", "CORRIDOR_CLEARANCE", "INDETERMINATE", [a.id, b.id], None, config.min_corridor_clearance_m, "Corridor segments overlap; split them into non-overlapping abutting segments or define one corridor with a spine."))
    uncertain = {x for f in result for x in f.affected_elements}
    for corridor, geom in corridors:
        if corridor.id in uncertain:
            continue
        try:
            spine = _corridor_spine(corridor, geom)
            if not geom.covers(spine):
                raise GeometryValidationError("corridor spine leaves its polygon")
        except (GeometryValidationError, ValueError):
            result.append(_finding(layout, f"CORRIDOR_CLEARANCE:{corridor.id}", "CORRIDOR_CLEARANCE", "INDETERMINATE", [corridor.id], None, config.min_corridor_clearance_m, "Corridor shape needs an explicit spine to measure clearance."))
            continue
        blockers = [g for e, g in obstacles if g.intersects(geom)]
        navigable = geom.difference(unary_union(blockers)) if blockers else geom
        samples = list(_sample_line(spine))
        values = [(2.0 * p.distance(navigable.boundary) if navigable.covers(p) else 0.0, p) for p in samples]
        if not values:
            result.append(_finding(layout, f"CORRIDOR_CLEARANCE:{corridor.id}", "CORRIDOR_CLEARANCE", "INDETERMINATE", [corridor.id], None, config.min_corridor_clearance_m, "Corridor spine is too short to sample."))
            continue
        width, point = min(values, key=lambda item: (item[0], item[1].x, item[1].y))
        status = "PASS" if width >= config.min_corridor_clearance_m else "FAIL"
        result.append(_finding(layout, f"CORRIDOR_CLEARANCE:{corridor.id}", "CORRIDOR_CLEARANCE", status, [corridor.id, *[e.id for e, g in obstacles if g.intersects(geom)]], width, config.min_corridor_clearance_m, f"Minimum sampled navigable corridor width is {width:.3f} m; required {config.min_corridor_clearance_m:.3f} m.", (point.x, point.y)))
    return result


def _exit_obstruction_findings(layout: LayoutDocument, config: RuleConfig) -> list[RuleFinding]:
    routes = [(e, to_shapely(e.geometry)) for e in layout.elements if e.type == "exit_route"]
    if not routes:
        routes = [(e, to_shapely(e.geometry)) for e in layout.elements if e.type == "exit"]
    result = []
    for route, route_geom in sorted(routes, key=lambda pair: pair[0].id):
        for obstacle, obstacle_geom in sorted(_obstacles(layout), key=lambda pair: pair[0].id):
            distance = route_geom.distance(obstacle_geom)
            status = "FAIL" if distance <= config.exit_route_buffer_m else "PASS"
            result.append(_finding(layout, f"EXIT_OBSTRUCTION:{route.id}:{obstacle.id}", "EXIT_OBSTRUCTION", status, [route.id, obstacle.id], distance, config.exit_route_buffer_m, f"Obstacle is {distance:.3f} m from {route.type} {route.id}; required clearance is greater than {config.exit_route_buffer_m:.3f} m."))
    return result


def _exit_reachability_findings(layout: LayoutDocument, config: RuleConfig) -> list[RuleFinding]:
    graph = nx.Graph()
    rooms = [e for e in layout.elements if e.type == "room" and e.properties.occupiable]
    exits = [e for e in layout.elements if e.type == "exit"]
    obstacles = [g for _, g in _obstacles(layout)]
    corridor_parts: dict[str, list[tuple[str, BaseGeometry]]] = {}
    for c in (e for e in layout.elements if e.type == "corridor"):
        base = to_shapely(c.geometry)
        free = base.difference(unary_union([g for g in obstacles if g.intersects(base)])) if any(g.intersects(base) for g in obstacles) else base
        geoms = [free] if free.geom_type == "Polygon" else list(getattr(free, "geoms", []))
        geoms = [g for g in geoms if g.geom_type == "Polygon" and not g.is_empty and g.area > 1e-9]
        geoms.sort(key=lambda g: (g.bounds, -g.area, g.centroid.x, g.centroid.y))
        corridor_parts[c.id] = [(c.id if len(geoms) == 1 else f"{c.id}__part_{i}", g) for i, g in enumerate(geoms)]
        graph.add_nodes_from(n for n, _ in corridor_parts[c.id])
    for r in rooms:
        graph.add_node(r.id)
    for e in exits:
        graph.add_node(e.id)
    # Adjacent navigable components form continuous walking space.
    all_parts = [(n, g) for parts in corridor_parts.values() for n, g in parts]
    for i, (na, ga) in enumerate(all_parts):
        for nb, gb in all_parts[i + 1:]:
            shared_boundary = ga.boundary.intersection(gb.boundary).length
            if shared_boundary + 1e-9 >= config.min_door_width_m:
                graph.add_edge(na, nb)
    doors = [e for e in layout.elements if e.type == "door"]
    for door in doors:
        opening = to_shapely(door.geometry)
        width = door.properties.width_m or opening.length
        if width + 1e-9 < config.min_door_width_m:
            continue
        connected = list(door.properties.connects or ())
        room_ids = [r.id for r in rooms if r.id in connected]
        corridor_ids = [x for x in connected if x in corridor_parts]
        for rid in room_ids:
            room_geom = to_shapely(next(r.geometry for r in rooms if r.id == rid))
            if opening.distance(room_geom) > DOOR_CONNECT_TOLERANCE_M:
                continue
            for cid in corridor_ids:
                for node, part in corridor_parts[cid]:
                    if opening.distance(part) <= DOOR_CONNECT_TOLERANCE_M:
                        graph.add_edge(rid, node)
    for exit_element in exits:
        exit_geom = to_shapely(exit_element.geometry)
        for node, part in all_parts:
            if exit_geom.distance(part) <= DOOR_CONNECT_TOLERANCE_M:
                graph.add_edge(exit_element.id, node)
    exit_nodes = [e.id for e in exits]
    result = []
    for room in rooms:
        reachable = any(nx.has_path(graph, room.id, exit_id) for exit_id in exit_nodes)
        status = "PASS" if reachable else ("FAIL" if exit_nodes else "INDETERMINATE")
        result.append(_finding(layout, f"EXIT_REACHABILITY:{room.id}", "EXIT_REACHABILITY", status, [room.id, *exit_nodes], None, None, "Room has a connected path to an exit." if reachable else ("No connected path from this occupiable room to any exit." if exit_nodes else "Layout contains no exit geometry.")))
    return result


def run_single_rule(layout: LayoutDocument, rule_id: str, config: RuleConfig) -> list[RuleFinding]:
    if rule_id not in RULE_IDS:
        raise ValueError(f"Unknown rule_id: {rule_id}")
    checked, _ = validate_geometry(layout)
    return {"CORRIDOR_CLEARANCE": _corridor_findings, "EXIT_OBSTRUCTION": _exit_obstruction_findings, "EXIT_REACHABILITY": _exit_reachability_findings}[rule_id](checked, config)


def run_all_rules(layout: LayoutDocument, config: RuleConfig) -> list[RuleFinding]:
    checked, _ = validate_geometry(layout)
    return [finding for rule in ("CORRIDOR_CLEARANCE", "EXIT_OBSTRUCTION", "EXIT_REACHABILITY") for finding in {"CORRIDOR_CLEARANCE": _corridor_findings, "EXIT_OBSTRUCTION": _exit_obstruction_findings, "EXIT_REACHABILITY": _exit_reachability_findings}[rule](checked, config)]
