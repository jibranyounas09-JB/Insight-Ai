import json
import uuid
from typing import Any

from core.db import _connect, _model_type_enum, _to_compact_text
from repositories.job_repo import _resolve_dataset_job_internal_id


def db_create_share_snapshot(share_id: str, state: dict[str, Any]) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            cur.execute(
                '''
                INSERT INTO "DashboardShare" ("id", "shareId", "state", "createdAt", "updatedAt")
                VALUES (%s, %s, %s::jsonb, NOW(), NOW())
                ON CONFLICT ("shareId")
                DO UPDATE SET "state" = EXCLUDED."state", "updatedAt" = NOW()
                ''',
                (str(uuid.uuid4()), share_id, json.dumps(state, ensure_ascii=False)),
            )
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"create share snapshot error: {exc}")
        return False
    finally:
        conn.close()


def db_get_share_snapshot(share_id: str) -> dict[str, Any] | None:
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            cur.execute(
                'SELECT "shareId", "state" FROM "DashboardShare" WHERE "shareId" = %s LIMIT 1',
                (share_id,),
            )
            row = cur.fetchone()
            if not row:
                return None
            state = row.get("state") if isinstance(row, dict) else None
            if not isinstance(state, dict):
                return None
            return {"share_id": str(row["shareId"]), "state": state}
    except Exception as exc:  # noqa: BLE001
        print(f"get share snapshot error: {exc}")
        return None
    finally:
        conn.close()


def db_get_latest_dashboard_state(external_job_id: str) -> dict[str, Any] | None:
    conn = _connect()
    if conn is None:
        return None

    try:
        with conn.cursor() as cur:
            dataset_job_id = _resolve_dataset_job_internal_id(cur, external_job_id)
            if not dataset_job_id:
                return None

            cur.execute(
                '''
                SELECT
                  "id",
                  "title",
                  "chartTheme",
                  "stylingBgColor"
                FROM "DashboardProject"
                WHERE "datasetJobId" = %s
                ORDER BY "updatedAt" DESC
                LIMIT 1
                ''',
                (dataset_job_id,),
            )
            project = cur.fetchone()
            if not project:
                return None

            project_id = str(project["id"])
            cur.execute(
                '''
                SELECT
                  "widgetId",
                  "type",
                  "title",
                  "size",
                  "layoutX",
                  "layoutY",
                  "layoutW",
                  "layoutH",
                  "heightPx",
                  "displayOrder",
                  "explanation",
                  "payload",
                  "style",
                  "insightOverride",
                  "imageUrl"
                FROM "DashboardWidget"
                WHERE "projectId" = %s
                ORDER BY COALESCE("displayOrder", 2147483647) ASC, "createdAt" ASC
                ''',
                (project_id,),
            )
            widget_rows = cur.fetchall() or []
            if not widget_rows:
                return None

            widget_configs: list[dict[str, Any]] = []
            widget_order: list[int] = []
            widget_layouts: dict[str, dict[str, int]] = {}
            widget_heights: dict[str, int] = {}
            fallback_widget_id = 0

            for row in widget_rows:
                widget_id_raw = row.get("widgetId")
                if isinstance(widget_id_raw, int):
                    widget_id = widget_id_raw
                else:
                    while fallback_widget_id in widget_order:
                        fallback_widget_id += 1
                    widget_id = fallback_widget_id
                    fallback_widget_id += 1

                if widget_id in widget_order:
                    continue

                widget: dict[str, Any] = {
                    "id": widget_id,
                    "type": _to_compact_text(row.get("type") or "widget") or "widget",
                    "title": _to_compact_text(row.get("title") or ""),
                    "size": _to_compact_text(row.get("size") or "") or "medium",
                    "explanation": _to_compact_text(row.get("explanation") or ""),
                }

                payload = row.get("payload")
                if isinstance(payload, (dict, list)):
                    widget["payload"] = payload

                style = row.get("style")
                if isinstance(style, dict) and style:
                    widget["style"] = style

                insight_override = row.get("insightOverride")
                if isinstance(insight_override, list) and insight_override:
                    widget["insightOverride"] = [str(item) for item in insight_override if _to_compact_text(item)]

                image_url = _to_compact_text(row.get("imageUrl") or "")
                if image_url:
                    widget["imageUrl"] = image_url

                layout_x = row.get("layoutX")
                layout_y = row.get("layoutY")
                layout_w = row.get("layoutW")
                layout_h = row.get("layoutH")
                if all(isinstance(v, int) for v in [layout_x, layout_y, layout_w, layout_h]):
                    widget_layouts[str(widget_id)] = {
                        "x": max(0, int(layout_x)),
                        "y": max(0, int(layout_y)),
                        "w": max(1, int(layout_w)),
                        "h": max(1, int(layout_h)),
                    }

                height_px = row.get("heightPx")
                if isinstance(height_px, int) and height_px > 0:
                    widget_heights[str(widget_id)] = int(height_px)

                widget_configs.append(widget)
                widget_order.append(widget_id)

            # Reconstruct top-level maps from per-widget data so the
            # frontend hydrateDashboardFromShareState can restore them.
            block_styles: dict[int, dict[str, Any]] = {}
            presentation_insight_overrides: dict[int, list[str]] = {}
            widget_images_map: dict[int, str] = {}

            for widget in widget_configs:
                wid = widget["id"]
                if isinstance(widget.get("style"), dict) and widget["style"]:
                    block_styles[wid] = widget["style"]
                if isinstance(widget.get("insightOverride"), list) and widget["insightOverride"]:
                    presentation_insight_overrides[wid] = widget["insightOverride"]
                if isinstance(widget.get("imageUrl"), str) and widget["imageUrl"]:
                    widget_images_map[wid] = widget["imageUrl"]

            state: dict[str, Any] = {
                "version": 1,
                "projectTitle": _to_compact_text(project.get("title") or "") or "Dashboard",
                "widgetConfigs": widget_configs,
                "widgetOrder": widget_order,
            }

            chart_theme = _to_compact_text(project.get("chartTheme") or "")
            if chart_theme:
                state["chartTheme"] = chart_theme

            bg_color = _to_compact_text(project.get("stylingBgColor") or "")
            if bg_color:
                state["stylingBgColor"] = bg_color

            if widget_layouts:
                state["widgetLayouts"] = widget_layouts

            if widget_heights:
                state["widgetHeights"] = widget_heights

            if block_styles:
                state["blockStyles"] = block_styles

            if presentation_insight_overrides:
                state["presentationInsightOverrides"] = presentation_insight_overrides

            if widget_images_map:
                state["widgetImages"] = widget_images_map

            return state
    except Exception as exc:  # noqa: BLE001
        print(f"get latest dashboard state error: {exc}")
        return None
    finally:
        conn.close()


def db_save_dashboard_generation(
    external_job_id: str | None,
    title: str,
    model_type: str | None,
    selected_model: str | None,
    selected_models: list[str] | None,
    widgets: list[dict[str, Any]],
    chart_theme: str | None = None,
    styling_bg_color: str | None = None,
) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            dataset_job_id = _resolve_dataset_job_internal_id(cur, external_job_id)

            title_value = _to_compact_text(title or "") or "Dashboard"
            selected_models_clean = [
                _to_compact_text(name)
                for name in (selected_models or [])
                if _to_compact_text(name)
            ]

            project_id: str | None = None
            if dataset_job_id is not None:
                cur.execute(
                    '''
                    SELECT "id"
                    FROM "DashboardProject"
                    WHERE "datasetJobId" = %s
                      AND "title" = %s
                    ORDER BY "updatedAt" DESC
                    LIMIT 1
                    ''',
                    (dataset_job_id, title_value),
                )
                row = cur.fetchone()
                if row:
                    project_id = str(row["id"])

            if project_id is None:
                project_id = str(uuid.uuid4())
                cur.execute(
                    '''
                    INSERT INTO "DashboardProject" (
                      "id",
                      "userId",
                      "datasetJobId",
                      "title",
                      "modelType",
                      "selectedModel",
                      "selectedModels",
                      "chartTheme",
                      "stylingBgColor",
                      "stateVersion",
                      "isArchived",
                      "createdAt",
                      "updatedAt"
                    )
                    VALUES (%s, NULL, %s, %s, %s, %s, %s, %s, %s, 1, FALSE, NOW(), NOW())
                    ''',
                    (
                        project_id,
                        dataset_job_id,
                        title_value,
                        _model_type_enum(model_type) if _to_compact_text(model_type or "") else None,
                        _to_compact_text(selected_model or "") or None,
                        selected_models_clean,
                        _to_compact_text(chart_theme or "") or None,
                        _to_compact_text(styling_bg_color or "") or None,
                    ),
                )
            else:
                cur.execute(
                    '''
                    UPDATE "DashboardProject"
                    SET
                      "title" = %s,
                      "modelType" = %s,
                      "selectedModel" = %s,
                      "selectedModels" = %s,
                      "chartTheme" = COALESCE(%s, "chartTheme"),
                      "stylingBgColor" = COALESCE(%s, "stylingBgColor"),
                      "updatedAt" = NOW()
                    WHERE "id" = %s
                    ''',
                    (
                        title_value,
                        _model_type_enum(model_type) if _to_compact_text(model_type or "") else None,
                        _to_compact_text(selected_model or "") or None,
                        selected_models_clean,
                        _to_compact_text(chart_theme or "") or None,
                        _to_compact_text(styling_bg_color or "") or None,
                        project_id,
                    ),
                )

            cur.execute(
                'DELETE FROM "DashboardWidget" WHERE "projectId" = %s',
                (project_id,),
            )

            for idx, widget in enumerate(widgets):
                if not isinstance(widget, dict):
                    continue

                widget_id_raw = widget.get("id")
                widget_id = int(widget_id_raw) if isinstance(widget_id_raw, int) else None

                payload = widget.get("payload")
                if payload is None:
                    payload = {}
                if not isinstance(payload, (dict, list)):
                    payload = {"value": _to_compact_text(payload)}

                style = widget.get("style") if isinstance(widget.get("style"), dict) else {}
                insight_override = widget.get("insightOverride")
                if not isinstance(insight_override, list):
                    insight_override = []

                cur.execute(
                    '''
                    INSERT INTO "DashboardWidget" (
                      "id",
                      "projectId",
                      "widgetId",
                      "type",
                      "title",
                      "size",
                      "layoutX",
                      "layoutY",
                      "layoutW",
                      "layoutH",
                      "heightPx",
                      "displayOrder",
                      "explanation",
                      "payload",
                      "style",
                      "insightOverride",
                      "imageUrl",
                      "createdAt",
                      "updatedAt"
                    )
                    VALUES (
                      %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb, %s, %s, NOW(), NOW()
                    )
                    ON CONFLICT ("projectId", "widgetId")
                    DO UPDATE SET
                      "type" = EXCLUDED."type",
                      "title" = EXCLUDED."title",
                      "size" = EXCLUDED."size",
                      "layoutX" = EXCLUDED."layoutX",
                      "layoutY" = EXCLUDED."layoutY",
                      "layoutW" = EXCLUDED."layoutW",
                      "layoutH" = EXCLUDED."layoutH",
                      "heightPx" = EXCLUDED."heightPx",
                      "displayOrder" = EXCLUDED."displayOrder",
                      "explanation" = EXCLUDED."explanation",
                      "payload" = EXCLUDED."payload",
                      "style" = EXCLUDED."style",
                      "insightOverride" = EXCLUDED."insightOverride",
                      "imageUrl" = EXCLUDED."imageUrl",
                      "updatedAt" = NOW()
                    ''',
                    (
                        str(uuid.uuid4()),
                        project_id,
                        widget_id,
                        _to_compact_text(widget.get("type") or "widget") or "widget",
                        _to_compact_text(widget.get("title") or "") or None,
                        _to_compact_text(widget.get("size") or "") or None,
                        int(widget.get("layoutX")) if isinstance(widget.get("layoutX"), int) else None,
                        int(widget.get("layoutY")) if isinstance(widget.get("layoutY"), int) else None,
                        int(widget.get("layoutW")) if isinstance(widget.get("layoutW"), int) else None,
                        int(widget.get("layoutH")) if isinstance(widget.get("layoutH"), int) else None,
                        int(widget.get("heightPx")) if isinstance(widget.get("heightPx"), int) else None,
                        idx,
                        _to_compact_text(widget.get("explanation") or "") or None,
                        json.dumps(payload, ensure_ascii=False),
                        json.dumps(style, ensure_ascii=False),
                        [str(item) for item in insight_override if _to_compact_text(item)],
                        _to_compact_text(widget.get("imageUrl") or "") or None,
                    ),
                )

        return True
    except Exception as exc:  # noqa: BLE001
        print(f"save dashboard generation error: {exc}")
        return False
    finally:
        conn.close()


def db_record_dashboard_chat(
    external_job_id: str | None,
    question: str,
    answer: str,
    model_type: str | None,
    selected_model: str | None,
    selected_models: list[str] | None,
    project_title: str | None,
    metadata: dict[str, Any] | None = None,
) -> bool:
    conn = _connect()
    if conn is None:
        return False

    try:
        with conn.cursor() as cur:
            dataset_job_id = _resolve_dataset_job_internal_id(cur, external_job_id)

            project_id: str | None = None
            title_value = _to_compact_text(project_title or "")
            if dataset_job_id and title_value:
                cur.execute(
                    '''
                    SELECT "id"
                    FROM "DashboardProject"
                    WHERE "datasetJobId" = %s
                      AND "title" = %s
                    ORDER BY "updatedAt" DESC
                    LIMIT 1
                    ''',
                    (dataset_job_id, title_value),
                )
                row = cur.fetchone()
                if row:
                    project_id = str(row["id"])
            elif dataset_job_id:
                cur.execute(
                    '''
                    SELECT "id"
                    FROM "DashboardProject"
                    WHERE "datasetJobId" = %s
                    ORDER BY "updatedAt" DESC
                    LIMIT 1
                    ''',
                    (dataset_job_id,),
                )
                row = cur.fetchone()
                if row:
                    project_id = str(row["id"])

            selected_models_clean = [
                _to_compact_text(name)
                for name in (selected_models or [])
                if _to_compact_text(name)
            ]

            session_id = str(uuid.uuid4())
            cur.execute(
                '''
                INSERT INTO "DashboardChatSession" (
                  "id",
                  "projectId",
                  "datasetJobId",
                  "userId",
                  "title",
                  "modelType",
                  "selectedModel",
                  "selectedModels",
                  "createdAt",
                  "updatedAt"
                )
                VALUES (%s, %s, %s, NULL, %s, %s, %s, %s, NOW(), NOW())
                ''',
                (
                    session_id,
                    project_id,
                    dataset_job_id,
                    title_value or "Dashboard Chat",
                    _model_type_enum(model_type) if _to_compact_text(model_type or "") else None,
                    _to_compact_text(selected_model or "") or None,
                    selected_models_clean,
                ),
            )

            user_content = _to_compact_text(question)
            assistant_content = _to_compact_text(answer)

            cur.execute(
                '''
                INSERT INTO "DashboardChatMessage" (
                  "id", "sessionId", "role", "question", "answer", "content", "metadata", "createdAt", "updatedAt"
                )
                VALUES (%s, %s, %s, %s, NULL, %s, %s::jsonb, NOW(), NOW())
                ''',
                (
                    str(uuid.uuid4()),
                    session_id,
                    "USER",
                    user_content,
                    user_content,
                    json.dumps({"source": "user"}, ensure_ascii=False),
                ),
            )

            cur.execute(
                '''
                INSERT INTO "DashboardChatMessage" (
                  "id", "sessionId", "role", "question", "answer", "content", "metadata", "createdAt", "updatedAt"
                )
                VALUES (%s, %s, %s, NULL, %s, %s, %s::jsonb, NOW(), NOW())
                ''',
                (
                    str(uuid.uuid4()),
                    session_id,
                    "ASSISTANT",
                    assistant_content,
                    assistant_content,
                    json.dumps(metadata or {}, ensure_ascii=False),
                ),
            )

        return True
    except Exception as exc:  # noqa: BLE001
        print(f"record dashboard chat error: {exc}")
        return False
    finally:
        conn.close()
