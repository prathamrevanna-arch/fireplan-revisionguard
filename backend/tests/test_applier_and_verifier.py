from pathlib import Path
from uuid import NAMESPACE_URL, uuid4, uuid5

import pytest
from pydantic import ValidationError

from backend.app.engine.applier import apply_proposal
from backend.app.engine.geometry import to_shapely
from backend.app.engine.verifier import (
    IMPROVEMENT_DIRECTION,
    evaluate_verification,
    verify_proposal,
)
from backend.app.models.layout import (
    GeometrySpec,
    LayoutDocument,
    LayoutElement,
    RuleFinding,
    RuleFindingStatus,
)
from backend.app.models.verification import ProposalAction
from backend.tests.mocks import default_rule_config, run_all_rules

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _load_c03_vb() -> LayoutDocument:
    return LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )


def _finding(
    key: str,
    rule_id: str,
    status: RuleFindingStatus,
    measured_value: float | None = None,
) -> RuleFinding:
    return RuleFinding(
        finding_id=uuid5(NAMESPACE_URL, f"v1:{key}:{status}"),
        finding_key=key,
        rule_id=rule_id,
        status=status,
        severity="HIGH" if status == "FAIL" else "INFO",
        affected_elements=["EL-1"],
        measured_value=measured_value,
        required_value=None,
        unit="m",
        pinch_point=None,
        evidence_geometry=[],
        evidence_metrics={},
        explanation=f"{key} is {status}.",
        layout_version_id="v1",
    )


# --- Applier tests ---


def test_applier_deep_copy_immutability_and_working_copy_metadata():
    layout = _load_c03_vb()
    original_json = layout.model_dump_json()

    result = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
    )

    assert result.valid is True
    assert result.working_copy is not None
    assert result.working_copy is not layout
    assert result.working_copy.version_label == "WORKING_COPY"
    assert result.working_copy.layout_version_id != layout.layout_version_id
    assert layout.model_dump_json() == original_json


def test_applier_rotate_element_ccw_around_centroid():
    layout = _load_c03_vb()
    before_geom = to_shapely(
        next(el for el in layout.elements if el.id == "FURN-012").geometry
    )
    result = apply_proposal(
        layout,
        {"action": "rotate_element", "element_id": "FURN-012", "angle_deg": 90.0},
    )

    assert result.valid is True
    assert result.working_copy is not None
    after_geom = to_shapely(
        next(el for el in result.working_copy.elements if el.id == "FURN-012").geometry
    )
    assert abs(after_geom.centroid.x - before_geom.centroid.x) < 1e-6
    assert abs(after_geom.centroid.y - before_geom.centroid.y) < 1e-6
    # Original was 1.5 wide (x) by 1.6 tall (y); rotated 90 deg is 1.6 wide by 1.5 tall.
    min_x, min_y, max_x, max_y = after_geom.bounds
    assert abs((max_x - min_x) - 1.6) < 1e-6
    assert abs((max_y - min_y) - 1.5) < 1e-6


def test_applier_remove_element_movable_and_non_movable():
    layout = _load_c03_vb()

    ok = apply_proposal(
        layout, {"action": "remove_element", "element_id": "FURN-012"}
    )
    assert ok.valid is True
    assert ok.working_copy is not None
    assert all(el.id != "FURN-012" for el in ok.working_copy.elements)

    # ROOM-01 has movable=None
    rejected_none = apply_proposal(
        layout, {"action": "remove_element", "element_id": "ROOM-01"}
    )
    assert rejected_none.valid is False
    assert "not movable" in (rejected_none.error or "")

    # Explicit movable=False
    layout_with_fixed = layout.model_copy(deep=True)
    next(el for el in layout_with_fixed.elements if el.id == "FURN-012").properties.movable = False
    rejected_false = apply_proposal(
        layout_with_fixed, {"action": "remove_element", "element_id": "FURN-012"}
    )
    assert rejected_false.valid is False
    assert "not movable" in (rejected_false.error or "")


def test_widen_opening_is_rejected_by_contract_and_applier():
    layout = _load_c03_vb()
    payload = {"action": "widen_opening", "element_id": "DOOR-01", "target_width_m": 1.4}

    with pytest.raises(ValidationError):
        ProposalAction.model_validate(payload)

    rejected = apply_proposal(layout, payload)
    assert rejected.valid is False
    assert rejected.working_copy is None

    # Also verify AgnesClient structured parser rejects widen_opening.
    import json as _json

    import httpx

    from backend.app.ai.agnes_client import AgnesClient, AgnesResponseError
    from backend.app.ai.context_builder import build_proposal_context
    from backend.tests.mocks import default_rule_config

    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {"content": _json.dumps(payload)},
                    }
                ]
            },
        )

    client = AgnesClient(
        api_key="test-key",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    ctx = build_proposal_context(
        layout=layout,
        finding=RuleFinding(
            finding_id=uuid4(),
            finding_key="EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            rule_id="EXIT_OBSTRUCTION",
            status="FAIL",
            severity="critical",
            affected_elements=["ROUTE-01", "FURN-012"],
            measured_value=0.0,
            required_value=0.0,
            unit="m",
            pinch_point=None,
            evidence_geometry=[],
            evidence_metrics={},
            explanation="Blocked.",
            layout_version_id=layout.layout_version_id,
        ),
        rule_config=default_rule_config(),
    )
    # Also verify AgnesClient structured parser rejects widen_opening with AgnesResponseError.
    from backend.app.ai.agnes_client import AgnesClient

    with pytest.raises(AgnesResponseError):
        client.propose_fix(ctx)


def test_applier_flag_for_manual_redesign_preserves_geometry():
    layout = _load_c03_vb()
    result = apply_proposal(
        layout,
        {
            "action": "flag_for_manual_redesign",
            "element_id": "FURN-012",
            "reason": "Requires architect review",
        },
    )
    assert result.valid is True
    assert result.working_copy is not None
    assert result.working_copy.elements == layout.elements
    assert any("manual redesign" in w for w in result.warnings)


def test_applier_rejects_unknown_actions_and_invalid_parameters():
    layout = _load_c03_vb()

    unknown = apply_proposal(
        layout, {"action": "delete_wall", "element_id": "FURN-012"}
    )
    assert unknown.valid is False

    extra_param = apply_proposal(
        layout,
        {
            "action": "remove_element",
            "element_id": "FURN-012",
            "dx": 1.0,
        },
    )
    assert extra_param.valid is False

    missing_el = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "NO-SUCH-ID", "dx": 1.0, "dy": 0.0},
    )
    assert missing_el.valid is False

    zero_move = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 0.0, "dy": 0.0},
    )
    assert zero_move.valid is False
    assert "cannot be zero" in (zero_move.error or "")

    zero_rotate = apply_proposal(
        layout,
        {"action": "rotate_element", "element_id": "FURN-012", "angle_deg": 0.0},
    )
    assert zero_rotate.valid is False
    assert "cannot be zero" in (zero_rotate.error or "")


def test_applier_rejects_geometry_validation_failure_out_of_bounds():
    layout = _load_c03_vb()
    out_of_bounds = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 20.0, "dy": 0.0},
    )
    assert out_of_bounds.valid is False
    assert out_of_bounds.working_copy is None
    assert "outside the declared layout bounds" in (out_of_bounds.error or "")


def test_applier_rejects_candidate_not_contained_by_one_room_or_corridor():
    layout = _load_c03_vb()
    outside_rooms = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": -3.0, "dy": -1.0},
    )

    assert outside_rooms.valid is False
    assert outside_rooms.working_copy is None
    assert "exactly one room or corridor" in (outside_rooms.error or "")


def test_applier_rejects_candidate_overlapping_a_wall():
    layout = _load_c03_vb()
    layout.elements.append(
        LayoutElement(
            id="WALL-TEST",
            type="wall",
            geometry=GeometrySpec(
                kind="linestring", coordinates=[[11.5, 0.0], [11.5, 4.0]]
            ),
        )
    )
    moved_into_wall = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
    )

    assert moved_into_wall.valid is False
    assert moved_into_wall.working_copy is None
    assert "WALL-TEST" in (moved_into_wall.error or "")


# --- Verifier tests ---


def test_verifier_precedence_indeterminate_beats_regression():
    before = [_finding("EXIT_OBSTRUCTION:ROUTE-01:FURN-012", "EXIT_OBSTRUCTION", "FAIL", 0.0)]
    after = [
        _finding("CORRIDOR_CLEARANCE:CORR-01", "CORRIDOR_CLEARANCE", "FAIL", 0.2),
        _finding("EXIT_REACHABILITY:ROOM-02", "EXIT_REACHABILITY", "INDETERMINATE"),
    ]
    result = evaluate_verification(
        "EXIT_OBSTRUCTION:ROUTE-01:FURN-012", before, after
    )
    assert result.status == "INDETERMINATE"
    assert result.new_fail_keys == ["CORRIDOR_CLEARANCE:CORR-01"]
    assert result.indeterminate_keys == ["EXIT_REACHABILITY:ROOM-02"]


def test_verifier_regression_when_new_fail_key_appears():
    before = [_finding("EXIT_OBSTRUCTION:ROUTE-01:FURN-012", "EXIT_OBSTRUCTION", "FAIL", 0.0)]
    after = [_finding("CORRIDOR_CLEARANCE:CORR-01", "CORRIDOR_CLEARANCE", "FAIL", 0.2)]
    result = evaluate_verification(
        "EXIT_OBSTRUCTION:ROUTE-01:FURN-012", before, after
    )
    assert result.status == "REGRESSION"
    assert result.new_fail_keys == ["CORRIDOR_CLEARANCE:CORR-01"]


def test_verifier_resolved_when_target_absent_and_no_new_failures():
    before = [_finding("EXIT_OBSTRUCTION:ROUTE-01:FURN-012", "EXIT_OBSTRUCTION", "FAIL", 0.0)]
    after = [_finding("EXIT_OBSTRUCTION:ROUTE-01:FURN-012", "EXIT_OBSTRUCTION", "PASS", 1.5)]
    result = evaluate_verification(
        "EXIT_OBSTRUCTION:ROUTE-01:FURN-012", before, after
    )
    assert result.status == "RESOLVED"


def test_verifier_partially_resolved_and_unresolved_rules():
    before = [_finding("CORRIDOR_CLEARANCE:CORR-01", "CORRIDOR_CLEARANCE", "FAIL", 0.2)]
    after_improved = [
        _finding("CORRIDOR_CLEARANCE:CORR-01", "CORRIDOR_CLEARANCE", "FAIL", 0.8)
    ]
    partial = evaluate_verification(
        "CORRIDOR_CLEARANCE:CORR-01", before, after_improved
    )
    assert partial.status == "PARTIALLY_RESOLVED"

    after_same = [
        _finding("CORRIDOR_CLEARANCE:CORR-01", "CORRIDOR_CLEARANCE", "FAIL", 0.2)
    ]
    unresolved = evaluate_verification(
        "CORRIDOR_CLEARANCE:CORR-01", before, after_same
    )
    assert unresolved.status == "UNRESOLVED"

    # Undefined comparison direction or missing numeric measure never becomes PARTIALLY_RESOLVED.
    before_reach = [_finding("EXIT_REACHABILITY:ROOM-01", "EXIT_REACHABILITY", "FAIL", 0.0)]
    after_reach = [_finding("EXIT_REACHABILITY:ROOM-01", "EXIT_REACHABILITY", "FAIL", 1.0)]
    reach_res = evaluate_verification(
        "EXIT_REACHABILITY:ROOM-01", before_reach, after_reach
    )
    assert reach_res.status == "UNRESOLVED"

    before_none = [_finding("CORRIDOR_CLEARANCE:CORR-01", "CORRIDOR_CLEARANCE", "FAIL", None)]
    none_res = evaluate_verification(
        "CORRIDOR_CLEARANCE:CORR-01", before_none, after_improved
    )
    assert none_res.status == "UNRESOLVED"

    # EXIT_OBSTRUCTION improves when obstacle-to-route distance increases.
    before_obs = [_finding("EXIT_OBSTRUCTION:ROUTE-01:FURN-012", "EXIT_OBSTRUCTION", "FAIL", 0.1)]
    after_obs = [_finding("EXIT_OBSTRUCTION:ROUTE-01:FURN-012", "EXIT_OBSTRUCTION", "FAIL", 0.3)]
    obs_res = evaluate_verification(
        "EXIT_OBSTRUCTION:ROUTE-01:FURN-012", before_obs, after_obs
    )
    assert obs_res.status == "PARTIALLY_RESOLVED"

    # DOOR_WIDTH is outside the current three rules, so it never marks PARTIALLY_RESOLVED.
    assert "DOOR_WIDTH" not in IMPROVEMENT_DIRECTION
    before_door = [_finding("DOOR_WIDTH:DOOR-01", "DOOR_WIDTH", "FAIL", 0.7)]
    after_door = [_finding("DOOR_WIDTH:DOOR-01", "DOOR_WIDTH", "FAIL", 0.8)]
    door_res = evaluate_verification("DOOR_WIDTH:DOOR-01", before_door, after_door)
    assert door_res.status == "UNRESOLVED"


def test_verify_proposal_end_to_end_c03_loop():
    layout = _load_c03_vb()
    config = default_rule_config()
    target = "EXIT_OBSTRUCTION:ROUTE-01:FURN-012"

    invalid = verify_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 20.0, "dy": 0.0},
        target,
        config,
        run_all_rules,
    )
    assert invalid.status == "INVALID_PROPOSAL"

    regression = verify_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": -3.0, "dy": 0.0},
        target,
        config,
        run_all_rules,
    )
    assert regression.status == "REGRESSION"
    assert regression.new_fail_keys == ["CORRIDOR_CLEARANCE:CORR-01"]

    resolved = verify_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
        target,
        config,
        run_all_rules,
    )
    assert resolved.status == "RESOLVED"
    assert resolved.working_copy_version_id is not None

    flagged = verify_proposal(
        layout,
        {"action": "flag_for_manual_redesign", "element_id": "FURN-012", "reason": "Needs review"},
        target,
        config,
        run_all_rules,
    )
    assert flagged.status == "UNRESOLVED"
