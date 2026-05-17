from typing import Any
from core.db import _connect, _to_compact_text


def db_get_latest_training_run(external_job_id: str) -> dict[str, Any] | None:
    """Fetch the most recent training run and its model results for a job."""
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            # Get the latest training run for this job
            cur.execute(
                '''
                SELECT
                  tr."id" AS "runId",
                  tr."modelType",
                  tr."targetLabel",
                  tr."bestModelName",
                  tr."bestModelAccuracy",
                  tr."completedAt"
                FROM "TrainingRun" tr
                INNER JOIN "DatasetJob" dj ON dj."id" = tr."datasetJobId"
                WHERE dj."externalJobId" = %s
                ORDER BY tr."completedAt" DESC
                LIMIT 1
                ''',
                (external_job_id,),
            )
            run_row = cur.fetchone()
            if not run_row:
                return None

            run_id = str(run_row["runId"])
            
            # Get all model results for this training run
            cur.execute(
                '''
                SELECT
                  "name",
                  "accuracy",
                  "status",
                  "rank",
                  "metrics"
                FROM "TrainingModelResult"
                WHERE "trainingRunId" = %s
                ORDER BY "rank" ASC
                ''',
                (run_id,),
            )
            model_rows = cur.fetchall() or []

            models = [
                {
                    "name": _to_compact_text(row.get("name") or ""),
                    "accuracy": float(row.get("accuracy") or 0.0),
                    "status": _to_compact_text(row.get("status") or "done"),
                    "metrics": row.get("metrics") if row.get("metrics") else None,
                }
                for row in model_rows
            ]

            return {
                "model_type": _to_compact_text(run_row.get("modelType") or ""),
                "target_label": _to_compact_text(run_row.get("targetLabel") or "") or None,
                "best_model_name": _to_compact_text(run_row.get("bestModelName") or ""),
                "best_model_accuracy": float(run_row.get("bestModelAccuracy") or 0.0),
                "models": models,
            }
    except Exception as exc:
        print(f"get latest training run error: {exc}")
        return None
    finally:
        conn.close()
