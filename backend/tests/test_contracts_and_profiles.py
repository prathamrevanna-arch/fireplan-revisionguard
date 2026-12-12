from __future__ import annotations

import re
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.app.engine.profiles import (
    SAFEREV_DEMO_ILLUSTRATIVE_V1,
    get_demo_profile,
    list_demo_profiles,
)
from backend.app.engine.rules import assess_layout
from backend.app.main import app
from backend.app.models import (
    AssessmentResult,
    DemoScenario,
    DemoScenarioDetail,
    ElementProperties,
    FindingEvidenceGeometry,
    GeometryConfig,
    GeometrySpec,
    LayoutDocument,
    ProfileVersion,
    RuleConfig,
    RuleEvaluation,
    RuleFinding,
    RuleSubjectResult,
    SourceTransform,
)
from backend.app.routers.verification import (
    AgnesRunAttempt,
    AgnesRunResponse,
    VerifyResponse,
)

ROOT = Path(__file__).resolve().parents[2]


def _ts_interface_fields(interface_name: str) -> set[str]:
    schema_text = (ROOT / "shared" / "schema.ts").read_text(encoding="utf-8")
    match = re.search(
        rf"export interface {interface_name}(?:\s+extends\s+\w+)?\s*\{{(.*?)\n\}}",
        schema_text,
        re.DOTALL,
    )
    assert match is not None, f"Missing interface {interface_name} in shared/schema.ts"
    fields: set[str] = set()
    for line in match.group(1).splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith(("//", "[")):
            continue
        field_match = re.match(r"^([A-Za-z0-9_]+)\??:", stripped)
        if field_match:
            fields.add(field_match.group(1))
    return fields


def test_canonical_contract_models_serialize_and_round_trip():
    finding = RuleFinding(
        finding_id=uuid.uuid4(),
        finding_key="CORRIDOR_CLEARANCE:CORR-01",
        rule_id="R04",
        status="FAIL",
        severity="high",
        affected_elements=["CORR-01", "FURN-012"],
        measured_value=0.95,
        required_value=1.20,
        unit="m",
        pinch_point=(5.0, 2.0),
        evidence_geometry=[
            FindingEvidenceGeometry(
                role="pinch_transect",
                geometry=GeometrySpec(kind="linestring", coordinates=[[5.0, 1.5], [5.0, 2.45]]),
                element_ids=["CORR-01", "FURN-012"],
            )
        ],
        evidence_metrics={"min_width_m": 0.95, "critical_ratio": 0.75},
        explanation="Corridor clearance is 0.950 m; required 1.200 m.",
        layout_version_id="plan-b-1",
    )
    subject = RuleSubjectResult(
        subject_id="CORR-01",
        status="FAIL",
        finding_keys=[finding.finding_key],
    )
    evaluation = RuleEvaluation(
        rule_id="R04",
        status="FAIL",
        not_evaluated_reason=None,
        findings=[finding],
        subject_results=[subject],
    )
    assessment = AssessmentResult(
        layout_version_id="plan-b-1",
        profile_version_id="saferev-demo-illustrative-v1",
        outcome="HIGH_EGRESS_VIOLATION",
        rule_evaluations=[evaluation],
        findings=[finding],
        warnings=[],
    )

    payload = assessment.model_dump(mode="json")
    restored = AssessmentResult.model_validate(payload)
    assert restored.outcome == "HIGH_EGRESS_VIOLATION"
    assert restored.rule_evaluations[0].subject_results[0].subject_id == "CORR-01"
    assert restored.findings[0].evidence_geometry[0].role == "pinch_transect"
    assert restored.findings[0].evidence_metrics["min_width_m"] == 0.95

    with pytest.raises(ValidationError):
        RuleConfig.model_validate({"min_corridor_clearance_m": 1.2, "unknown_field": 1})

    with pytest.raises(ValidationError):
        GeometryConfig.model_validate({"precision_m": 0.001, "unknown_field": 1})


def test_demo_profile_has_exact_blueprint_values_and_scope():
    profile = SAFEREV_DEMO_ILLUSTRATIVE_V1
    assert profile.profile_version_id == "saferev-demo-illustrative-v1"
    assert profile.name == "SafeRev Demo Illustrative v1"
    assert profile.verification_status == "ILLUSTRATIVE_UNVERIFIED"
    assert profile.enabled_rule_ids == ["R01", "R02", "R03", "R04", "R07"]
    assert set(profile.enabled_rule_ids).isdisjoint({"R05", "R06", "R08", "R09", "R10"})

    assert profile.rule_config.min_plan_extent_m == 1.0
    assert profile.rule_config.max_plan_extent_m == 100.0
    assert profile.rule_config.min_corridor_clearance_m == 1.20
    assert profile.rule_config.critical_width_ratio == 0.75
    assert profile.rule_config.min_door_width_m is None
    assert profile.rule_config.exit_route_buffer_m == 0.0

    assert profile.geometry_config.precision_m == 0.001
    assert profile.geometry_config.revision_diff_epsilon_m == 0.01
    assert profile.geometry_config.door_corridor_snap_tolerance_m == 0.20
    assert profile.geometry_config.corridor_max_sample_step_m == 0.25
    assert profile.geometry_config.junction_exclusion_radius_m == 0.40
    assert profile.geometry_config.width_tolerance_m == 0.01
    assert profile.geometry_config.distance_tolerance_m == 0.01
    assert profile.geometry_config.min_polygon_area_m2 == 0.01
    assert profile.geometry_config.repair_area_tolerance_ratio == 0.01

    # Returned copies cannot mutate the canonical profile
    copies = list_demo_profiles()
    copies[0].enabled_rule_ids.append("R05")
    assert SAFEREV_DEMO_ILLUSTRATIVE_V1.enabled_rule_ids == ["R01", "R02", "R03", "R04", "R07"]


def test_get_profiles_endpoint_returns_immutable_demo_profile():
    client = TestClient(app)
    resp = client.get("/api/v1/profiles")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 1
    raw = data[0]
    assert set(raw["geometry_config"].keys()) == {
        "precision_m",
        "revision_diff_epsilon_m",
        "door_corridor_snap_tolerance_m",
        "corridor_max_sample_step_m",
        "junction_exclusion_radius_m",
        "width_tolerance_m",
        "distance_tolerance_m",
        "min_polygon_area_m2",
        "repair_area_tolerance_ratio",
    }
    assert raw["rule_config"]["min_door_width_m"] is None

    parsed = ProfileVersion.model_validate(raw)
    assert parsed.profile_version_id == "saferev-demo-illustrative-v1"
    assert parsed.enabled_rule_ids == ["R01", "R02", "R03", "R04", "R07"]


def test_typescript_and_python_contract_parity_and_required_fields():
    model_pairs = [
        ("ElementProperties", ElementProperties),
        ("SourceTransform", SourceTransform),
        ("LayoutDocument", LayoutDocument),
        ("RuleConfig", RuleConfig),
        ("GeometryConfig", GeometryConfig),
        ("RuleFinding", RuleFinding),
        ("RuleSubjectResult", RuleSubjectResult),
        ("RuleEvaluation", RuleEvaluation),
        ("ProfileVersion", ProfileVersion),
        ("AssessmentResult", AssessmentResult),
        ("AgnesRunAttempt", AgnesRunAttempt),
        ("ProposalVerificationResponse", VerifyResponse),
        ("AgnesRunResponse", AgnesRunResponse),
        ("DemoScenario", DemoScenario),
    ]
    for ts_name, py_model in model_pairs:
        assert _ts_interface_fields(ts_name) == set(py_model.model_fields.keys()), (
            f"Contract field mismatch for {ts_name}"
        )
    assert (
        _ts_interface_fields("DemoScenario") | _ts_interface_fields("DemoScenarioDetail")
    ) == set(DemoScenarioDetail.model_fields.keys())

    # Required fields must not be silently defaulted
    with pytest.raises(ValidationError):
        LayoutDocument.model_validate(
            {
                "layout_version_id": "missing-prov",
                "version_label": "B",
                "units": "m",
                "bounds": [0, 0, 10, 10],
                "elements": [],
                "warnings": [],
            }
        )

    with pytest.raises(ValidationError):
        RuleConfig.model_validate({"min_corridor_clearance_m": 1.2})

    with pytest.raises(ValidationError):
        RuleFinding.model_validate(
            {
                "finding_id": str(uuid.uuid4()),
                "finding_key": "CORRIDOR_CLEARANCE:CORR-01",
                "rule_id": "R04",
                "status": "PASS",
                "severity": "info",
                "affected_elements": ["CORR-01"],
                "measured_value": 2.0,
                "required_value": 1.2,
                "unit": "m",
                "pinch_point": None,
                "explanation": "Clear.",
                "layout_version_id": "v1",
            }
        )

    props = ElementProperties.model_validate(
        {
            "occupancy_count": 45,
            "swing_direction": "OUTWARD_TO_EXIT",
            "equipment_kind": "fire_extinguisher",
        }
    )
    assert props.occupancy_count == 45
    assert props.swing_direction == "OUTWARD_TO_EXIT"
    assert props.equipment_kind == "fire_extinguisher"
    with pytest.raises(ValidationError):
        ElementProperties.model_validate({"swing_direction": "SIDEWAYS"})


def test_demo_scenarios_endpoint_profile_binding_and_fixture_validation(monkeypatch):
    client = TestClient(app)
    resp = client.get("/api/v1/demo/scenarios")
    assert resp.status_code == 200
    items = resp.json()
    assert len(items) == 3

    by_id = {item["scenario_id"]: item for item in items}
    assert set(by_id.keys()) == {
        "c03-single-plan",
        "c03-ab-revision",
        "scn-10-regression",
    }

    single = DemoScenario.model_validate(by_id["c03-single-plan"])
    assert single.supported_flow == "single_plan"
    assert single.profile_version_id == "saferev-demo-illustrative-v1"
    assert single.enabled_rule_ids == ["R01", "R02", "R03", "R04", "R07"]
    assert single.deferred_rule_ids == ["R05", "R06", "R08", "R09", "R10"]
    assert single.layout_a_version_id is None
    assert single.layout_b_version_id == "fixture-c03-b"
    assert single.plan_labels == ["B"]
    assert "deferred" in single.limitations.lower()

    revision = DemoScenario.model_validate(by_id["c03-ab-revision"])
    assert revision.supported_flow == "ab_revision"
    assert revision.profile_version_id == "saferev-demo-illustrative-v1"
    assert revision.layout_a_version_id == "fixture-c03-a"
    assert revision.layout_b_version_id == "fixture-c03-b"
    assert revision.plan_labels == ["A", "B"]

    for sid in ("c03-single-plan", "c03-ab-revision", "scn-10-regression"):
        detail_resp = client.get(f"/api/v1/demo/scenarios/{sid}")
        assert detail_resp.status_code == 200
        detail = DemoScenarioDetail.model_validate(detail_resp.json())
        assert detail.layout_b.layout_version_id == detail.layout_b_version_id
        for rel_path in detail.fixture_files:
            loaded = LayoutDocument.model_validate_json(
                (ROOT / rel_path).read_text(encoding="utf-8-sig")
            )
            assert loaded.units == "m"

    assert client.get("/api/v1/demo/scenarios/does-not-exist").status_code == 404

    # Fixture or profile lookup failure must surface HTTP 500 rather than silent fallback
    from backend.app.engine import scenarios as scenarios_mod

    monkeypatch.setattr(scenarios_mod, "get_demo_profile", lambda _pid: None)
    assert client.get("/api/v1/demo/scenarios").status_code == 500
    assert client.get("/api/v1/demo/scenarios/c03-single-plan").status_code == 500


def _deterministic_assessment_payload(result: AssessmentResult) -> dict:
    det_evals = []
    for ev in result.rule_evaluations:
        det_findings = [
            f.model_copy(
                update={
                    "finding_id": uuid.uuid5(
                        uuid.NAMESPACE_URL,
                        f"{f.layout_version_id}:{f.rule_id}:{f.finding_key}",
                    )
                }
            )
            for f in ev.findings
        ]
        det_evals.append(ev.model_copy(update={"findings": det_findings}))
    det_all = [f for ev in det_evals for f in ev.findings]
    return result.model_copy(
        update={"rule_evaluations": det_evals, "findings": det_all}
    ).model_dump(mode="json")


def test_scenarios_match_frozen_expected_assessments():
    client = TestClient(app)
    expected_map = {
        "c03-single-plan": ROOT / "fixtures" / "expected" / "c03_single_plan.assessment.json",
        "c03-ab-revision": ROOT / "fixtures" / "expected" / "c03_ab_revision_b.assessment.json",
    }
    for scenario_id, expected_path in expected_map.items():
        expected = AssessmentResult.model_validate_json(
            expected_path.read_text(encoding="utf-8")
        )
        detail = DemoScenarioDetail.model_validate(
            client.get(f"/api/v1/demo/scenarios/{scenario_id}").json()
        )
        profile = get_demo_profile(detail.profile_version_id)
        assert profile is not None
        assert profile.enabled_rule_ids == ["R01", "R02", "R03", "R04", "R07"]

        actual = assess_layout(detail.layout_b, profile)
        assert _deterministic_assessment_payload(actual) == expected.model_dump(mode="json")
