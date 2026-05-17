import json
import uuid
from typing import Any

from core.db import (
    _connect,
    _fetch_user_id_by_email,
    _job_status_enum,
    _model_type_enum,
    _to_compact_text,
    _to_iso,
)
from core.json_utils import json_dumps_safe


def db_upsert_dataset_job(
    external_job_id: str,
    filename: str,
    upload_path: str | None,
    status: str,
    progress: int,
    step: str,
    user_email: str | None = None,
) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            # Resolve userId from email if provided
            user_id: str | None = None
            if user_email:
                user_id = _fetch_user_id_by_email(cur, user_email)

            cur.execute(
                '''
                INSERT INTO "DatasetJob" (
                    "id", "externalJobId", "userId", "filename", "uploadPath", "status", "progress", "step", "createdAt", "updatedAt"
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW())
                ON CONFLICT ("externalJobId")
                DO UPDATE SET
                  "userId" = COALESCE("DatasetJob"."userId", EXCLUDED."userId"),
                  "filename" = EXCLUDED."filename",
                  "uploadPath" = EXCLUDED."uploadPath",
                  "status" = EXCLUDED."status",
                  "progress" = EXCLUDED."progress",
                  "step" = EXCLUDED."step",
                  "updatedAt" = NOW()
                ''',
                (str(uuid.uuid4()), external_job_id, user_id, filename, upload_path, _job_status_enum(status), int(progress), step),
            )
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"upsert dataset job error: {exc}")
        return False
    finally:
        conn.close()


def db_update_dataset_job(external_job_id: str, updates: dict[str, Any]) -> bool:
    field_map = {
        "filename": "filename",
        "upload_path": "uploadPath",
        "uploadPath": "uploadPath",
        "status": "status",
        "progress": "progress",
        "step": "step",
        "cleaned_filename": "cleanedFilename",
        "cleanedFilename": "cleanedFilename",
        "cleaned_path": "cleanedPath",
        "cleanedPath": "cleanedPath",
        "error": "error",
        "best_model_name": "bestModelName",
        "bestModelName": "bestModelName",
        "best_model_accuracy": "bestModelAccuracy",
        "bestModelAccuracy": "bestModelAccuracy",
        "analysis_refresh_attempted": "analysisRefreshAttempted",
        "analysisRefreshAttempted": "analysisRefreshAttempted",
    }

    assignments: list[str] = []
    params: list[Any] = []

    for key, value in updates.items():
        db_col = field_map.get(key)
        if not db_col:
            continue

        if db_col == "status":
            value = _job_status_enum(_to_compact_text(value))
        elif db_col == "progress" and value is not None:
            value = int(value)
        elif db_col == "bestModelAccuracy" and value is not None:
            value = float(value)
        elif db_col == "analysisRefreshAttempted" and value is not None:
            value = bool(value)

        assignments.append(f'"{db_col}" = %s')
        params.append(value)

    if not assignments:
        return False

    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            sql = (
                'UPDATE "DatasetJob" '
                f'SET {", ".join(assignments)}, "updatedAt" = NOW() '
                'WHERE "externalJobId" = %s'
            )
            params.append(external_job_id)
            cur.execute(sql, params)
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"update dataset job error: {exc}")
        return False
    finally:
        conn.close()


def db_upsert_cleaning_summary(external_job_id: str, summary: dict[str, Any]) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            cur.execute('SELECT "id" FROM "DatasetJob" WHERE "externalJobId" = %s LIMIT 1', (external_job_id,))
            job_row = cur.fetchone()
            if not job_row:
                return False
            job_internal_id = str(job_row["id"])

            rows_processed = int(summary.get("rows_processed") or 0)
            columns_detected = int(summary.get("columns_detected") or 0)
            columns_dropped = [str(x) for x in (summary.get("columns_dropped") or [])]
            duplicates_removed = int(summary.get("duplicates_removed") or 0)
            nulls_filled = int(summary.get("nulls_filled") or 0)
            date_columns_standardized = [str(x) for x in (summary.get("date_columns_standardized") or [])]
            numeric_columns_standardized = [str(x) for x in (summary.get("numeric_columns_standardized") or [])]
            text_columns_trimmed = [str(x) for x in (summary.get("text_columns_trimmed") or [])]
            column_names = [str(x) for x in (summary.get("column_names") or [])]
            outliers_flagged = summary.get("outliers_flagged") or {}
            ai_analysis = summary.get("gemini_analysis") or summary.get("ai_analysis") or {}
            message = _to_compact_text(summary.get("message") or "")

            cur.execute(
                '''
                INSERT INTO "CleaningSummary" (
                    "id",
                  "datasetJobId",
                  "rowsProcessed",
                  "columnsDetected",
                  "columnsDropped",
                  "duplicatesRemoved",
                  "nullsFilled",
                  "dateColumnsStandardized",
                  "numericColumnsStandardized",
                  "textColumnsTrimmed",
                  "outliersFlagged",
                  "columnNames",
                  "aiAnalysis",
                    "message",
                    "createdAt",
                    "updatedAt"
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s::jsonb, %s, NOW(), NOW())
                ON CONFLICT ("datasetJobId")
                DO UPDATE SET
                  "rowsProcessed" = EXCLUDED."rowsProcessed",
                  "columnsDetected" = EXCLUDED."columnsDetected",
                  "columnsDropped" = EXCLUDED."columnsDropped",
                  "duplicatesRemoved" = EXCLUDED."duplicatesRemoved",
                  "nullsFilled" = EXCLUDED."nullsFilled",
                  "dateColumnsStandardized" = EXCLUDED."dateColumnsStandardized",
                  "numericColumnsStandardized" = EXCLUDED."numericColumnsStandardized",
                  "textColumnsTrimmed" = EXCLUDED."textColumnsTrimmed",
                  "outliersFlagged" = EXCLUDED."outliersFlagged",
                  "columnNames" = EXCLUDED."columnNames",
                  "aiAnalysis" = EXCLUDED."aiAnalysis",
                  "message" = EXCLUDED."message",
                  "updatedAt" = NOW()
                ''',
                (
                    str(uuid.uuid4()),
                    job_internal_id,
                    rows_processed,
                    columns_detected,
                    columns_dropped,
                    duplicates_removed,
                    nulls_filled,
                    date_columns_standardized,
                    numeric_columns_standardized,
                    text_columns_trimmed,
                    json_dumps_safe(outliers_flagged, ensure_ascii=False),
                    column_names,
                    json_dumps_safe(ai_analysis, ensure_ascii=False),
                    message,
                ),
            )
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"upsert cleaning summary error: {exc}")
        return False
    finally:
        conn.close()


def db_get_dataset_job_snapshot(external_job_id: str) -> dict[str, Any] | None:
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            cur.execute(
                '''
                SELECT
                  j."externalJobId",
                  j."filename",
                  j."status"::text AS status,
                  j."progress",
                  j."step",
                  j."cleanedFilename",
                  j."error",
                  j."createdAt",
                  j."bestModelName",
                  j."bestModelAccuracy",
                  j."analysisRefreshAttempted",
                  s."id" AS "summaryId",
                  s."rowsProcessed",
                  s."columnsDetected",
                  s."columnsDropped",
                  s."duplicatesRemoved",
                  s."nullsFilled",
                  s."dateColumnsStandardized",
                  s."numericColumnsStandardized",
                  s."textColumnsTrimmed",
                  s."outliersFlagged",
                  s."columnNames",
                  s."aiAnalysis",
                  s."message"
                FROM "DatasetJob" j
                LEFT JOIN "CleaningSummary" s
                  ON s."datasetJobId" = j."id"
                WHERE j."externalJobId" = %s
                LIMIT 1
                ''',
                (external_job_id,),
            )
            row = cur.fetchone()
            if not row:
                return None

            summary: dict[str, Any] | None = None
            if row.get("summaryId") is not None:
                summary = {
                    "rows_processed": int(row.get("rowsProcessed") or 0),
                    "columns_detected": int(row.get("columnsDetected") or 0),
                    "columns_dropped": [str(x) for x in (row.get("columnsDropped") or [])],
                    "duplicates_removed": int(row.get("duplicatesRemoved") or 0),
                    "nulls_filled": int(row.get("nullsFilled") or 0),
                    "date_columns_standardized": [str(x) for x in (row.get("dateColumnsStandardized") or [])],
                    "numeric_columns_standardized": [str(x) for x in (row.get("numericColumnsStandardized") or [])],
                    "text_columns_trimmed": [str(x) for x in (row.get("textColumnsTrimmed") or [])],
                    "outliers_flagged": row.get("outliersFlagged") or {},
                    "column_names": [str(x) for x in (row.get("columnNames") or [])],
                    "gemini_analysis": row.get("aiAnalysis") or {},
                    "message": _to_compact_text(row.get("message") or ""),
                }

            return {
                "job_id": str(row.get("externalJobId") or external_job_id),
                "status": _to_compact_text(row.get("status") or "queued").lower(),
                "progress": int(row.get("progress") or 0),
                "step": _to_compact_text(row.get("step") or "Queued"),
                "filename": _to_compact_text(row.get("filename") or ""),
                "cleaned_filename": row.get("cleanedFilename"),
                "summary": summary,
                "error": row.get("error"),
                "created_at": _to_iso(row.get("createdAt")),
                "best_model_name": row.get("bestModelName"),
                "best_model_accuracy": row.get("bestModelAccuracy"),
                "analysis_refresh_attempted": bool(row.get("analysisRefreshAttempted")),
            }
    except Exception as exc:  # noqa: BLE001
        print(f"get dataset job snapshot error: {exc}")
        return None
    finally:
        conn.close()


def db_list_dataset_jobs(limit: int = 200, user_email: str | None = None) -> list[dict[str, Any]]:
    conn = _connect()
    if conn is None:
        return []

    safe_limit = max(1, min(int(limit or 200), 500))

    try:
        with conn.cursor() as cur:
            # Resolve userId from email to filter results per user
            user_id: str | None = None
            if user_email:
                user_id = _fetch_user_id_by_email(cur, user_email)

            if user_id:
                cur.execute(
                    '''
                    SELECT
                      j."externalJobId",
                      j."filename",
                      j."status"::text AS status,
                      j."progress",
                      j."step",
                      j."cleanedFilename",
                      j."error",
                      j."createdAt",
                      j."updatedAt",
                      j."bestModelName",
                      j."bestModelAccuracy",
                      s."rowsProcessed"
                    FROM "DatasetJob" j
                    LEFT JOIN "CleaningSummary" s
                      ON s."datasetJobId" = j."id"
                    WHERE j."userId" = %s
                    ORDER BY j."updatedAt" DESC
                    LIMIT %s
                    ''',
                    (user_id, safe_limit),
                )
            else:
                # No user context: return empty list to avoid leaking all data
                return []

            rows = cur.fetchall() or []

            datasets: list[dict[str, Any]] = []
            for row in rows:
                datasets.append(
                    {
                        "job_id": str(row.get("externalJobId") or ""),
                        "filename": _to_compact_text(row.get("filename") or ""),
                        "status": _to_compact_text(row.get("status") or "queued").lower(),
                        "progress": int(row.get("progress") or 0),
                        "step": _to_compact_text(row.get("step") or "Queued"),
                        "cleaned_filename": row.get("cleanedFilename"),
                        "error": row.get("error"),
                        "created_at": _to_iso(row.get("createdAt")),
                        "updated_at": _to_iso(row.get("updatedAt")),
                        "best_model_name": row.get("bestModelName"),
                        "best_model_accuracy": row.get("bestModelAccuracy"),
                        "rows_processed": int(row.get("rowsProcessed") or 0),
                    }
                )

            return datasets
    except Exception as exc:  # noqa: BLE001
        print(f"list dataset jobs error: {exc}")
        return []
    finally:
        conn.close()


def db_delete_dataset_job(external_job_id: str, user_email: str | None = None) -> dict[str, Any]:
    result: dict[str, Any] = {
        "ok": False,
        "not_found": False,
        "upload_path": None,
        "cleaned_path": None,
        "cleaned_filename": None,
        "share_ids": [],
        "error": None,
    }

    external_id = _to_compact_text(external_job_id or "")
    if not external_id:
        result["not_found"] = True
        return result

    conn = _connect()
    if conn is None:
        result["error"] = "db_unavailable"
        return result

    try:
        with conn.transaction():
            with conn.cursor() as cur:
                # Resolve userId for ownership check
                user_id: str | None = None
                if user_email:
                    user_id = _fetch_user_id_by_email(cur, user_email)

                # Build query: if we know the user, enforce ownership
                if user_id:
                    cur.execute(
                        '''
                        SELECT
                          "id",
                          "uploadPath",
                          "cleanedPath",
                          "cleanedFilename"
                        FROM "DatasetJob"
                        WHERE "externalJobId" = %s AND "userId" = %s
                        LIMIT 1
                        ''',
                        (external_id, user_id),
                    )
                else:
                    cur.execute(
                        '''
                        SELECT
                          "id",
                          "uploadPath",
                          "cleanedPath",
                          "cleanedFilename"
                        FROM "DatasetJob"
                        WHERE "externalJobId" = %s
                        LIMIT 1
                        ''',
                        (external_id,),
                    )
                row = cur.fetchone()
                if not row:
                    result["not_found"] = True
                    return result

                dataset_job_id = str(row["id"])
                result["upload_path"] = row.get("uploadPath")
                result["cleaned_path"] = row.get("cleanedPath")
                result["cleaned_filename"] = row.get("cleanedFilename")

                cur.execute(
                    '''
                    SELECT DISTINCT s."shareId"
                    FROM "DashboardShare" s
                    LEFT JOIN "DashboardProject" p
                      ON p."id" = s."projectId"
                    WHERE s."datasetJobId" = %s
                       OR p."datasetJobId" = %s
                    ''',
                    (dataset_job_id, dataset_job_id),
                )
                share_rows = cur.fetchall() or []
                result["share_ids"] = [
                    str(row.get("shareId"))
                    for row in share_rows
                    if _to_compact_text(row.get("shareId") or "")
                ]

                cur.execute(
                    '''
                    DELETE FROM "DashboardChatMessage"
                    WHERE "sessionId" IN (
                      SELECT s."id"
                      FROM "DashboardChatSession" s
                      LEFT JOIN "DashboardProject" p
                        ON p."id" = s."projectId"
                      WHERE s."datasetJobId" = %s
                         OR p."datasetJobId" = %s
                    )
                    ''',
                    (dataset_job_id, dataset_job_id),
                )

                cur.execute(
                    'DELETE FROM "DashboardChatSession" WHERE "datasetJobId" = %s',
                    (dataset_job_id,),
                )
                cur.execute(
                    '''
                    DELETE FROM "DashboardChatSession"
                    WHERE "projectId" IN (
                      SELECT "id" FROM "DashboardProject" WHERE "datasetJobId" = %s
                    )
                    ''',
                    (dataset_job_id,),
                )

                cur.execute(
                    'DELETE FROM "DashboardShare" WHERE "datasetJobId" = %s',
                    (dataset_job_id,),
                )
                cur.execute(
                    '''
                    DELETE FROM "DashboardShare"
                    WHERE "projectId" IN (
                      SELECT "id" FROM "DashboardProject" WHERE "datasetJobId" = %s
                    )
                    ''',
                    (dataset_job_id,),
                )

                cur.execute(
                    'DELETE FROM "DashboardProject" WHERE "datasetJobId" = %s',
                    (dataset_job_id,),
                )
                cur.execute(
                    'DELETE FROM "DatasetJob" WHERE "id" = %s',
                    (dataset_job_id,),
                )

                result["ok"] = cur.rowcount > 0
                return result
    except Exception as exc:  # noqa: BLE001
        print(f"delete dataset job error: {exc}")
        result["error"] = "db_error"
        return result
    finally:
        conn.close()


def _resolve_dataset_job_internal_id(cur, external_job_id: str | None) -> str | None:
    compact = _to_compact_text(external_job_id or "")
    if not compact:
        return None

    if compact.lower() == "latest":
        cur.execute('SELECT "id" FROM "DatasetJob" ORDER BY "createdAt" DESC LIMIT 1')
        row = cur.fetchone()
        return str(row["id"]) if row else None

    cur.execute(
        'SELECT "id" FROM "DatasetJob" WHERE "externalJobId" = %s LIMIT 1',
        (compact,),
    )
    row = cur.fetchone()
    return str(row["id"]) if row else None


def db_record_training_run(
    external_job_id: str,
    model_type: str,
    target_label: str | None,
    best_model_name: str,
    best_model_accuracy: float,
    models: list[dict[str, Any]],
) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            cur.execute('SELECT "id" FROM "DatasetJob" WHERE "externalJobId" = %s LIMIT 1', (external_job_id,))
            job_row = cur.fetchone()
            if not job_row:
                return False
            job_internal_id = str(job_row["id"])

            cur.execute(
                '''
                UPDATE "DatasetJob"
                SET
                  "bestModelName" = %s,
                  "bestModelAccuracy" = %s,
                  "updatedAt" = NOW()
                WHERE "externalJobId" = %s
                ''',
                (best_model_name, float(best_model_accuracy), external_job_id),
            )

            cur.execute(
                '''
                INSERT INTO "TrainingRun" (
                    "id",
                  "datasetJobId",
                  "modelType",
                  "targetLabel",
                  "bestModelName",
                  "bestModelAccuracy",
                    "completedAt",
                    "startedAt",
                    "createdAt",
                    "updatedAt"
                )
                VALUES (%s, %s, %s, %s, %s, %s, NOW(), NOW(), NOW(), NOW())
                RETURNING "id"
                ''',
                (
                    str(uuid.uuid4()),
                    job_internal_id,
                    _model_type_enum(model_type),
                    _to_compact_text(target_label or "") or None,
                    best_model_name,
                    float(best_model_accuracy),
                ),
            )
            run_row = cur.fetchone()
            if not run_row:
                return False
            training_run_id = str(run_row["id"])

            for idx, item in enumerate(models):
                model_name = _to_compact_text(item.get("name") or "Model")
                if not model_name:
                    continue
                accuracy = float(item.get("accuracy") or 0.0)
                status = _to_compact_text(item.get("status") or "done")
                rank = idx + 1
                # Serialize per-model metrics (confusion_matrix, classification_report, feature_importance, etc.)
                raw_metrics = item.get("metrics")
                metrics_json = json.dumps(raw_metrics, ensure_ascii=False) if raw_metrics else None
                cur.execute(
                    '''
                    INSERT INTO "TrainingModelResult" (
                        "id", "trainingRunId", "name", "accuracy", "status", "rank", "metrics", "createdAt", "updatedAt"
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, NOW(), NOW())
                    ON CONFLICT ("trainingRunId", "name")
                    DO UPDATE SET
                      "accuracy" = EXCLUDED."accuracy",
                      "status" = EXCLUDED."status",
                      "rank" = EXCLUDED."rank",
                      "metrics" = EXCLUDED."metrics",
                      "updatedAt" = NOW()
                    ''',
                    (str(uuid.uuid4()), training_run_id, model_name, accuracy, status, rank, metrics_json),
                )

        return True
    except Exception as exc:  # noqa: BLE001
        print(f"record training run error: {exc}")
        return False
    finally:
        conn.close()
