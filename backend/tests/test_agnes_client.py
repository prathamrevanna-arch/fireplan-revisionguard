import json
import logging
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

import httpx
import pytest

from backend.app.ai.agnes_client import (
    AGNES_MODEL,
    AgnesClient,
    AgnesResponseError,
    AgnesTerminalError,
    AgnesTransientError,
)
from backend.app.ai.context_builder import build_proposal_context
from backend.app.models.layout import LayoutDocument, RuleConfig, RuleFinding

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def _sample_context():
    layout = LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )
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
        layout_version_id="fixture-c03-b",
    )
    return build_proposal_context(layout, finding, RuleConfig())


def _ok_response(content: str, finish_reason: str = "stop") -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "choices": [
                {
                    "finish_reason": finish_reason,
                    "message": {"content": content},
                }
            ],
            "usage": {"prompt_tokens": 120, "completion_tokens": 35, "total_tokens": 155},
        },
    )


def test_agnes_client_success_and_free_quota_logging(caplog):
    seen_models: list[str] = []
    seen_max_tokens: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        seen_models.append(body["model"])
        seen_max_tokens.append(body["max_tokens"])
        assert request.headers["Authorization"] == "Bearer secret-key-xyz"
        return _ok_response(
            json.dumps(
                {
                    "action": "move_element",
                    "element_id": "FURN-012",
                    "dx": 3.0,
                    "dy": 0.0,
                    "reason": "Move cabinet into ROOM-02",
                }
            )
        )

    caplog.set_level(logging.INFO)
    client = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    result = client.propose_fix(_sample_context())

    assert seen_models == [AGNES_MODEL]
    assert seen_max_tokens == [2048]
    assert result.proposal.action == "move_element"
    assert result.proposal.dx == 3.0
    assert result.cost_status == "free_hackathon_quota"
    assert result.estimated_cost_usd == 0.0
    assert result.usage["total_tokens"] == 155
    assert "secret-key-xyz" not in caplog.text


def test_agnes_client_repair_retry_on_malformed_json():
    calls = 0

    def handler(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return _ok_response("{not valid json")
        return _ok_response(
            json.dumps(
                {
                    "action": "remove_element",
                    "element_id": "FURN-012",
                    "reason": "Remove movable cabinet",
                }
            )
        )

    client = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    result = client.propose_fix(_sample_context())

    assert calls == 2
    assert result.repair_attempted is True
    assert result.proposal.action == "remove_element"


def test_agnes_client_truncation_retries_once_at_4096():
    seen_max_tokens: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        seen_max_tokens.append(body["max_tokens"])
        if len(seen_max_tokens) == 1:
            return _ok_response('{"action": "move_ele', finish_reason="length")
        return _ok_response(
            json.dumps(
                {
                    "action": "move_element",
                    "element_id": "FURN-012",
                    "dx": 3.0,
                    "dy": 0.0,
                }
            )
        )

    client = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
    )
    result = client.propose_fix(_sample_context())

    assert seen_max_tokens == [2048, 4096]
    assert result.truncation_retried is True

    # If still truncated at 4096, fail clearly
    always_truncated = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(
            transport=httpx.MockTransport(
                lambda _: _ok_response('{"partial":', finish_reason="length")
            )
        ),
    )
    with pytest.raises(AgnesResponseError, match="4096"):
        always_truncated.propose_fix(_sample_context())


def test_agnes_client_transient_429_5xx_timeout_retries_with_backoff():
    calls = 0
    sleeps: list[float] = []

    def handler(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            raise httpx.ReadTimeout("timed out")
        if calls == 2:
            return httpx.Response(429, text="rate limit exceeded")
        if calls == 3:
            return httpx.Response(503, text="upstream unavailable")
        return _ok_response(
            json.dumps(
                {
                    "action": "flag_for_manual_redesign",
                    "element_id": "FURN-012",
                    "reason": "Manual review",
                }
            )
        )

    client = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(transport=httpx.MockTransport(handler)),
        sleep_fn=sleeps.append,
        jitter_fn=lambda _a, _b: 0.1,
    )
    result = client.propose_fix(_sample_context())

    assert calls == 4
    assert result.transient_retries == 3
    assert sleeps == [1.1, 2.1, 4.1]

    # Exhausting 3 retries raises AgnesTransientError
    exhausted = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(
            transport=httpx.MockTransport(lambda _: httpx.Response(502, text="bad gateway"))
        ),
        sleep_fn=lambda _s: None,
    )
    with pytest.raises(AgnesTransientError):
        exhausted.propose_fix(_sample_context())


def test_agnes_client_terminal_auth_and_quota_errors_and_redaction():
    calls = 0

    def quota_handler(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(429, text="insufficient_quota for free plan")

    quota_client = AgnesClient(
        api_key="super-secret-key",
        http_client=httpx.Client(transport=httpx.MockTransport(quota_handler)),
    )
    with pytest.raises(AgnesTerminalError, match="quota"):
        quota_client.propose_fix(_sample_context())
    assert calls == 1  # No retries on terminal quota error

    def auth_handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(401, text="invalid key super-secret-key")

    auth_client = AgnesClient(
        api_key="super-secret-key",
        http_client=httpx.Client(transport=httpx.MockTransport(auth_handler)),
    )
    with pytest.raises(AgnesTerminalError) as exc_info:
        auth_client.propose_fix(_sample_context())
    assert "super-secret-key" not in str(exc_info.value)


def test_agnes_client_rejects_zero_displacement_and_repairs_or_falls_back():
    calls = 0

    def handler_repairs(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return _ok_response(
                json.dumps(
                    {
                        "action": "move_element",
                        "element_id": "FURN-012",
                        "dx": 0.0,
                        "dy": 0.0,
                        "reason": "No-op zero move",
                    }
                )
            )
        return _ok_response(
            json.dumps(
                {
                    "action": "move_element",
                    "element_id": "FURN-012",
                    "dx": 2.5,
                    "dy": 0.0,
                    "reason": "Repaired move",
                }
            )
        )

    client = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(transport=httpx.MockTransport(handler_repairs)),
    )
    res = client.propose_fix(_sample_context())
    assert calls == 2
    assert res.repair_attempted is True
    assert res.proposal.action == "move_element"
    assert res.proposal.dx == 2.5

    # If repair also returns zero displacement, fall back to flag_for_manual_redesign
    fallback_client = AgnesClient(
        api_key="secret-key-xyz",
        http_client=httpx.Client(
            transport=httpx.MockTransport(
                lambda _: _ok_response(
                    json.dumps(
                        {
                            "action": "move_element",
                            "element_id": "FURN-012",
                            "dx": 0.0,
                            "dy": 0.0,
                            "reason": "Still zero",
                        }
                    )
                )
            )
        ),
    )
    fb_res = fallback_client.propose_fix(_sample_context())
    assert fb_res.repair_attempted is True
    assert fb_res.proposal.action == "flag_for_manual_redesign"
    assert fb_res.proposal.element_id == "FURN-012"
