from __future__ import annotations
from typing import Any
import pandas as pd
from schemas import JobRecord
from services.dashboard_utils import _find_column_by_candidates, _to_compact_text

def _infer_target_column(df: pd.DataFrame, job: JobRecord | None) -> str | None:
    inferred: list[str] = []
    if job and job.summary and isinstance(job.summary.gemini_analysis, dict):
        target_from_summary = _to_compact_text(job.summary.gemini_analysis.get('target_label'))
        if target_from_summary:
            inferred.append(target_from_summary)
    inferred.extend(['target', 'label', 'class', 'survived', 'price_range', 'churn'])
    return _find_column_by_candidates(df, inferred)


def _is_classification_target(series: pd.Series) -> bool:
    non_null = series.dropna()
    if non_null.empty:
        return False
    if not pd.api.types.is_numeric_dtype(non_null):
        return True
    unique_count = int(non_null.nunique())
    row_count = int(non_null.shape[0])
    if unique_count <= 20:
        return True
    if row_count > 0 and unique_count / row_count < 0.05:
        return True
    return False


def _prepare_supervised_data(df: pd.DataFrame, target_col: str) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series, list[str], list[str]] | None:
    if target_col not in df.columns:
        return None
    working = df.copy()
    working = working.dropna(subset=[target_col])
    if working.empty:
        return None
    feature_df = working.drop(columns=[target_col])
    numeric_features = feature_df.select_dtypes(include=['number']).columns.tolist()
    categorical_features = []
    for col in feature_df.columns:
        if col in numeric_features:
            continue
        if feature_df[col].astype(str).nunique(dropna=True) <= 150:
            categorical_features.append(col)
    selected_features = numeric_features + categorical_features
    if not selected_features:
        return None
    X = feature_df[selected_features]
    y = working[target_col]
    return (working, X, y, numeric_features, categorical_features)


def _pick_supervised_estimator(model_name: str, is_classification: bool):
    from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
    from sklearn.linear_model import Lasso, LinearRegression, LogisticRegression, Ridge
    from sklearn.naive_bayes import GaussianNB
    from sklearn.neighbors import KNeighborsClassifier
    from sklearn.svm import SVC
    from sklearn.tree import DecisionTreeRegressor
    key = _to_compact_text(model_name).lower()
    if is_classification:
        if 'logistic' in key:
            return LogisticRegression(max_iter=500, random_state=42)
        if 'naive bayes' in key:
            return GaussianNB()
        if 'knn' in key or 'nearest' in key:
            return KNeighborsClassifier(n_neighbors=7)
        if 'svm' in key or 'support vector' in key:
            return SVC(probability=True, random_state=42)
        if 'xgboost' in key or 'lightgbm' in key:
            from sklearn.ensemble import HistGradientBoostingClassifier
            return HistGradientBoostingClassifier(max_iter=80, random_state=42)
        if 'random forest' in key:
            return RandomForestClassifier(n_estimators=120, random_state=42, n_jobs=-1)
        return LogisticRegression(max_iter=500, random_state=42)
    if 'linear regression' in key:
        return LinearRegression()
    if 'ridge' in key or 'lasso' in key:
        return Ridge(alpha=1.0)
    if 'decision tree' in key:
        return DecisionTreeRegressor(max_depth=8, random_state=42)
    if 'random forest' in key:
        return RandomForestRegressor(n_estimators=120, random_state=42, n_jobs=-1)
    return LinearRegression()


def _coerce_binary_series(series: pd.Series) -> pd.Series:
    numeric = pd.to_numeric(series, errors='coerce')
    if not numeric.dropna().empty:
        uniq = set((float(v) for v in numeric.dropna().unique()))
        if uniq.issubset({0.0, 1.0}):
            return numeric
    text_map = {'1': 1.0, '0': 0.0, 'yes': 1.0, 'no': 0.0, 'true': 1.0, 'false': 0.0, 'survived': 1.0, 'dead': 0.0, 'alive': 1.0, 'y': 1.0, 'n': 0.0}
    mapped = series.astype(str).str.strip().str.lower().map(text_map)
    return mapped
