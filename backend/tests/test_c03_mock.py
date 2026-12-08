from pathlib import Path
from uuid import UUID

import pytest

from backend.app.engine.applier import apply_proposal
from backend.app.models.findings import RuleFinding as ReexportedRuleFinding
from backend.app.models.layout import LayoutDocument, RuleFinding
from backend.tests.mocks import default_rule_config, run_all_rules

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _load_c03_vb() -> LayoutDocument:
    return LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )


def test_canonical_rule_finding_model_is_used():
    assert ReexportedRuleFinding is RuleFinding
    findings = run_all_rules(_load_c03_vb(), default_rule_config())
    assert findings
    assert all(isinstance(f, RuleFinding) for f in findings)
    assert all(isinstance(f.finding_id, UUID) for f in findings)


def test_c03_mock_initial_overlap_produces_exit_obstruction_failure():
    layout = _load_c03_vb()
    findings = run_all_rules(layout, default_rule_config())
    by_key = {f.finding_key: f for f in findings}

    assert "EXIT_OBSTRUCTION:ROUTE-01:FURN-012" in by_key
    obstruction = by_key["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"]
    assert obstruction.status == "FAIL"
    assert obstruction.rule_id == "EXIT_OBSTRUCTION"
    assert obstruction.measured_value == 0.0
    assert by_key["CORRIDOR_CLEARANCE:CORR-01"].status == "PASS"


def test_c03_mock_move_into_corridor_produces_corridor_clearance_failure():
    layout = _load_c03_vb()
    # Shift FURN-012 from x=[8, 9.5] to x=[5, 6.5] inside CORR-01, outside ROUTE-01.
    moved = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": -3.0, "dy": 0.0},
    )
    assert moved.valid and moved.working_copy is not None

    findings = run_all_rules(moved.working_copy, default_rule_config())
    by_key = {f.finding_key: f for f in findings}

    assert by_key["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"].status == "PASS"
    assert by_key["CORRIDOR_CLEARANCE:CORR-01"].status == "FAIL"
    assert by_key["CORRIDOR_CLEARANCE:CORR-01"].measured_value == 0.2


def test_c03_mock_move_into_room_02_produces_all_passing_findings():
    layout = _load_c03_vb()
    # Shift FURN-012 from x=[8, 9.5] to x=[11, 12.5] inside ROOM-02.
    moved = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
    )
    assert moved.valid and moved.working_copy is not None

    findings = run_all_rules(moved.working_copy, default_rule_config())
    assert findings
    assert all(f.status == "PASS" for f in findings)


def test_exit_obstruction_orders_routes_and_obstacles_deterministically():
    layout = LayoutDocument.model_validate(
        {
            "layout_version_id": "order-test",
            "version_label": "B",
            "units": "m",
            "source_units": "m",
            "unit_resolution_status": "DECLARED",
            "transform": {
                "scale_factor_to_m": 1.0,
                "origin_offset_m": [0.0, 0.0],
                "rotation_deg": 0.0,
                "is_mirrored": False,
            },
            "bounds": [0, 0, 20, 10],
            "warnings": [],
            "elements": [
                {
                    "id": "ROUTE-B",
                    "type": "exit_route",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]],
                    },
                },
                {
                    "id": "ROUTE-A",
                    "type": "exit_route",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[0, 4], [2, 4], [2, 6], [0, 6], [0, 4]]],
                    },
                },
                {
                    "id": "EQ-02",
                    "type": "equipment",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[5, 0], [6, 0], [6, 1], [5, 1], [5, 0]]],
                    },
                },
                {
                    "id": "FURN-01",
                    "type": "furniture",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[7, 0], [8, 0], [8, 1], [7, 1], [7, 0]]],
                    },
                },
                {
                    "id": "EXIT-01",
                    "type": "exit",
                    "geometry": {"kind": "point", "coordinates": [1, 1]},
                },
            ],
        }
    )
    findings = [
        f
        for f in run_all_rules(layout, default_rule_config())
        if f.rule_id == "EXIT_OBSTRUCTION"
    ]
    assert [f.finding_key for f in findings] == [
        "EXIT_OBSTRUCTION:ROUTE-A:EQ-02",
        "EXIT_OBSTRUCTION:ROUTE-A:FURN-01",
        "EXIT_OBSTRUCTION:ROUTE-B:EQ-02",
        "EXIT_OBSTRUCTION:ROUTE-B:FURN-01",
    ]


def test_exit_obstruction_falls_back_to_exit_when_no_route_exists():
    layout = LayoutDocument.model_validate(
        {
            "layout_version_id": "exit-fallback",
            "version_label": "B",
            "units": "m",
            "source_units": "m",
            "unit_resolution_status": "DECLARED",
            "transform": {
                "scale_factor_to_m": 1.0,
                "origin_offset_m": [0.0, 0.0],
                "rotation_deg": 0.0,
                "is_mirrored": False,
            },
            "bounds": [0, 0, 10, 10],
            "warnings": [],
            "elements": [
                {
                    "id": "EXIT-01",
                    "type": "exit",
                    "geometry": {"kind": "point", "coordinates": [5, 5]},
                },
                {
                    "id": "FURN-01",
                    "type": "furniture",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[5.5, 4.5], [6.5, 4.5], [6.5, 5.5], [5.5, 5.5], [5.5, 4.5]]],
                    },
                },
            ],
        }
    )
    findings = [
        f
        for f in run_all_rules(layout, default_rule_config(exit_route_buffer_m=0.5))
        if f.rule_id == "EXIT_OBSTRUCTION"
    ]
    assert len(findings) == 1
    assert findings[0].finding_key == "EXIT_OBSTRUCTION:EXIT-01:FURN-01"
    assert findings[0].measured_value == 0.5
    assert findings[0].status == "FAIL"


def test_exit_obstruction_buffer_boundary_without_diff_epsilon():
    def _make_layout(x_start: float) -> LayoutDocument:
        return LayoutDocument.model_validate(
            {
                "layout_version_id": f"buf-{x_start}",
                "version_label": "B",
                "units": "m",
                "source_units": "m",
                "unit_resolution_status": "DECLARED",
                "transform": {
                    "scale_factor_to_m": 1.0,
                    "origin_offset_m": [0.0, 0.0],
                    "rotation_deg": 0.0,
                    "is_mirrored": False,
                },
                "bounds": [0, 0, 10, 10],
                "warnings": [],
                "elements": [
                    {
                        "id": "ROUTE-01",
                        "type": "exit_route",
                        "geometry": {
                            "kind": "polygon",
                            "coordinates": [[[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]],
                        },
                    },
                    {
                        "id": "FURN-01",
                        "type": "furniture",
                        "geometry": {
                            "kind": "polygon",
                            "coordinates": [
                                [
                                    [x_start, 0],
                                    [x_start + 1, 0],
                                    [x_start + 1, 2],
                                    [x_start, 2],
                                    [x_start, 0],
                                ]
                            ],
                        },
                    },
                ],
            }
        )

    # Touching (distance == 0.0) fails with default buffer 0.0
    touching = run_all_rules(_make_layout(2.0), default_rule_config(exit_route_buffer_m=0.0))[0]
    assert touching.measured_value == 0.0
    assert touching.status == "FAIL"

    # Exact buffer boundary (distance == 0.5 <= 0.5) fails
    at_boundary = run_all_rules(_make_layout(2.5), default_rule_config(exit_route_buffer_m=0.5))[0]
    assert at_boundary.measured_value == 0.5
    assert at_boundary.status == "FAIL"

    # Within 0.005 m above buffer (distance == 0.505 > 0.5) passes (no 0.01 m diff epsilon)
    just_past = run_all_rules(_make_layout(2.505), default_rule_config(exit_route_buffer_m=0.5))[0]
    assert just_past.measured_value == pytest.approx(0.505)
    assert just_past.status == "PASS"
