from pathlib import Path

from backend.app.engine.applier import apply_proposal
from backend.app.models.layout import LayoutDocument, RuleConfig
from backend.tests.mocks import run_all_rules

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _load_c03_vb() -> LayoutDocument:
    return LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )


def test_c03_mock_initial_overlap_produces_exit_obstruction_failure():
    layout = _load_c03_vb()
    findings = run_all_rules(layout, RuleConfig())
    by_key = {f.finding_key: f for f in findings}

    assert "EXIT_OBSTRUCTION:ROUTE-01:FURN-012" in by_key
    assert by_key["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"].status == "FAIL"
    assert by_key["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"].rule_id == "EXIT_OBSTRUCTION"
    assert by_key["CORRIDOR_CLEARANCE:CORR-01"].status == "PASS"


def test_c03_mock_move_into_corridor_produces_corridor_clearance_failure():
    layout = _load_c03_vb()
    # Shift FURN-012 from x=[8, 9.5] to x=[5, 6.5] inside CORR-01, outside ROUTE-01.
    moved = apply_proposal(
        layout,
        {"action": "move_element", "element_id": "FURN-012", "dx": -3.0, "dy": 0.0},
    )
    assert moved.valid and moved.working_copy is not None

    findings = run_all_rules(moved.working_copy, RuleConfig())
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

    findings = run_all_rules(moved.working_copy, RuleConfig())
    assert findings
    assert all(f.status == "PASS" for f in findings)
