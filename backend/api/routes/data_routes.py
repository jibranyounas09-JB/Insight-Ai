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
from core import ALLOWED_EXTENSIONS, AUTH_ALLOW_DEV_OTP, EMAIL_PATTERN, OTP_RESEND_SECONDS, OTP_TTL_SECONDS, OTP_VERIFIED_TTL_SECONDS, OUTPUT_DIR, SHARE_DIR, UPLOAD_DIR, auth_lock, job_lock, jobs, otp_store, otp_verified_store, training_lock, training_tasks
from core.json_utils import dataframe_to_records, json_dumps_safe
from llm_utils import _generate_with_openrouter, _pick_gemini_model, _pick_openrouter_model, _to_compact_text
from repositories.user_repo import db_get_latest_active_otp, db_store_otp, db_upsert_google_identity, db_verify_and_consume_otp
from repositories.job_repo import db_delete_dataset_job, db_list_dataset_jobs, db_get_dataset_job_snapshot, db_record_training_run, db_update_dataset_job, db_upsert_cleaning_summary, db_upsert_dataset_job
from repositories.dashboard_repo import db_create_share_snapshot, db_get_latest_dashboard_state, db_get_share_snapshot, db_save_dashboard_generation
from repositories.training_repo import db_get_latest_training_run
from schemas import CleaningSummary, GoogleTokenRequest, JobRecord, JobStatus, SendOtpRequest, ShareCreateRequest, ShareCreateResponse, ShareStateResponse, TrainingRequest, TrainingResponse, TrainingStartResponse, TrainingTaskStatus, TrainedModelResult, VerifyOtpRequest, DashboardAutosaveRequest
from services.training_service import create_training_task, get_training_task, run_training_pipeline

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

@router.get('/health')
def health() -> dict[str, str]:
    return {'status': 'ok'}

@router.get('/test-train')
def test_train() -> dict[str, str]:
    """Test endpoint to verify /train route is accessible"""
    return {'message': 'Train endpoint is accessible', 'status': 'ready'}

@router.get('/datasets')
def list_datasets(limit: int=200, x_user_email: str | None = Header(default=None)) -> dict[str, Any]:
    user_email = _normalize_email(x_user_email or '')
    db_items = db_list_dataset_jobs(limit=limit, user_email=user_email or None)
    if db_items:
        return {'datasets': db_items, 'source': 'database'}
    # If DB returned empty because no user_email was provided, fall through to memory
    # but still filter by user context from in-memory store (best-effort)
    with job_lock:
        records = list(jobs.values())

    def _record_to_payload(record: JobRecord) -> dict[str, Any]:
        rows_processed = 0
        if record.summary is not None:
            rows_processed = int(record.summary.rows_processed or 0)
        return {'job_id': record.job_id, 'filename': record.filename, 'status': _to_compact_text(record.status or 'queued').lower(), 'progress': int(record.progress or 0), 'step': _to_compact_text(record.step or 'Queued'), 'cleaned_filename': record.cleaned_filename, 'error': record.error, 'created_at': _to_compact_text(record.created_at), 'updated_at': _to_compact_text(record.created_at), 'best_model_name': record.best_model_name, 'best_model_accuracy': record.best_model_accuracy, 'rows_processed': rows_processed}
    sorted_records = sorted(records, key=lambda item: _to_compact_text(item.created_at), reverse=True)
    datasets = [_record_to_payload(item) for item in sorted_records[:max(1, min(int(limit or 200), 500))]]
    return {'datasets': datasets, 'source': 'memory'}

@router.delete('/datasets/{job_id}')
def delete_dataset(job_id: str, x_user_email: str | None = Header(default=None)) -> dict[str, Any]:
    user_email = _normalize_email(x_user_email or '') or None
    external_job_id = _to_compact_text(job_id or '')
    if not external_job_id:
        raise HTTPException(status_code=400, detail='job_id is required')
    try:
        external_job_id = str(uuid.UUID(external_job_id))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail='Invalid job_id') from exc
    db_result = db_delete_dataset_job(external_job_id, user_email=user_email)
    db_error = _to_compact_text(db_result.get('error') or '')
    db_not_found = bool(db_result.get('not_found'))
    db_deleted = bool(db_result.get('ok'))
    if db_error == 'db_unavailable':
        raise HTTPException(status_code=503, detail='Database is not available for dataset deletion')
    if db_error and (not db_not_found):
        raise HTTPException(status_code=500, detail='Failed to delete dataset from database')
    if not db_deleted and (not db_not_found):
        raise HTTPException(status_code=500, detail='Failed to delete dataset from database')
    with job_lock:
        memory_job = jobs.pop(external_job_id, None)
    if not db_deleted and memory_job is None and db_not_found:
        raise HTTPException(status_code=404, detail='Dataset not found')
    paths_to_delete: list[Path] = []
    if memory_job is not None:
        paths_to_delete.append(memory_job.upload_path)
        if memory_job.cleaned_filename:
            paths_to_delete.append(OUTPUT_DIR / memory_job.cleaned_filename)
    db_upload_path = _to_compact_text(db_result.get('upload_path') or '')
    if db_upload_path:
        paths_to_delete.append(Path(db_upload_path))
    db_cleaned_path = _to_compact_text(db_result.get('cleaned_path') or '')
    if db_cleaned_path:
        paths_to_delete.append(Path(db_cleaned_path))
    db_cleaned_filename = _to_compact_text(db_result.get('cleaned_filename') or '')
    if db_cleaned_filename:
        paths_to_delete.append(OUTPUT_DIR / db_cleaned_filename)
    for share_id in db_result.get('share_ids') or []:
        share_id_text = _to_compact_text(share_id or '')
        if share_id_text:
            paths_to_delete.append(SHARE_DIR / f'{share_id_text}.json')
    deleted_files = 0
    seen_paths: set[str] = set()
    for path in paths_to_delete:
        key = str(path)
        if key in seen_paths:
            continue
        seen_paths.add(key)
        try:
            if path.exists():
                path.unlink(missing_ok=True)
                deleted_files += 1
        except Exception as exc:
            print(f'dataset file cleanup failed for {path}: {exc}')
    return {'ok': True, 'job_id': external_job_id, 'deleted_from_database': db_deleted, 'deleted_from_memory': memory_job is not None, 'deleted_files': deleted_files}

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

@router.get('/jobs/{job_id}', response_model=JobStatus)
def get_job_status(job_id: str) -> JobStatus:
    with job_lock:
        job = jobs.get(job_id)
    if not job:
        db_snapshot = db_get_dataset_job_snapshot(job_id)
        if db_snapshot:
            return JobStatus(**db_snapshot)
        raise HTTPException(status_code=404, detail='Job not found')

    def _needs_analysis_refresh(record: JobRecord) -> bool:
        if record.analysis_refresh_attempted:
            return False
        if record.status != 'completed' or not record.cleaned_filename or (not record.summary):
            return False
        summary = record.summary
        reasoning = ''
        if isinstance(summary.gemini_analysis, dict):
            reasoning = _to_compact_text(str(summary.gemini_analysis.get('reasoning', '')))
        message = _to_compact_text(summary.message or '')
        combined = f'{reasoning}\n{message}'.lower()
        return 'fallback heuristic used:' in combined
    should_refresh = False
    with job_lock:
        current = jobs.get(job_id)
        if current and _needs_analysis_refresh(current):
            current.analysis_refresh_attempted = True
            should_refresh = True
            db_update_dataset_job(job_id, {'analysis_refresh_attempted': True})
    if should_refresh:
        try:
            output_path = OUTPUT_DIR / job.cleaned_filename
            if output_path.exists():
                refreshed_df = pd.read_csv(output_path)
                if not refreshed_df.empty:
                    refreshed_analysis = _analyze_with_gemini(refreshed_df)
                    refreshed_reasoning = _to_compact_text(str((refreshed_analysis or {}).get('reasoning', '')))
                    with job_lock:
                        current = jobs.get(job_id)
                        if current and current.summary:
                            current.summary.gemini_analysis = refreshed_analysis
                            old_message = _to_compact_text(current.summary.message or '')
                            old_message = re.split('fallback heuristic used:\\s*', old_message, maxsplit=1, flags=re.IGNORECASE)[0].strip()
                            current.summary.message = f'{old_message} {refreshed_reasoning}'.strip() if refreshed_reasoning else old_message
                            summary_payload = current.summary.model_dump() if hasattr(current.summary, 'model_dump') else current.summary.dict()
                            db_upsert_cleaning_summary(job_id, summary_payload)
        except Exception as refresh_err:
            print(f'job analysis refresh failed for {job_id}: {refresh_err}')
    with job_lock:
        job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail='Job not found')
    return JobStatus(job_id=job.job_id, status=job.status, progress=job.progress, step=job.step, filename=job.filename, cleaned_filename=job.cleaned_filename, summary=job.summary, error=job.error, created_at=job.created_at)

@router.get('/jobs/{job_id}/download')
def download_cleaned(job_id: str) -> FileResponse:
    with job_lock:
        job = jobs.get(job_id)
    if not job:
        db_snapshot = db_get_dataset_job_snapshot(job_id)
        if not db_snapshot:
            raise HTTPException(status_code=404, detail='Job not found')
        db_status = _to_compact_text(db_snapshot.get('status') or '')
        db_cleaned_filename = _to_compact_text(db_snapshot.get('cleaned_filename') or '')
        if db_status != 'completed' or not db_cleaned_filename:
            raise HTTPException(status_code=409, detail='Job is not completed yet')
        output_path = OUTPUT_DIR / db_cleaned_filename
        if not output_path.exists():
            raise HTTPException(status_code=404, detail='Cleaned file not found')
        return FileResponse(path=output_path, media_type='text/csv', filename=db_cleaned_filename)
    if job.status != 'completed' or not job.cleaned_filename:
        raise HTTPException(status_code=409, detail='Job is not completed yet')
    output_path = OUTPUT_DIR / job.cleaned_filename
    if not output_path.exists():
        raise HTTPException(status_code=404, detail='Cleaned file not found')
    return FileResponse(path=output_path, media_type='text/csv', filename=job.cleaned_filename)

@router.get('/jobs/{job_id}/preview')
def preview_cleaned_dataset(job_id: str, limit: int=50) -> dict[str, Any]:
    safe_limit = max(1, min(int(limit or 50), 100))
    with job_lock:
        job = jobs.get(job_id)
    db_snapshot = None
    if not job:
        db_snapshot = db_get_dataset_job_snapshot(job_id)
        if not db_snapshot:
            raise HTTPException(status_code=404, detail='Job not found')
    effective_status = _to_compact_text(job.status if job else db_snapshot.get('status'))
    effective_cleaned_filename = _to_compact_text(job.cleaned_filename if job else db_snapshot.get('cleaned_filename'))
    if effective_status != 'completed' or not effective_cleaned_filename:
        raise HTTPException(status_code=409, detail='Job is not completed yet')
    output_path = OUTPUT_DIR / effective_cleaned_filename
    if not output_path.exists():
        raise HTTPException(status_code=404, detail='Cleaned file not found')
    import pandas as pd
    try:
        df = pd.read_csv(output_path, nrows=safe_limit)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f'Failed to load cleaned dataset preview: {exc}') from exc
    summary = job.summary if job and job.summary is not None else db_snapshot.get('summary') if db_snapshot else None
    total_rows = 0
    if isinstance(summary, dict):
        total_rows = int(summary.get('rows_processed') or 0)
    elif summary is not None and hasattr(summary, 'rows_processed'):
        total_rows = int(getattr(summary, 'rows_processed', 0) or 0)
    rows = dataframe_to_records(df)
    columns = [{'name': str(column), 'dtype': str(df[column].dtype)} for column in df.columns]
    return {'job_id': str(job_id), 'filename': _to_compact_text(job.filename if job else db_snapshot.get('filename') if db_snapshot else ''), 'cleaned_filename': effective_cleaned_filename, 'status': effective_status, 'row_count': total_rows or len(df), 'preview_row_count': len(rows), 'column_count': len(columns), 'columns': columns, 'rows': rows}

@router.get('/jobs/{job_id}/training')
def get_training_history(job_id: str) -> dict[str, Any]:
    """Get the latest training run results for a job."""
    training_data = db_get_latest_training_run(job_id)
    if not training_data:
        raise HTTPException(status_code=404, detail='No training history found for this job')
    return training_data


@router.get('/jobs/{job_id}/training/active')
def get_active_training(job_id: str) -> dict[str, Any]:
    """Return the current in-memory training task for a job, if still running."""
    from services.training_service import get_active_training_task_for_job

    task = get_active_training_task_for_job(job_id)
    if not task:
        raise HTTPException(status_code=404, detail='No active training task for this job')
    return {
        'task_id': task.get('task_id'),
        'job_id': task.get('job_id'),
        'status': task.get('status'),
        'progress': task.get('progress', 0),
        'current_model': task.get('current_model'),
        'step': task.get('step'),
    }

@router.post('/train', response_model=TrainingStartResponse, status_code=202)
def train_model(request: TrainingRequest) -> TrainingStartResponse:
    """Start an asynchronous training job. Returns a task_id for polling."""
    print(f"\n=== Async Training Request Received ===")
    print(f"Job ID: {request.job_id}")
    print(f"Model Type: {request.modelType}")
    print(f"Target Label: {request.targetLabel}")
    print(f"Selected Models: {request.selectedModels}")

    # ── Validate job exists and is cleaned ──
    with job_lock:
        job = jobs.get(request.job_id)
    db_snapshot = None
    if not job:
        db_snapshot = db_get_dataset_job_snapshot(request.job_id)
        if not db_snapshot:
            raise HTTPException(status_code=404, detail='Job not found')
    effective_status = _to_compact_text(job.status if job else db_snapshot.get('status'))
    effective_cleaned_filename = _to_compact_text(job.cleaned_filename if job else db_snapshot.get('cleaned_filename'))
    if effective_status != 'completed' or not effective_cleaned_filename:
        raise HTTPException(status_code=400, detail='Data must be cleaned before training')
    output_path = OUTPUT_DIR / effective_cleaned_filename
    if not output_path.exists():
        raise HTTPException(status_code=404, detail='Cleaned file not found')

    # ── Create task and launch background thread ──
    task_id = create_training_task(request.job_id)

    import threading
    thread = threading.Thread(
        target=run_training_pipeline,
        args=(
            task_id,
            request.job_id,
            request.modelType,
            request.targetLabel,
            request.selectedModels,
            effective_cleaned_filename,
        ),
        daemon=True,
    )
    thread.start()

    print(f"Training task {task_id} launched in background thread")
    return TrainingStartResponse(task_id=task_id, job_id=request.job_id, status="queued")


@router.get('/train/status/{task_id}', response_model=TrainingTaskStatus)
def get_training_status(task_id: str) -> TrainingTaskStatus:
    """Poll the progress of an async training task."""
    task = get_training_task(task_id)
    if not task:
        raise HTTPException(status_code=404, detail='Training task not found')

    # Build response — only include results/report when completed
    results_payload = None
    report_payload = None

    if task.get('status') == 'completed':
        raw_results = task.get('results')
        if raw_results:
            # raw_results is a dict from TrainingResponse.model_dump()
            results_payload = TrainingResponse(**raw_results)
        report_payload = task.get('report')

    return TrainingTaskStatus(
        task_id=task.get('task_id', task_id),
        job_id=task.get('job_id', ''),
        status=task.get('status', 'queued'),
        progress=task.get('progress', 0),
        current_model=task.get('current_model'),
        step=task.get('step'),
        error=task.get('error'),
        results=results_payload,
        report=report_payload,
    )


def main():
    pass
if __name__ == '__main__':
    import uvicorn
    uvicorn.run('main:app', host='0.0.0.0', port=8000, reload=True)