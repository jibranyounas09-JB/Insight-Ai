from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from pydantic import BaseModel


class CleaningSummary(BaseModel):
    rows_processed: int = 0
    columns_detected: int = 0
    columns_dropped: list[str] = []
    duplicates_removed: int = 0
    nulls_filled: int = 0
    date_columns_standardized: list[str] = []
    numeric_columns_standardized: list[str] = []
    text_columns_trimmed: list[str] = []
    outliers_flagged: dict[str, int] = {}
    column_names: list[str] = []
    gemini_analysis: dict[str, Any] = {}
    message: str = ""


class JobStatus(BaseModel):
    job_id: str
    status: str
    progress: int
    step: str
    filename: str
    cleaned_filename: str | None = None
    summary: CleaningSummary | None = None
    error: str | None = None
    created_at: str
    best_model_name: str | None = None
    best_model_accuracy: float | None = None
    trained_models: list[dict[str, Any]] | None = None


@dataclass
class JobRecord:
    job_id: str
    filename: str
    upload_path: Path
    status: str = "queued"
    progress: int = 0
    step: str = "Queued"
    cleaned_filename: str | None = None
    summary: CleaningSummary | None = None
    error: str | None = None
    created_at: str = field(default_factory=lambda: datetime.utcnow().isoformat())
    best_model_name: str | None = None
    best_model_accuracy: float | None = None
    trained_models: list[dict[str, Any]] | None = None
    analysis_refresh_attempted: bool = False


class TrainingRequest(BaseModel):
    job_id: str
    modelType: str  # "supervised" | "unsupervised" | "timeseries"
    targetLabel: str | None = None
    selectedModels: list[str] = []  # User-selected models to train


class TrainedModelResult(BaseModel):
    name: str
    accuracy: float
    status: str = "done"
    metrics: dict[str, Any] | None = None  # Per-model detailed metrics (confusion_matrix, classification_report, feature_importance, etc.)


class TrainingResponse(BaseModel):
    job_id: str
    best_model: str
    models: list[TrainedModelResult]


class TrainingStartResponse(BaseModel):
    """Returned immediately by async POST /train."""
    task_id: str
    job_id: str
    status: str  # "queued"


class TrainingTaskStatus(BaseModel):
    """Returned by GET /train/status/{task_id} for polling."""
    task_id: str
    job_id: str
    status: str  # queued | processing | completed | failed
    progress: int = 0  # 0-100
    current_model: str | None = None
    step: str | None = None
    error: str | None = None
    # Populated only when status == "completed":
    results: TrainingResponse | None = None
    report: dict[str, Any] | None = None  # AI summary, aggregated metrics


class DashboardChatRequest(BaseModel):
    job_id: str
    question: str
    modelType: str | None = None
    selectedModel: str | None = None
    selectedModels: list[str] | None = None
    projectTitle: str | None = None
    selectedBlockId: int | None = None
    focusedWidget: dict[str, Any] | None = None
    widgetContext: list[dict[str, Any]] | None = None
    chatHistory: list[dict[str, str]] | None = None


class DashboardChatResponse(BaseModel):
    answer: str


class SendOtpRequest(BaseModel):
    email: str
    purpose: str = "login"


class VerifyOtpRequest(BaseModel):
    email: str
    code: str


class GoogleTokenRequest(BaseModel):
    id_token: str


class ShareCreateRequest(BaseModel):
    state: dict[str, Any]


class ShareCreateResponse(BaseModel):
    share_id: str


class ShareStateResponse(BaseModel):
    share_id: str
    state: dict[str, Any]


class DashboardGenerationRequest(BaseModel):
    job_id: str
    modelType: str
    selectedModel: str | None = None
    selectedModels: list[str] | None = None
    projectTitle: str | None = None


class DashboardAutosaveRequest(BaseModel):
    job_id: str
    state: dict[str, Any]
    modelType: str | None = None
    selectedModel: str | None = None
    selectedModels: list[str] | None = None
    projectTitle: str | None = None


class WidgetGenerationRequest(BaseModel):
    job_id: str
    widget_description: str | None = None
    chart_type: str | None = None
    selected_columns: list[str] | None = None
    x_axis: str | None = None
    y_axis: str | None = None
    hue_axis: str | None = None
    z_axis: str | None = None
