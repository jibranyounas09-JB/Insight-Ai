import re
from pathlib import Path

import chardet
import pandas as pd

from schemas import CleaningSummary
import difflib

def _resolve_col(df: pd.DataFrame, target: str) -> str | None:
    target_clean = str(target).lower().replace(" ", "")
    for col in df.columns:
        if str(col).lower().replace(" ", "") == target_clean:
            return col
    
    matches = difflib.get_close_matches(target, [str(c) for c in df.columns], n=1, cutoff=0.8)
    return matches[0] if matches else None


def _detect_encoding(file_path: Path) -> str:
    with file_path.open("rb") as handle:
        raw = handle.read(65536)
    guess = chardet.detect(raw)
    return guess.get("encoding") or "utf-8"


def _read_dataframe(file_path: Path) -> pd.DataFrame:
    ext = file_path.suffix.lower()
    if ext == ".csv":
        encoding = _detect_encoding(file_path)
        return pd.read_csv(file_path, encoding=encoding)
    if ext in {".xlsx", ".xls"}:
        return pd.read_excel(file_path)
    if ext == ".json":
        with file_path.open("r", encoding="utf-8", errors="replace") as handle:
            sample = handle.read(4096)
        if sample.strip().startswith("["):
            return pd.read_json(file_path)
        return pd.read_json(file_path, lines=True)
    raise ValueError("Unsupported file format")


def _normalize_headers(df: pd.DataFrame) -> pd.DataFrame:
    df.columns = [
        re.sub(r"_+", "_", re.sub(r"[^a-zA-Z0-9]+", "_", str(col).strip().lower())).strip("_") or f"column_{i}"
        for i, col in enumerate(df.columns)
    ]
    return df


def _standardize_currency_columns(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    standardized: list[str] = []
    currency_pattern = re.compile(r"[$₹€,]")

    for col in df.columns:
        if df[col].dtype != "object":
            continue
        series = df[col].astype(str)
        hit_rate = series.str.contains(currency_pattern, regex=True, na=False).mean()
        if hit_rate < 0.2:
            continue
        cleaned = (
            series.str.replace(r"[$₹€,]", "", regex=True)
            .str.replace(r"\s", "", regex=True)
            .str.replace(r"\((.*)\)", r"-\1", regex=True)
        )
        numeric = pd.to_numeric(cleaned, errors="coerce")
        if numeric.notna().mean() > 0.6:
            df[col] = numeric
            standardized.append(col)

    return df, standardized


def _standardize_dates(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    date_cols: list[str] = []

    for col in df.columns:
        if df[col].dtype != "object":
            continue

        likely_date_name = any(token in col.lower() for token in ["date", "time", "month", "year"])
        parsed = pd.to_datetime(df[col], errors="coerce", utc=False)
        parse_rate = parsed.notna().mean()

        if likely_date_name or parse_rate > 0.8:
            df[col] = parsed.dt.strftime("%Y-%m-%d")
            df[col] = df[col].fillna("")
            date_cols.append(col)

    return df, date_cols


def _trim_text(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    text_cols: list[str] = []
    for col in df.columns:
        if df[col].dtype == "object":
            before = df[col].copy()
            df[col] = df[col].astype(str).str.strip()
            if not before.equals(df[col]):
                text_cols.append(col)
    return df, text_cols


def _clean_dataframe(df: pd.DataFrame) -> tuple[pd.DataFrame, CleaningSummary]:
    summary = CleaningSummary(rows_processed=len(df), columns_detected=len(df.columns))

    # Step 1: normalize headers and text
    df = _normalize_headers(df)
    df, text_trimmed = _trim_text(df)
    summary.text_columns_trimmed = text_trimmed

    # Step 2: duplicates
    before_dupes = len(df)
    df = df.drop_duplicates().reset_index(drop=True)
    summary.duplicates_removed = before_dupes - len(df)

    # Step 3: currency and date standardization
    df, standardized_numeric = _standardize_currency_columns(df)
    summary.numeric_columns_standardized = standardized_numeric

    df, date_cols = _standardize_dates(df)
    summary.date_columns_standardized = date_cols

    # Step 4: drop sparse columns + fill missing values
    nulls_filled = 0
    dropped_cols: list[str] = []

    for col in list(df.columns):
        null_ratio = float(df[col].isna().mean())
        if null_ratio > 0.6:
            dropped_cols.append(col)
            df = df.drop(columns=[col])

    for col in df.columns:
        null_count = int(df[col].isna().sum())
        if null_count == 0:
            continue

        if pd.api.types.is_numeric_dtype(df[col]):
            fill_value = float(df[col].median()) if not pd.isna(df[col].median()) else float(df[col].mean())
            df[col] = df[col].fillna(fill_value)
        else:
            mode = df[col].mode(dropna=True)
            fill_value = mode.iloc[0] if not mode.empty else "Unknown"
            df[col] = df[col].fillna(fill_value)

        nulls_filled += null_count

    summary.columns_dropped = dropped_cols
    summary.nulls_filled = nulls_filled

    # Step 5: outlier flags (domain heuristic)
    outlier_flags: dict[str, int] = {}
    for col in df.columns:
        if not pd.api.types.is_numeric_dtype(df[col]):
            continue
        if any(token in col.lower() for token in ["price", "amount", "cost", "revenue", "income"]):
            negatives = int((df[col] < 0).sum())
            if negatives > 0:
                outlier_flags[col] = negatives
    summary.outliers_flagged = outlier_flags
    summary.column_names = [str(c) for c in df.columns]

    summary.message = (
        f"I found {summary.columns_detected} columns. Removed {summary.duplicates_removed} duplicate rows, "
        f"filled {summary.nulls_filled} null values, and dropped {len(summary.columns_dropped)} sparse columns."
    )

    return df, summary
