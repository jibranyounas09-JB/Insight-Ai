"""Helpers to serialize pandas/numpy values for JSON APIs."""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any

import numpy as np
import pandas as pd


def json_safe(value: Any) -> Any:
    """Recursively convert values to JSON-serializable Python types."""
    if value is None:
        return None

    if isinstance(value, pd.Timestamp):
        return value.isoformat()

    if isinstance(value, datetime):
        return value.isoformat()

    if isinstance(value, date):
        return value.isoformat()

    if isinstance(value, np.datetime64):
        if pd.isna(value):
            return None
        return pd.Timestamp(value).isoformat()

    if isinstance(value, np.generic):
        if isinstance(value, np.bool_):
            return bool(value)
        if isinstance(value, np.integer):
            return int(value)
        if isinstance(value, np.floating):
            return None if pd.isna(value) else float(value)
        return value.item()

    if isinstance(value, float) and pd.isna(value):
        return None

    if isinstance(value, dict):
        return {str(key): json_safe(item) for key, item in value.items()}

    if isinstance(value, (list, tuple, set)):
        return [json_safe(item) for item in value]

    return value


def json_dumps_safe(value: Any, **kwargs: Any) -> str:
    return json.dumps(json_safe(value), **kwargs)


def dataframe_to_records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Convert a DataFrame to JSON-safe row dicts."""
    if df.empty:
        return []

    normalized = df.copy()
    for col in normalized.columns:
        if pd.api.types.is_datetime64_any_dtype(normalized[col]):
            normalized[col] = pd.to_datetime(normalized[col], errors="coerce").dt.strftime(
                "%Y-%m-%d %H:%M:%S"
            )

    records: list[dict[str, Any]] = []
    for row in normalized.to_dict(orient="records"):
        records.append({str(key): json_safe(val) for key, val in row.items()})
    return records
