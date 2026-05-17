from __future__ import annotations
import json
import os
import re
from typing import Any
import pandas as pd
from schemas import JobRecord
from llm_utils import _generate_with_openrouter, _pick_gemini_model, _pick_openrouter_model, _to_compact_text
from services.dashboard_utils import _find_column_by_candidates, _resolve_column_case_insensitive, _resolve_column_semantic, _fmt_metric, _to_float_or_none, _series_to_numeric, _format_compact_number
from services.model_inference_service import _infer_target_column, _prepare_supervised_data, _pick_supervised_estimator, _is_classification_target, _coerce_binary_series
from services.dashboard_insight_service import _build_full_dataset_analysis

try:
    import google.generativeai as genai
except Exception:
    genai = None

def _build_model_driven_answer(question: str, df: pd.DataFrame, selected_models: list[str], job: JobRecord | None) -> str | None:
    if not selected_models:
        return None
    target_col = _infer_target_column(df, job)
    if not target_col:
        return None
    prepared = _prepare_supervised_data(df, target_col)
    if not prepared:
        return None
    working_df, X, y, numeric_features, categorical_features = prepared
    if X.empty or y.empty:
        return None
    is_classification = _is_classification_target(y)
    estimator = _pick_supervised_estimator(selected_models[0], is_classification)
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.metrics import accuracy_score, r2_score
    from sklearn.model_selection import train_test_split
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler
    numeric_transformer = Pipeline(steps=[('imputer', SimpleImputer(strategy='median')), ('scaler', StandardScaler())])
    categorical_transformer = Pipeline(steps=[('imputer', SimpleImputer(strategy='most_frequent')), ('onehot', OneHotEncoder(handle_unknown='ignore', sparse_output=False))])
    preprocessor = ColumnTransformer(transformers=[('num', numeric_transformer, numeric_features), ('cat', categorical_transformer, categorical_features)])
    stratify_target = y if is_classification and int(y.nunique(dropna=True)) <= 20 else None
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=stratify_target)
    pipeline = Pipeline(steps=[('preprocessor', preprocessor), ('model', estimator)])
    pipeline.fit(X_train, y_train)
    y_pred = pipeline.predict(X_test)
    if is_classification:
        metric_value = accuracy_score(y_test, y_pred) * 100.0
        metric_label = 'accuracy'
    else:
        metric_value = max(0.0, r2_score(y_test, y_pred) * 100.0)
        metric_label = 'R2'
    q = _to_compact_text(question).lower()
    asks_survival = 'surviv' in q
    asks_gender = any((token in q for token in ['gender', 'gander', 'sex', 'male', 'female', 'woman', 'women', 'man', 'men']))
    if asks_survival and asks_gender and is_classification:
        gender_col = _find_column_by_candidates(working_df, ['sex', 'gender'])
        if gender_col and target_col in working_df.columns:
            actual_df = working_df[[gender_col, target_col]].copy()
            actual_df[gender_col] = actual_df[gender_col].astype(str).str.strip().str.lower()
            actual_df['__actual__'] = _coerce_binary_series(actual_df[target_col])
            actual_df = actual_df.dropna(subset=[gender_col, '__actual__'])
            if not actual_df.empty:
                actual_summary = actual_df.groupby(gender_col)['__actual__'].agg(['mean', 'sum', 'count']).sort_values('mean', ascending=False)
                winner_label = str(actual_summary.index[0]).title()
                lines = [f'Using {selected_models[0]} trained on this dataset ({metric_label} {metric_value:.1f}%), {winner_label} passengers survived more.']
                for label, row in actual_summary.head(4).iterrows():
                    rate = float(row['mean']) * 100.0
                    survived_count = int(round(float(row['sum'])))
                    total_count = int(row['count'])
                    lines.append(f'{str(label).title()}: {rate:.1f}% survival ({survived_count}/{total_count}).')
                if hasattr(pipeline, 'predict_proba'):
                    try:
                        probs = pipeline.predict_proba(X)
                        class_labels = list(getattr(pipeline.named_steps['model'], 'classes_', []))
                        pos_idx = 1 if 1 in class_labels else class_labels.index('1') if '1' in class_labels else len(class_labels) - 1
                        prob_df = pd.DataFrame({'gender': working_df[gender_col].astype(str).str.strip().str.lower(), 'pred': probs[:, pos_idx]}).dropna(subset=['gender', 'pred'])
                        pred_summary = prob_df.groupby('gender')['pred'].mean().sort_values(ascending=False) * 100.0
                        if not pred_summary.empty:
                            pred_text = ', '.join((f'{str(label).title()} {value:.1f}%' for label, value in pred_summary.items()))
                            lines.append(f'Model-predicted survival probability: {pred_text}.')
                    except Exception:
                        pass
                return '\n'.join(lines[:6])
    lines = [f"I trained {selected_models[0]} on target '{target_col}' using this dataset.", f'Model performance: {metric_label} {metric_value:.1f}% on holdout data.']
    try:
        from sklearn.inspection import permutation_importance
        scoring = 'accuracy' if is_classification else 'r2'
        result = permutation_importance(pipeline, X_test, y_test, n_repeats=4, random_state=42, scoring=scoring, n_jobs=1)
        importances = list(zip(X_test.columns.tolist(), result.importances_mean.tolist()))
        importances.sort(key=lambda pair: pair[1], reverse=True)
        top = [name for name, value in importances if value > 0][:3]
        if top:
            lines.append(f"Top drivers: {', '.join(top)}.")
    except Exception:
        pass
    lines.append('Ask a metric-specific question (e.g., survival by class, fare effect, age bands) for deeper model-driven detail.')
    return '\n'.join(lines[:5])


def _answer_dashboard_question_deterministic(question: str, df: pd.DataFrame) -> str | None:
    q = _to_compact_text(question).lower()
    asks_survival = 'surviv' in q
    asks_gender = any((token in q for token in ['gender', 'gander', 'sex', 'male', 'female', 'woman', 'women', 'man', 'men']))
    if not (asks_survival and asks_gender):
        return None
    gender_col = _find_column_by_candidates(df, ['sex', 'gender'])
    survival_col = _find_column_by_candidates(df, ['survived', 'survival', 'target', 'label'])
    if not gender_col or not survival_col:
        return None
    temp = df[[gender_col, survival_col]].copy()
    temp[gender_col] = temp[gender_col].astype(str).str.strip().str.lower()
    temp['__survival__'] = _coerce_binary_series(temp[survival_col])
    temp = temp.dropna(subset=[gender_col, '__survival__'])
    if temp.empty:
        return None
    summary = temp.groupby(gender_col)['__survival__'].agg(['mean', 'sum', 'count']).sort_values('mean', ascending=False)
    if summary.empty:
        return None
    winner_label = str(summary.index[0]).title()
    lines = [f'{winner_label} passengers survived more.']
    for label, row in summary.head(4).iterrows():
        rate = float(row['mean']) * 100.0
        survived_count = int(round(float(row['sum'])))
        total_count = int(row['count'])
        lines.append(f'{str(label).title()}: {rate:.1f}% survival ({survived_count}/{total_count}).')
    if len(summary) >= 2:
        first = float(summary.iloc[0]['mean']) * 100.0
        second = float(summary.iloc[1]['mean']) * 100.0
        second_label = str(summary.index[1]).title()
        lines.append(f'Difference: {first - second:.1f} percentage points higher than {second_label}.')
    return '\n'.join(lines[:5])


def _build_dashboard_chat_fallback(question: str, df: pd.DataFrame, selected_models: list[str], job: JobRecord | None) -> str:
    deterministic = _answer_dashboard_question_deterministic(question, df)
    if deterministic:
        return deterministic
    question_lower = _to_compact_text(question).lower()
    lines: list[str] = [f'I analyzed {len(df):,} rows and {df.shape[1]} columns from your cleaned dataset.']
    if selected_models:
        lines.append(f"Model context: {', '.join(selected_models)}.")
    elif job and job.best_model_name:
        lines.append(f'Latest trained model: {job.best_model_name} ({job.best_model_accuracy or 0.0:.1f}% accuracy).')
    numeric_cols = [col for col in df.select_dtypes(include=['number']).columns.tolist() if 'id' not in col.lower()]
    if not numeric_cols:
        numeric_cols = df.select_dtypes(include=['number']).columns.tolist()
    raw_categorical_cols = [col for col in df.columns if col not in numeric_cols]
    categorical_cols = [col for col in raw_categorical_cols if df[col].astype(str).nunique(dropna=True) <= 30 and col.lower() not in {'name', 'ticket', 'cabin'}]
    if not categorical_cols:
        categorical_cols = raw_categorical_cols
    if numeric_cols:
        focus_numeric = next((col for col in numeric_cols if col.lower() in question_lower), numeric_cols[0])
        series = pd.to_numeric(df[focus_numeric], errors='coerce').dropna()
        if not series.empty:
            lines.append(f'{focus_numeric}: avg {series.mean():,.2f}, min {series.min():,.2f}, max {series.max():,.2f}.')
    if categorical_cols:
        focus_categorical = next((col for col in categorical_cols if col.lower() in question_lower), categorical_cols[0])
        top_values = df[focus_categorical].astype(str).value_counts(dropna=True).head(3)
        if not top_values.empty:
            parts = [f'{label} ({int(count)})' for label, count in top_values.items()]
            lines.append(f"Top {focus_categorical} groups: {', '.join(parts)}.")
    lines.append('Ask about a specific metric, segment, or chart if you want deeper model-driven insight.')
    return '\n'.join(lines[:5])


def _build_focused_widget_answer(question: str, df: pd.DataFrame, focused_widget: dict[str, Any] | None, widget_context: list[dict[str, Any]], selected_block_id: int | None) -> str | None:
    widget = focused_widget if isinstance(focused_widget, dict) else None
    if widget is None and selected_block_id is not None:
        for item in widget_context:
            if isinstance(item, dict) and item.get('id') == selected_block_id:
                widget = item
                break
    if not widget:
        return None
    question_lower = _to_compact_text(question).lower()
    widget_intent = selected_block_id is not None or any((token in question_lower for token in ['this', 'it', 'graph', 'chart', 'widget', 'tell', 'show', 'mean', 'says', 'insight']))
    if not widget_intent:
        return None
    title = _to_compact_text(str(widget.get('title') or 'selected widget')) or 'selected widget'
    widget_type = _to_compact_text(str(widget.get('type') or 'widget')) or 'widget'
    payload_summary = widget.get('payloadSummary') if isinstance(widget.get('payloadSummary'), dict) else {}
    chart_type = _to_compact_text(str(payload_summary.get('chartType') or ''))
    x_key = payload_summary.get('xKey') or payload_summary.get('nameKey')
    y_key = payload_summary.get('yKey') or payload_summary.get('dataKey')
    x_col = _resolve_column_semantic(df, x_key, title)
    y_direct_col = _resolve_column_case_insensitive(df, y_key)
    y_key_text = _to_compact_text(str(y_key or '')).lower()
    count_like_y = {'count', 'counts', 'frequency', 'freq', 'rows', 'records', 'total'}
    if y_direct_col and y_direct_col != x_col:
        y_col = y_direct_col
    elif y_key_text in count_like_y:
        y_col = None
    else:
        y_col = _resolve_column_semantic(df, y_key, title)
    lines: list[str] = [f"For '{title}' ({widget_type}):"]
    if x_col:
        if y_col and y_col != x_col:
            series = pd.to_numeric(df[y_col], errors='coerce')
            scoped = pd.DataFrame({x_col: df[x_col], y_col: series}).dropna(subset=[x_col, y_col])
            if not scoped.empty:
                grouped = scoped.groupby(x_col)[y_col].sum().sort_values(ascending=False)
                if not grouped.empty:
                    top_label = str(grouped.index[0])
                    top_value = float(grouped.iloc[0])
                    lines.append(f'Highest {y_col} is {top_label} with {_fmt_metric(top_value)}.')
                    total = float(grouped.sum())
                    if total > 0:
                        lines.append(f'{top_label} contributes {top_value / total * 100:.1f}% of total {y_col}.')
                    top_parts = [f'{str(label)} ({_fmt_metric(float(value))})' for label, value in grouped.head(3).items()]
                    if top_parts:
                        lines.append(f"Top groups: {', '.join(top_parts)}.")
                    if len(grouped) > 1:
                        second_value = float(grouped.iloc[1])
                        lines.append(f'Gap between top two groups is {_fmt_metric(top_value - second_value)}.')
                    return '\n'.join(lines[:5])
        counts = df[x_col].astype(str).value_counts(dropna=True)
        if not counts.empty:
            total = int(counts.sum())
            top_label = str(counts.index[0])
            top_count = int(counts.iloc[0])
            share = top_count / total * 100 if total else 0.0
            lines.append(f'Most common {x_col} is {top_label} with {top_count:,} rows ({share:.1f}%).')
            top_parts = [f'{str(label)} ({int(value):,})' for label, value in counts.head(3).items()]
            if top_parts:
                lines.append(f"Top categories: {', '.join(top_parts)}.")
            if len(counts) > 1:
                second_count = int(counts.iloc[1])
                lines.append(f'Top-vs-second gap is {top_count - second_count:,} rows.')
            if chart_type:
                lines.append(f'This {chart_type} view is most useful for comparing {x_col} distribution quickly.')
            return '\n'.join(lines[:5])
    sample = payload_summary.get('sample') if isinstance(payload_summary, dict) else None
    sample_rows = [row for row in sample or [] if isinstance(row, dict)]
    if sample_rows:
        first_row_keys = [str(key) for key in sample_rows[0].keys()]
        lower_key_map = {key.lower(): key for key in first_row_keys}
        normalized_key_map = {re.sub('[^a-z0-9]+', '', key.lower()): key for key in first_row_keys}

        def _find_sample_key(candidates: list[str]) -> str | None:
            for candidate in candidates:
                clean = _to_compact_text(candidate)
                if not clean:
                    continue
                lowered = clean.lower()
                if lowered in lower_key_map:
                    return lower_key_map[lowered]
                normalized = re.sub('[^a-z0-9]+', '', lowered)
                if normalized in normalized_key_map:
                    return normalized_key_map[normalized]
            return None
        label_key = _find_sample_key([str(payload_summary.get('xKey') or ''), str(payload_summary.get('nameKey') or ''), 'name', 'label', 'category', 'group'])
        if label_key is None:
            for key in first_row_keys:
                values = [_to_compact_text(str(row.get(key, ''))) for row in sample_rows]
                non_empty_values = [value for value in values if value]
                if not non_empty_values:
                    continue
                numeric_count = sum((_to_float_or_none(value) is not None for value in non_empty_values))
                if numeric_count <= len(non_empty_values) // 2:
                    label_key = key
                    break
        value_key = _find_sample_key([str(payload_summary.get('yKey') or ''), str(payload_summary.get('dataKey') or ''), 'value', 'count', 'total'])
        if value_key:
            supported = sum((_to_float_or_none(row.get(value_key)) is not None for row in sample_rows))
            if supported < 2:
                value_key = None
        if value_key is None:
            for key in first_row_keys:
                values = [_to_float_or_none(row.get(key)) for row in sample_rows]
                if sum((value is not None for value in values)) >= 2:
                    value_key = key
                    break
        if label_key and value_key:
            points: list[tuple[str, float]] = []
            for row in sample_rows:
                label = _to_compact_text(str(row.get(label_key, '')))
                value = _to_float_or_none(row.get(value_key))
                if label and value is not None:
                    points.append((label, value))
            if points:
                points.sort(key=lambda item: item[1], reverse=True)
                top_label, top_value = points[0]
                lines.append(f'Sample trend shows {top_label} at {_fmt_metric(top_value)} as the highest visible point.')
                top_parts = [f'{label} ({_fmt_metric(value)})' for label, value in points[:3]]
                lines.append(f"Top visible points: {', '.join(top_parts)}.")
                lines.append('Ask for a specific comparison (e.g., top vs bottom or percent gap) for deeper insight.')
                return '\n'.join(lines[:5])
    return f"You selected '{title}'. I need chart data keys for a precise graph-specific answer. Ask something like: 'Which category is highest and by how much?'"


def _sanitize_chat_answer(answer: str) -> str:
    """Return plain-text chat output without markdown formatting tokens."""
    text = _to_compact_text(answer)
    if not text:
        return ''
    text = text.replace('**', '').replace('__', '').replace('`', '')
    text = re.sub('^\\s{0,3}#{1,6}\\s*', '', text, flags=re.MULTILINE)
    text = re.sub('\\[([^\\]]+)\\]\\(([^\\)]+)\\)', '\\1', text)
    return text.strip()


def _generate_dashboard_chat_with_gemini(prompt: str) -> str:
    api_key = _to_compact_text(os.getenv('GEMINI_API_KEY') or os.getenv('GOOGLE_API_KEY') or '')
    gemini_error: Exception | None = None
    chat_prompt = "You are Insight AI's dashboard copilot. Answer using only provided context and return plain text only.\n\n" + prompt
    try:
        if not api_key or genai is None:
            raise ValueError('Gemini API key is not configured')
        genai.configure(api_key=api_key)
        model = genai.GenerativeModel(_pick_gemini_model())
        response = model.generate_content(chat_prompt)
        content = _to_compact_text(response.text or '')
        if content:
            return content
        raise ValueError('Gemini returned empty chat content')
    except Exception as exc:
        gemini_error = exc
        print(f'dashboard_chat Gemini generation error: {exc}')
    try:
        fallback = _generate_with_openrouter(messages=[{'role': 'system', 'content': "You are Insight AI's dashboard copilot. Answer using only provided context and return plain text only."}, {'role': 'user', 'content': prompt}], model_name=_pick_openrouter_model('OPENROUTER_CHAT_MODEL', 'OPENROUTER_MODEL'))
        print('dashboard_chat response generated via OpenRouter fallback.')
        return fallback
    except Exception as openrouter_err:
        print('dashboard_chat OpenRouter fallback error: ' + f'{openrouter_err}; Gemini error was: {gemini_error}')
    return ''