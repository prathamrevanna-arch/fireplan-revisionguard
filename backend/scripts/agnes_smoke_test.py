"""Local smoke test for Agnes 3.0 Flash (/chat/completions).

Reads AGNES_API_KEY and AGNES_BASE_URL from environment or .env without
ever printing or logging the API key.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import httpx
from dotenv import dotenv_values

DEFAULT_BASE_URL = "https://apihub.agnes-ai.com/v1"
MODEL_NAME = "agnes-3.0-flash"


def _load_config() -> tuple[str, str]:
    repo_root = Path(__file__).resolve().parents[2]
    env_file = repo_root / ".env"
    file_vals = dotenv_values(env_file) if env_file.exists() else {}

    api_key = (
        os.environ.get("AGNES_API_KEY") or file_vals.get("AGNES_API_KEY") or ""
    ).strip()
    base_url = (
        os.environ.get("AGNES_BASE_URL")
        or file_vals.get("AGNES_BASE_URL")
        or DEFAULT_BASE_URL
    ).strip().rstrip("/")
    return api_key, base_url


def _redact(text: str, secret: str) -> str:
    if not secret:
        return text
    return text.replace(secret, "[REDACTED]")


def run_smoke_test() -> int:
    api_key, base_url = _load_config()
    if not api_key:
        print(
            "AGNES_API_KEY is not set in environment or .env. "
            "Add your key locally in .env and confirm free access for agnes-3.0-flash before running.",
            file=sys.stderr,
        )
        return 1

    url = f"{base_url}/chat/completions"
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    messages = [
        {
            "role": "system",
            "content": "Respond with a single valid JSON object and no extra text.",
        },
        {
            "role": "user",
            "content": 'Return JSON with keys "status" (value "ok") and "model" (value "agnes-3.0-flash").',
        },
    ]

    with httpx.Client(timeout=30.0) as client:
        for max_tokens in (2048, 4096):
            payload = {
                "model": MODEL_NAME,
                "max_tokens": max_tokens,
                "messages": messages,
            }
            try:
                response = client.post(url, headers=headers, json=payload)
            except httpx.HTTPError as exc:
                print(
                    f"Request failed: {_redact(str(exc), api_key)}",
                    file=sys.stderr,
                )
                return 1

            if response.status_code >= 400:
                summary = _redact(response.text[:300], api_key)
                print(
                    f"HTTP {response.status_code} from Agnes API: {summary}",
                    file=sys.stderr,
                )
                return 1

            data = response.json()
            choices = data.get("choices") or []
            if not choices:
                print("Response missing choices[0].", file=sys.stderr)
                return 1

            choice = choices[0]
            finish_reason = choice.get("finish_reason")
            usage = data.get("usage")
            content = (choice.get("message") or {}).get("content")

            if finish_reason == "length" and max_tokens == 2048:
                continue

            if not content:
                print("choices[0].message.content is empty or missing.", file=sys.stderr)
                return 1
            if not finish_reason:
                print("choices[0].finish_reason is missing.", file=sys.stderr)
                return 1
            if not isinstance(usage, dict):
                print("usage token fields are missing.", file=sys.stderr)
                return 1

            parsed = json.loads(content)
            print(
                json.dumps(
                    {
                        "ok": True,
                        "finish_reason": finish_reason,
                        "usage": usage,
                        "parsed": parsed,
                    },
                    indent=2,
                )
            )
            return 0

    print("Exhausted max_tokens retry after finish_reason='length'.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(run_smoke_test())
