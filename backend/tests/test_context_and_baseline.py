import math
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from backend.app.ai.context_builder import (
    MAX_PRIOR_ATTEMPTS,
    PriorAttempt,
    build_proposal_context,
)
from backend.app.engine.baseline import DEFAULT_SHIFT_DISTANCE_M, propose_baseline_fix
from backend.app.models.layout import LayoutDocument, RuleFinding
from backend.app.models.verification import ProposalAction
from backend.tests.mocks import default_rule_config

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _load_c03_vb() -> LayoutDocument:
    return LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )


def _make_finding(
    finding_key: str = "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
    rule_id: str = "EXIT_OBSTRUCTION",
    affected_elements: list[str] | None = None,
    pinch_point: tuple[float, float] | None = (8.75, 2.0),
) -> RuleFinding:
    return RuleFinding(
        finding_id=uuid5(NAMESPACE_URL, finding_key),
        finding_key=finding_key,
        rule_id=rule_id,
        status="FAIL",
        severity="CRITICAL",
        affected_elements=affected_elements or ["ROUTE-01", "FURN-012"],
        measured_value=0.0,
        required_value=0.0,
        unit="m",
        pinch_point=pinch_point,
        evidence_geometry=[],
        evidence_metrics={},
        explanation="Test finding.",
        layout_version_id="fixture-c03-b",
    )


def test_context_builder_spatial_boundary_and_ordering():
    layout = LayoutDocument.model_validate(
        {
            "layout_version_id": "ctx-boundary",
            "version_label": "B",
            "units": "m",
            "source_units": "m",
            "unit_resolution_status": "DECLARED",
            "transform": {"scale_factor_to_m": 1.0, "origin_offset_m": [0.0, 0.0], "rotation_deg": 0.0, "is_mirrored": False},
            "bounds": [0, 0, 20, 10],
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
                    "id": "FURN-FAR",
                    "type": "furniture",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[7.1, 0], [8.1, 0], [8.1, 2], [7.1, 2], [7.1, 0]]],
                    },
                },
                {
                    "id": "FURN-NEAR",
                    "type": "furniture",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[6.9, 0], [7.9, 0], [7.9, 2], [6.9, 2], [6.9, 0]]],
                    },
                },
                {
                    "id": "CORR-01",
                    "type": "corridor",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[2, 0], [6, 0], [6, 2], [2, 2], [2, 0]]],
                    },
                },
                {
                    "id": "DOOR-01",
                    "type": "door",
                    "geometry": {
                        "kind": "linestring",
                        "coordinates": [[2, 0.5], [2, 1.5]],
                    },
                    "properties": {"width_m": 1.0, "connects": ["ROOM-EXT", "CORR-01"]},
                },
                {
                    "id": "ROOM-EXT",
                    "type": "room",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[15, 0], [19, 0], [19, 4], [15, 4], [15, 0]]],
                    },
                },
            ],
        }
    )
    finding = _make_finding(
        affected_elements=["ROUTE-01"],
        pinch_point=(2.0, 1.0),
    )

    ctx = build_proposal_context(layout, finding, default_rule_config())
    ids = [el.id for el in ctx.relevant_elements]

    assert ids == sorted(ids)
    assert "ROUTE-01" in ids
    assert "CORR-01" in ids
    assert "DOOR-01" in ids
    assert "FURN-NEAR" in ids  # 4.9 m <= 5.0 m
    assert "FURN-FAR" not in ids  # 5.1 m > 5.0 m
    assert "ROOM-EXT" in ids  # connected via DOOR-01


def test_context_builder_prior_attempts_cap_and_immutability():
    layout = _load_c03_vb()
    finding = _make_finding()
    layout_snapshot = layout.model_dump_json()
    finding_snapshot = finding.model_dump_json()

    attempts = [
        PriorAttempt(
            iteration=i,
            proposal=ProposalAction(
                action="move_element", element_id="FURN-012", dx=float(i), dy=0.0
            ),
            verification_status="REGRESSION",
            summary=f"attempt {i}",
        )
        for i in (4, 2, 1, 3)
    ]

    ctx = build_proposal_context(layout, finding, prior_attempts=attempts)

    assert len(ctx.prior_attempts) == MAX_PRIOR_ATTEMPTS
    assert [a.iteration for a in ctx.prior_attempts] == [2, 3, 4]
    assert layout.model_dump_json() == layout_snapshot
    assert finding.model_dump_json() == finding_snapshot


def test_baseline_deterministic_normal_vector_shift():
    layout = _load_c03_vb()
    layout_snapshot = layout.model_dump_json()
    finding = _make_finding()

    proposal_1 = propose_baseline_fix(layout, finding)
    proposal_2 = propose_baseline_fix(layout, finding)

    assert proposal_1 == proposal_2
    assert proposal_1.action == "move_element"
    assert proposal_1.element_id == "FURN-012"
    assert proposal_1.dx is not None and proposal_1.dy is not None
    # FURN-012 centroid (8.75, 2.0) is to the right of ROUTE-01 centroid
    assert proposal_1.dx > 0
    assert abs(math.hypot(proposal_1.dx, proposal_1.dy) - DEFAULT_SHIFT_DISTANCE_M) < 1e-5
    assert layout.model_dump_json() == layout_snapshot


def test_baseline_falls_back_to_manual_redesign_on_invalid_move_or_missing_direction():
    # Near right bound (x=10) so 0.5 m shift right goes out of bounds -> fallback
    bounded_layout = LayoutDocument.model_validate(
        {
            "layout_version_id": "tight-bounds",
            "version_label": "B",
            "units": "m",
            "source_units": "m",
            "unit_resolution_status": "DECLARED",
            "transform": {"scale_factor_to_m": 1.0, "origin_offset_m": [0.0, 0.0], "rotation_deg": 0.0, "is_mirrored": False},
            "bounds": [0, 0, 10, 4],
            "warnings": [],
            "elements": [
                {
                    "id": "ROUTE-01",
                    "type": "exit_route",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[6, 1], [9, 1], [9, 3], [6, 3], [6, 1]]],
                    },
                },
                {
                    "id": "FURN-012",
                    "type": "furniture",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[8.8, 1.2], [9.8, 1.2], [9.8, 2.8], [8.8, 2.8], [8.8, 1.2]]],
                    },
                    "properties": {"movable": True},
                },
            ],
        }
    )
    out_of_bounds_proposal = propose_baseline_fix(bounded_layout, _make_finding())
    assert out_of_bounds_proposal.action == "flag_for_manual_redesign"
    assert out_of_bounds_proposal.element_id == "FURN-012"

    # Concentric centroids -> zero vector -> fallback
    concentric_layout = LayoutDocument.model_validate(
        {
            "layout_version_id": "concentric",
            "version_label": "B",
            "units": "m",
            "source_units": "m",
            "unit_resolution_status": "DECLARED",
            "transform": {"scale_factor_to_m": 1.0, "origin_offset_m": [0.0, 0.0], "rotation_deg": 0.0, "is_mirrored": False},
            "bounds": [0, 0, 10, 10],
            "warnings": [],
            "elements": [
                {
                    "id": "ROUTE-01",
                    "type": "exit_route",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[2, 2], [8, 2], [8, 8], [2, 8], [2, 2]]],
                    },
                },
                {
                    "id": "FURN-012",
                    "type": "furniture",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]],
                    },
                    "properties": {"movable": True},
                },
            ],
        }
    )
    concentric_proposal = propose_baseline_fix(concentric_layout, _make_finding())
    assert concentric_proposal.action == "flag_for_manual_redesign"
