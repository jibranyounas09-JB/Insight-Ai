from __future__ import annotations
import html
import json
import os
import re
import warnings
from typing import Any
import pandas as pd
from fastapi import APIRouter, HTTPException
from core import OUTPUT_DIR, jobs
from llm_utils import _generate_with_openrouter, _normalize_provider_error_message, _pick_gemini_model, _pick_openrouter_model, _to_compact_text
from repositories.dashboard_repo import db_get_latest_dashboard_state, db_record_dashboard_chat, db_save_dashboard_generation, db_create_share_snapshot, db_get_share_snapshot
from schemas import DashboardChatRequest, DashboardChatResponse, DashboardGenerationRequest, JobRecord, WidgetGenerationRequest, DashboardAutosaveRequest, ShareCreateRequest, ShareCreateResponse, ShareStateResponse

from services.dashboard_utils import _build_widgets_from_dashboard_state, _extract_title_from_widgets, _is_generic_dashboard_title, _share_file_path, get_dataset_path, _analysis_label, _pick_metric_column, _pick_group_column, _safe_dashboard_text, _series_to_numeric, _format_compact_number
from services.chart_service import _score_columns_from_prompt, _pick_chart_type_from_prompt
from services.chart_service import _build_chart_payload
from services.model_inference_service import _infer_target_column
from services.dashboard_insight_service import _ensure_explanatory_widgets, _build_full_dataset_analysis
from services.dashboard_chat_service import _build_focused_widget_answer, _build_model_driven_answer, _answer_dashboard_question_deterministic, _build_dashboard_chat_fallback, _generate_dashboard_chat_with_gemini, _sanitize_chat_answer
from core.json_utils import dataframe_to_records, json_dumps_safe

import uuid
from datetime import datetime
try:
    import google.generativeai as genai
except Exception:
    genai = None
router = APIRouter()

@router.get('/dataset/{job_id}/columns')
def get_dataset_columns(job_id: str):
    file_path = get_dataset_path(job_id)
    if not file_path:
        return {'columns': []}
    try:
        df = pd.read_csv(file_path, nrows=200)
        columns = []
        for col in df.columns:
            dtype = str(df[col].dtype)
            is_numeric = bool(pd.api.types.is_numeric_dtype(df[col]))
            columns.append({'name': col, 'type': dtype, 'is_numeric': is_numeric})
        return {'columns': columns}
    except Exception as e:
        return {'columns': [], 'error': str(e)}

@router.post('/generate_widget')
def generate_widget(req: WidgetGenerationRequest):
    file_path = get_dataset_path(req.job_id)
    if not file_path:
        return {'error': 'Dataset not found for this job. Please wait for processing to finish, then regenerate the dashboard.'}
    try:
        df = pd.read_csv(file_path)
    except Exception as e:
        return {'error': f'Failed to read dataset: {e}'}
    prompt = _to_compact_text(req.widget_description or '')
    selected_from_request = [col for col in req.selected_columns or [] if col in df.columns]
    selected_from_prompt = _score_columns_from_prompt(prompt, list(df.columns))
    selected_columns = selected_from_request or selected_from_prompt
    chosen_chart_type = _pick_chart_type_from_prompt(prompt, req.chart_type)
    axis_config = {'x_axis': req.x_axis or '', 'y_axis': req.y_axis or '', 'hue_axis': req.hue_axis or '', 'z_axis': req.z_axis or ''}
    try:
        payload, resolved_columns, title = _build_chart_payload(df, chosen_chart_type, selected_columns, axis_config=axis_config)
    except ValueError as e:
        return {'error': str(e), 'chart_type': chosen_chart_type, 'selected_columns': selected_columns}
    except Exception as e:
        return {'error': f'Failed to generate widget: {e}'}
    analysis_type = _analysis_label(len(resolved_columns))
    explanation = f"{analysis_type.title()} chart generated from {', '.join(resolved_columns)}." if resolved_columns else 'Chart generated from selected columns.'
    widget = {'type': 'dynamic_chart', 'title': title, 'size': 'medium', 'explanation': explanation, 'payload': payload}
    return {'widget': widget, 'chart_type': chosen_chart_type, 'selected_columns': resolved_columns, 'analysis_type': analysis_type}

@router.post('/generate_dashboard')
def generate_dashboard(req: DashboardGenerationRequest):
    normalized_job_id = _to_compact_text(req.job_id)
    explicit_latest = normalized_job_id.lower() == 'latest'
    job = jobs.get(normalized_job_id) if normalized_job_id and (not explicit_latest) else None
    if explicit_latest:
        outputs = list(OUTPUT_DIR.glob('*.csv'))
        if not outputs:
            return {'error': 'No cleaned datasets found', 'widgets': []}
        outputs.sort(key=lambda x: x.stat().st_mtime, reverse=True)
        cleaned_path = outputs[0]
    else:
        if not normalized_job_id:
            return {'error': 'Missing job_id. Please start dashboard generation from the uploaded dataset flow.', 'widgets': []}
        disk_cleaned_path = get_dataset_path(normalized_job_id)
        if not job:
            if not disk_cleaned_path:
                return {'error': 'Dataset job was not found. Please upload and process your dataset again.', 'widgets': []}
            cleaned_path = disk_cleaned_path
        else:
            if job.status != 'completed':
                return {'error': 'Dataset is still processing. Wait for completion, then generate the dashboard.', 'widgets': []}
            cleaned_path = None
            if job.cleaned_filename:
                candidate = OUTPUT_DIR / job.cleaned_filename
                if candidate.exists():
                    cleaned_path = candidate
            if cleaned_path is None:
                cleaned_path = disk_cleaned_path
            if cleaned_path is None:
                return {'error': 'Cleaned dataset file is missing. Please re-upload the dataset.', 'widgets': []}
    try:
        df = pd.read_csv(cleaned_path)
    except Exception as e:
        return {'error': f'Failed to read dataset: {e}', 'widgets': []}
    cols_info = {}
    for col in df.columns:
        dtype = str(df[col].dtype)
        unique_vals = df[col].nunique()
        cols_info[col] = {'type': dtype, 'unique_count': unique_vals}
    best_model_info = 'No specific model trained yet.'
    if job and job.best_model_name:
        best_model_info = f'Best model trained: {job.best_model_name} with {job.best_model_accuracy or 0.0}% accuracy.'
    dataset_stem = cleaned_path.stem
    if normalized_job_id and (not explicit_latest):
        job_suffix = f'_{normalized_job_id}_cleaned'
        if dataset_stem.lower().endswith(job_suffix.lower()):
            dataset_stem = dataset_stem[:-len(job_suffix)]
    if dataset_stem.lower().endswith('_cleaned'):
        dataset_stem = dataset_stem[:-8]
    dataset_stem = re.sub('_[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$', '', dataset_stem, flags=re.IGNORECASE)
    raw_dataset_name = dataset_stem.strip('_ ')
    normalized_dataset_name = raw_dataset_name.replace('_', ' ').strip()
    requested_title = _to_compact_text(req.projectTitle or '')
    if requested_title.lower() in {'dashboard', 'my dashboard', 'new dashboard', 'untitled', 'untitled dashboard'}:
        requested_title = ''
    dashboard_title = requested_title or normalized_dataset_name or 'Dashboard'
    selected_model_info = ''
    if req.selectedModels:
        selected_model_info = f"User-selected models for dashboard generation: {', '.join(req.selectedModels)}."
    elif req.selectedModel:
        selected_model_info = f'User-selected model for dashboard generation: {req.selectedModel}.'
    selected_models_for_persist = [_to_compact_text(name) for name in req.selectedModels or [] if _to_compact_text(name)]
    if not selected_models_for_persist:
        one_model = _to_compact_text(req.selectedModel or '')
        if one_model:
            selected_models_for_persist = [one_model]
    selected_model_for_persist = selected_models_for_persist[0] if selected_models_for_persist else None
    external_job_for_persist = normalized_job_id if normalized_job_id else 'latest' if explicit_latest else None
    sample_df = df.sample(min(50, len(df)))
    dash_api_key = _to_compact_text(os.getenv('GEMINI_API_KEY') or os.getenv('GOOGLE_API_KEY') or '')
    model = None
    if dash_api_key and genai is not None:
        genai.configure(api_key=dash_api_key)
        model = genai.GenerativeModel(_pick_gemini_model())
    prompt = f"""\nYou are an expert Data Scientist and Dashboard Designer.\nWe need a layout for a dynamic dashboard based on a dataset.\n\nDataset columns info:\n{json.dumps(cols_info, indent=2)}\n\nAnalysis Context / Trained Model info:\n{best_model_info}\n{selected_model_info}\nModel Type requested: {req.modelType}\n\nPreferred dashboard title:\n{dashboard_title}\n\nHere is a 50-row random sample of the data to get context on what the values look like:\n{json_dumps_safe(dataframe_to_records(sample_df), ensure_ascii=False)}\n\nIdentify key insights from the trained model context and the dataset sample.\nGenerate a pipeline of widgets to display.\n\nYou MUST output ONLY a valid JSON list of widget configurations. Start with [ and end with ].\nAllowed widget types:\n- 'title_widget': (title: string, size: 'full', explanation: string)\n- 'overview_text': (title: string, size: 'full', explanation: string, payload: {{ "text": string }})\n- 'insights_table': (title: string, size: 'full', explanation: string where each line is one insight bullet)\n- 'overview_text': (title: string, size: 'full', explanation: string, payload: {{ \"text\": string }})
- 'insights_table': (title: string, size: 'full', explanation: string where each line is one insight bullet)
- 'kpi_card': (title: string, size: 'narrow', explanation: string, payload: {{ "label": string, "value": string, "subtitle": string }})\n- 'dynamic_chart_spec': (title: string, size: 'medium' or 'full', explanation: string, payload: {{ "chartType": "bar"|"line"|"pie", "xKey": string, "yKey": string, "agg": "sum"|"mean"|"count", "insights": [{{ "insight": string, "recommendation": string }}] }})\n\nIMPORTANT: For charts, choose an `xKey` (usually a categorical or date column) and a `yKey` (a numeric column). Use 'count' if you just want frequencies of `xKey` (in which case `yKey` is ignored, but you can put the same column). Choose chartType from 'bar', 'line', 'pie'.\nMake KPIs realistic based on the data metadata (e.g. calculate an approximation of total or average from the sample).\n\nMake sure to include:\n- 1 title_widget\n- 1 overview_text titled "Overview" with a clear dataset-specific explanatory paragraph that references the uploaded data and model context.\n- 1 insights_table titled "Overall Insights" with 4-8 concise, dataset-specific insight lines (newline-separated text).\n- 1 overview_text titled \"Overview\" with a clear dataset-specific explanatory paragraph that references the uploaded data and model context.
- 1 insights_table titled \"Overall Insights\" with 4-8 concise, dataset-specific insight lines (newline-separated text).
- 3 kpi_cards\n- 5 to 6 dynamic_chart_spec widgets (choose dimensions intelligently based on data)\n- For every dynamic_chart_spec, include 2 to 4 structured insight objects in payload.insights. Each object must contain both an insight sentence and a concrete business recommendation sentence.\n\nReturn ONLY valid JSON without Markdown code formatting, e.g.\n[\n  {{ "type": "title_widget", "title": "...", "size": "full", "explanation": "..." }},\n  ...\n]\n"""
    try:
        text = ''
        gemini_error: Exception | None = None
        try:
            if model is None:
                raise ValueError('Gemini model is not configured')
            resp = model.generate_content(prompt)
            print('Gemini response:', resp)
            text = _to_compact_text(resp.text or '')
            if not text:
                raise ValueError('Gemini returned an empty dashboard response')
        except Exception as gemini_exc:
            gemini_error = gemini_exc
            print(f'!!! Gemini dashboard generation error: {gemini_exc}')
        if not text:
            text = _generate_with_openrouter(messages=[{'role': 'user', 'content': prompt}], model_name=_pick_openrouter_model('OPENROUTER_DASHBOARD_MODEL', 'OPENROUTER_MODEL'))
            print('!!! Dashboard generated via OpenRouter fallback after Gemini failure.')
        if text.startswith('```json'):
            text = text[7:-3].strip()
        elif text.startswith('```'):
            text = text[3:-3].strip()
        widgets = json.loads(text)
        if not isinstance(widgets, list):
            raise ValueError('Dashboard generator did not return a JSON list of widgets.')
        final_widgets = []
        for w in widgets:
            if not isinstance(w, dict):
                continue
            if w.get('type') == 'dynamic_chart_spec':
                w['type'] = 'dynamic_chart'
                spec = w.get('payload', {})
                x_col = spec.get('xKey')
                y_col = spec.get('yKey')
                agg = spec.get('agg', 'sum')
                chart_type = spec.get('chartType', 'bar')
                chart_data = []
                if x_col in df.columns:
                    if agg == 'count':
                        g = df[x_col].value_counts().reset_index()
                        g.columns = [x_col, 'value']
                        chart_data = dataframe_to_records(g.head(15))
                        w['payload']['nameKey'] = x_col
                        w['payload']['dataKey'] = 'value'
                        w['payload']['yKey'] = 'value'
                    elif isinstance(y_col, str) and y_col in df.columns:
                        valid_df = df.dropna(subset=[x_col, y_col])
                        valid_df[y_col] = pd.to_numeric(valid_df[y_col], errors='coerce')
                        valid_df = valid_df.dropna(subset=[y_col])
                        if agg == 'sum':
                            g = valid_df.groupby(x_col)[y_col].sum().reset_index()
                        elif agg == 'mean':
                            g = valid_df.groupby(x_col)[y_col].mean().reset_index()
                        else:
                            g = valid_df.groupby(x_col)[y_col].count().reset_index()
                        if chart_type in ['bar', 'pie']:
                            g = g.sort_values(by=y_col, ascending=False)
                        g = g.head(50) if chart_type == 'line' else g.head(15)
                        chart_data = dataframe_to_records(g)
                w['payload']['data'] = chart_data
            final_widgets.append(w)
        final_widgets = _ensure_explanatory_widgets(final_widgets, df, best_model_info, dashboard_title)
        for idx, fw in enumerate(final_widgets):
            fw['id'] = idx
        try:
            db_save_dashboard_generation(external_job_id=external_job_for_persist, title=dashboard_title, model_type=req.modelType, selected_model=selected_model_for_persist, selected_models=selected_models_for_persist, widgets=final_widgets)
        except Exception as db_exc:
            print(f'dashboard persistence warning (ai path): {db_exc}')
        return {'widgets': final_widgets}
    except Exception as e:
        print(f'Error calling Gemini or processing pipeline: {e}')
        print('Running fallback generator...')
        try:
            numeric_cols = [c for c in cols_info if 'int' in cols_info[c]['type'] or 'float' in cols_info[c]['type']]
            cat_cols = [c for c in cols_info if c not in numeric_cols and 2 <= int(cols_info[c]['unique_count']) <= 80]
            metric_col = _pick_metric_column(numeric_cols)
            primary_group_col = _pick_group_column(df, cat_cols)
            total_rows = int(len(df))
            total_cols = int(len(df.columns))
            total_cells = max(total_rows * max(total_cols, 1), 1)
            non_missing_pct = 100.0 * (1.0 - float(df.isna().sum().sum()) / total_cells)
            w_title = {'type': 'title_widget', 'title': dashboard_title, 'size': 'full', 'explanation': _safe_dashboard_text('Generated using deterministic fallback because AI layout generation was unavailable for this request.')}
            kpi_widgets: list[dict[str, Any]] = [{'type': 'kpi_card', 'title': 'Total Records', 'size': 'narrow', 'explanation': 'Total rows in dataset.', 'payload': {'label': 'Rows', 'value': f'{total_rows:,}', 'subtitle': ''}}, {'type': 'kpi_card', 'title': 'Total Columns', 'size': 'narrow', 'explanation': 'Columns available for analysis.', 'payload': {'label': 'Columns', 'value': str(total_cols), 'subtitle': ''}}, {'type': 'kpi_card', 'title': 'Data Completeness', 'size': 'narrow', 'explanation': 'Approximate non-missing value ratio.', 'payload': {'label': 'Non-missing', 'value': f'{non_missing_pct:.1f}%', 'subtitle': 'All cells'}}]
            if metric_col:
                metric_series = _series_to_numeric(df[metric_col]).dropna()
                if not metric_series.empty:
                    kpi_widgets[2] = {'type': 'kpi_card', 'title': f"Average {metric_col.replace('_', ' ').title()}", 'size': 'narrow', 'explanation': f'Mean of {metric_col} across valid rows.', 'payload': {'label': 'Average', 'value': _format_compact_number(float(metric_series.mean())), 'subtitle': metric_col}}
            target_chart_count = 5
            final_widgets: list[dict[str, Any]] = [w_title, *kpi_widgets]
            added_chart_titles: set[str] = set()

            def _append_chart(widget: dict[str, Any]) -> None:
                title = _to_compact_text(str(widget.get('title') or ''))
                payload = widget.get('payload') if isinstance(widget.get('payload'), dict) else {}
                data = payload.get('data') if isinstance(payload.get('data'), list) else []
                if not title or title in added_chart_titles or (not data):
                    return
                added_chart_titles.add(title)
                final_widgets.append(widget)
            if primary_group_col:
                counts = df[primary_group_col].astype(str).value_counts(dropna=True).head(15)
                if not counts.empty:
                    count_data = [{primary_group_col: str(label), 'value': int(value)} for label, value in counts.items()]
                    _append_chart({'type': 'dynamic_chart', 'title': f"Distribution by {primary_group_col.replace('_', ' ').title()}", 'size': 'medium', 'explanation': 'Category frequency distribution.', 'payload': {'chartType': 'bar', 'xKey': primary_group_col, 'nameKey': primary_group_col, 'dataKey': 'value', 'yKey': 'value', 'agg': 'count', 'data': count_data}})
            if primary_group_col and metric_col:
                grouped_df = df[[primary_group_col, metric_col]].copy()
                grouped_df[metric_col] = _series_to_numeric(grouped_df[metric_col])
                grouped_df = grouped_df.dropna(subset=[primary_group_col, metric_col])
                if not grouped_df.empty:
                    total_by_group = grouped_df.groupby(primary_group_col, as_index=False)[metric_col].sum()
                    total_by_group = total_by_group.sort_values(metric_col, ascending=False).head(15)
                    _append_chart({'type': 'dynamic_chart', 'title': f"Total {metric_col.replace('_', ' ').title()} by {primary_group_col.replace('_', ' ').title()}", 'size': 'medium', 'explanation': 'Total metric contribution by category.', 'payload': {'chartType': 'bar', 'xKey': primary_group_col, 'nameKey': primary_group_col, 'dataKey': metric_col, 'yKey': metric_col, 'agg': 'sum', 'data': dataframe_to_records(total_by_group)}})
                    mean_by_group = grouped_df.groupby(primary_group_col, as_index=False)[metric_col].mean()
                    mean_by_group = mean_by_group.sort_values(metric_col, ascending=False).head(15)
                    _append_chart({'type': 'dynamic_chart', 'title': f"Average {metric_col.replace('_', ' ').title()} by {primary_group_col.replace('_', ' ').title()}", 'size': 'medium', 'explanation': 'Average metric by category.', 'payload': {'chartType': 'line', 'xKey': primary_group_col, 'nameKey': primary_group_col, 'dataKey': metric_col, 'yKey': metric_col, 'agg': 'mean', 'data': dataframe_to_records(mean_by_group)}})
            for extra_col in cat_cols:
                if len(added_chart_titles) >= target_chart_count:
                    break
                if extra_col == primary_group_col:
                    continue
                counts = df[extra_col].astype(str).value_counts(dropna=True).head(12)
                if counts.empty:
                    continue
                extra_data = [{extra_col: str(label), 'value': int(value)} for label, value in counts.items()]
                _append_chart({'type': 'dynamic_chart', 'title': f"Top {extra_col.replace('_', ' ').title()} Segments", 'size': 'medium', 'explanation': 'Most frequent categories.', 'payload': {'chartType': 'pie', 'xKey': extra_col, 'nameKey': extra_col, 'dataKey': 'value', 'yKey': 'value', 'agg': 'count', 'data': extra_data}})
            if len(added_chart_titles) < target_chart_count:
                for numeric_col in numeric_cols:
                    if len(added_chart_titles) >= target_chart_count:
                        break
                    metric_series = _series_to_numeric(df[numeric_col]).dropna()
                    if len(metric_series) < 5 or int(metric_series.nunique()) < 2:
                        continue
                    quantiles = min(10, max(4, int(metric_series.nunique())))
                    try:
                        bucket_series = pd.qcut(metric_series, q=quantiles, duplicates='drop')
                        bucket_counts = bucket_series.astype(str).value_counts().reset_index()
                        bucket_counts.columns = ['bucket', 'value']
                        bucket_counts = bucket_counts.sort_values('bucket')
                        _append_chart({'type': 'dynamic_chart', 'title': f"{numeric_col.replace('_', ' ').title()} Distribution Buckets", 'size': 'medium', 'explanation': 'Frequency distribution across quantile buckets.', 'payload': {'chartType': 'bar', 'xKey': 'bucket', 'nameKey': 'bucket', 'dataKey': 'value', 'yKey': 'value', 'agg': 'count', 'data': dataframe_to_records(bucket_counts)}})
                    except Exception:
                        continue
            if len(added_chart_titles) < target_chart_count and numeric_cols:
                trend_col = metric_col or numeric_cols[0]
                trend_series = _series_to_numeric(df[trend_col]).dropna().head(100)
                if len(trend_series) >= 5:
                    trend_data = [{'index': int(i + 1), 'value': float(v)} for i, v in enumerate(trend_series.tolist())]
                    _append_chart({'type': 'dynamic_chart', 'title': f"{trend_col.replace('_', ' ').title()} Trend (Sample Order)", 'size': 'medium', 'explanation': 'Sequential trend of the metric across sampled rows.', 'payload': {'chartType': 'line', 'xKey': 'index', 'nameKey': 'index', 'dataKey': 'value', 'yKey': 'value', 'agg': 'mean', 'data': trend_data}})
            final_widgets = _ensure_explanatory_widgets(final_widgets, df, best_model_info, dashboard_title)
            for idx, fw in enumerate(final_widgets):
                fw['id'] = idx
            try:
                db_save_dashboard_generation(external_job_id=external_job_for_persist, title=dashboard_title, model_type=req.modelType, selected_model=selected_model_for_persist, selected_models=selected_models_for_persist, widgets=final_widgets)
            except Exception as db_exc:
                print(f'dashboard persistence warning (fallback path): {db_exc}')
            return {'widgets': final_widgets, 'error_notice': _normalize_provider_error_message(str(e))}
        except Exception as fallback__err:
            print('Fallback failed too:', fallback__err)
            return {'error': _normalize_provider_error_message(str(e)), 'widgets': []}

@router.post('/dashboard_chat', response_model=DashboardChatResponse)
def dashboard_chat(req: DashboardChatRequest) -> DashboardChatResponse:
    question = _to_compact_text(req.question)
    if not question:
        raise HTTPException(status_code=400, detail='Question is required')
    file_path = get_dataset_path(req.job_id)
    if not file_path:
        raise HTTPException(status_code=404, detail='Dataset not found')
    try:
        df = pd.read_csv(file_path)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f'Failed to read dataset: {exc}') from exc
    if df.empty:
        return DashboardChatResponse(answer='The cleaned dataset is empty, so I cannot generate insights yet.')
    job = jobs.get(req.job_id)
    selected_models = [_to_compact_text(name) for name in req.selectedModels or [] if _to_compact_text(name)]
    if not selected_models and req.selectedModel:
        one_model = _to_compact_text(req.selectedModel)
        if one_model:
            selected_models = [one_model]
    if not selected_models and job and job.best_model_name:
        selected_models = [job.best_model_name]
    question_lower = question.lower()
    wants_full_analysis = any((token in question_lower for token in ['full analysis', 'overall analysis', 'complete analysis', 'analyze dataset', 'dataset analysis']))
    full_analysis = _build_full_dataset_analysis(df, _infer_target_column(df, job), selected_models) if wants_full_analysis else ''
    widget_context = (req.widgetContext or [])[:30]
    focused_widget = req.focusedWidget if isinstance(req.focusedWidget, dict) else None
    if focused_widget is None and req.selectedBlockId is not None:
        for widget in widget_context:
            if isinstance(widget, dict) and widget.get('id') == req.selectedBlockId:
                focused_widget = widget
                break
    focused_widget_answer = _build_focused_widget_answer(question=question, df=df, focused_widget=focused_widget, widget_context=widget_context, selected_block_id=req.selectedBlockId)
    model_driven = _build_model_driven_answer(question, df, selected_models, job)
    deterministic_answer = _answer_dashboard_question_deterministic(question, df)
    precomputed_answers: list[dict[str, str]] = []
    if focused_widget_answer:
        precomputed_answers.append({'source': 'focused_widget', 'text': focused_widget_answer[:1200]})
    if model_driven:
        precomputed_answers.append({'source': 'model_driven', 'text': model_driven[:1200]})
    if deterministic_answer:
        precomputed_answers.append({'source': 'deterministic', 'text': deterministic_answer[:1200]})
    if full_analysis:
        precomputed_answers.append({'source': 'full_analysis', 'text': full_analysis[:1200]})
    training_lines: list[str] = []
    if selected_models:
        training_lines.append(f"Selected model(s): {', '.join(selected_models)}")
    if job and job.best_model_name:
        training_lines.append(f'Best trained model: {job.best_model_name} ({job.best_model_accuracy or 0.0:.1f}% accuracy)')
    if job and job.trained_models:
        leaderboard = ', '.join((f"{item.get('name', 'Model')}: {item.get('accuracy', 0)}%" for item in job.trained_models[:5]))
        if leaderboard:
            training_lines.append(f'Training leaderboard: {leaderboard}')
    model_context_text = '\n'.join(training_lines) if training_lines else 'No explicit model training metadata is available yet.'
    numeric_cols = df.select_dtypes(include=['number']).columns.tolist()
    categorical_cols = [col for col in df.columns if col not in numeric_cols]
    numeric_snapshot: dict[str, dict[str, float]] = {}
    for col in numeric_cols[:8]:
        series = pd.to_numeric(df[col], errors='coerce').dropna()
        if series.empty:
            continue
        numeric_snapshot[col] = {'mean': round(float(series.mean()), 4), 'min': round(float(series.min()), 4), 'max': round(float(series.max()), 4)}
    categorical_snapshot: dict[str, dict[str, int]] = {}
    for col in categorical_cols[:4]:
        counts = df[col].astype(str).value_counts(dropna=True).head(5)
        if counts.empty:
            continue
        categorical_snapshot[col] = {str(label): int(count) for label, count in counts.items()}
    sample_rows = dataframe_to_records(df.sample(min(len(df), 20), random_state=42))
    chat_history = (req.chatHistory or [])[-12:]
    compact_chat_history: list[dict[str, str]] = []
    for item in chat_history:
        if not isinstance(item, dict):
            continue
        role = _to_compact_text(str(item.get('role', '')))
        text = _to_compact_text(str(item.get('text', '')))
        if not text:
            continue
        compact_chat_history.append({'role': role or 'user', 'text': text[:600]})
    prompt = f"""\nYou are Insight AI's dashboard copilot.\nAnswer the user question using only the provided dataset and model context.\nIf exact evidence is unavailable, say that clearly.\n\nUser question:\n{question}\n\nModel context:\n{model_context_text}\n\nDashboard title:\n{_to_compact_text(req.projectTitle or '')}\n\nFocused block id:\n{(req.selectedBlockId if req.selectedBlockId is not None else 'none')}\n\nFocused widget details (prioritize this when user asks about "this graph/widget"):\n{json.dumps(focused_widget or {})}\n\nWidget context (id/type/title/size):\n{json.dumps(widget_context)}\n\nRecent chat history:\n{json.dumps(compact_chat_history)}\n\nDataset shape:\nrows={len(df)}, cols={df.shape[1]}\n\nColumn list:\n{json.dumps(list(df.columns))}\n\nNumeric summaries:\n{json.dumps(numeric_snapshot)}\n\nCategorical top values:\n{json.dumps(categorical_snapshot)}\n\nSample rows:\n{json_dumps_safe(sample_rows, ensure_ascii=False)}\n\nResponse rules:\n- Keep answer concise and practical (max 8 lines).\n- Ground each key point in dataset or model context.\n- If a focused widget exists, prioritize answering for that widget/graph first.\n- If user asks for edits, include concrete dashboard edit suggestions.\n- Prefer and refine the provided precomputed insight candidates when they are relevant.\n- Return plain text only (no markdown symbols like **, __, #, or backticks).\n\nPrecomputed insight candidates:\n{json.dumps(precomputed_answers)}\n"""
    answer = _generate_dashboard_chat_with_gemini(prompt)
    if not answer:
        answer = focused_widget_answer or model_driven or deterministic_answer or full_analysis or _build_dashboard_chat_fallback(question, df, selected_models, job)
    answer = _sanitize_chat_answer(answer)
    selected_model_for_chat = _to_compact_text(req.selectedModel or '')
    if not selected_model_for_chat and selected_models:
        selected_model_for_chat = selected_models[0]
    focused_widget_meta: dict[str, Any] | None = None
    if isinstance(focused_widget, dict):
        focused_widget_meta = {'id': focused_widget.get('id'), 'type': _to_compact_text(focused_widget.get('type') or ''), 'title': _to_compact_text(focused_widget.get('title') or '')}
    chat_metadata = {'selected_block_id': req.selectedBlockId, 'widget_context_size': len(widget_context), 'focused_widget': focused_widget_meta, 'sources': [item.get('source') for item in precomputed_answers]}
    try:
        db_record_dashboard_chat(external_job_id=req.job_id, question=question, answer=answer, model_type=req.modelType, selected_model=selected_model_for_chat or None, selected_models=selected_models, project_title=req.projectTitle, metadata=chat_metadata)
    except Exception as db_exc:
        print(f'dashboard chat persistence warning: {db_exc}')
    return DashboardChatResponse(answer=answer)

@router.get('/dashboards/latest/{job_id}')
def get_latest_dashboard_state(job_id: str) -> dict[str, Any]:
    state = db_get_latest_dashboard_state(job_id)
    if not state:
        raise HTTPException(status_code=404, detail='No saved dashboard found for this dataset')
    return {'state': state}

@router.post('/dashboards/autosave')
def autosave_dashboard(req: DashboardAutosaveRequest) -> dict[str, Any]:
    if not isinstance(req.state, dict) or not req.state:
        raise HTTPException(status_code=400, detail='Dashboard state is required')
    external_job_id = _to_compact_text(req.job_id or '')
    if not external_job_id:
        raise HTTPException(status_code=400, detail='job_id is required for autosave')
    widgets = _build_widgets_from_dashboard_state(req.state)
    if not widgets:
        raise HTTPException(status_code=400, detail='Dashboard state has no widgets to save')
    state_project_title = _to_compact_text(req.state.get('projectTitle') or '')
    request_project_title = _to_compact_text(req.projectTitle or '')
    widget_title = _extract_title_from_widgets(widgets)
    candidate_title = request_project_title or state_project_title
    if _is_generic_dashboard_title(candidate_title):
        candidate_title = ''
    if not candidate_title:
        candidate_title = widget_title
    project_title = candidate_title or 'Dashboard'
    selected_models = [_to_compact_text(name) for name in req.selectedModels or [] if _to_compact_text(name)]
    selected_model = _to_compact_text(req.selectedModel or '')
    if not selected_model and selected_models:
        selected_model = selected_models[0]
    if not selected_models and selected_model:
        selected_models = [selected_model]
    chart_theme = _to_compact_text(req.state.get('chartTheme') or '')
    styling_bg_color = _to_compact_text(req.state.get('stylingBgColor') or '')
    saved = db_save_dashboard_generation(external_job_id=external_job_id, title=project_title, model_type=req.modelType, selected_model=selected_model or None, selected_models=selected_models, widgets=widgets, chart_theme=chart_theme or None, styling_bg_color=styling_bg_color or None)
    if not saved:
        raise HTTPException(status_code=500, detail='Failed to autosave dashboard state')
    return {'ok': True, 'saved_widgets': len(widgets)}

@router.post('/shares', response_model=ShareCreateResponse)
def create_share_snapshot(req: ShareCreateRequest) -> ShareCreateResponse:
    if not isinstance(req.state, dict) or not req.state:
        raise HTTPException(status_code=400, detail='Share state is required')
    share_id = str(uuid.uuid4())
    share_path = _share_file_path(share_id)
    payload = {'share_id': share_id, 'created_at': datetime.utcnow().isoformat(), 'state': req.state}
    db_saved = False
    try:
        db_saved = db_create_share_snapshot(share_id, req.state)
    except Exception as db_exc:
        print(f'share persistence DB write failed for {share_id}: {db_exc}')
    file_saved = False
    try:
        with share_path.open('w', encoding='utf-8') as handle:
            json.dump(payload, handle, ensure_ascii=False)
        file_saved = True
    except Exception as exc:
        if not db_saved:
            raise HTTPException(status_code=500, detail=f'Failed to save share snapshot: {exc}')
        print(f'share snapshot file write fallback failed for {share_id}: {exc}')
    if not db_saved and (not file_saved):
        raise HTTPException(status_code=500, detail='Failed to save share snapshot')
    return ShareCreateResponse(share_id=share_id)

@router.get('/shares/{share_id}', response_model=ShareStateResponse)
def get_share_snapshot(share_id: str) -> ShareStateResponse:
    db_payload = db_get_share_snapshot(share_id)
    if db_payload and isinstance(db_payload.get('state'), dict):
        return ShareStateResponse(share_id=str(db_payload.get('share_id') or share_id), state=db_payload['state'])
    share_path = _share_file_path(share_id)
    if not share_path.exists():
        raise HTTPException(status_code=404, detail='Shared dashboard not found')
    try:
        with share_path.open('r', encoding='utf-8') as handle:
            payload = json.load(handle)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f'Failed to load share snapshot: {exc}')
    state = payload.get('state')
    if not isinstance(state, dict):
        raise HTTPException(status_code=500, detail='Shared dashboard payload is invalid')
    return ShareStateResponse(share_id=str(payload.get('share_id') or share_id), state=state)