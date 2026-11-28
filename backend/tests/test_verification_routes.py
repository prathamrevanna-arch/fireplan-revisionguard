import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import db
from backend.app.ai.agnes_client import AgnesClient
from backend.app.main import app
from backend.app.models.layout import LayoutDocument, RuleConfig, RuleFinding
from backend.app.routers.verification import get_agnes_client, get_rules_runner
from backend.tests import mocks

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _seed_project_with_c03(client: TestClient) -> tuple[str, str, LayoutDocument]:
    proj = client.post("/api/v1/projects", json={"name": "C03 Verification"}).json()
    project_id = proj["project_id"]

    layout_a = json.loads((FIXTURES / "c03_vA.json").read_text(encoding="utf-8-sig"))
    layout_b_raw = (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    layout_b = LayoutDocument.model_validate_json(layout_b_raw)

    assert client.post(f"/api/v1/projects/{project_id}/layouts", json={"layout": layout_a}).status_code == 201
    assert client.post(
        f"/api/v1/projects/{project_id}/layouts",
        json={"layout": layout_b.model_dump(mode="json")},
    ).status_code == 201

    finding = RuleFinding(
        finding_id=uuid5(NAMESPACE_URL, "c03-obstruction"),
        finding_key="EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
        rule_id="EXIT_OBSTRUCTION",
        status="FAIL",
        severity="CRITICAL",
        affected_elements=["ROUTE-01", "FURN-012"],
        measured_value=0.0,
        required_value=0.0,
        pinch_point=(8.75, 2.0),
        explanation="FURN-012 overlaps ROUTE-01.",
        layout_version_id=layout_b.layout_version_id,
    )
    finding_id = str(finding.finding_id)
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO rule_findings(finding_id, finding_key, project_id, layout_version_id, finding_json) VALUES(?,?,?,?,?)",
            (
                finding_id,
                finding.finding_key,
                project_id,
                layout_b.layout_version_id,
                finding.model_dump_json(),
            ),
        )
    return project_id, finding_id, layout_b


def _mock_agnes(proposals: list[dict]) -> AgnesClient:
    queue = list(proposals)

    def handler(_: httpx.Request) -> httpx.Response:
        item = queue.pop(0)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"finish_reason": "stop", "message": {"content": json.dumps(item)}}
                ],
                "usage": {"prompt_tokens": 50, "completion_tokens": 20, "total_tokens": 70},
            },
        )

    return AgnesClient(
        api_key="test-key",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )


@pytest.fixture()
def isolated_env(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "routes.sqlite3")
    db.init_db()
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()


def test_routes_not_found_and_missing_real_engine(isolated_env, monkeypatch):
    client = TestClient(app)
    assert client.post("/api/v1/findings/missing/propose").status_code == 404
    assert client.post("/api/v1/proposals/missing/verify").status_code == 404
    assert (
        client.post(
            "/api/v1/verifications/missing/approve",
            json={"decision": "APPROVED", "reviewer_note": "ok"},
        ).status_code
        == 404
    )
    assert client.get("/api/v1/projects/missing/report").status_code == 404

    # When backend.app.engine.rules is unavailable, /verify must return 503
    # rather than silently importing backend.tests.mocks.
    _, finding_id, _ = _seed_project_with_c03(client)
    agnes = _mock_agnes(
        [{"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0}]
    )
    app.dependency_overrides[get_agnes_client] = lambda: agnes
    prop = client.post(f"/api/v1/findings/{finding_id}/propose")
    assert prop.status_code == 201
    proposal_id = prop.json()["proposal_id"]

    import importlib

    real_import_module = importlib.import_module

    def _missing_rules(name: str, package: str | None = None):
        if name == "backend.app.engine.rules":
            raise ImportError("rules not available")
        return real_import_module(name, package)

    monkeypatch.setattr(importlib, "import_module", _missing_rules)
    verify_resp = client.post(f"/api/v1/proposals/{proposal_id}/verify")
    assert verify_resp.status_code == 503


def test_full_propose_verify_approve_report_loop_and_immutability(isolated_env):
    client = TestClient(app)
    project_id, finding_id, layout_b = _seed_project_with_c03(client)

    agnes = _mock_agnes(
        [
            {"action": "move_element", "element_id": "FURN-012", "dx": -3.0, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
        ]
    )
    app.dependency_overrides[get_agnes_client] = lambda: agnes
    app.dependency_overrides[get_rules_runner] = lambda: mocks.run_all_rules

    # Iteration 1: move into CORR-01 -> REGRESSION
    p1 = client.post(f"/api/v1/findings/{finding_id}/propose")
    assert p1.status_code == 201
    v1 = client.post(f"/api/v1/proposals/{p1.json()['proposal_id']}/verify")
    assert v1.status_code == 201
    assert v1.json()["verification"]["status"] == "REGRESSION"
    assert v1.json()["working_copy"]["version_label"] == "WORKING_COPY"

    # Iteration 2: move into ROOM-02 -> RESOLVED
    p2 = client.post(f"/api/v1/findings/{finding_id}/propose")
    assert p2.status_code == 201
    assert p2.json()["iteration"] == 2
    v2 = client.post(f"/api/v1/proposals/{p2.json()['proposal_id']}/verify")
    assert v2.status_code == 201
    assert v2.json()["verification"]["status"] == "RESOLVED"
    ver2_id = v2.json()["verification_id"]

    # Explicit human approval
    appr = client.post(
        f"/api/v1/verifications/{ver2_id}/approve",
        json={"decision": "APPROVED", "reviewer_note": "Verified clear in ROOM-02"},
    )
    assert appr.status_code == 201
    assert appr.json()["decision"] == "APPROVED"

    # Source Version B layout in DB remains untouched
    with db.connect() as conn:
        row = conn.execute(
            "SELECT layout_json FROM layout_versions WHERE layout_version_id = ?",
            (layout_b.layout_version_id,),
        ).fetchone()
    assert LayoutDocument.model_validate_json(row["layout_json"]) == layout_b

    # Report uses layout_a_version_id and layout_b_version_id
    report = client.get(f"/api/v1/projects/{project_id}/report")
    assert report.status_code == 200
    body = report.json()
    assert body["layout_a_version_id"] == "fixture-c03-a"
    assert body["layout_b_version_id"] == "fixture-c03-b"
    assert len(body["findings"]) == 1
    assert len(body["proposals"]) == 2
    assert len(body["verifications"]) == 2
    assert len(body["approvals"]) == 1


def test_three_iteration_cap_invalid_proposal_and_terminal_quota_error(isolated_env):
    client = TestClient(app)
    _, finding_id, _ = _seed_project_with_c03(client)

    agnes = _mock_agnes(
        [
            {"action": "move_element", "element_id": "FURN-012", "dx": -3.0, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": -2.8, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": -2.6, "dy": 0.0},
            # Invalid proposal (out of bounds)
            {"action": "move_element", "element_id": "FURN-012", "dx": 50.0, "dy": 0.0},
        ]
    )
    app.dependency_overrides[get_agnes_client] = lambda: agnes
    app.dependency_overrides[get_rules_runner] = lambda: mocks.run_all_rules

    for _ in range(3):
        p = client.post(f"/api/v1/findings/{finding_id}/propose")
        assert p.status_code == 201
        v = client.post(f"/api/v1/proposals/{p.json()['proposal_id']}/verify")
        assert v.status_code == 201

    # 4th propose is blocked by 3-iteration cap
    p4 = client.post(f"/api/v1/findings/{finding_id}/propose")
    assert p4.status_code == 422
    assert "Maximum verification iterations (3)" in p4.json()["detail"]

    # Seed a second finding to test invalid proposal 422 cleanly
    proj2 = client.post("/api/v1/projects", json={"name": "Invalid Prop"}).json()["project_id"]
    layout_b = LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )
    layout_b.layout_version_id = "fixture-c03-b-2"
    client.post(f"/api/v1/projects/{proj2}/layouts", json={"layout": layout_b.model_dump(mode="json")})
    f2_id = str(uuid5(NAMESPACE_URL, "c03-obstruction-2"))
    f2 = RuleFinding(
        finding_id=uuid5(NAMESPACE_URL, "c03-obstruction-2"),
        finding_key="EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
        rule_id="EXIT_OBSTRUCTION",
        status="FAIL",
        severity="CRITICAL",
        affected_elements=["ROUTE-01", "FURN-012"],
        measured_value=0.0,
        required_value=0.0,
        explanation="Overlap",
        layout_version_id=layout_b.layout_version_id,
    )
    with db.connect() as conn:
        conn.execute(
            "INSERT INTO rule_findings(finding_id, finding_key, project_id, layout_version_id, finding_json) VALUES(?,?,?,?,?)",
            (f2_id, f2.finding_key, proj2, layout_b.layout_version_id, f2.model_dump_json()),
        )

    p_bad = client.post(f"/api/v1/findings/{f2_id}/propose")
    assert p_bad.status_code == 201
    v_bad = client.post(f"/api/v1/proposals/{p_bad.json()['proposal_id']}/verify")
    assert v_bad.status_code == 422
    assert "INVALID_PROPOSAL" in v_bad.json()["detail"]

    # Terminal quota error returns 502 without leaking key
    quota_agnes = AgnesClient(
        api_key="secret-quota-key",
        http_client=httpx.Client(
            transport=httpx.MockTransport(
                lambda _: httpx.Response(429, text="insufficient_quota")
            )
        ),
    )
    app.dependency_overrides[get_agnes_client] = lambda: quota_agnes
    p_quota = client.post(f"/api/v1/findings/{f2_id}/propose")
    assert p_quota.status_code == 502
    assert "secret-quota-key" not in p_quota.text
    assert RuleConfig().min_corridor_clearance_m == 1.2
