from __future__ import annotations

import os
import re
from typing import Any

try:
    from openai import OpenAI
except Exception:  # noqa: BLE001
    OpenAI = None


def _to_compact_text(value: Any) -> str:
    text = "" if value is None else str(value)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _env_bool(name: str, default: bool = False) -> bool:
    raw = _to_compact_text(os.getenv(name) or "")
    if not raw:
        return default
    return raw.lower() in {"1", "true", "yes", "on"}


def _pick_gemini_model() -> str:
    value = _to_compact_text(os.getenv("GEMINI_MODEL") or "")
    if value:
        lower_value = value.lower()
        if lower_value.startswith("gemini") or lower_value.startswith("models/gemini"):
            return value
        print(f"GEMINI_MODEL '{value}' is not supported by Gemini API; using gemini-2.5-flash.")
    return "gemini-2.5-flash"


def _pick_openrouter_model(*env_keys: str) -> str:
    for key in env_keys:
        value = _to_compact_text(os.getenv(key) or "")
        if value:
            return value
    return "google/gemma-4-31b-it:free"


def _csv_env_list(name: str) -> list[str]:
    raw = _to_compact_text(os.getenv(name) or "")
    if not raw:
        return []
    return [item for item in (_to_compact_text(part) for part in raw.split(",")) if item]


def _openrouter_model_candidates(primary_model: str, include_openrouter_defaults: bool = True) -> list[str]:
    candidates: list[str] = []
    model_pool = [primary_model, *_csv_env_list("OPENROUTER_FALLBACK_MODELS")]
    if include_openrouter_defaults:
        model_pool.extend([
            "meta-llama/llama-3.3-70b-instruct:free",
            "mistralai/mistral-7b-instruct:free",
        ])

    for model_name in model_pool:
        compact = _to_compact_text(model_name)
        if compact and compact not in candidates:
            candidates.append(compact)
    return candidates


def _generate_with_openrouter(messages: list[dict[str, Any]], model_name: str) -> str:
    if OpenAI is None:
        raise ValueError("openai package is not installed")

    api_key = _to_compact_text(os.getenv("OPENROUTER_API_KEY") or "")
    if not api_key:
        raise ValueError("OpenRouter API key is not configured")

    base_url = _to_compact_text(os.getenv("OPENROUTER_BASE_URL") or "https://openrouter.ai/api/v1")
    chosen_model = _to_compact_text(model_name or _pick_openrouter_model("OPENROUTER_MODEL"))
    reasoning_enabled = _env_bool("OPENROUTER_REASONING_ENABLED", True)
    is_openrouter_endpoint = "openrouter.ai" in base_url.lower()

    client = OpenAI(base_url=base_url, api_key=api_key)
    last_error: Exception | None = None

    for candidate_model in _openrouter_model_candidates(
        chosen_model,
        include_openrouter_defaults=is_openrouter_endpoint,
    ):
        try:
            request_kwargs: dict[str, Any] = {
                "model": candidate_model,
                "messages": messages,
            }
            if is_openrouter_endpoint:
                request_kwargs["extra_body"] = {"reasoning": {"enabled": reasoning_enabled}}

            response = client.chat.completions.create(**request_kwargs)

            if not response.choices:
                raise ValueError("OpenRouter returned no choices")

            message = response.choices[0].message
            raw_content = message.content if message is not None else ""

            if isinstance(raw_content, list):
                pieces: list[str] = []
                for item in raw_content:
                    if isinstance(item, dict):
                        pieces.append(_to_compact_text(item.get("text") or ""))
                    else:
                        pieces.append(_to_compact_text(getattr(item, "text", "") or str(item)))
                content = _to_compact_text("\n".join([p for p in pieces if p]))
            else:
                content = _to_compact_text(raw_content or "")

            if content:
                return content
            raise ValueError("OpenRouter returned empty content")
        except Exception as candidate_error:  # noqa: BLE001
            last_error = candidate_error
            print(f"OpenRouter model failed ({candidate_model}): {candidate_error}")

    if last_error is not None:
        raise ValueError(f"All OpenRouter candidate models failed. Last error: {last_error}") from last_error

    raise ValueError("OpenRouter candidate model list was empty")


def _normalize_provider_error_message(error_msg: str) -> str:
    normalized_error = (error_msg or "").strip()
    lowered_error = normalized_error.lower()
    if "402" in lowered_error or "payment required" in lowered_error:
        return "AI provider billing/credit limit reached."
    if "429" in lowered_error or "quota" in lowered_error or "rate limit" in lowered_error:
        return "AI provider rate limit reached."
    if "timeout" in lowered_error or "timed out" in lowered_error:
        return "AI provider request timed out."
    if not normalized_error:
        return "AI response unavailable."
    return normalized_error
