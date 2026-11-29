from __future__ import annotations

import json
import logging
import math
import os
import random
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from backend.app.ai.context_builder import ProposalContext
from backend.app.models.verification import ProposalAction

logger = logging.getLogger(__name__)

DEFAULT_AGNES_BASE_URL = "https://apihub.agnes-ai.com/v1"
AGNES_MODEL = "agnes-3.0-flash"
INITIAL_MAX_TOKENS = 2048
TRUNCATION_RETRY_MAX_TOKENS = 4096
MAX_TRANSIENT_RETRIES = 3
BACKOFF_BASE_SECONDS = (1.0, 2.0, 4.0)

_QUOTA_BILLING_KEYWORDS = (
    "insufficient_quota",
    "quota",
    "billing",
    "payment",
    "upgrade",
    "credit",
    "plan",
)


class AgnesError(RuntimeError):
    """Base error for Agnes 3.0 Flash client failures."""


class AgnesTerminalError(AgnesError):
    """Non-retryable error (missing key, auth failure, billing, or quota exhausted)."""


class AgnesTransientError(AgnesError):
    """Transient HTTP/network error after exhausting bounded retries."""


class AgnesResponseError(AgnesError):
    """Model response could not be parsed/validated or remained truncated."""


class AgnesProposalResponse(BaseModel):
    """Validated proposal plus token/retry/cost metadata from Agnes 3.0 Flash."""

    model_config = ConfigDict(extra="forbid")

    proposal: ProposalAction
    model: str = AGNES_MODEL
    usage: dict[str, int] = Field(default_factory=dict)
    transient_retries: int = 0
    repair_attempted: bool = False
    truncation_retried: bool = False
    cost_status: str = "free_hackathon_quota"
    estimated_cost_usd: float | None = 0.0


def _redact_secret(text: str, secret: str) -> str:
    if not secret:
        return text
    return text.replace(secret, "[REDACTED]")


def _is_quota_or_billing_error(status_code: int, body_text: str) -> bool:
    if status_code == 402:
        return True
    lower = body_text.lower()
    return any(keyword in lower for keyword in _QUOTA_BILLING_KEYWORDS)


def _extract_json_text(raw: str) -> str:
    stripped = raw.strip()
    if stripped.startswith("```"):
        lines = stripped.splitlines()
        if len(lines) >= 2 and lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        return "\n".join(lines).strip()
    return stripped


def _validate_action_usefulness(proposal: ProposalAction) -> None:
    """Validate that the proposal produces a genuine geometric change or is manual redesign."""
    if proposal.action == "move_element":
        dx = proposal.dx or 0.0
        dy = proposal.dy or 0.0
        if math.hypot(dx, dy) < 1e-4:
            raise ValueError("move_element displacement (dx, dy) cannot be zero")
    elif proposal.action == "rotate_element":
        angle = proposal.angle_deg or 0.0
        if abs(angle) < 1e-4:
            raise ValueError("rotate_element angle_deg cannot be zero")
    elif proposal.action == "widen_opening":
        width = proposal.target_width_m or 0.0
        if width <= 0:
            raise ValueError("widen_opening target_width_m must be greater than 0")


def _build_messages(
    context: ProposalContext,
    rejected_proposal: ProposalAction | None = None,
    validation_feedback: str | None = None,
) -> list[dict[str, str]]:
    system_prompt = (
        "You are FirePlan RevisionGuard's proposal generator. "
        "Respond with a single valid JSON object matching ProposalAction and no extra text. "
        "All coordinates and distances are in meters. In the plan coordinate frame, positive x is right and positive y is up. "
        "The layout bounds are hard limits: the complete resulting geometry must remain inside them. "
        "For a move, check every vertex after applying dx and dy. Make the explanation agree with the actual direction and values. "
        "Allowed actions: move_element (dx, dy), rotate_element (angle_deg), "
        "remove_element (only if movable=true), widen_opening (doors only, target_width_m), "
        "flag_for_manual_redesign. "
        "Schema: {\"action\": str, \"element_id\": str, \"dx\": float|null, "
        "\"dy\": float|null, \"angle_deg\": float|null, \"target_width_m\": float|null, \"reason\": str}."
    )
    user_payload = context.model_dump(mode="json")
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": json.dumps(user_payload)},
    ]
    if rejected_proposal is not None and validation_feedback:
        messages.extend(
            [
                {
                    "role": "assistant",
                    "content": json.dumps(rejected_proposal.model_dump(mode="json")),
                },
                {
                    "role": "user",
                    "content": (
                        "The deterministic geometry validator rejected that proposal: "
                        f"{validation_feedback}. Return a different valid proposal. "
                        "Keep the entire resulting geometry inside the layout bounds. "
                        "Do not repeat the rejected action. If no safe automatic change fits, "
                        "use flag_for_manual_redesign. Return only ProposalAction JSON."
                    ),
                },
            ]
        )
    return messages


class AgnesClient:
    """Bounded httpx client for Agnes 3.0 Flash chat completions."""

    def __init__(
        self,
        api_key: str | None = None,
        base_url: str | None = None,
        http_client: httpx.Client | None = None,
        sleep_fn: Callable[[float], None] = time.sleep,
        jitter_fn: Callable[[float, float], float] = random.uniform,
        confirmed_free_quota: bool = True,
    ) -> None:
        if api_key is None and "AGNES_API_KEY" not in os.environ:
            repo_root = Path(__file__).resolve().parents[3]
            dotenv_path = repo_root / ".env"
            if dotenv_path.exists():
                load_dotenv(dotenv_path)

        self._api_key = (
            api_key if api_key is not None else os.environ.get("AGNES_API_KEY", "")
        ).strip()
        raw_base = (
            base_url
            if base_url is not None
            else os.environ.get("AGNES_BASE_URL", DEFAULT_AGNES_BASE_URL)
        )
        self._base_url = raw_base.strip().rstrip("/") or DEFAULT_AGNES_BASE_URL
        self._http_client = http_client
        self._sleep = sleep_fn
        self._jitter = jitter_fn
        self._confirmed_free_quota = confirmed_free_quota

    def _post_with_transient_retries(
        self,
        client: httpx.Client,
        messages: list[dict[str, str]],
        max_tokens: int,
    ) -> tuple[dict[str, Any], int]:
        url = f"{self._base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": AGNES_MODEL,
            "max_tokens": max_tokens,
            "messages": messages,
        }

        retries_used = 0
        for attempt in range(MAX_TRANSIENT_RETRIES + 1):
            try:
                response = client.post(url, headers=headers, json=payload)
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                if attempt >= MAX_TRANSIENT_RETRIES:
                    raise AgnesTransientError(
                        f"Agnes request failed after {retries_used} retries: "
                        f"{_redact_secret(str(exc), self._api_key)}"
                    ) from exc
                delay = BACKOFF_BASE_SECONDS[attempt] + self._jitter(0.0, 0.25)
                retries_used += 1
                self._sleep(delay)
                continue

            status = response.status_code
            if status in (401, 403):
                raise AgnesTerminalError(
                    f"Agnes authentication/access error (HTTP {status})."
                )
            if status == 402 or (
                status == 429 and _is_quota_or_billing_error(status, response.text)
            ):
                raise AgnesTerminalError(
                    f"Agnes free quota exhausted or billing required (HTTP {status})."
                )
            if status == 429 or status >= 500:
                if attempt >= MAX_TRANSIENT_RETRIES:
                    raise AgnesTransientError(
                        f"Agnes transient error HTTP {status} after {retries_used} retries."
                    )
                delay = BACKOFF_BASE_SECONDS[attempt] + self._jitter(0.0, 0.25)
                retries_used += 1
                self._sleep(delay)
                continue
            if status >= 400:
                summary = _redact_secret(response.text[:200], self._api_key)
                raise AgnesTerminalError(
                    f"Agnes request rejected (HTTP {status}): {summary}"
                )

            return response.json(), retries_used

        raise AgnesTransientError("Agnes transient retry loop exhausted.")

    def _call_with_truncation_retry(
        self,
        client: httpx.Client,
        messages: list[dict[str, str]],
    ) -> tuple[str, dict[str, int], int, bool]:
        total_retries = 0
        truncation_retried = False

        for max_tokens in (INITIAL_MAX_TOKENS, TRUNCATION_RETRY_MAX_TOKENS):
            data, retries = self._post_with_transient_retries(
                client, messages, max_tokens
            )
            total_retries += retries

            choices = data.get("choices") or []
            if not choices:
                raise AgnesResponseError("Agnes response missing choices[0].")

            choice = choices[0]
            finish_reason = choice.get("finish_reason")
            content = (choice.get("message") or {}).get("content") or ""
            raw_usage = data.get("usage") or {}
            usage = {
                k: int(v)
                for k, v in raw_usage.items()
                if isinstance(v, (int, float))
            }

            if finish_reason == "length":
                if max_tokens == INITIAL_MAX_TOKENS:
                    truncation_retried = True
                    continue
                raise AgnesResponseError(
                    "Agnes response remained truncated at max_tokens=4096."
                )

            if not content.strip():
                raise AgnesResponseError("Agnes response content was empty.")

            return content, usage, total_retries, truncation_retried

        raise AgnesResponseError("Agnes response truncated.")

    def propose_fix(
        self,
        context: ProposalContext,
        *,
        rejected_proposal: ProposalAction | None = None,
        validation_feedback: str | None = None,
    ) -> AgnesProposalResponse:
        """Request a schema-valid ProposalAction from Agnes 3.0 Flash."""
        if not self._api_key:
            raise AgnesTerminalError(
                "AGNES_API_KEY is not configured; cannot call Agnes 3.0 Flash."
            )

        messages = _build_messages(context, rejected_proposal, validation_feedback)
        owns_client = self._http_client is None
        client = self._http_client or httpx.Client(timeout=30.0)

        total_retries = 0
        truncation_retried = False
        repair_attempted = False

        try:
            content, usage, retries, trunc = self._call_with_truncation_retry(
                client, messages
            )
            total_retries += retries
            truncation_retried = truncation_retried or trunc

            try:
                proposal = ProposalAction.model_validate_json(_extract_json_text(content))
                _validate_action_usefulness(proposal)
            except (ValidationError, ValueError, json.JSONDecodeError) as first_err:
                repair_attempted = True
                repair_messages = [
                    *messages,
                    {"role": "assistant", "content": content},
                    {
                        "role": "user",
                        "content": (
                            "Your previous output was not a valid or useful ProposalAction JSON. "
                            f"Validation error: {first_err}. "
                            "Return ONLY one valid JSON object matching ProposalAction with a non-zero change, "
                            "or choose action 'flag_for_manual_redesign'."
                        ),
                    },
                ]
                repaired_content, repair_usage, repair_retries, repair_trunc = (
                    self._call_with_truncation_retry(client, repair_messages)
                )
                total_retries += repair_retries
                truncation_retried = truncation_retried or repair_trunc
                usage = repair_usage
                try:
                    proposal = ProposalAction.model_validate_json(
                        _extract_json_text(repaired_content)
                    )
                    _validate_action_usefulness(proposal)
                except (ValidationError, ValueError, json.JSONDecodeError) as second_err:
                    logger.warning(
                        "Agnes repair failed (%s); falling back to flag_for_manual_redesign",
                        second_err,
                    )
                    target_id = (
                        context.target_finding.affected_elements[-1]
                        if context.target_finding.affected_elements
                        else "UNKNOWN"
                    )
                    proposal = ProposalAction(
                        action="flag_for_manual_redesign",
                        element_id=target_id,
                        reason=f"Automated repair fallback after invalid proposal: {second_err}",
                    )
        finally:
            if owns_client:
                client.close()

        cost_status = (
            "free_hackathon_quota" if self._confirmed_free_quota else "unconfirmed"
        )
        estimated_cost = 0.0 if self._confirmed_free_quota else None

        logger.info(
            "agnes_call model=%s prompt_tokens=%s completion_tokens=%s total_tokens=%s retries=%d repair=%s cost_status=%s",
            AGNES_MODEL,
            usage.get("prompt_tokens", 0),
            usage.get("completion_tokens", 0),
            usage.get("total_tokens", 0),
            total_retries,
            repair_attempted,
            cost_status,
        )

        return AgnesProposalResponse(
            proposal=proposal,
            model=AGNES_MODEL,
            usage=usage,
            transient_retries=total_retries,
            repair_attempted=repair_attempted,
            truncation_retried=truncation_retried,
            cost_status=cost_status,
            estimated_cost_usd=estimated_cost,
        )
