from __future__ import annotations
from fastapi import APIRouter
router = APIRouter()
import json
import os
import re
import random
import smtplib
import ssl
import threading
import uuid
from datetime import datetime, timedelta
from email.message import EmailMessage
from pathlib import Path
from typing import Any
import chardet
import pandas as pd
from fastapi import BackgroundTasks, FastAPI, File, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
try:
    import google.generativeai as genai
except Exception:
    genai = None
try:
    from google.auth.transport import requests as google_auth_requests
    from google.oauth2 import id_token as google_id_token
except Exception:
    google_auth_requests = None
    google_id_token = None
from core import ALLOWED_EXTENSIONS, AUTH_ALLOW_DEV_OTP, EMAIL_PATTERN, OTP_RESEND_SECONDS, OTP_TTL_SECONDS, OTP_VERIFIED_TTL_SECONDS, OUTPUT_DIR, SHARE_DIR, UPLOAD_DIR, auth_lock, job_lock, jobs, otp_store, otp_verified_store
from core.json_utils import dataframe_to_records, json_dumps_safe
from llm_utils import _generate_with_openrouter, _pick_gemini_model, _pick_openrouter_model, _to_compact_text
from repositories.user_repo import db_get_latest_active_otp, db_store_otp, db_upsert_google_identity, db_verify_and_consume_otp
from repositories.auth_repo import db_create_user, db_verify_user_credentials, db_update_user_password, db_get_user_by_email, db_delete_user_account
from repositories.job_repo import db_delete_dataset_job, db_list_dataset_jobs, db_get_dataset_job_snapshot, db_record_training_run, db_update_dataset_job, db_upsert_cleaning_summary, db_upsert_dataset_job
from repositories.dashboard_repo import db_create_share_snapshot, db_get_latest_dashboard_state, db_get_share_snapshot, db_save_dashboard_generation
from schemas import CleaningSummary, GoogleTokenRequest, JobRecord, JobStatus, SendOtpRequest, ShareCreateRequest, ShareCreateResponse, ShareStateResponse, TrainingRequest, TrainingResponse, TrainedModelResult, VerifyOtpRequest, DashboardAutosaveRequest

def _utc_now() -> datetime:
    return datetime.utcnow()

def _normalize_email(email: str) -> str:
    return (email or '').strip().lower()

def _is_valid_email(email: str) -> bool:
    return bool(EMAIL_PATTERN.match(_normalize_email(email)))

def _cleanup_expired_auth_state() -> None:
    now = _utc_now()
    expired_otps = [email for email, rec in otp_store.items() if rec.get('expires_at') and rec['expires_at'] <= now]
    for email in expired_otps:
        otp_store.pop(email, None)
    expired_verified = [email for email, expires_at in otp_verified_store.items() if expires_at <= now]
    for email in expired_verified:
        otp_verified_store.pop(email, None)

def _send_otp_email(email: str, otp_code: str, purpose: str) -> bool:
    smtp_host = os.getenv('SMTP_HOST', '').strip()
    smtp_port_raw = os.getenv('SMTP_PORT', '587').strip()
    smtp_user = os.getenv('SMTP_USER', '').strip()
    smtp_pass = os.getenv('SMTP_PASS', '').strip()
    smtp_from = os.getenv('SMTP_FROM', '').strip() or smtp_user
    smtp_use_tls = os.getenv('SMTP_USE_TLS', 'true').strip().lower() != 'false'
    smtp_use_ssl = os.getenv('SMTP_USE_SSL', 'false').strip().lower() == 'true'
    gmail_user = os.getenv('GMAIL_USER', '').strip()
    gmail_app_password = os.getenv('GMAIL_APP_PASSWORD', '').strip()
    if not smtp_host and gmail_user and gmail_app_password:
        smtp_host = os.getenv('GMAIL_SMTP_HOST', 'smtp.gmail.com').strip() or 'smtp.gmail.com'
        smtp_port_raw = os.getenv('GMAIL_SMTP_PORT', '587').strip() or '587'
        smtp_user = gmail_user
        smtp_pass = gmail_app_password
        smtp_from = os.getenv('GMAIL_FROM', '').strip() or gmail_user
        smtp_use_tls = os.getenv('GMAIL_USE_TLS', 'true').strip().lower() != 'false'
        smtp_use_ssl = os.getenv('GMAIL_USE_SSL', 'false').strip().lower() == 'true'
    if not smtp_host or not smtp_from:
        return False
    try:
        smtp_port = int(smtp_port_raw)
    except ValueError:
        smtp_port = 587
    subject = os.getenv('AUTH_EMAIL_SUBJECT', 'Insight AI | Verification Code').strip() or 'Insight AI | Verification Code'
    reason_by_purpose = {'login': 'sign in', 'signup': 'create your account', 'forgot_password': 'reset your password'}
    reason = reason_by_purpose.get(purpose, 'verify your email')
    text = f'Your Insight AI OTP is: {otp_code}\n\nUse this code to {reason}.\nThe code expires in {OTP_TTL_SECONDS // 60} minutes.\nIf you did not request this code, you can safely ignore this email.'
    msg = EmailMessage()
    msg['From'] = smtp_from
    msg['To'] = email
    msg['Subject'] = subject
    msg.set_content(text)
    try:
        if smtp_use_ssl:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=15, context=ssl.create_default_context()) as server:
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=15) as server:
                if smtp_use_tls:
                    server.starttls(context=ssl.create_default_context())
                if smtp_user and smtp_pass:
                    server.login(smtp_user, smtp_pass)
                server.send_message(msg)
        return True
    except Exception as exc:
        print(f'OTP email send failed for {email}: {exc}')
        return False

def _is_email_recently_verified(email: str) -> bool:
    normalized = _normalize_email(email)
    with auth_lock:
        _cleanup_expired_auth_state()
        expires_at = otp_verified_store.get(normalized)
    return bool(expires_at and expires_at > _utc_now())

def _update_job(job_id: str, **updates: Any) -> None:
    summary_payload: dict[str, Any] | None = None
    with job_lock:
        job = jobs.get(job_id)
        if not job:
            return
        for key, value in updates.items():
            setattr(job, key, value)
        summary_obj = updates.get('summary')
        if summary_obj is not None:
            if isinstance(summary_obj, dict):
                summary_payload = summary_obj
            elif hasattr(summary_obj, 'model_dump'):
                summary_payload = summary_obj.model_dump()
            elif hasattr(summary_obj, 'dict'):
                summary_payload = summary_obj.dict()
    try:
        db_update_dataset_job(job_id, updates)
        if summary_payload is not None:
            db_upsert_cleaning_summary(job_id, summary_payload)
    except Exception as db_exc:
        print(f'dataset job persistence update failed for {job_id}: {db_exc}')

def _share_file_path(share_id: str) -> Path:
    try:
        normalized = str(uuid.UUID(str(share_id).strip()))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail='Invalid share id') from exc
    return SHARE_DIR / f'{normalized}.json'

def _detect_encoding(file_path: Path) -> str:
    with file_path.open('rb') as handle:
        raw = handle.read(65536)
    guess = chardet.detect(raw)
    return guess.get('encoding') or 'utf-8'

def _read_dataframe(file_path: Path) -> pd.DataFrame:
    ext = file_path.suffix.lower()
    if ext == '.csv':
        encoding = _detect_encoding(file_path)
        return pd.read_csv(file_path, encoding=encoding)
    if ext in {'.xlsx', '.xls'}:
        return pd.read_excel(file_path)
    if ext == '.json':
        with file_path.open('r', encoding='utf-8', errors='replace') as handle:
            sample = handle.read(4096)
        if sample.strip().startswith('['):
            return pd.read_json(file_path)
        return pd.read_json(file_path, lines=True)
    raise ValueError('Unsupported file format')

def _normalize_headers(df: pd.DataFrame) -> pd.DataFrame:
    df.columns = [re.sub('_+', '_', re.sub('[^a-zA-Z0-9]+', '_', str(col).strip().lower())).strip('_') or f'column_{i}' for i, col in enumerate(df.columns)]
    return df

def _standardize_currency_columns(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    standardized: list[str] = []
    currency_pattern = re.compile('[$₹€,]')
    for col in df.columns:
        if df[col].dtype != 'object':
            continue
        series = df[col].astype(str)
        hit_rate = series.str.contains(currency_pattern, regex=True, na=False).mean()
        if hit_rate < 0.2:
            continue
        cleaned = series.str.replace('[$₹€,]', '', regex=True).str.replace('\\s', '', regex=True).str.replace('\\((.*)\\)', '-\\1', regex=True)
        numeric = pd.to_numeric(cleaned, errors='coerce')
        if numeric.notna().mean() > 0.6:
            df[col] = numeric
            standardized.append(col)
    return (df, standardized)

def _standardize_dates(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    date_cols: list[str] = []
    for col in df.columns:
        if pd.api.types.is_datetime64_any_dtype(df[col]):
            df[col] = pd.to_datetime(df[col], errors='coerce').dt.strftime('%Y-%m-%d %H:%M:%S')
            df[col] = df[col].fillna('')
            date_cols.append(col)
            continue
        if df[col].dtype != 'object':
            continue
        likely_date_name = any((token in col.lower() for token in ['date', 'time', 'month', 'year']))
        parsed = pd.to_datetime(df[col], errors='coerce', utc=False)
        parse_rate = parsed.notna().mean()
        if likely_date_name or parse_rate > 0.8:
            df[col] = parsed.dt.strftime('%Y-%m-%d %H:%M:%S')
            df[col] = df[col].fillna('')
            date_cols.append(col)
    return (df, date_cols)

def _trim_text(df: pd.DataFrame) -> tuple[pd.DataFrame, list[str]]:
    text_cols: list[str] = []
    for col in df.columns:
        if df[col].dtype == 'object':
            before = df[col].copy()
            df[col] = df[col].astype(str).str.strip()
            if not before.equals(df[col]):
                text_cols.append(col)
    return (df, text_cols)

def _clean_dataframe(df: pd.DataFrame) -> tuple[pd.DataFrame, CleaningSummary]:
    summary = CleaningSummary(rows_processed=len(df), columns_detected=len(df.columns))
    df = _normalize_headers(df)
    df, text_trimmed = _trim_text(df)
    summary.text_columns_trimmed = text_trimmed
    before_dupes = len(df)
    df = df.drop_duplicates().reset_index(drop=True)
    summary.duplicates_removed = before_dupes - len(df)
    df, standardized_numeric = _standardize_currency_columns(df)
    summary.numeric_columns_standardized = standardized_numeric
    df, date_cols = _standardize_dates(df)
    summary.date_columns_standardized = date_cols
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
            fill_value = mode.iloc[0] if not mode.empty else 'Unknown'
            df[col] = df[col].fillna(fill_value)
        nulls_filled += null_count
    summary.columns_dropped = dropped_cols
    summary.nulls_filled = nulls_filled
    outlier_flags: dict[str, int] = {}
    for col in df.columns:
        if not pd.api.types.is_numeric_dtype(df[col]):
            continue
        if any((token in col.lower() for token in ['price', 'amount', 'cost', 'revenue', 'income'])):
            negatives = int((df[col] < 0).sum())
            if negatives > 0:
                outlier_flags[col] = negatives
    summary.outliers_flagged = outlier_flags
    summary.column_names = [str(c) for c in df.columns]
    summary.message = f'I found {summary.columns_detected} columns. Removed {summary.duplicates_removed} duplicate rows, filled {summary.nulls_filled} null values, and dropped {len(summary.columns_dropped)} sparse columns.'
    return (df, summary)

def _infer_unsupervised_subtype(columns: list[str], reasoning: str='') -> str:
    context = ' '.join(columns).lower() + ' ' + (reasoning or '').lower()
    if any((token in context for token in ['anomaly', 'outlier', 'fraud', 'abnormal'])):
        return 'Anomaly Detection'
    if any((token in context for token in ['recommend', 'preference', 'rating', 'watch', 'purchase'])):
        return 'Recommendation'
    if any((token in context for token in ['topic', 'nlp', 'text', 'document', 'description'])):
        return 'Topic Modeling'
    if any((token in context for token in ['dimension', 'dimensional', 'pca', 'reduction'])):
        return 'Dimensionality Reduction'
    return 'Clustering'

def _normalize_provider_error_message(error_msg: str) -> str:
    normalized_error = (error_msg or '').strip()
    lowered_error = normalized_error.lower()
    if '402' in lowered_error or 'payment required' in lowered_error:
        return 'AI provider billing/credit limit reached.'
    if '429' in lowered_error or 'quota' in lowered_error or 'rate limit' in lowered_error:
        return 'AI provider rate limit reached.'
    if 'timeout' in lowered_error or 'timed out' in lowered_error:
        return 'AI provider request timed out.'
    if not normalized_error:
        return 'AI response unavailable.'
    return normalized_error

def _heuristic_analysis(df: pd.DataFrame, error_msg: str='Gemini response was unavailable.') -> dict[str, Any]:
    cols = [str(c) for c in df.columns]
    label_name: str | None = None
    problem_type = 'none'
    is_labeled = False
    for candidate in ['target', 'label', 'class', 'outcome', 'churn']:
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
            problem_type = 'regression'
        else:
            problem_type = 'classification'
    suggested = 'unsupervised'
    if is_labeled:
        suggested = 'supervised'
    elif any(('date' in c.lower() or 'time' in c.lower() for c in cols)):
        suggested = 'timeseries'
    unsupervised_subtype = _infer_unsupervised_subtype(cols, error_msg) if suggested == 'unsupervised' else None
    normalized_error = _normalize_provider_error_message(error_msg)
    return {'is_labeled': is_labeled, 'label_name': label_name, 'problem_type': problem_type, 'suggested_model_type': suggested, 'unsupervised_subtype': unsupervised_subtype, 'target_label': label_name, 'reasoning': f'Fallback heuristic used: {normalized_error}'}

def _extract_json(text: str) -> dict[str, Any]:
    text = text.strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    start = text.find('{')
    end = text.rfind('}')
    if start >= 0 and end > start:
        return json.loads(text[start:end + 1])
    raise ValueError('Gemini did not return valid JSON')

def _analyze_with_gemini(df: pd.DataFrame) -> dict[str, Any]:
    api_key = os.getenv('GEMINI_API_KEY') or os.getenv('GOOGLE_API_KEY')
    sample = df.sample(n=min(10, len(df)), random_state=42) if len(df) > 0 else df
    sample_rows = dataframe_to_records(sample)
    payload = {'columns': [str(c) for c in df.columns], 'sample_rows': sample_rows, 'row_count': int(len(df))}
    prompt = f"You are an expert machine learning data profiler. Analyze the provided tabular sample to determine its machine learning context.\nReturn ONLY a raw JSON object (no markdown, no code blocks) with EXACTLY these keys:\n- is_labeled (boolean): true if there is an obvious target/dependent variable (e.g., 'price', 'churn', 'label', 'target', 'class'). false if it's just descriptive features.\n- label_name (string or null): the name of the target column if is_labeled is true, otherwise null.\n- problem_type (string): 'regression', 'classification', or 'none' (if unsupervised).\n- suggested_model_type (string): 'supervised', 'unsupervised', or 'timeseries'.\n- target_label (string or null): same as label_name (for redundancy).\n- reasoning (string): a short explanation of your logic.\n\nIf the data is just descriptive (e.g., ID, name, population, location) and lacks a clear target to predict, you MUST set is_labeled: false, suggested_model_type: 'unsupervised', and problem_type: 'none'.\n\nDataset payload:\n{json_dumps_safe(payload, ensure_ascii=False)}"
    try:
        raw = ''
        gemini_error: Exception | None = None
        if api_key and genai is not None:
            try:
                genai.configure(api_key=api_key)
                model = genai.GenerativeModel(_pick_gemini_model())
                response = model.generate_content(prompt)
                raw = (response.text or '').strip()
            except Exception as api_err:
                gemini_error = api_err
                print(f'!!! Gemini error in _analyze_with_gemini: {api_err}')
        else:
            gemini_error = ValueError('Gemini model is not configured')
        if not raw:
            try:
                raw = _generate_with_openrouter(messages=[{'role': 'user', 'content': prompt}], model_name=_pick_openrouter_model('OPENROUTER_ANALYSIS_MODEL', 'OPENROUTER_MODEL'))
                print('!!! Gemini failed; analysis generated via OpenRouter fallback.')
            except Exception as openrouter_err:
                raise ValueError(f'Gemini analysis failed: {gemini_error}; OpenRouter fallback failed: {openrouter_err}') from openrouter_err
        parsed = _extract_json(raw)
        result = {'is_labeled': bool(parsed.get('is_labeled', False)), 'label_name': parsed.get('label_name'), 'problem_type': str(parsed.get('problem_type', 'none')).lower(), 'suggested_model_type': str(parsed.get('suggested_model_type', 'unsupervised')).lower(), 'target_label': parsed.get('target_label') or parsed.get('label_name'), 'reasoning': str(parsed.get('reasoning', ''))}
        if result['suggested_model_type'] not in {'supervised', 'unsupervised', 'timeseries'}:
            result['suggested_model_type'] = 'supervised' if result['is_labeled'] else 'unsupervised'
        if result['problem_type'] not in {'regression', 'classification', 'none'}:
            result['problem_type'] = 'none'
        if result['suggested_model_type'] == 'unsupervised':
            raw_subtype = parsed.get('unsupervised_subtype')
            if isinstance(raw_subtype, str) and raw_subtype.strip():
                result['unsupervised_subtype'] = raw_subtype.strip()
            else:
                result['unsupervised_subtype'] = _infer_unsupervised_subtype([str(c) for c in df.columns], result['reasoning'])
        else:
            result['unsupervised_subtype'] = None
        return result
    except Exception as e:
        import traceback
        traceback.print_exc()
        return _heuristic_analysis(df, error_msg=str(e))

def process_job(job_id: str) -> None:
    with job_lock:
        job = jobs.get(job_id)
    if not job:
        return
    try:
        _update_job(job_id, status='processing', progress=5, step='Validating file')
        df = _read_dataframe(job.upload_path)
        _update_job(job_id, progress=20, step='Removing duplicates')
        cleaned_df, summary = _clean_dataframe(df)
        _update_job(job_id, progress=65, step='Fixing null values')
        gemini_analysis = _analyze_with_gemini(cleaned_df)
        summary.gemini_analysis = gemini_analysis
        if gemini_analysis.get('reasoning'):
            summary.message = f"{summary.message} {gemini_analysis['reasoning']}"
        _update_job(job_id, progress=85, step='Identifying model type')
        output_name = f'{Path(job.filename).stem}_{job_id}_cleaned.csv'
        output_path = OUTPUT_DIR / output_name
        cleaned_df.to_csv(output_path, index=False)
        _update_job(job_id, status='completed', progress=100, step='Exporting clean data', cleaned_filename=output_name, summary=summary)
    except Exception as exc:
        _update_job(job_id, status='failed', step='Failed', error=str(exc), progress=100)

def _get_state_item(state_map: dict[Any, Any], widget_id: int) -> Any:
    if widget_id in state_map:
        return state_map[widget_id]
    return state_map.get(str(widget_id))

def _as_int_or_none(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None

def _is_generic_dashboard_title(value: str | None) -> bool:
    normalized = _to_compact_text(value or '').lower()
    return normalized in {'dashboard', 'my dashboard', 'new dashboard', 'untitled', 'untitled dashboard'}

def _extract_title_from_widgets(widgets: list[dict[str, Any]]) -> str:
    for widget in widgets:
        if _to_compact_text(widget.get('type') or '').lower() != 'title_widget':
            continue
        title = _to_compact_text(widget.get('title') or '')
        if title:
            return title
    return ''

def _build_widgets_from_dashboard_state(state: dict[str, Any]) -> list[dict[str, Any]]:
    raw_widgets = state.get('widgetConfigs')
    if not isinstance(raw_widgets, list):
        return []
    raw_order = state.get('widgetOrder')
    order = [item for item in raw_order if isinstance(item, int)] if isinstance(raw_order, list) else []
    raw_layouts = state.get('widgetLayouts')
    layouts = raw_layouts if isinstance(raw_layouts, dict) else {}
    raw_heights = state.get('widgetHeights')
    heights = raw_heights if isinstance(raw_heights, dict) else {}
    raw_styles = state.get('blockStyles')
    styles = raw_styles if isinstance(raw_styles, dict) else {}
    raw_overrides = state.get('presentationInsightOverrides')
    insight_overrides = raw_overrides if isinstance(raw_overrides, dict) else {}
    raw_images = state.get('widgetImages')
    widget_images = raw_images if isinstance(raw_images, dict) else {}
    widgets_by_id: dict[int, dict[str, Any]] = {}
    for item in raw_widgets:
        if not isinstance(item, dict):
            continue
        widget_id = item.get('id')
        if not isinstance(widget_id, int):
            continue
        payload = item.get('payload')
        if payload is None:
            payload = {}
        elif not isinstance(payload, (dict, list)):
            payload = {'value': _to_compact_text(str(payload))}
        widget: dict[str, Any] = {'id': widget_id, 'type': _to_compact_text(item.get('type') or 'widget') or 'widget', 'title': _to_compact_text(item.get('title') or '') or None, 'size': item.get('size'), 'explanation': _to_compact_text(item.get('explanation') or '') or None, 'payload': payload}
        widget_style = item.get('style')
        if isinstance(widget_style, dict) and widget_style:
            widget['style'] = widget_style
        else:
            style_from_state = _get_state_item(styles, widget_id)
            if isinstance(style_from_state, dict) and style_from_state:
                widget['style'] = style_from_state
        layout_from_state = _get_state_item(layouts, widget_id)
        if isinstance(layout_from_state, dict):
            layout_x = _as_int_or_none(layout_from_state.get('x'))
            layout_y = _as_int_or_none(layout_from_state.get('y'))
            layout_w = _as_int_or_none(layout_from_state.get('w'))
            layout_h = _as_int_or_none(layout_from_state.get('h'))
            if None not in {layout_x, layout_y, layout_w, layout_h}:
                widget['layoutX'] = max(0, int(layout_x))
                widget['layoutY'] = max(0, int(layout_y))
                widget['layoutW'] = max(1, int(layout_w))
                widget['layoutH'] = max(1, int(layout_h))
        height_px = _as_int_or_none(_get_state_item(heights, widget_id))
        if isinstance(height_px, int) and height_px > 0:
            widget['heightPx'] = int(height_px)
        override_from_state = _get_state_item(insight_overrides, widget_id)
        if isinstance(override_from_state, list):
            normalized_override = [_to_compact_text(str(entry)) for entry in override_from_state if _to_compact_text(str(entry))]
            if normalized_override:
                widget['insightOverride'] = normalized_override
        image_from_state = _to_compact_text(_get_state_item(widget_images, widget_id) or '')
        if image_from_state:
            widget['imageUrl'] = image_from_state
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

@router.post('/auth/send-otp')
def send_auth_otp(req: SendOtpRequest) -> dict[str, Any]:
    email = _normalize_email(req.email)
    purpose = (req.purpose or 'login').strip().lower()
    if purpose not in {'login', 'signup', 'forgot_password'}:
        purpose = 'login'
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Please provide a valid email address.')
    now = _utc_now()
    with auth_lock:
        _cleanup_expired_auth_state()
        existing = otp_store.get(email)
        if existing and existing.get('resend_after') and (existing['resend_after'] > now):
            retry_after = int((existing['resend_after'] - now).total_seconds())
            raise HTTPException(status_code=429, detail=f'Please wait {max(retry_after, 1)}s before requesting another OTP.')
        db_existing = db_get_latest_active_otp(email, purpose=purpose)
        db_resend_after = db_existing.get('resend_after') if isinstance(db_existing, dict) else None
        if db_resend_after:
            current_for_compare = now.replace(tzinfo=db_resend_after.tzinfo)
            if db_resend_after > current_for_compare:
                retry_after = int((db_resend_after - current_for_compare).total_seconds())
                raise HTTPException(status_code=429, detail=f'Please wait {max(retry_after, 1)}s before requesting another OTP.')
        otp_code = f'{random.randint(0, 999999):06d}'
        otp_store[email] = {'code': otp_code, 'purpose': purpose, 'expires_at': now + timedelta(seconds=OTP_TTL_SECONDS), 'resend_after': now + timedelta(seconds=OTP_RESEND_SECONDS), 'attempts': 0}
    db_store_otp(email=email, purpose=purpose, code=otp_code, expires_at=now + timedelta(seconds=OTP_TTL_SECONDS), resend_after=now + timedelta(seconds=OTP_RESEND_SECONDS))
    delivered = _send_otp_email(email, otp_code, purpose)
    if delivered:
        return {'ok': True, 'delivery': 'email', 'expires_in_seconds': OTP_TTL_SECONDS}
    if not AUTH_ALLOW_DEV_OTP:
        raise HTTPException(status_code=500, detail='OTP email could not be delivered. Configure Gmail/SMTP settings on the backend and try again.')
    print(f'DEV OTP for {email}: {otp_code}')
    return {'ok': True, 'delivery': 'dev-console', 'dev_otp': otp_code, 'expires_in_seconds': OTP_TTL_SECONDS}

@router.post('/auth/verify-otp')
def verify_auth_otp(req: VerifyOtpRequest) -> dict[str, Any]:
    email = _normalize_email(req.email)
    code = (req.code or '').strip()
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Please provide a valid email address.')
    if not re.fullmatch('\\d{6}', code):
        raise HTTPException(status_code=400, detail='OTP must be a 6-digit code.')
    now = _utc_now()
    with auth_lock:
        _cleanup_expired_auth_state()
        record = otp_store.get(email)
        if record:
            if record['expires_at'] <= now:
                otp_store.pop(email, None)
                raise HTTPException(status_code=400, detail='OTP expired. Please request a new code.')
            record['attempts'] = int(record.get('attempts', 0)) + 1
            if record['attempts'] > 8:
                otp_store.pop(email, None)
                raise HTTPException(status_code=429, detail='Too many incorrect attempts. Please request a new OTP.')
            if record['code'] != code:
                raise HTTPException(status_code=400, detail='Invalid OTP. Please check and try again.')
            otp_store.pop(email, None)
            otp_verified_store[email] = now + timedelta(seconds=OTP_VERIFIED_TTL_SECONDS)
            return {'ok': True, 'verified': True, 'verified_for_seconds': OTP_VERIFIED_TTL_SECONDS}
    db_ok, db_reason = db_verify_and_consume_otp(email=email, code=code, max_attempts=8)
    if db_ok:
        with auth_lock:
            otp_verified_store[email] = _utc_now() + timedelta(seconds=OTP_VERIFIED_TTL_SECONDS)
        return {'ok': True, 'verified': True, 'verified_for_seconds': OTP_VERIFIED_TTL_SECONDS}
    if db_reason == 'too_many':
        raise HTTPException(status_code=429, detail='Too many incorrect attempts. Please request a new OTP.')
    if db_reason == 'expired':
        raise HTTPException(status_code=400, detail='OTP expired. Please request a new code.')
    if db_reason == 'invalid':
        raise HTTPException(status_code=400, detail='Invalid OTP. Please check and try again.')
    if db_reason == 'not_found':
        raise HTTPException(status_code=400, detail='OTP not found or expired. Please request a new code.')
    raise HTTPException(status_code=400, detail='OTP could not be verified. Please request a new code.')

@router.post('/auth/register')
def register_user(req: dict[str, Any]) -> dict[str, Any]:
    email = _normalize_email(req.get('email', ''))
    name = (req.get('name') or '').strip()
    password = (req.get('password') or '').strip()
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Please provide a valid email address.')
    if not name:
        raise HTTPException(status_code=400, detail='Please provide your name.')
    if len(password) < 6:
        raise HTTPException(status_code=400, detail='Password must be at least 6 characters.')
    existing = db_get_user_by_email(email)
    if existing:
        raise HTTPException(status_code=400, detail='An account with this email already exists.')
    try:
        user = db_create_user(email=email, name=name, password=password)
    except Exception as exc:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f'Database error: {str(exc)}')
    if not user:
        raise HTTPException(status_code=500, detail='Failed to create account. Please try again.')
    return {'ok': True, 'user': user}

@router.post('/auth/login')
def login_user(req: dict[str, Any]) -> dict[str, Any]:
    email = _normalize_email(req.get('email', ''))
    password = (req.get('password') or '').strip()
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Please provide a valid email address.')
    if not password:
        raise HTTPException(status_code=400, detail='Please provide your password.')
    user = db_verify_user_credentials(email=email, password=password)
    if user is None:
        raise HTTPException(status_code=401, detail='Invalid email or password.')
    if isinstance(user, dict) and user.get('error') == 'google_only':
        raise HTTPException(status_code=400, detail='This email is registered with Google. Please use Google sign-in.')
    return {'ok': True, 'user': user}

@router.post('/auth/reset-password')
def reset_user_password(req: dict[str, Any]) -> dict[str, Any]:
    email = _normalize_email(req.get('email', ''))
    new_password = (req.get('new_password') or '').strip()
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Please provide a valid email address.')
    if len(new_password) < 6:
        raise HTTPException(status_code=400, detail='Password must be at least 6 characters.')
    if not _is_email_recently_verified(email):
        raise HTTPException(status_code=403, detail='Please verify your email with OTP first.')
    user = db_get_user_by_email(email)
    if not user:
        raise HTTPException(status_code=404, detail='No account found for this email.')
    success = db_update_user_password(email=email, new_password=new_password)
    if not success:
        raise HTTPException(status_code=500, detail='Failed to reset password. Please try again.')
    return {'ok': True}

@router.delete('/auth/account')
def delete_user_account(req: dict[str, Any]) -> dict[str, Any]:
    email = _normalize_email(req.get('email', ''))
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Please provide a valid email address.')
    success = db_delete_user_account(email)
    if not success:
        raise HTTPException(status_code=500, detail='Failed to delete account. Please try again.')
    return {'ok': True, 'message': 'Account deleted successfully'}

@router.post('/auth/google/verify')
def verify_google_id_token(req: GoogleTokenRequest) -> dict[str, Any]:
    token = (req.id_token or '').strip()
    if not token:
        raise HTTPException(status_code=400, detail='Missing Google ID token.')
    if google_id_token is None or google_auth_requests is None:
        raise HTTPException(status_code=500, detail='Google auth dependencies are not installed on the backend.')
    google_client_id = os.getenv('GOOGLE_CLIENT_ID', '').strip() or os.getenv('NEXT_PUBLIC_GOOGLE_CLIENT_ID', '').strip()
    if not google_client_id:
        raise HTTPException(status_code=500, detail='GOOGLE_CLIENT_ID is not configured on the backend.')
    skew_raw = os.getenv('GOOGLE_AUTH_CLOCK_SKEW_SECONDS', '180').strip()
    try:
        clock_skew_seconds = max(0, int(skew_raw))
    except ValueError:
        clock_skew_seconds = 180
    verification_request = google_auth_requests.Request()

    def _verify_with_skew(skew_seconds: int) -> dict[str, Any]:
        try:
            return google_id_token.verify_oauth2_token(token, verification_request, google_client_id, clock_skew_in_seconds=skew_seconds)
        except TypeError:
            return google_id_token.verify_oauth2_token(token, verification_request, google_client_id)
    try:
        info = _verify_with_skew(clock_skew_seconds)
    except Exception as exc:
        message = str(exc)
        if 'Token used too early' in message and clock_skew_seconds < 600:
            try:
                info = _verify_with_skew(600)
            except Exception as retry_exc:
                retry_message = str(retry_exc)
                if 'Token used too early' in retry_message:
                    raise HTTPException(status_code=400, detail='Google sign-in failed because system time appears out of sync. Please correct your device date/time and try again.')
                raise HTTPException(status_code=400, detail=f'Invalid Google token: {retry_exc}')
        elif 'Token used too early' in message:
            raise HTTPException(status_code=400, detail='Google sign-in failed because system time appears out of sync. Please correct your device date/time and try again.')
        else:
            raise HTTPException(status_code=400, detail=f'Invalid Google token: {exc}')
    issuer = str(info.get('iss', ''))
    if issuer not in {'accounts.google.com', 'https://accounts.google.com'}:
        raise HTTPException(status_code=400, detail='Invalid token issuer.')
    if not info.get('email_verified'):
        raise HTTPException(status_code=400, detail='Google email is not verified.')
    email = _normalize_email(str(info.get('email', '')))
    if not _is_valid_email(email):
        raise HTTPException(status_code=400, detail='Google account did not provide a valid email.')
    profile = {'sub': str(info.get('sub', '')), 'email': email, 'name': str(info.get('name') or info.get('given_name') or 'Google User'), 'picture': str(info.get('picture') or '')}
    try:
        db_upsert_google_identity(profile)
    except Exception as db_exc:
        print(f'google identity persistence failed for {email}: {db_exc}')
    return {'ok': True, 'profile': profile}

@router.post('/upload', response_model=JobStatus, status_code=202)
async def upload_file(background_tasks: BackgroundTasks, file: UploadFile=File(...), x_user_email: str | None = Header(default=None)) -> JobStatus:
    user_email = _normalize_email(x_user_email or '') or None
    ext = Path(file.filename or '').suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail='Unsupported file type. Use CSV, XLSX, XLS, or JSON.')
    job_id = str(uuid.uuid4())
    upload_path = UPLOAD_DIR / f'{job_id}{ext}'
    bytes_written = 0
    with upload_path.open('wb') as handle:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            handle.write(chunk)
            bytes_written += len(chunk)
    if bytes_written == 0:
        if upload_path.exists():
            upload_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail='Uploaded file is empty.')
    record = JobRecord(job_id=job_id, filename=file.filename or f'upload{ext}', upload_path=upload_path)
    with job_lock:
        jobs[job_id] = record
    try:
        db_upsert_dataset_job(external_job_id=record.job_id, filename=record.filename, upload_path=str(record.upload_path), status=record.status, progress=record.progress, step=record.step, user_email=user_email)
    except Exception as db_exc:
        print(f'dataset job persistence create failed for {record.job_id}: {db_exc}')
    threading.Thread(target=process_job, args=(job_id,)).start()
    return JobStatus(job_id=record.job_id, status=record.status, progress=record.progress, step=record.step, filename=record.filename, created_at=record.created_at)

def main():
    pass
if __name__ == '__main__':
    import uvicorn
    uvicorn.run('main:app', host='0.0.0.0', port=8000, reload=True)