from __future__ import annotations
import re
import warnings
from typing import Any
import pandas as pd
from core.json_utils import dataframe_to_records
from services.dashboard_utils import _normalize_chart_type, _to_dynamic_chart_type, _series_to_numeric, _to_compact_text

def _score_columns_from_prompt(prompt: str, columns: list[str]) -> list[str]:
    text = (prompt or '').lower().strip()
    if not text:
        return []
    tokens = [tok for tok in re.findall('[a-zA-Z0-9_]+', text) if len(tok) >= 3]
    if not tokens:
        return []
    scored: list[tuple[int, str]] = []
    for col in columns:
        col_text = col.lower()
        score = 0
        for tok in tokens:
            if tok in col_text:
                score += max(2, len(tok) // 2)
        if score > 0:
            scored.append((score, col))
    scored.sort(key=lambda item: item[0], reverse=True)
    return [col for _, col in scored[:4]]


def _pick_chart_type_from_prompt(prompt: str, requested_chart_type: str | None) -> str:
    if requested_chart_type:
        return _normalize_chart_type(requested_chart_type)
    text = (prompt or '').lower()
    if any((k in text for k in ['waterfall', 'bridge chart', 'variance bridge'])):
        return 'waterfall_chart'
    if any((k in text for k in ['funnel', 'conversion'])):
        return 'funnel_chart'
    if any((k in text for k in ['gauge', 'speedometer', 'meter'])):
        return 'gauge_chart'
    if any((k in text for k in ['treemap', 'tree map'])):
        return 'treemap_chart'
    if any((k in text for k in ['matrix', 'heat table'])):
        return 'matrix_chart'
    if any((k in text for k in ['ribbon', 'stacked area by group'])):
        return 'ribbon_chart'
    if any((k in text for k in ['decomposition', 'drilldown tree', 'drill-down tree'])):
        return 'decomposition_tree'
    if any((k in text for k in ['map', 'geo', 'latitude', 'longitude'])):
        return 'map_chart'
    if any((k in text for k in ['correlation', 'relationship', 'vs', 'versus', 'impact'])):
        return 'scatter_plot'
    if any((k in text for k in ['trend', 'timeline', 'over time', 'monthly', 'yearly', 'daily'])):
        return 'line_chart'
    if any((k in text for k in ['share', 'distribution', 'proportion', 'percentage', 'composition'])):
        return 'pie_chart'
    if any((k in text for k in ['table', 'tabular'])):
        return 'data_table'
    if any((k in text for k in ['kpi', 'single value', 'headline metric'])):
        return 'stat_card'
    return 'bar_chart'


def _column_kind(df: pd.DataFrame, column: str) -> str:
    series = df[column]
    if pd.api.types.is_numeric_dtype(series):
        return 'numeric'
    if any((token in column.lower() for token in ['date', 'time', 'month', 'year'])):
        return 'datetime'
    sample = series.dropna().astype(str).head(200)
    if sample.empty:
        return 'categorical'
    digit_ratio = float(sample.str.contains('\\d', regex=True).mean())
    if digit_ratio >= 0.5:
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', UserWarning)
            parsed_dt = pd.to_datetime(sample, errors='coerce')
        if float(parsed_dt.notna().mean()) >= 0.7:
            return 'datetime'
    numeric_probe = _series_to_numeric(sample)
    if float(numeric_probe.notna().mean()) >= 0.7:
        return 'numeric'
    full_numeric_probe = _series_to_numeric(series)
    if float(full_numeric_probe.notna().mean()) >= 0.7:
        return 'numeric'
    return 'categorical'


def _build_chart_payload(df: pd.DataFrame, chart_type: str, selected_columns: list[str], axis_config: dict[str, str] | None=None) -> tuple[dict[str, Any], list[str], str]:
    normalized = _normalize_chart_type(chart_type)
    axis_config = axis_config or {}
    all_columns = list(df.columns)
    if not all_columns:
        raise ValueError('No dataset columns available to generate a chart.')
    selected = [col for col in selected_columns if col in df.columns]
    kind_map = {col: _column_kind(df, col) for col in df.columns}
    numeric_columns = [col for col, kind in kind_map.items() if kind == 'numeric']
    datetime_columns = [col for col, kind in kind_map.items() if kind == 'datetime']
    categorical_columns = [col for col, kind in kind_map.items() if kind == 'categorical']
    selected_numeric = [col for col in selected if col in numeric_columns]
    selected_datetime = [col for col in selected if col in datetime_columns]
    selected_categorical = [col for col in selected if col in categorical_columns]

    def _unique(values: list[str]) -> list[str]:
        seen: set[str] = set()
        ordered: list[str] = []
        for value in values:
            if value and value not in seen:
                seen.add(value)
                ordered.append(value)
        return ordered

    def _pick(pool: list[str], requested: str='', exclude: set[str] | None=None) -> str:
        excluded = exclude or set()
        if requested and requested in pool and (requested not in excluded):
            return requested
        for value in pool:
            if value not in excluded:
                return value
        return ''

    def _axis_value(name: str) -> str:
        raw = _to_compact_text(axis_config.get(name, ''))
        token = raw.lower()
        if token in {'', '__auto__', 'auto', '__none__', 'none'}:
            return ''
        return raw

    def _axis_mode(name: str) -> str:
        raw = _to_compact_text(axis_config.get(name, '')).lower()
        if raw in {'__none__', 'none'}:
            return 'none'
        if raw in {'', '__auto__', 'auto'}:
            return 'auto'
        return 'column'
    requested_x = _axis_value('x_axis')
    requested_y = _axis_value('y_axis')
    requested_hue = _axis_value('hue_axis')
    requested_z = _axis_value('z_axis')
    hue_mode = _axis_mode('hue_axis')
    z_mode = _axis_mode('z_axis')
    numeric_pool = _unique(selected_numeric + numeric_columns)
    datetime_pool = _unique(selected_datetime + datetime_columns)
    categorical_pool = _unique(selected_categorical + categorical_columns)
    non_numeric_pool = _unique(selected_categorical + selected_datetime + categorical_columns + datetime_columns)
    all_pool = _unique(selected + all_columns)
    line_dimension_pool = _unique(selected_datetime + selected_categorical + datetime_columns + categorical_columns + all_pool)
    default_dimension_pool = _unique(selected_categorical + selected_datetime + categorical_columns + datetime_columns + all_pool)
    if normalized in {'stat_card', 'gauge_chart'}:
        metric_col = _pick(numeric_pool, requested_y)
        if not metric_col:
            raise ValueError('Requires at least 1 numeric attribute.')
        metric_series = _series_to_numeric(df[metric_col]).dropna()
        if metric_series.empty:
            raise ValueError('The selected numeric column has no valid numeric values.')
        if normalized == 'gauge_chart':
            gauge_value = float(metric_series.mean())
            gauge_min = float(metric_series.min())
            gauge_max = float(metric_series.max())
            if gauge_max <= gauge_min:
                gauge_max = gauge_min + max(abs(gauge_min), 1.0)
            payload = {'chartType': 'gauge', 'xKey': 'metric', 'yKey': 'value', 'nameKey': 'metric', 'dataKey': 'value', 'value': gauge_value, 'min': gauge_min, 'max': gauge_max, 'agg': 'mean', 'supportedTypes': ['gauge', 'bar'], 'data': [{'metric': metric_col, 'value': gauge_value}]}
            title = f"{metric_col.replace('_', ' ').title()} Gauge"
            return (payload, [metric_col], title)
        payload = {'chartType': 'bar', 'xKey': 'metric', 'yKey': 'value', 'nameKey': 'metric', 'dataKey': 'value', 'agg': 'sum', 'data': [{'metric': metric_col, 'value': float(metric_series.sum())}]}
        title = f"{metric_col.replace('_', ' ').title()} (KPI)"
        return (payload, [metric_col], title)
    if normalized == 'data_table':
        fallback_cols = selected[:3] if selected else list(df.columns[:3])
        if not fallback_cols:
            raise ValueError('No dataset columns available to render a table preview.')
        table_df = df[fallback_cols].head(20).copy()
        metric_col = requested_y if requested_y in fallback_cols else fallback_cols[-1]
        x_col = requested_x if requested_x in fallback_cols else fallback_cols[0]
        if metric_col == x_col and len(fallback_cols) > 1:
            metric_col = fallback_cols[1]
        if metric_col not in table_df.columns:
            metric_col = x_col
        if metric_col == x_col:
            table_df['value'] = 1
            metric_col = 'value'
        payload = {'chartType': 'bar', 'xKey': x_col, 'yKey': metric_col, 'nameKey': x_col, 'dataKey': metric_col, 'agg': 'count', 'data': dataframe_to_records(table_df)}
        title = 'Table Preview'
        return (payload, fallback_cols, title)
    if normalized in {'scatter_plot', 'map_chart'}:
        is_geo_map = normalized == 'map_chart' and requested_x in numeric_columns and (requested_y in numeric_columns)
        if normalized == 'scatter_plot' or is_geo_map:
            x_col = _pick(numeric_pool, requested_x)
            y_col = _pick(numeric_pool, requested_y, {x_col})
            if not x_col or not y_col or x_col == y_col:
                if normalized == 'scatter_plot':
                    raise ValueError('Scatter Plot requires numeric X-axis and Y-axis selections.')
                is_geo_map = False
        if normalized == 'map_chart' and (not is_geo_map):
            x_col = _pick(default_dimension_pool, requested_x)
            y_col = _pick(numeric_pool, requested_y)
            if not x_col:
                x_col = _pick(all_pool, requested_x, {y_col})
            if not x_col or not y_col:
                raise ValueError('Map chart requires X and Y axis selections.')
        reserved = {x_col, y_col}
        if z_mode == 'none':
            z_col = ''
        elif z_mode == 'column':
            z_col = _pick(numeric_pool, requested_z, reserved)
        elif normalized == 'scatter_plot':
            z_col = _pick(numeric_pool, requested_z, reserved)
        else:
            z_col = ''
        if z_col:
            reserved.add(z_col)
        if hue_mode == 'none':
            hue_col = ''
        elif hue_mode == 'column':
            hue_col = _pick(non_numeric_pool, requested_hue, reserved)
        else:
            hue_col = _pick(non_numeric_pool, requested_hue, reserved)
        plot_columns = [x_col, y_col]
        if hue_col:
            plot_columns.append(hue_col)
        if z_col:
            plot_columns.append(z_col)
        plot_df = df[plot_columns].copy()
        plot_df[y_col] = _series_to_numeric(plot_df[y_col])
        if is_geo_map or normalized == 'scatter_plot':
            plot_df[x_col] = _series_to_numeric(plot_df[x_col])
            plot_df = plot_df.dropna(subset=[x_col, y_col])
        else:
            plot_df[x_col] = plot_df[x_col].astype(str).replace('nan', 'Unknown')
            plot_df = plot_df.dropna(subset=[y_col])
        if z_col:
            plot_df[z_col] = _series_to_numeric(plot_df[z_col])
            if plot_df[z_col].notna().sum() == 0:
                plot_df = plot_df.drop(columns=[z_col])
                z_col = ''
            else:
                z_fill = float(plot_df[z_col].dropna().median()) if plot_df[z_col].dropna().size else 1.0
                plot_df[z_col] = plot_df[z_col].fillna(z_fill)
        if hue_col and hue_col in plot_df.columns:
            hue_values = plot_df[hue_col]
            plot_df[hue_col] = hue_values.where(hue_values.notna(), 'Unknown').astype(str)
        plot_df = plot_df.head(400)
        if plot_df.empty:
            raise ValueError('No chart data could be generated from the selected columns.')
        payload: dict[str, Any] = {'chartType': 'map' if normalized == 'map_chart' else 'scatter', 'xKey': x_col, 'yKey': y_col, 'nameKey': x_col, 'dataKey': y_col, 'agg': 'none', 'supportedTypes': ['scatter', 'map', 'bar'], 'data': dataframe_to_records(plot_df)}
        if normalized == 'map_chart':
            payload['mode'] = 'geo' if is_geo_map else 'category'
        if hue_col and hue_col in plot_df.columns:
            payload['hueKey'] = hue_col
        if z_col and z_col in plot_df.columns:
            payload['zKey'] = z_col
        title = f"{y_col.replace('_', ' ').title()} vs {x_col.replace('_', ' ').title()}"
        if hue_col:
            title += f" by {hue_col.replace('_', ' ').title()}"
        resolved_columns = [x_col, y_col]
        if hue_col:
            resolved_columns.append(hue_col)
        if z_col:
            resolved_columns.append(z_col)
        return (payload, resolved_columns, title)
    if normalized == 'matrix_chart':
        row_col = _pick(default_dimension_pool, requested_x)
        value_col = _pick(numeric_pool, requested_y)
        if not row_col:
            row_col = _pick(all_pool, requested_x, {value_col})
        if not row_col or not value_col:
            raise ValueError('Matrix chart needs an X dimension and a numeric Y axis.')
        if hue_mode == 'none':
            col_col = ''
        elif hue_mode == 'column':
            col_col = _pick(non_numeric_pool, requested_hue, {row_col})
        else:
            col_col = _pick(non_numeric_pool, requested_hue, {row_col})
        if not col_col:
            col_col = next((col for col in non_numeric_pool if col != row_col), '')
        if not col_col:
            raise ValueError('Matrix chart requires a secondary dimension for hue grouping.')
        matrix_df = df[[row_col, col_col, value_col]].copy()
        matrix_df[value_col] = _series_to_numeric(matrix_df[value_col])
        matrix_df = matrix_df.dropna(subset=[value_col])
        matrix_df[row_col] = matrix_df[row_col].astype(str).replace('nan', 'Unknown')
        matrix_df[col_col] = matrix_df[col_col].astype(str).replace('nan', 'Unknown')
        matrix_grouped = matrix_df.groupby([row_col, col_col], as_index=False)[value_col].sum().head(600)
        if matrix_grouped.empty:
            raise ValueError('No chart data could be generated from the selected columns.')
        payload = {'chartType': 'matrix', 'xKey': row_col, 'yKey': value_col, 'hueKey': col_col, 'rowKey': row_col, 'colKey': col_col, 'valueKey': value_col, 'nameKey': row_col, 'dataKey': value_col, 'agg': 'sum', 'supportedTypes': ['matrix', 'bar'], 'data': dataframe_to_records(matrix_grouped)}
        title = f"Matrix: {value_col.replace('_', ' ').title()} by {row_col.replace('_', ' ').title()} and {col_col.replace('_', ' ').title()}"
        return (payload, [row_col, col_col, value_col], title)
    if normalized in {'ribbon_chart', 'decomposition_tree'}:
        dimension_pool = line_dimension_pool if normalized == 'ribbon_chart' else default_dimension_pool
        x_col = _pick(dimension_pool, requested_x)
        y_col = _pick(numeric_pool, requested_y)
        if not x_col:
            x_col = _pick(all_pool, requested_x, {y_col})
        if not x_col or not y_col:
            raise ValueError('This chart type requires X and Y axis selections.')
        reserved = {x_col, y_col}
        if hue_mode == 'none':
            hue_col = ''
        elif hue_mode == 'column':
            hue_col = _pick(non_numeric_pool, requested_hue, reserved)
        else:
            hue_col = _pick(non_numeric_pool, requested_hue, reserved)
        grouped_columns = [x_col]
        working_cols = [x_col, y_col]
        if hue_col:
            grouped_columns.append(hue_col)
            working_cols.append(hue_col)
        working = df[working_cols].copy()
        working[y_col] = _series_to_numeric(working[y_col])
        working = working.dropna(subset=[y_col])
        if kind_map.get(x_col) == 'datetime':
            parsed_x = pd.to_datetime(working[x_col], errors='coerce')
            if int(parsed_x.notna().sum()) > 0:
                working[x_col] = parsed_x
                working = working.dropna(subset=[x_col])
                grouped = working.groupby(grouped_columns, as_index=False)[y_col].sum().sort_values(x_col)
                grouped[x_col] = grouped[x_col].dt.strftime('%Y-%m-%d')
            else:
                working[x_col] = working[x_col].astype(str).replace('nan', 'Unknown')
                grouped = working.groupby(grouped_columns, as_index=False)[y_col].sum()
        else:
            grouped = working.groupby(grouped_columns, as_index=False)[y_col].sum()
        if hue_col:
            grouped[hue_col] = grouped[hue_col].astype(str).replace('nan', 'Unknown')
        grouped = grouped.head(300)
        if grouped.empty:
            raise ValueError('No chart data could be generated from the selected columns.')
        payload = {'chartType': _to_dynamic_chart_type(normalized), 'xKey': x_col, 'yKey': y_col, 'nameKey': x_col, 'dataKey': y_col, 'agg': 'sum', 'supportedTypes': ['ribbon', 'area', 'line'] if normalized == 'ribbon_chart' else ['decomposition', 'bar'], 'data': dataframe_to_records(grouped)}
        if hue_col:
            payload['hueKey'] = hue_col
        chart_label = 'Ribbon' if normalized == 'ribbon_chart' else 'Decomposition'
        title = f"{chart_label}: {y_col.replace('_', ' ').title()} by {x_col.replace('_', ' ').title()}"
        if hue_col:
            title += f" and {hue_col.replace('_', ' ').title()}"
        resolved_columns = [x_col, y_col]
        if hue_col:
            resolved_columns.append(hue_col)
        return (payload, resolved_columns, title)
    metric_col = _pick(numeric_pool, requested_y)
    if not metric_col:
        raise ValueError('Requires at least 1 numeric attribute.')
    dimension_pool = line_dimension_pool if normalized in {'line_chart', 'area_chart', 'ribbon_chart'} else default_dimension_pool
    x_col = _pick(dimension_pool, requested_x)
    if not x_col:
        x_col = _pick(all_pool, requested_x, {metric_col})
    if not x_col:
        numeric_series = _series_to_numeric(df[metric_col]).dropna().head(50)
        if numeric_series.empty:
            raise ValueError('The selected numeric column has no valid numeric values.')
        data = [{'index': idx + 1, metric_col: float(val)} for idx, val in enumerate(numeric_series.tolist())]
        payload = {'chartType': _to_dynamic_chart_type(normalized), 'xKey': 'index', 'yKey': metric_col, 'nameKey': 'index', 'dataKey': metric_col, 'agg': 'none', 'data': data}
        chart_label = normalized.replace('_', ' ').title()
        return (payload, [metric_col], f"{chart_label}: {metric_col.replace('_', ' ').title()}")
    working = df[[x_col, metric_col]].copy()
    working[metric_col] = _series_to_numeric(working[metric_col])
    working = working.dropna(subset=[metric_col])
    if kind_map.get(x_col) == 'datetime':
        parsed_x = pd.to_datetime(working[x_col], errors='coerce')
        if int(parsed_x.notna().sum()) > 0:
            working[x_col] = parsed_x
            working = working.dropna(subset=[x_col])
            grouped = working.groupby(x_col, as_index=False)[metric_col].sum().sort_values(x_col)
            grouped[x_col] = grouped[x_col].dt.strftime('%Y-%m-%d')
        else:
            working[x_col] = working[x_col].astype(str).replace('nan', 'Unknown')
            grouped = working.groupby(x_col, as_index=False)[metric_col].sum()
            if normalized in {'bar_chart', 'column_chart', 'pie_chart', 'donut_chart', 'treemap_chart', 'funnel_chart'}:
                grouped = grouped.sort_values(metric_col, ascending=False)
    else:
        grouped = working.groupby(x_col, as_index=False)[metric_col].sum()
        if normalized in {'bar_chart', 'column_chart', 'pie_chart', 'donut_chart', 'treemap_chart', 'funnel_chart'}:
            grouped = grouped.sort_values(metric_col, ascending=False)
    if grouped.empty:
        raise ValueError('No chart data could be generated from the selected columns.')
    if normalized == 'waterfall_chart':
        grouped = grouped.head(20).copy()
        grouped['delta'] = grouped[metric_col].diff().fillna(grouped[metric_col])
        grouped['end'] = grouped[metric_col].cumsum()
        payload = {'chartType': 'waterfall', 'xKey': x_col, 'yKey': metric_col, 'nameKey': x_col, 'dataKey': metric_col, 'deltaKey': 'delta', 'cumulativeKey': 'end', 'agg': 'sum', 'supportedTypes': ['waterfall', 'bar'], 'data': dataframe_to_records(grouped)}
        title = f"Waterfall: {metric_col.replace('_', ' ').title()} by {x_col.replace('_', ' ').title()}"
        return (payload, [x_col, metric_col], title)
    max_points = 50 if normalized in {'line_chart', 'area_chart'} else 25 if normalized in {'treemap_chart', 'funnel_chart'} else 15
    grouped = grouped.head(max_points)
    payload = {'chartType': _to_dynamic_chart_type(normalized), 'xKey': x_col, 'yKey': metric_col, 'nameKey': x_col, 'dataKey': metric_col, 'agg': 'sum', 'data': dataframe_to_records(grouped)}
    chart_label = normalized.replace('_', ' ').title()
    title = f"{chart_label}: {metric_col.replace('_', ' ').title()} by {x_col.replace('_', ' ').title()}"
    resolved_columns = [col for col in dict.fromkeys([x_col, metric_col] + selected) if col in df.columns]
    return (payload, resolved_columns, title)
