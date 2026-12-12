import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app import db
from backend.app.ai.agnes_client import AgnesClient
from backend.app.main import app
from backend.app.models.layout import LayoutDocument
from backend.app.routers.verification import get_agnes_client

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _seed_project_with_c03(
    client: TestClient, *, profile_version_id: str | None = "saferev-demo-illustrative-v1"
) -> tuple[str, LayoutDocument]:
    payload: dict[str, str] = {"name": "C03 Verification"}
    if profile_version_id is not None:
        payload["profile_version_id"] = profile_version_id
    proj = client.post("/api/v1/projects", json=payload).json()
    project_id = proj["project_id"]

    layout_a = json.loads((FIXTURES / "c03_vA.json").read_text(encoding="utf-8-sig"))
    layout_b = LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )

    assert (
        client.post(
            f"/api/v1/projects/{project_id}/layouts",
            json={"version_label": "A", "layout_document": layout_a},
        ).status_code
        == 201
    )
    assert (
        client.post(
            f"/api/v1/projects/{project_id}/layouts",
            json={"version_label": "B", "layout_document": layout_b.model_dump(mode="json")},
        ).status_code
        == 201
    )
    return project_id, layout_b


def _mock_agnes(proposals: list[dict | str], seen_requests: list[dict] | None = None) -> AgnesClient:
    queue = list(proposals)

    def handler(request: httpx.Request) -> httpx.Response:
        if seen_requests is not None:
            seen_requests.append(json.loads(request.content.decode("utf-8")))
        item = queue.pop(0)
        content = item if isinstance(item, str) else json.dumps(item)
        return httpx.Response(
            200,
            json={
                "choices": [
                    {"finish_reason": "stop", "message": {"content": content}}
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


def test_old_separate_propose_and_verify_routes_are_removed(isolated_env):
    paths = app.openapi()["paths"]
    assert "/api/v1/agnes/runs" in paths
    assert "/api/v1/verifications/{ver_id}/approve" in paths
    assert "/api/v1/findings/{finding_id}/propose" not in paths
    assert "/api/v1/proposals/{proposal_id}/verify" not in paths

    client = TestClient(app)
    assert client.post("/api/v1/findings/any-id/propose").status_code == 404
    assert client.post("/api/v1/proposals/any-id/verify").status_code == 404
    assert (
        client.post(
            "/api/v1/verifications/missing/approve",
            json={"decision": "APPROVED", "reviewer_note": "ok"},
        ).status_code
        == 404
    )
    assert client.get("/api/v1/projects/missing/report").status_code == 404


def test_agnes_runs_requires_non_blank_objective_and_explicit_matching_profile(isolated_env):
    client = TestClient(app)
    project_id, layout_b = _seed_project_with_c03(client)

    # Missing objective -> 422
    assert (
        client.post(
            "/api/v1/agnes/runs",
            json={
                "layout_version_id": layout_b.layout_version_id,
                "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                "profile_version_id": "saferev-demo-illustrative-v1",
            },
        ).status_code
        == 422
    )
    # Empty or whitespace-only objective -> 422
    for blank in ("", "   \n\t "):
        assert (
            client.post(
                "/api/v1/agnes/runs",
                json={
                    "layout_version_id": layout_b.layout_version_id,
                    "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                    "objective": blank,
                    "profile_version_id": "saferev-demo-illustrative-v1",
                },
            ).status_code
            == 422
        )

    # Missing or unknown profile_version_id -> 422
    assert (
        client.post(
            "/api/v1/agnes/runs",
            json={
                "layout_version_id": layout_b.layout_version_id,
                "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                "objective": "Clear route",
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/agnes/runs",
            json={
                "layout_version_id": layout_b.layout_version_id,
                "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
                "objective": "Clear route",
                "profile_version_id": "unknown-profile",
            },
        ).status_code
        == 422
    )

    # Tampering with rule_config_json in SQLite must not affect assessment/verification
    with db.connect() as conn:
        conn.execute(
            "UPDATE projects SET rule_config_json = ? WHERE project_id = ?",
            ('{"min_corridor_clearance_m": 99.0}', project_id),
        )
    app.dependency_overrides[get_agnes_client] = lambda: _mock_agnes(
        [{"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0}]
    )
    resp = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Clear exit route",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert resp.status_code == 201
    assert resp.json()["result"]["verification"]["status"] == "RESOLVED"


def test_full_server_owned_cycle_persistence_immutability_and_approval(isolated_env):
    client = TestClient(app)
    project_id, layout_b = _seed_project_with_c03(client)

    # Attempt 1: invalid move into DOOR-01; Attempt 2: resolved move into ROOM-02.
    seen: list[dict] = []
    app.dependency_overrides[get_agnes_client] = lambda: _mock_agnes(
        [
            {"action": "move_element", "element_id": "FURN-012", "dx": -4.0, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
        ],
        seen_requests=seen,
    )

    run_resp = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Move cabinet clear of exit route",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert run_resp.status_code == 201
    body = run_resp.json()
    assert body["stop_reason"] is None
    assert len(body["attempts"]) == 2
    assert body["attempts"][0]["attempt_number"] == 1
    assert body["attempts"][0]["status"] == "INVALID_PROPOSAL"
    assert body["attempts"][0]["after_assessment"] is None
    assert body["attempts"][1]["attempt_number"] == 2
    assert body["attempts"][1]["status"] == "RESOLVED"
    assert body["result"]["verification"]["status"] == "RESOLVED"
    assert body["result"]["working_copy"]["version_label"] == "WORKING_COPY"
    assert [ev["rule_id"] for ev in body["result"]["after_assessment"]["rule_evaluations"]] == [
        "R01",
        "R02",
        "R03",
        "R04",
        "R07",
    ]
    ver2_id = body["result"]["verification_id"]

    # Separate explicit human approval
    appr = client.post(
        f"/api/v1/verifications/{ver2_id}/approve",
        json={"decision": "APPROVED", "reviewer_note": "Verified clear in ROOM-02"},
    )
    assert appr.status_code == 201
    assert appr.json()["decision"] == "APPROVED"

    # Source Version B layout in DB remains untouched; both attempts durably persisted
    with db.connect() as conn:
        row = conn.execute(
            "SELECT layout_json FROM layout_versions WHERE layout_version_id = ?",
            (layout_b.layout_version_id,),
        ).fetchone()
        run_row = conn.execute(
            "SELECT * FROM agnes_runs WHERE run_id = ?", (body["run_id"],)
        ).fetchone()
        attempt_rows = conn.execute(
            "SELECT * FROM agnes_run_attempts WHERE run_id = ? ORDER BY attempt_number ASC",
            (body["run_id"],),
        ).fetchall()

    assert LayoutDocument.model_validate_json(row["layout_json"]) == layout_b
    assert run_row is not None
    assert run_row["objective"] == "Move cabinet clear of exit route"
    assert run_row["best_verification_id"] == ver2_id
    assert [r["attempt_number"] for r in attempt_rows] == [1, 2]
    assert [r["status"] for r in attempt_rows] == ["INVALID_PROPOSAL", "RESOLVED"]
    assert attempt_rows[0]["after_assessment_json"] is None
    assert attempt_rows[1]["after_assessment_json"] is not None

    report = client.get(f"/api/v1/projects/{project_id}/report").json()
    assert len(report["proposals"]) == 2
    assert len(report["verifications"]) == 1
    assert len(report["approvals"]) == 1
    assert len(report["agnes_runs"]) == 1


def test_malformed_and_invalid_outputs_consume_visible_attempts_without_after_assessment(
    isolated_env,
):
    client = TestClient(app)
    _, layout_b = _seed_project_with_c03(client)
    seen_requests: list[dict] = []

    # Attempt 1: malformed JSON (visible INVALID_PROPOSAL, after_assessment=None)
    # Attempt 2: out-of-bounds move (visible INVALID_PROPOSAL, after_assessment=None)
    # Attempt 3: valid resolving move -> RESOLVED
    app.dependency_overrides[get_agnes_client] = lambda: _mock_agnes(
        [
            "{not-valid-json",
            {"action": "move_element", "element_id": "FURN-012", "dx": 50.0, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": 3.0, "dy": 0.0},
        ],
        seen_requests=seen_requests,
    )

    resp = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Clear route safely",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert resp.status_code == 201
    body = resp.json()
    assert len(seen_requests) == 3
    assert [a["attempt_number"] for a in body["attempts"]] == [1, 2, 3]
    assert [a["status"] for a in body["attempts"]] == [
        "INVALID_PROPOSAL",
        "INVALID_PROPOSAL",
        "RESOLVED",
    ]
    assert body["attempts"][0]["after_assessment"] is None
    assert body["attempts"][1]["after_assessment"] is None
    assert body["attempts"][2]["after_assessment"] is not None
    # Validation feedback propagated explicitly into subsequent visible attempts
    assert "Invalid ProposalAction JSON" in seen_requests[1]["messages"][-1]["content"]
    assert body["attempts"][1]["feedback"] in seen_requests[2]["messages"][-1]["content"]

    with db.connect() as conn:
        attempt_rows = conn.execute(
            "SELECT attempt_number, status, feedback, after_assessment_json FROM agnes_run_attempts WHERE run_id = ? ORDER BY attempt_number ASC",
            (body["run_id"],),
        ).fetchall()
    assert len(attempt_rows) == 3
    assert attempt_rows[0]["after_assessment_json"] is None
    assert attempt_rows[1]["after_assessment_json"] is None
    assert attempt_rows[2]["after_assessment_json"] is not None


def test_three_attempt_limit_manual_redesign_and_provider_error_persistence(isolated_env):
    client = TestClient(app)
    _, layout_b = _seed_project_with_c03(client)

    # 3 invalid outputs -> stops at 3 attempts with stop_reason and result=None
    app.dependency_overrides[get_agnes_client] = lambda: _mock_agnes(
        [
            {"action": "move_element", "element_id": "FURN-012", "dx": 50.0, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": 60.0, "dy": 0.0},
            {"action": "move_element", "element_id": "FURN-012", "dx": 70.0, "dy": 0.0},
        ]
    )
    cap_resp = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Clear route",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert cap_resp.status_code == 201
    cap_body = cap_resp.json()
    assert len(cap_body["attempts"]) == 3
    assert cap_body["result"] is None
    assert "INVALID_PROPOSAL" in cap_body["stop_reason"]

    # Manual redesign output counts as visible attempt and stops with result=None
    app.dependency_overrides[get_agnes_client] = lambda: _mock_agnes(
        [
            {
                "action": "flag_for_manual_redesign",
                "element_id": "FURN-012",
                "reason": "Requires structural layout revision.",
            }
        ]
    )
    manual = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Clear route",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert manual.status_code == 201
    manual_body = manual.json()
    assert manual_body["result"] is None
    assert manual_body["stop_reason"] == "Requires structural layout revision."
    assert manual_body["attempts"][0]["status"] == "MANUAL_REDESIGN_REQUIRED"
    assert manual_body["attempts"][0]["after_assessment"] is None

    # Transport retries (2 retries) stay separate from proposal attempt count (1 attempt)
    retry_calls = 0

    def transient_then_ok(_: httpx.Request) -> httpx.Response:
        nonlocal retry_calls
        retry_calls += 1
        if retry_calls <= 2:
            return httpx.Response(503, text="busy")
        return httpx.Response(
            200,
            json={
                "choices": [
                    {
                        "finish_reason": "stop",
                        "message": {
                            "content": json.dumps(
                                {
                                    "action": "move_element",
                                    "element_id": "FURN-012",
                                    "dx": 3.0,
                                    "dy": 0.0,
                                }
                            )
                        },
                    }
                ],
                "usage": {"total_tokens": 50},
            },
        )

    app.dependency_overrides[get_agnes_client] = lambda: AgnesClient(
        api_key="test-key",
        http_client=httpx.Client(transport=httpx.MockTransport(transient_then_ok)),
        sleep_fn=lambda _s: None,
    )
    ok_after_retries = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Clear route",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert ok_after_retries.status_code == 201
    ok_body = ok_after_retries.json()
    assert len(ok_body["attempts"]) == 1
    assert ok_body["total_transport_retries"] == 2
    assert ok_body["attempts"][0]["transport_retries"] == 2

    # Exhausted 429 retries -> HTTP 429 and durable PROVIDER_ERROR attempt in SQLite
    app.dependency_overrides[get_agnes_client] = lambda: AgnesClient(
        api_key="secret-quota-key",
        http_client=httpx.Client(
            transport=httpx.MockTransport(lambda _: httpx.Response(429, text="rate limit"))
        ),
        sleep_fn=lambda _s: None,
    )
    rate_limited = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Clear route",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert rate_limited.status_code == 429
    with db.connect() as conn:
        err_attempts = conn.execute(
            "SELECT * FROM agnes_run_attempts WHERE status = 'PROVIDER_ERROR'"
        ).fetchall()
    assert len(err_attempts) == 1
    assert err_attempts[0]["transport_retries"] == 2
    assert err_attempts[0]["after_assessment_json"] is None


def test_approve_non_resolved_verification_requires_reviewer_note_and_sqlite_migration(
    tmp_path, monkeypatch
):
    # Simulate an older SQLite DB lacking agnes_runs and agnes_run_attempts, then run init_db()
    legacy_db = tmp_path / "legacy.sqlite3"
    monkeypatch.setattr(db, "DB_PATH", legacy_db)
    with db.connect() as conn:
        conn.executescript(
            """
            CREATE TABLE projects(project_id TEXT PRIMARY KEY,name TEXT NOT NULL,rule_config_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE layout_versions(layout_version_id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(project_id),version_label TEXT NOT NULL CHECK(version_label IN ('A','B')),layout_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE revision_diffs(diff_id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(project_id),layout_a_version_id TEXT NOT NULL REFERENCES layout_versions(layout_version_id),layout_b_version_id TEXT NOT NULL REFERENCES layout_versions(layout_version_id),diff_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE rule_findings(finding_id TEXT PRIMARY KEY,finding_key TEXT NOT NULL,project_id TEXT NOT NULL REFERENCES projects(project_id),layout_version_id TEXT NOT NULL REFERENCES layout_versions(layout_version_id),finding_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE proposals(proposal_id TEXT PRIMARY KEY,finding_id TEXT NOT NULL REFERENCES rule_findings(finding_id),proposal_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE verifications(verification_id TEXT PRIMARY KEY,proposal_id TEXT NOT NULL REFERENCES proposals(proposal_id),verification_json TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            CREATE TABLE approvals(approval_id TEXT PRIMARY KEY,verification_id TEXT NOT NULL REFERENCES verifications(verification_id),decision TEXT NOT NULL CHECK(decision IN ('APPROVED','REJECTED')),reviewer_note TEXT NOT NULL DEFAULT '',decided_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
            """
        )
    db.init_db()
    app.dependency_overrides.clear()

    client = TestClient(app)
    _, layout_b = _seed_project_with_c03(client)
    app.dependency_overrides[get_agnes_client] = lambda: _mock_agnes(
        [
            {"action": "move_element", "element_id": "FURN-012", "dx": -1.5, "dy": 0.0},
            {
                "action": "flag_for_manual_redesign",
                "element_id": "FURN-012",
                "reason": "No clear alternate placement.",
            },
        ]
    )
    run = client.post(
        "/api/v1/agnes/runs",
        json={
            "layout_version_id": layout_b.layout_version_id,
            "target_finding_key": "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            "objective": "Slide cabinet slightly left",
            "profile_version_id": "saferev-demo-illustrative-v1",
        },
    )
    assert run.status_code == 201
    ver_id = run.json()["result"]["verification_id"]
    assert run.json()["result"]["verification"]["status"] != "RESOLVED"

    empty_approve = client.post(
        f"/api/v1/verifications/{ver_id}/approve",
        json={"decision": "APPROVED", "reviewer_note": "   "},
    )
    assert empty_approve.status_code == 422

    valid_approve = client.post(
        f"/api/v1/verifications/{ver_id}/approve",
        json={"decision": "APPROVED", "reviewer_note": "Accepted as temporary override"},
    )
    assert valid_approve.status_code == 201
    assert valid_approve.json()["reviewer_note"] == "Accepted as temporary override"
