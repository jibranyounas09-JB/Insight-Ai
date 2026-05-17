import json
import os
from typing import Any

import pandas as pd

from core.json_utils import dataframe_to_records, json_dumps_safe

try:
    import google.generativeai as genai
except Exception:  # noqa: BLE001
    genai = None

from llm_utils import _generate_with_openrouter, _pick_gemini_model, _pick_openrouter_model


def _infer_unsupervised_subtype(columns: list[str], reasoning: str = "") -> str:
    context = " ".join(columns).lower() + " " + (reasoning or "").lower()

    if any(token in context for token in ["anomaly", "outlier", "fraud", "abnormal"]):
        return "Anomaly Detection"
    if any(token in context for token in ["recommend", "preference", "rating", "watch", "purchase"]):
        return "Recommendation"
    if any(token in context for token in ["topic", "nlp", "text", "document", "description"]):
        return "Topic Modeling"
    if any(token in context for token in ["dimension", "dimensional", "pca", "reduction"]):
        return "Dimensionality Reduction"
    return "Clustering"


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


def _heuristic_analysis(df: pd.DataFrame, error_msg: str = "Gemini response was unavailable.") -> dict[str, Any]:
    cols = [str(c) for c in df.columns]
    label_name: str | None = None
    problem_type = "none"
    is_labeled = False

    for candidate in ["target", "label", "class", "outcome", "churn"]:
        for c in cols:
            if candidate == c.lower() or candidate in c.lower():
                label_name = c
                break
        if label_name:
            break

    if label_name and label_name in df.columns:
        is_labeled = True
        series = df[label_name]
        if pd.api.types.is_numeric_dtype(series) and series.nunique(dropna=True) > 15:
            problem_type = "regression"
        else:
            problem_type = "classification"

    suggested = "unsupervised"
    if is_labeled:
        suggested = "supervised"
    elif any("date" in c.lower() or "time" in c.lower() for c in cols):
        suggested = "timeseries"

    unsupervised_subtype = _infer_unsupervised_subtype(cols, error_msg) if suggested == "unsupervised" else None

    normalized_error = _normalize_provider_error_message(error_msg)

    return {
        "is_labeled": is_labeled,
        "label_name": label_name,
        "problem_type": problem_type,
        "suggested_model_type": suggested,
        "unsupervised_subtype": unsupervised_subtype,
        "target_label": label_name,
        "reasoning": f"Fallback heuristic used: {normalized_error}",
    }


def _extract_json(text: str) -> dict[str, Any]:
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        return json.loads(text[start : end + 1])
    raise ValueError("Gemini did not return valid JSON")


def _analyze_with_gemini(df: pd.DataFrame) -> dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")

    sample = df.sample(n=min(10, len(df)), random_state=42) if len(df) > 0 else df
    sample_rows = dataframe_to_records(sample)
    payload = {
        "columns": [str(c) for c in df.columns],
        "sample_rows": sample_rows,
        "row_count": int(len(df)),
    }

    prompt = (
        "You are an expert machine learning data profiler. Analyze the provided tabular sample to determine its machine learning context.\n"
        "Return ONLY a raw JSON object (no markdown, no code blocks) with EXACTLY these keys:\n"
        "- is_labeled (boolean): true if there is an obvious target/dependent variable (e.g., 'price', 'churn', 'label', 'target', 'class'). false if it's just descriptive features.\n"
        "- label_name (string or null): the name of the target column if is_labeled is true, otherwise null.\n"
        "- problem_type (string): 'regression', 'classification', or 'none' (if unsupervised).\n"
        "- suggested_model_type (string): 'supervised', 'unsupervised', or 'timeseries'.\n"
        "- target_label (string or null): same as label_name (for redundancy).\n"
        "- reasoning (string): a short explanation of your logic.\n\n"
        "If the data is just descriptive (e.g., ID, name, population, location) and lacks a clear target to predict, you MUST set is_labeled: false, suggested_model_type: 'unsupervised', and problem_type: 'none'.\n\n"
        f"Dataset payload:\n{json_dumps_safe(payload, ensure_ascii=False)}"
    )

    try:
        raw = ""
        gemini_error: Exception | None = None

        if api_key and genai is not None:
            try:
                genai.configure(api_key=api_key)
                model = genai.GenerativeModel(_pick_gemini_model())
                response = model.generate_content(prompt)
                raw = (response.text or "").strip()
            except Exception as api_err:  # noqa: BLE001
                gemini_error = api_err
                print(f"!!! Gemini error in _analyze_with_gemini: {api_err}")
        else:
            gemini_error = ValueError("Gemini model is not configured")

        if not raw:
            try:
                raw = _generate_with_openrouter(
                    messages=[{"role": "user", "content": prompt}],
                    model_name=_pick_openrouter_model("OPENROUTER_ANALYSIS_MODEL", "OPENROUTER_MODEL"),
                )
                print("!!! Gemini failed; analysis generated via OpenRouter fallback.")
            except Exception as openrouter_err:  # noqa: BLE001
                raise ValueError(
                    f"Gemini analysis failed: {gemini_error}; OpenRouter fallback failed: {openrouter_err}"
                ) from openrouter_err
                
        parsed = _extract_json(raw)

        # Normalize expected shape
        result = {
            "is_labeled": bool(parsed.get("is_labeled", False)),
            "label_name": parsed.get("label_name"),
            "problem_type": str(parsed.get("problem_type", "none")).lower(),
            "suggested_model_type": str(parsed.get("suggested_model_type", "unsupervised")).lower(),
            "target_label": parsed.get("target_label") or parsed.get("label_name"),
            "reasoning": str(parsed.get("reasoning", "")),
        }

        if result["suggested_model_type"] not in {"supervised", "unsupervised", "timeseries"}:
            result["suggested_model_type"] = "supervised" if result["is_labeled"] else "unsupervised"
        if result["problem_type"] not in {"regression", "classification", "none"}:
            result["problem_type"] = "none"

        if result["suggested_model_type"] == "unsupervised":
            raw_subtype = parsed.get("unsupervised_subtype")
            if isinstance(raw_subtype, str) and raw_subtype.strip():
                result["unsupervised_subtype"] = raw_subtype.strip()
            else:
                result["unsupervised_subtype"] = _infer_unsupervised_subtype([str(c) for c in df.columns], result["reasoning"])
        else:
            result["unsupervised_subtype"] = None

        return result
    except Exception as e:
        import traceback
        traceback.print_exc()
        return _heuristic_analysis(df, error_msg=str(e))
