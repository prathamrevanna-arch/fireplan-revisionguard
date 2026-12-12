from __future__ import annotations

from collections import defaultdict

from backend.app.models.diff import RevisionDiff, RevisionImpactTrace, RuleImpact
from backend.app.models.layout import LayoutDocument, ProfileVersion

_DOWNSTREAM_RULES: dict[str, set[str]] = {
    "R01": {"R02", "R03", "R04", "R07"},
    "R02": {"R03", "R04", "R07"},
    "R03": set(),
    "R04": set(),
    "R07": set(),
}

_RULE_NAMES = {
    "R01": "plan size and units",
    "R02": "plan shapes",
    "R03": "paths to exits",
    "R04": "corridor width",
    "R07": "blocked exit routes",
}


def build_revision_impact_trace(
    layout_a: LayoutDocument,
    layout_b: LayoutDocument,
    revision_diff: RevisionDiff,
    profile: ProfileVersion,
) -> RevisionImpactTrace:
    """Explain which enabled demo checks could be affected by a revision.

    This trace never controls evaluation. Callers still run every enabled rule
    against the complete current plan.
    """
    elements_a = {element.id: element for element in layout_a.elements}
    elements_b = {element.id: element for element in layout_b.elements}
    changes_by_rule: dict[str, set[str]] = defaultdict(set)
    reasons_by_rule: dict[str, set[str]] = defaultdict(set)

    def add(rule_id: str, element_ids: set[str], reason: str) -> None:
        if rule_id not in profile.enabled_rule_ids:
            return
        changes_by_rule[rule_id].update(element_ids)
        reasons_by_rule[rule_id].add(reason)

    changed_ids: set[str] = set()
    for entry in revision_diff.changes:
        if entry.status == "UNCHANGED":
            continue

        ids = {
            item_id
            for item_id in (
                entry.before_element_id,
                entry.after_element_id,
                *entry.candidate_ids,
            )
            if item_id
        }
        changed_ids.update(ids)
        elements = [
            element
            for item_id in ids
            for element in (elements_a.get(item_id), elements_b.get(item_id))
            if element is not None
        ]
        types = {element.type for element in elements}
        before_element = elements_a.get(entry.before_element_id or "")
        after_element = elements_b.get(entry.after_element_id or "")
        geometry_may_change = (
            entry.status in {"ADDED", "REMOVED", "UNCERTAIN"}
            or before_element is None
            or after_element is None
            or before_element.type != after_element.type
            or before_element.geometry.model_dump(mode="json")
            != after_element.geometry.model_dump(mode="json")
        )
        if geometry_may_change:
            add("R02", ids, "An element was added, removed, or its geometry changed.")
        if "room" in types:
            add("R03", ids, "Room geometry or occupancy can affect exit reachability.")
        if "corridor" in types:
            add("R03", ids, "Corridor geometry can change room-to-exit connectivity.")
            add("R04", ids, "Corridor geometry can change clear width.")
        if "door" in types:
            add("R03", ids, "Door geometry or connections can change room-to-exit connectivity.")
        if "exit" in types:
            add("R03", ids, "Exit geometry can change reachable-room results.")
            add("R07", ids, "Exit geometry can change an obstacle's nearest exit association.")
        if "exit_route" in types:
            add("R07", ids, "Exit-route geometry can change obstruction distance or association.")
        if types & {"furniture", "equipment"}:
            add("R03", ids, "Furniture or equipment can change navigable corridor connectivity.")
            add("R04", ids, "Furniture or equipment can narrow a corridor.")
            add("R07", ids, "Furniture or equipment can obstruct an exit route.")

        # The geometric diff is intentionally not a substitute for checking
        # mapped topology fields; compare them directly for matched elements.
        before = elements_a.get(entry.before_element_id or "")
        after = elements_b.get(entry.after_element_id or "")
        if before is not None and after is not None:
            before_props = before.properties.model_dump(mode="json")
            after_props = after.properties.model_dump(mode="json")
            if before_props.get("connects") != after_props.get("connects") or before_props.get("occupiable") != after_props.get("occupiable"):
                add("R03", ids, "Mapped room, door, or connection metadata changed.")
            if before_props.get("spine") != after_props.get("spine"):
                add("R04", ids, "The corridor measurement spine changed.")

    units_or_transform_changed = any(
        getattr(layout_a, field) != getattr(layout_b, field)
        for field in ("units", "source_units", "unit_resolution_status", "transform")
    )
    bounds_changed = layout_a.bounds != layout_b.bounds
    if units_or_transform_changed:
        for rule_id in ("R01", "R02", "R03", "R04", "R07"):
            add(rule_id, changed_ids, "Source units or coordinate transform changed; metric geometry must be rechecked.")
    if bounds_changed:
        add("R01", changed_ids, "Declared plan bounds changed.")
        add("R02", changed_ids, "Declared plan bounds changed; check element containment.")

    # Changes to shared validity inputs can make downstream rule results
    # different or unavailable. Keep this trace explanatory; callers always
    # execute every enabled applicable rule on the complete proposed plan.
    directly_affected = set(changes_by_rule)
    for upstream_rule in directly_affected:
        for downstream_rule in _DOWNSTREAM_RULES.get(upstream_rule, set()):
            add(
                downstream_rule,
                changed_ids,
                f"A change to {_RULE_NAMES.get(upstream_rule, 'another part of the plan')} may also affect this check.",
            )

    impacted = [
        RuleImpact(
            rule_id=rule_id,
            changed_element_ids=sorted(changes_by_rule[rule_id]),
            reasons=sorted(reasons_by_rule[rule_id]),
        )
        for rule_id in sorted(changes_by_rule)
    ]
    return RevisionImpactTrace(
        changed_element_ids=sorted(changed_ids),
        potentially_affected_rules=impacted,
    )
