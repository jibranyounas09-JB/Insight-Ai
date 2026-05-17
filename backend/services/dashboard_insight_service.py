from __future__ import annotations
import json
import os
from typing import Any
import pandas as pd
from core.json_utils import dataframe_to_records, json_dumps_safe
from services.dashboard_utils import _series_to_numeric, _format_compact_number, _safe_dashboard_text, _extract_lines, _pick_metric_column, _pick_group_column, _to_compact_text
from services.model_inference_service import _is_classification_target
from llm_utils import _generate_with_openrouter, _pick_gemini_model, _pick_openrouter_model

try:
    import google.generativeai as genai
except Exception:
    genai = None


def _generate_llm_overview_and_insights(
    df: pd.DataFrame,
    best_model_info: str,
    dashboard_title: str,
) -> tuple[str, list[str]] | None:
    """Try Gemini → OpenRouter to generate overview + insight lines.
    Returns (overview_text, insight_lines) or None if both providers fail."""
    row_count = int(len(df))
    sample = df.sample(min(30, row_count), random_state=42).fillna('null') if row_count > 0 else df
    cols_info = {col: str(df[col].dtype) for col in df.columns}

    overview_prompt = (
        f"Write a 1-paragraph dashboard overview for data with these columns: {json.dumps(cols_info)}. "
        f"Sample: {json_dumps_safe(dataframe_to_records(sample)[:10])}\n\n"
        f"Instructions:\n"
        f"Describe what this dashboard tracks. Explain how the categorical dimensions relate to the numeric measures to reveal distributions, trends, and outliers.\n"
        f"CRITICAL: Do NOT mention row counts, averages, or column names directly. Focus purely on the business story and insights. Start with 'This dashboard surfaces...'\n\n"
        f"Return ONLY the paragraph text, no JSON, no markdown."
    )

    insights_prompt = (
        f"Write 6-8 bulleted business insights using this aggregated data: {json.dumps(cols_info)}\n\n"
        f"Sample data: {json_dumps_safe(dataframe_to_records(sample))}\n"
        f"Model context: {best_model_info}\n\n"
        f"Rules:\n"
        f"- No Basic Stats: Do NOT mention row counts, missing values, or global averages.\n"
        f"- Cross-Dimensions: Explain how specific categories relate to the numeric metrics.\n"
        f"- Extremes & Anomalies: Highlight the highest/lowest drivers and any data divergences.\n"
        f"- Be Specific: Always cite the specific names and exact numbers provided.\n\n"
        f"Return ONLY valid JSON with one key:\n"
        f'  {{"insights": ["line1", "line2", ...]}}\n'
        f"No markdown, no extra text."
    )

    overview_raw = ''
    insights_raw = ''

    try:
        api_key = os.getenv('GEMINI_API_KEY') or os.getenv('GOOGLE_API_KEY')
        if api_key and genai is not None:
            genai.configure(api_key=api_key)
            model = genai.GenerativeModel(_pick_gemini_model())
            
            resp_overview = model.generate_content(overview_prompt)
            overview_raw = (resp_overview.text or '').strip()
            
            resp_insights = model.generate_content(insights_prompt)
            insights_raw = (resp_insights.text or '').strip()
    except Exception as exc:
        print(f'LLM overview/insights Gemini error: {exc}')

    if not overview_raw or not insights_raw:
        try:
            if not overview_raw:
                overview_raw = _generate_with_openrouter(
                    messages=[{'role': 'user', 'content': overview_prompt}],
                    model_name=_pick_openrouter_model('OPENROUTER_DASHBOARD_MODEL', 'OPENROUTER_MODEL'),
                )
            if not insights_raw:
                insights_raw = _generate_with_openrouter(
                    messages=[{'role': 'user', 'content': insights_prompt}],
                    model_name=_pick_openrouter_model('OPENROUTER_DASHBOARD_MODEL', 'OPENROUTER_MODEL'),
                )
        except Exception as exc:
            print(f'LLM overview/insights OpenRouter error: {exc}')

    if not overview_raw or not insights_raw:
        return None

    overview = _to_compact_text(overview_raw)

    if insights_raw.startswith('```'):
        insights_raw = insights_raw.split('```')[1]
        if insights_raw.startswith('json'):
            insights_raw = insights_raw[4:]
        insights_raw = insights_raw.strip()

    try:
        parsed = json.loads(insights_raw)
        insights = [_to_compact_text(str(line)) for line in (parsed.get('insights') or []) if _to_compact_text(str(line))]
        if len(overview) >= 60 and len(insights) >= 3:
            return overview, insights[:8]
    except Exception as exc:
        print(f'LLM overview/insights JSON parse error: {exc}')

    return None

def _build_explanatory_content(df: pd.DataFrame, best_model_info: str) -> tuple[str, list[str]]:
    row_count = int(len(df))
    col_count = int(len(df.columns))
    numeric_columns: list[str] = []
    for col in df.columns:
        numeric_ratio = float(_series_to_numeric(df[col]).notna().mean()) if row_count > 0 else 0.0
        if numeric_ratio >= 0.7:
            numeric_columns.append(col)
    categorical_columns = [c for c in df.columns if c not in numeric_columns]
    metric_col = _pick_metric_column(numeric_columns)
    group_col = _pick_group_column(df, categorical_columns)
    total_cells = max(row_count * max(col_count, 1), 1)
    non_missing_pct = 100.0 * (1.0 - float(df.isna().sum().sum()) / total_cells)
    overview_parts = [f'This dashboard summarizes {row_count:,} records across {col_count} columns from your uploaded dataset.']
    insights: list[str] = [f'Dataset profile: {row_count:,} rows and {col_count} columns, with approximately {non_missing_pct:.1f}% non-missing values.']
    metric_series = None
    if metric_col:
        metric_series = _series_to_numeric(df[metric_col]).dropna()
    if metric_col and metric_series is not None and (not metric_series.empty):
        metric_total = float(metric_series.sum())
        metric_mean = float(metric_series.mean())
        metric_median = float(metric_series.median())
        metric_label = metric_col.replace('_', ' ')
        overview_parts.append(f'The primary numeric measure, {metric_label}, totals about {_format_compact_number(metric_total)} with an average of {_format_compact_number(metric_mean)} per record.')
        insights.append(f'{metric_label.title()} totals around {_format_compact_number(metric_total)}; average is {_format_compact_number(metric_mean)} and median is {_format_compact_number(metric_median)}.')
    if group_col and metric_col and (metric_series is not None) and (not metric_series.empty):
        grouped_df = df[[group_col, metric_col]].copy()
        grouped_df[metric_col] = _series_to_numeric(grouped_df[metric_col])
        grouped_df = grouped_df.dropna(subset=[group_col, metric_col])
        if not grouped_df.empty:
            grouped = grouped_df.groupby(group_col)[metric_col].sum().sort_values(ascending=False)
            if not grouped.empty:
                top_name = str(grouped.index[0])
                top_value = float(grouped.iloc[0])
                grouped_total = float(grouped.sum())
                share = 100.0 * top_value / grouped_total if grouped_total else 0.0
                group_label = group_col.replace('_', ' ')
                overview_parts.append(f"Within {group_label}, the largest contributor is {top_name}, accounting for roughly {share:.1f}% of grouped {metric_col.replace('_', ' ')}.")
                insights.append(f"Top {group_label} segment is {top_name} at about {_format_compact_number(top_value)} ({share:.1f}% share of grouped {metric_col.replace('_', ' ')}).")
                if len(grouped) > 1:
                    second_name = str(grouped.index[1])
                    second_value = float(grouped.iloc[1])
                    insights.append(f'Second strongest {group_label} segment is {second_name} with approximately {_format_compact_number(second_value)}.')
    elif group_col:
        value_counts = df[group_col].astype(str).value_counts(dropna=True)
        if not value_counts.empty:
            top_name = str(value_counts.index[0])
            top_count = int(value_counts.iloc[0])
            share = 100.0 * float(top_count) / max(int(value_counts.sum()), 1)
            group_label = group_col.replace('_', ' ')
            overview_parts.append(f'The most common {group_label} category is {top_name}, representing about {share:.1f}% of records.')
            insights.append(f'Most frequent {group_label} category is {top_name} with {top_count:,} rows ({share:.1f}% share).')
    if best_model_info and best_model_info != 'No specific model trained yet.':
        overview_parts.append(f'Model context: {best_model_info}')
        insights.append(best_model_info)
    else:
        fallback_model_note = 'No trained model context was available, so insights are generated directly from the uploaded dataset profile.'
        overview_parts.append(fallback_model_note)
        insights.append(fallback_model_note)
    while len(insights) < 4:
        insights.append('This explanatory summary is generated from the current uploaded dataset and refreshed on each dashboard generation.')
    overview_text = ' '.join((part for part in overview_parts if part))
    return (overview_text, insights[:8])


def _ensure_explanatory_widgets(widgets: list[dict[str, Any]], df: pd.DataFrame, best_model_info: str, dashboard_title: str) -> list[dict[str, Any]]:
    normalized_widgets: list[dict[str, Any]] = []
    seen_overview = False
    for widget in widgets:
        if not isinstance(widget, dict):
            continue
        widget_type = _to_compact_text(widget.get('type')).lower()
        if widget_type == 'brand_insights':
            continue
        if widget_type == 'overview_text':
            if seen_overview:
                continue
            seen_overview = True
        normalized_widgets.append(widget)
    fallback_overview, fallback_insights = _build_explanatory_content(df, best_model_info)
    llm_result = _generate_llm_overview_and_insights(df, best_model_info, dashboard_title)
    llm_overview = llm_result[0] if llm_result else None
    llm_insights = llm_result[1] if llm_result else None
    resolved_title = _safe_dashboard_text(_to_compact_text(dashboard_title) or 'Dashboard')

    def _extract_explanation(widget: dict[str, Any]) -> str:
        explanation = widget.get('explanation')
        if isinstance(explanation, str) and explanation.strip():
            return explanation
        payload = widget.get('payload')
        if isinstance(payload, dict):
            payload_text = payload.get('text')
            if isinstance(payload_text, str):
                return payload_text
        return ''
    title_idx = next((i for i, w in enumerate(normalized_widgets) if w.get('type') == 'title_widget'), -1)
    if title_idx < 0:
        normalized_widgets.insert(0, {'type': 'title_widget', 'title': resolved_title, 'size': 'full', 'explanation': _safe_dashboard_text('Dashboard generated from the uploaded dataset.')})
        title_idx = 0
    else:
        title_widget = normalized_widgets[title_idx]
        title_widget['title'] = resolved_title
        title_widget['size'] = 'full'
    insert_after_title = title_idx + 1 if title_idx >= 0 else 0
    overview_idx = next((i for i, w in enumerate(normalized_widgets) if w.get('type') == 'overview_text'), None)
    if overview_idx is None:
        overview_text_to_use = _safe_dashboard_text(llm_overview or fallback_overview)
        overview_widget = {'type': 'overview_text', 'title': 'Overview', 'size': 'full', 'explanation': overview_text_to_use, 'payload': {'text': overview_text_to_use}}
        normalized_widgets.insert(insert_after_title, overview_widget)
        overview_idx = insert_after_title
    else:
        overview_widget = normalized_widgets[overview_idx]
        if overview_idx != insert_after_title:
            normalized_widgets.pop(overview_idx)
            normalized_widgets.insert(insert_after_title, overview_widget)
            overview_idx = insert_after_title
        overview_text = _to_compact_text(_extract_explanation(overview_widget))
        if len(overview_text) < 60:
            overview_text = llm_overview or fallback_overview
        overview_text = _safe_dashboard_text(overview_text)
        overview_widget['title'] = 'Overview'
        overview_widget['size'] = 'full'
        overview_widget['explanation'] = overview_text
        overview_widget['payload'] = {'text': overview_text}
    insights_idx = next((i for i, w in enumerate(normalized_widgets) if w.get('type') == 'insights_table'), None)
    if insights_idx is None:
        insert_idx = min(overview_idx + 1, len(normalized_widgets))
        insights_to_use = llm_insights or fallback_insights
        insights_widget = {'type': 'insights_table', 'title': 'Overall Insights', 'size': 'full', 'explanation': '\n'.join((_safe_dashboard_text(line) for line in insights_to_use))}
        normalized_widgets.insert(insert_idx, insights_widget)
        insights_idx = insert_idx
    else:
        insights_widget = normalized_widgets[insights_idx]
        insight_lines = _extract_lines(_extract_explanation(insights_widget))
        if len(insight_lines) < 3:
            insight_lines = llm_insights or fallback_insights
        safe_lines = [_safe_dashboard_text(line) for line in insight_lines if _to_compact_text(line)]
        insights_widget['type'] = 'insights_table'
        insights_widget['title'] = 'Overall Insights'
        insights_widget['size'] = 'full'
        insights_widget['explanation'] = '\n'.join(safe_lines[:8])
    return normalized_widgets


def _build_full_dataset_analysis(df: pd.DataFrame, target_col: str | None, selected_models: list[str]) -> str:
    rows, cols = df.shape
    total_cells = max(rows * cols, 1)
    missing_cells = int(df.isna().sum().sum())
    missing_pct = missing_cells / total_cells * 100.0
    lines = [f'Dataset analysis summary: {rows:,} rows and {cols} columns.']
    lines.append(f'Missing values: {missing_cells:,} cells ({missing_pct:.2f}% of dataset).')
    numeric_cols = df.select_dtypes(include=['number']).columns.tolist()
    if numeric_cols:
        focus = [col for col in numeric_cols if 'id' not in col.lower()][:3] or numeric_cols[:3]
        for col in focus:
            series = pd.to_numeric(df[col], errors='coerce').dropna()
            if series.empty:
                continue
            lines.append(f'{col}: mean {series.mean():,.2f}, min {series.min():,.2f}, max {series.max():,.2f}.')
    categorical_cols = [col for col in df.columns if col not in numeric_cols]
    if categorical_cols:
        focus_cat = [col for col in categorical_cols if df[col].astype(str).nunique(dropna=True) <= 30][:2]
        for col in focus_cat:
            top_values = df[col].astype(str).value_counts(dropna=True).head(3)
            if top_values.empty:
                continue
            top_text = ', '.join((f'{label} ({int(count)})' for label, count in top_values.items()))
            lines.append(f'Top {col} groups: {top_text}.')
    if target_col and target_col in df.columns:
        target_series = df[target_col]
        target_non_null = target_series.dropna()
        if not target_non_null.empty:
            if _is_classification_target(target_non_null):
                distribution = target_non_null.astype(str).value_counts(normalize=True).head(5)
                dist_text = ', '.join((f'{label}: {pct * 100:.1f}%' for label, pct in distribution.items()))
                lines.append(f'Target distribution ({target_col}): {dist_text}.')
            else:
                target_numeric = pd.to_numeric(target_non_null, errors='coerce').dropna()
                if not target_numeric.empty:
                    lines.append(f'Target summary ({target_col}): mean {target_numeric.mean():,.2f}, std {target_numeric.std():,.2f}.')
    if selected_models:
        lines.append(f"Selected model context: {', '.join(selected_models)}.")
    return '\n'.join(lines[:8])
