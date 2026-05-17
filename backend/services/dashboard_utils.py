from __future__ import annotations
import html
import re
import uuid
from pathlib import Path
from typing import Any
import pandas as pd
from fastapi import HTTPException
from core import OUTPUT_DIR, jobs, SHARE_DIR
from llm_utils import _to_compact_text


def _get_state_item(state_map: dict[Any, Any], widget_id: int) -> Any:
    if widget_id in state_map:
        return state_map[widget_id]
    return state_map.get(str(widget_id))


def _as_int_or_none(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None

def _series_to_numeric(series: pd.Series) -> pd.Series:
    if pd.api.types.is_numeric_dtype(series):
        return pd.to_numeric(series, errors='coerce')
    cleaned = series.astype(str).str.replace('[$,₹€]', '', regex=True)
    return pd.to_numeric(cleaned, errors='coerce')


def _format_compact_number(value: float) -> str:
    if pd.isna(value):
        return '0'
    number = float(value)
    magnitude = abs(number)
    if magnitude >= 1000000000:
        return f'{number / 1000000000:.2f}B'
    if magnitude >= 1000000:
        return f'{number / 1000000:.2f}M'
    if magnitude >= 1000:
        return f'{number / 1000:.1f}K'
    if number.is_integer():
        return f'{int(number):,}'
    return f'{number:,.2f}'.rstrip('0').rstrip('.')


def _strip_bullet_prefix(line: str) -> str:
    return re.sub('^[\\s\\-*\\d\\.)]+', '', line).strip()


def _extract_lines(value: Any) -> list[str]:
    text = _to_compact_text(value)
    if not text:
        return []
    lines = [_strip_bullet_prefix(line) for line in text.split('\n')]
    lines = [line for line in lines if line]
    if lines:
        return lines
    return [s.strip() for s in re.split('(?<=[.!?])\\s+', text) if s.strip()]


def _safe_dashboard_text(value: str) -> str:
    return html.escape(_to_compact_text(value), quote=False)


def _normalize_chart_type(chart_type: str | None) -> str:
    token = (chart_type or '').strip().lower()
    mapping = {'bar': 'bar_chart', 'bar_chart': 'bar_chart', 'column': 'column_chart', 'column_chart': 'column_chart', 'line': 'line_chart', 'line_chart': 'line_chart', 'area': 'area_chart', 'area_chart': 'area_chart', 'pie': 'pie_chart', 'pie_chart': 'pie_chart', 'donut': 'donut_chart', 'donut_chart': 'donut_chart', 'treemap': 'treemap_chart', 'treemap_chart': 'treemap_chart', 'map': 'map_chart', 'map_chart': 'map_chart', 'scatter': 'scatter_plot', 'scatter_plot': 'scatter_plot', 'waterfall': 'waterfall_chart', 'waterfall_chart': 'waterfall_chart', 'funnel': 'funnel_chart', 'funnel_chart': 'funnel_chart', 'gauge': 'gauge_chart', 'gauge_chart': 'gauge_chart', 'matrix': 'matrix_chart', 'matrix_chart': 'matrix_chart', 'ribbon': 'ribbon_chart', 'ribbon_chart': 'ribbon_chart', 'decomposition': 'decomposition_tree', 'decomposition_tree': 'decomposition_tree', 'data_table': 'data_table', 'table': 'data_table', 'stat_card': 'stat_card', 'kpi': 'stat_card'}
    return mapping.get(token, 'bar_chart')


def _to_dynamic_chart_type(chart_type: str) -> str:
    normalized = _normalize_chart_type(chart_type)
    mapping = {'bar_chart': 'bar', 'column_chart': 'column', 'line_chart': 'line', 'area_chart': 'area', 'pie_chart': 'pie', 'donut_chart': 'donut', 'treemap_chart': 'treemap', 'map_chart': 'map', 'scatter_plot': 'scatter', 'waterfall_chart': 'waterfall', 'funnel_chart': 'funnel', 'gauge_chart': 'gauge', 'matrix_chart': 'matrix', 'ribbon_chart': 'ribbon', 'decomposition_tree': 'decomposition', 'data_table': 'bar', 'stat_card': 'bar'}
    return mapping.get(normalized, 'bar')


def _analysis_label(column_count: int) -> str:
    if column_count <= 1:
        return 'univariate'
    if column_count == 2:
        return 'bivariate'
    return 'multivariate'


def _pick_metric_column(numeric_columns: list[str]) -> str | None:
    if not numeric_columns:
        return None
    preferred_tokens = ['revenue', 'sales', 'amount', 'price', 'profit', 'income', 'value', 'total', 'cost', 'units']
    for token in preferred_tokens:
        for col in numeric_columns:
            if token in col.lower():
                return col
    return numeric_columns[0]


def _pick_group_column(df: pd.DataFrame, categorical_columns: list[str]) -> str | None:
    if not categorical_columns:
        return None
    usable = []
    for col in categorical_columns:
        unique_count = int(df[col].nunique(dropna=True))
        if 2 <= unique_count <= 40:
            usable.append((unique_count, col))
    if not usable:
        return categorical_columns[0]
    usable.sort(key=lambda item: item[0])
    return usable[0][1]


def get_dataset_path(job_id: str) -> Any:
    normalized_job_id = _to_compact_text(job_id)
    if normalized_job_id.lower() == 'latest':
        outputs = sorted(OUTPUT_DIR.glob('*.csv'), key=lambda p: p.stat().st_mtime, reverse=True)
        if outputs:
            return outputs[0]
        return None
    if not normalized_job_id:
        return None

    def _find_cleaned_output_for_job_id(target_job_id: str) -> Any:
        matches = sorted(OUTPUT_DIR.glob(f'*_{target_job_id}_cleaned.csv'), key=lambda p: p.stat().st_mtime, reverse=True)
        if matches:
            return matches[0]
        return None
    job = jobs.get(normalized_job_id)
    if job and job.cleaned_filename:
        candidate = OUTPUT_DIR / job.cleaned_filename
        if candidate.exists():
            return candidate
    disk_candidate = _find_cleaned_output_for_job_id(normalized_job_id)
    if disk_candidate:
        return disk_candidate
    return None


def _find_column_by_candidates(df: pd.DataFrame, candidates: list[str]) -> str | None:
    lowered_map = {str(col).strip().lower(): str(col) for col in df.columns}
    for candidate in candidates:
        key = candidate.strip().lower()
        if key in lowered_map:
            return lowered_map[key]
    normalized_map = {re.sub('[^a-z0-9]+', '', str(col).strip().lower()): str(col) for col in df.columns}
    for candidate in candidates:
        key = re.sub('[^a-z0-9]+', '', candidate.strip().lower())
        if key in normalized_map:
            return normalized_map[key]
    return None


def _resolve_column_case_insensitive(df: pd.DataFrame, requested: str | None) -> str | None:
    key = _to_compact_text(str(requested or ''))
    if not key:
        return None
    key_lower = key.lower()
    for col in df.columns:
        if str(col).lower() == key_lower:
            return col
    return None


def _normalize_token(value: str) -> str:
    token = value.strip().lower()
    if token.endswith('ies') and len(token) > 4:
        token = token[:-3] + 'y'
    elif token.endswith('s') and len(token) > 3:
        token = token[:-1]
    return token


def _tokenize_identifier(value: str) -> list[str]:
    raw = re.split('[^a-z0-9]+', value.lower())
    return [_normalize_token(token) for token in raw if token]


def _resolve_column_semantic(df: pd.DataFrame, requested: str | None, widget_title: str | None=None) -> str | None:
    direct = _resolve_column_case_insensitive(df, requested)
    if direct:
        return direct
    requested_text = _to_compact_text(str(requested or ''))
    title_text = _to_compact_text(str(widget_title or ''))
    if not requested_text and (not title_text):
        return None
    stop_words = {'chart', 'graph', 'widget', 'distribution', 'breakdown', 'comparison', 'trend', 'insight', 'show', 'tell', 'mean', 'by', 'of', 'the', 'data', 'value', 'values', 'total', 'count', 'category', 'categories', 'device'}
    requested_tokens = [token for token in _tokenize_identifier(requested_text) if token not in stop_words]
    title_tokens = [token for token in _tokenize_identifier(title_text) if token not in stop_words]
    target_tokens = list(dict.fromkeys(requested_tokens + title_tokens))
    if not target_tokens:
        return None
    best_column: str | None = None
    best_score = 0.0
    for column in df.columns:
        column_name = str(column)
        column_tokens = [token for token in _tokenize_identifier(column_name) if token not in stop_words]
        if not column_tokens:
            continue
        overlap = len(set(target_tokens) & set(column_tokens))
        score = overlap / max(len(set(target_tokens)), 1)
        lowered = column_name.lower()
        if lowered in {'id', 'index'} or lowered.endswith('_id'):
            score -= 0.35
        if score > best_score:
            best_score = score
            best_column = column_name
    if best_column and best_score >= 0.4:
        return best_column
    return None


def _to_float_or_none(value: Any) -> float | None:
    try:
        as_float = float(value)
    except Exception:
        return None
    if pd.isna(as_float):
        return None
    return as_float


def _fmt_metric(value: float) -> str:
    rounded = round(value)
    if abs(value - rounded) < 1e-09:
        return f'{int(rounded):,}'
    return f'{value:,.2f}'


def _share_file_path(share_id: str) -> Path:
    try:
        normalized = str(uuid.UUID(str(share_id).strip()))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid share id") from exc
    return SHARE_DIR / f"{normalized}.json"


def _is_generic_dashboard_title(value: str | None) -> bool:
    normalized = _to_compact_text(value or "").lower()
    return normalized in {"dashboard", "my dashboard", "new dashboard", "untitled", "untitled dashboard"}


def _extract_title_from_widgets(widgets: list[dict[str, Any]]) -> str:
    for widget in widgets:
        if _to_compact_text(widget.get("type") or "").lower() != "title_widget":
            continue
        title = _to_compact_text(widget.get("title") or "")
        if title:
            return title
    return ""


def _build_widgets_from_dashboard_state(state: dict[str, Any]) -> list[dict[str, Any]]:
    raw_widgets = state.get("widgetConfigs")
    if not isinstance(raw_widgets, list):
        return []

    raw_order = state.get("widgetOrder")
    order = [item for item in raw_order if isinstance(item, int)] if isinstance(raw_order, list) else []

    raw_layouts = state.get("widgetLayouts")
    layouts = raw_layouts if isinstance(raw_layouts, dict) else {}

    raw_heights = state.get("widgetHeights")
    heights = raw_heights if isinstance(raw_heights, dict) else {}

    raw_styles = state.get("blockStyles")
    styles = raw_styles if isinstance(raw_styles, dict) else {}

    raw_overrides = state.get("presentationInsightOverrides")
    insight_overrides = raw_overrides if isinstance(raw_overrides, dict) else {}

    raw_images = state.get("widgetImages")
    widget_images = raw_images if isinstance(raw_images, dict) else {}

    widgets_by_id: dict[int, dict[str, Any]] = {}
    for item in raw_widgets:
        if not isinstance(item, dict):
            continue

        widget_id = item.get("id")
        if not isinstance(widget_id, int):
            continue

        payload = item.get("payload")
        if payload is None:
            payload = {}
        elif not isinstance(payload, (dict, list)):
            payload = {"value": _to_compact_text(str(payload))}

        widget: dict[str, Any] = {
            "id": widget_id,
            "type": _to_compact_text(item.get("type") or "widget") or "widget",
            "title": _to_compact_text(item.get("title") or "") or None,
            "size": item.get("size"),
            "explanation": _to_compact_text(item.get("explanation") or "") or None,
            "payload": payload,
        }

        widget_style = item.get("style")
        if isinstance(widget_style, dict) and widget_style:
            widget["style"] = widget_style
        else:
            style_from_state = _get_state_item(styles, widget_id)
            if isinstance(style_from_state, dict) and style_from_state:
                widget["style"] = style_from_state

        layout_from_state = _get_state_item(layouts, widget_id)
        if isinstance(layout_from_state, dict):
            layout_x = _as_int_or_none(layout_from_state.get("x"))
            layout_y = _as_int_or_none(layout_from_state.get("y"))
            layout_w = _as_int_or_none(layout_from_state.get("w"))
            layout_h = _as_int_or_none(layout_from_state.get("h"))
            if None not in {layout_x, layout_y, layout_w, layout_h}:
                widget["layoutX"] = max(0, int(layout_x))
                widget["layoutY"] = max(0, int(layout_y))
                widget["layoutW"] = max(1, int(layout_w))
                widget["layoutH"] = max(1, int(layout_h))

        height_px = _as_int_or_none(_get_state_item(heights, widget_id))
        if isinstance(height_px, int) and height_px > 0:
            widget["heightPx"] = int(height_px)

        override_from_state = _get_state_item(insight_overrides, widget_id)
        if isinstance(override_from_state, list):
            normalized_override = [
                _to_compact_text(str(entry))
                for entry in override_from_state
                if _to_compact_text(str(entry))
            ]
            if normalized_override:
                widget["insightOverride"] = normalized_override

        image_from_state = _to_compact_text(_get_state_item(widget_images, widget_id) or "")
        if image_from_state:
            widget["imageUrl"] = image_from_state

        widgets_by_id[widget_id] = widget

    if not widgets_by_id:
        return []

    ordered_ids: list[int] = []
    for widget_id in order:
        if widget_id in widgets_by_id and widget_id not in ordered_ids:
            ordered_ids.append(widget_id)

    for widget_id in widgets_by_id.keys():
        if widget_id not in ordered_ids:
            ordered_ids.append(widget_id)

    return [widgets_by_id[widget_id] for widget_id in ordered_ids]
