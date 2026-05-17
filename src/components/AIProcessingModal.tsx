"use client";
import { useState, useEffect, useRef } from "react";

/* ─── Types ─── */
type Stage = "processing" | "recommendation" | "override" | "training" | "model_selection";
type ModelType = "supervised" | "unsupervised" | "timeseries";

interface Props {
    fileName: string;
    onClose: () => void;
    processingJobId?: string | null;
    processingApiBase?: string;
    onGenerate: (config: { modelType: ModelType; targetLabel: string; selectedModel?: string; selectedModels?: string[] }) => void;
}

interface ProcessingSummary {
    rows_processed?: number;
    duplicates_removed?: number;
    nulls_filled?: number;
    columns_detected?: number;
    column_names?: string[];
    gemini_analysis?: {
        is_labeled?: boolean;
        label_name?: string | null;
        problem_type?: "regression" | "classification" | "none";
        suggested_model_type?: "supervised" | "unsupervised" | "timeseries";
        unsupervised_subtype?: string | null;
        target_label?: string | null;
        reasoning?: string;
    };
    message?: string;
}

interface ProcessingJobStatus {
    status: "queued" | "processing" | "completed" | "failed";
    progress: number;
    step: string;
    summary?: ProcessingSummary;
    error?: string;
}

/* ─── Fake column names for the label dropdown ─── */
const FAKE_COLUMNS = [
    "Price", "Sales", "Revenue", "Category", "Region",
    "Date", "CustomerAge", "Churn", "Score", "Units",
];

/* ─── Processing steps ─── */
const STEPS = [
    "Reading Dataset...",
    "Removing Duplicates",
    "Handling Null Values",
    "Encoding Categorical Data",
    "Normalizing Features",
    "Identifying Model Type...",
];

/* ─── Header status text that cycles during Stage A ─── */
const HEADER_STATES = [
    "Reading Dataset...",
    "Cleaning Missing Values...",
    "Optimizing Features...",
    "Running AutoML Analysis...",
];

/* ─── Supervised model definitions ─── */
interface TrainedModel {
    name: string;
    icon: string;
    accuracy: number;
    color: string;
    status: "pending" | "training" | "done";
}

type TaskBucket =
    | "regression"
    | "classification"
    | "clustering"
    | "dimensionality_reduction"
    | "association_anomaly"
    | "timeseries";

interface ModelRecommendation {
    name: string;
    bestFor: string;
    whyChoose: string;
    icon: string;
}

const SUPERVISED_MODELS: TrainedModel[] = [
    { name: "Random Forest", icon: "🌲", accuracy: 92.4, color: "#3ECF8E", status: "pending" },
    { name: "XGBoost", icon: "", accuracy: 95.1, color: "#00D1FF", status: "pending" },
    { name: "Neural Network", icon: "", accuracy: 89.7, color: "#8B5CF6", status: "pending" },
];

const UNSUPERVISED_MODELS: TrainedModel[] = [
    { name: "k-Means Clustering", icon: "◎", accuracy: 88.5, color: "#3ECF8E", status: "pending" },
    { name: "PCA (Principal Component Analysis)", icon: "◇", accuracy: 91.2, color: "#00D1FF", status: "pending" },
    { name: "Association Rule Learning (Apriori)", icon: "⬡", accuracy: 85.4, color: "#8B5CF6", status: "pending" },
];

/* ─── Training progress messages ─── */
const TRAINING_MESSAGES = [
    "Splitting data into train/test sets...",
    "Training Random Forest...",
    "Training XGBoost...",
    "Training Neural Network...",
    "Evaluating model performance...",
    "Computing accuracy scores...",
];

const MODEL_LIBRARY: Record<TaskBucket, { title: string; models: ModelRecommendation[] }> = {
    regression: {
        title: "Regression Models",
        models: [
            {
                name: "Linear Regression",
                bestFor: "Simple, linear relationships (e.g., house prices based on square footage).",
                whyChoose: "Fast to train and very easy to interpret.",
                icon: "▲",
            },
            {
                name: "Ridge / Lasso",
                bestFor: "Datasets with many features where some might be irrelevant.",
                whyChoose: "Prevents overfitting by penalizing complex models.",
                icon: "≡",
            },
            {
                name: "Decision Tree Regressor",
                bestFor: "Complex, non-linear data where simple lines do not fit.",
                whyChoose: "Handles outliers well and mimics human decision-making.",
                icon: "🌳",
            },
            {
                name: "Random Forest Regressor",
                bestFor: "High accuracy on large datasets.",
                whyChoose: "An ensemble of many trees that is much more stable than a single tree.",
                icon: "🌲",
            },
        ],
    },
    classification: {
        title: "Classification Models",
        models: [
            {
                name: "Logistic Regression",
                bestFor: "Binary classification (Yes/No, 0/1).",
                whyChoose: "Great baseline for simple tasks.",
                icon: "🧭",
            },
            {
                name: "Naive Bayes",
                bestFor: "Text classification and sentiment analysis.",
                whyChoose: "Probability-based and very strong with text-like features.",
                icon: "✉️",
            },
            {
                name: "K-Nearest Neighbors (KNN)",
                bestFor: "Small datasets with clear groupings.",
                whyChoose: "Simple, intuitive neighborhood-based classification.",
                icon: "🧲",
            },
            {
                name: "Support Vector Machines (SVM)",
                bestFor: "High-dimensional data (e.g., image or face recognition).",
                whyChoose: "Finds a strong class boundary with maximum separation.",
                icon: "🧱",
            },
            {
                name: "XGBoost / LightGBM",
                bestFor: "Tabular structured data in finance, operations, and analytics.",
                whyChoose: "Gold standard for speed and accuracy on structured data.",
                icon: "",
            },
        ],
    },
    clustering: {
        title: "Clustering Models",
        models: [
            {
                name: "K-Means Clustering",
                bestFor: "General purpose grouping and market segmentation.",
                whyChoose: "Simple and fast when the number of groups is known.",
                icon: "◎",
            },
            {
                name: "DBSCAN",
                bestFor: "Irregular cluster shapes and noisy data with outliers.",
                whyChoose: "Density-based clustering that does not force every point into a cluster.",
                icon: "🌀",
            },
            {
                name: "Hierarchical Clustering",
                bestFor: "Taxonomy-style grouping and dendrogram analysis.",
                whyChoose: "No need to pre-specify cluster count; useful for explainability.",
                icon: "🌿",
            },
        ],
    },
    dimensionality_reduction: {
        title: "Dimensionality Reduction Models",
        models: [
            {
                name: "PCA (Principal Component Analysis)",
                bestFor: "Speeding up training and 2D/3D data visualization.",
                whyChoose: "Compresses many variables into principal components with high variance retention.",
                icon: "◇",
            },
            {
                name: "t-SNE / UMAP",
                bestFor: "Visualizing high-dimensional data clusters for humans.",
                whyChoose: "Often shows non-linear cluster structures more clearly than PCA.",
                icon: "⬢",
            },
        ],
    },
    association_anomaly: {
        title: "Association & Anomaly Detection Models",
        models: [
            {
                name: "Apriori Algorithm",
                bestFor: "Market basket analysis and frequent co-occurrence rules.",
                whyChoose: "Finds interpretable association patterns from transactional data.",
                icon: "⬡",
            },
            {
                name: "Isolation Forest",
                bestFor: "Fraud detection and outlier/anomaly discovery.",
                whyChoose: "Explicitly isolates anomalous points instead of modeling only normal behavior.",
                icon: "🛡️",
            },
        ],
    },
    timeseries: {
        title: "Time Series Models",
        models: [
            {
                name: "Prophet",
                bestFor: "Business forecasting with seasonality and trend shifts.",
                whyChoose: "Robust baseline for practical forecasts with minimal tuning.",
                icon: "📆",
            },
            {
                name: "ARIMA",
                bestFor: "Classical univariate time series forecasting.",
                whyChoose: "Well-understood statistical model for stable temporal patterns.",
                icon: "▦",
            },
            {
                name: "LSTM",
                bestFor: "Complex sequential dependencies in longer histories.",
                whyChoose: "Captures non-linear temporal dynamics in deep learning workflows.",
                icon: "",
            },
        ],
    },
};

export default function AIProcessingModal({ fileName, onClose, onGenerate, processingJobId = null, processingApiBase = "http://localhost:8000" }: Props) {
    const [stage, setStage] = useState<Stage>("processing");
    const [checkedCount, setCheckedCount] = useState(0);
    const [headerIdx, setHeaderIdx] = useState(0);
    const [modelType, setModelType] = useState<ModelType>("supervised");
    const [showOverride, setShowOverride] = useState(false);
    const [targetLabel, setTargetLabel] = useState("No Target Label");
    const [labelSearch, setLabelSearch] = useState("");
    const [labelOpen, setLabelOpen] = useState(false);
    const [toastVisible, setToastVisible] = useState(false);
    const [progress, setProgress] = useState(0);
    const [processingError, setProcessingError] = useState("");
    const [processingSummary, setProcessingSummary] = useState<ProcessingSummary | null>(null);
    const [detectedColumns, setDetectedColumns] = useState<string[]>(FAKE_COLUMNS);
    const dropdownRef = useRef<HTMLDivElement>(null);

    /* ─── Training state ─── */
    const [trainedModels, setTrainedModels] = useState<TrainedModel[]>(SUPERVISED_MODELS.map(m => ({ ...m })));
    const [trainingIdx, setTrainingIdx] = useState(0);
    const [trainingProgress, setTrainingProgress] = useState(0);
    const [trainingMsg, setTrainingMsg] = useState(TRAINING_MESSAGES[0]);
    const [selectedModels, setSelectedModels] = useState<string[]>([]);

    /* ── Tick checkboxes one-by-one (fallback when no backend job id) ── */
    useEffect(() => {
        if (processingJobId) return;
        if (stage !== "processing") return;
        if (checkedCount >= STEPS.length) {
            setTimeout(() => setStage("recommendation"), 600);
            return;
        }
        const t = setTimeout(() => setCheckedCount((c) => c + 1), 700);
        return () => clearTimeout(t);
    }, [checkedCount, stage, processingJobId]);

    /* ── Progress bar fill (fallback mode) ── */
    useEffect(() => {
        if (processingJobId) return;
        if (stage !== "processing") return;
        const target = Math.round((checkedCount / STEPS.length) * 100);
        const t = setTimeout(() => setProgress(target), 50);
        return () => clearTimeout(t);
    }, [checkedCount, stage, processingJobId]);

    /* ── Backend processing poller ── */
    useEffect(() => {
        if (!processingJobId || stage !== "processing") return;

        let cancelled = false;
        const mapStepToIndex = (stepName: string) => {
            const step = stepName.toLowerCase();
            if (step.includes("validat") || step.includes("read")) return 1;
            if (step.includes("duplicate")) return 2;
            if (step.includes("null") || step.includes("missing")) return 3;
            if (step.includes("encoding") || step.includes("categorical")) return 4;
            if (step.includes("normaliz") || step.includes("export")) return 5;
            if (step.includes("identify") || step.includes("model")) return 6;
            return 1;
        };

        const poll = async () => {
            try {
                const res = await fetch(`${processingApiBase}/jobs/${processingJobId}`);
                const payload = (await res.json()) as ProcessingJobStatus;
                if (cancelled) return;

                if (!res.ok) {
                    setProcessingError((payload as any)?.detail || "Failed to check processing status");
                    return;
                }

                setProgress(payload.progress || 0);
                setCheckedCount(mapStepToIndex(payload.step));

                if (payload.status === "failed") {
                    setProcessingError(payload.error || "Processing failed");
                    return;
                }

                if (payload.status === "completed") {
                    setCheckedCount(STEPS.length);
                    setProgress(100);
                    setProcessingSummary(payload.summary || null);

                    const columns = payload.summary?.column_names || [];
                    if (columns.length > 0) {
                        setDetectedColumns(columns);
                    }

                    const ai = payload.summary?.gemini_analysis;
                    if (ai?.target_label) {
                        setTargetLabel(ai.target_label);
                    }
                    if (ai?.suggested_model_type) {
                        setModelType(ai.suggested_model_type);
                    }

                    setTimeout(() => {
                        if (!cancelled) setStage("recommendation");
                    }, 450);
                }
            } catch {
                if (!cancelled) setProcessingError("Unable to connect to processing backend");
            }
        };

        void poll();
        const timer = setInterval(() => {
            void poll();
        }, 1000);

        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, [processingApiBase, processingJobId, stage]);

    /* ── Cycle header text ── */
    useEffect(() => {
        if (stage !== "processing") return;
        const t = setInterval(() => setHeaderIdx((i) => (i + 1) % HEADER_STATES.length), 1800);
        return () => clearInterval(t);
    }, [stage]);

    /* ── Close dropdown on outside click ── */
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
                setLabelOpen(false);
            }
        };
        document.addEventListener("mousedown", handler);
        return () => document.removeEventListener("mousedown", handler);
    }, []);

    /* ── Training animation ── */
    useEffect(() => {
        if (stage !== "training") return;

        // Reset training state
        const targetModels = modelType === "unsupervised" ? UNSUPERVISED_MODELS : SUPERVISED_MODELS;
        setTrainingIdx(0);
        setTrainingProgress(0);
        setTrainedModels(targetModels.map(m => ({ ...m, status: "pending" })));
        setTrainingMsg(TRAINING_MESSAGES[0]);

        let cancelled = false;
        let progressVal = 0;
        let msgIdx = 0;

        // Message cycling
        const msgTimer = setInterval(() => {
            msgIdx = (msgIdx + 1) % TRAINING_MESSAGES.length;
            setTrainingMsg(TRAINING_MESSAGES[msgIdx]);
        }, 1400);

        // Progress + model training simulation
        const timer = setInterval(() => {
            progressVal += 1; // slow progress until the api responds
            if (progressVal > 85) progressVal = 85; 
            setTrainingProgress(Math.min(progressVal, 100));
        }, 200);

        const performTraining = async () => {
            if (!processingJobId) {
                // Fake complete if no process backing
                setTimeout(() => finishFake(), 3000);
                return;
            }
            try {
                const reqBody = {
                    job_id: processingJobId,
                    modelType: modelType,
                    targetLabel: targetLabel === "No Target Label" ? null : targetLabel
                };
                
                const res = await fetch(`${processingApiBase}/train`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(reqBody)
                });
                
                if (cancelled) return;

                if (!res.ok) {
                    throw new Error("Unable to start training");
                }
                
                const startData = await res.json();
                const taskId = startData.task_id;
                
                if (!taskId) {
                    throw new Error("No task_id returned from server");
                }

                // Stop the fake timers
                clearInterval(timer);
                clearInterval(msgTimer);

                // Polling loop
                let isPolling = true;
                let pollErrorCount = 0;
                let finalData: any = null;

                while (isPolling) {
                    await new Promise(resolve => setTimeout(resolve, 2000));
                    if (cancelled) return;

                    try {
                        const pollRes = await fetch(`${processingApiBase}/train/status/${taskId}`);
                        if (!pollRes.ok) {
                            pollErrorCount++;
                            if (pollErrorCount > 3) throw new Error("Failed to poll status");
                            continue;
                        }
                        pollErrorCount = 0;
                        const statusData = await pollRes.json();
                        
                        if (statusData.status === "failed") {
                            throw new Error(statusData.error || "Training failed on server");
                        }
                        
                        if (statusData.step) {
                            setTrainingMsg(statusData.step);
                        }
                        if (statusData.progress !== undefined) {
                            setTrainingProgress(statusData.progress);
                        }
                        
                        if (statusData.status === "completed") {
                            finalData = statusData;
                            isPolling = false;
                        }
                    } catch (pollErr) {
                        isPolling = false;
                        throw pollErr;
                    }
                }
                
                if (cancelled) return;
                setTrainingProgress(100);
                setTrainingMsg("Training complete!");
                
                const resultsPayload = finalData.results;
                // Map API response to our models based on name
                const updatedModels = targetModels.map(tm => {
                    const result = resultsPayload.models.find((rm: any) => rm.name === tm.name);
                    return {
                        ...tm,
                        accuracy: result ? result.accuracy : tm.accuracy,
                        status: "done" as const
                    };
                });
                
                setTrainedModels(updatedModels);
                setSelectedModels([resultsPayload.best_model || updatedModels.reduce((a, b) => a.accuracy > b.accuracy ? a : b).name]);
                
                setTimeout(() => {
                    if (!cancelled) handleGenerate();
                }, 1000);
                
            } catch (err) {
                if (!cancelled) {
                    clearInterval(timer);
                    clearInterval(msgTimer);
                    setProcessingError((err as Error).message);
                    setStage("processing"); // Abort
                }
            }
        };

        const finishFake = () => {
             clearInterval(timer);
             clearInterval(msgTimer);
             setTrainingProgress(100);
             setTrainedModels(targetModels.map(m => ({ ...m, status: "done" })));
                 setSelectedModels([targetModels.reduce((a, b) => a.accuracy > b.accuracy ? a : b).name]);
             setTimeout(() => {
                if (!cancelled) handleGenerate();
             }, 1000);
        };

        performTraining();

        return () => {
            cancelled = true;
            clearInterval(timer);
            clearInterval(msgTimer);
        };
    }, [stage, modelType, processingApiBase, processingJobId, targetLabel]);

    const toggleModelSelection = (modelName: string) => {
        setSelectedModels((prev) =>
            prev.includes(modelName)
                ? prev.filter((name) => name !== modelName)
                : [...prev, modelName]
        );
    };

    const handleTrainModel = () => {
        const recommended = modelSelectionConfig.models[0]?.name || selectedModels[0] || "";
        if (recommended && selectedModels.length === 0) {
            setSelectedModels([recommended]);
        }
        setStage("training");
    };

    const handleGenerate = () => {
        if (!processingJobId) {
            setProcessingError("No active dataset job found. Please close this modal and upload your dataset again.");
            setStage("processing");
            return;
        }

        const selected = selectedModels.length > 0
            ? selectedModels
            : (recommendedModelName ? [recommendedModelName] : []);
        setToastVisible(true);
        // Immediately trigger navigation to show loading state
        onGenerate({
            modelType,
            targetLabel,
            selectedModel: selected[0] || undefined,
            selectedModels: selected.length > 0 ? selected : undefined,
        });
        onClose();
    };

    const filteredColumns = detectedColumns.filter((c) =>
        c.toLowerCase().includes(labelSearch.toLowerCase())
    );

    const gemini = processingSummary?.gemini_analysis;
    const sanitizeAiText = (value?: string) => {
        const text = (value || "").trim();
        if (!text) return "";
        const lower = text.toLowerCase();

        if (lower.includes("http error 402") || lower.includes("payment required")) {
            return "Gemini billing/credit limit reached. Please try again later.";
        }
        if (lower.includes("http error 429") || lower.includes("rate limit") || lower.includes("quota")) {
            return "Gemini is temporarily rate-limited. Please try again in a moment.";
        }
        if (lower.includes("keys are not configured for analysis")) {
            return "Gemini analysis could not be completed, so a heuristic summary was used.";
        }
        if (lower.includes("fallback heuristic used:")) {
            return text.replace(/fallback heuristic used:\s*/i, "Automated fallback analysis used: ");
        }
        return text;
    };

    const sanitizedSummaryMessage = sanitizeAiText(processingSummary?.message);
    const sanitizedReasoning = sanitizeAiText(gemini?.reasoning);

    const toTitle = (value: string) => value ? value[0].toUpperCase() + value.slice(1) : value;
    const inferredUnsupervisedSubtype = gemini?.unsupervised_subtype?.trim()
        || (gemini?.reasoning?.toLowerCase().includes("anomaly") ? "Anomaly Detection" : "Clustering");
    const detectedTask = gemini?.problem_type && gemini.problem_type !== "none"
        ? toTitle(gemini.problem_type)
        : gemini?.suggested_model_type === "unsupervised"
            ? inferredUnsupervisedSubtype
            : gemini?.suggested_model_type === "timeseries"
                ? "Forecasting"
                : "Unknown";
    const dataTypeLabel = gemini?.is_labeled ? "Labeled Dataset" : "Unlabeled Dataset";
    const modelLabel = gemini?.suggested_model_type
        ? toTitle(gemini.suggested_model_type)
        : "Unsupervised";

    /* ── Step indicator at top ── */
    const steps = ["Upload", "Analysis", "Configure", "Dashboard"];
    const activeStep =
        stage === "processing" ? 1
            : stage === "recommendation" ? 2
                : stage === "override" ? 2
                    : stage === "training" ? 3
                        : stage === "model_selection" ? 3
                            : 2;

    const modelCards: { id: ModelType; icon: string; title: string; subtitle: string }[] = [
        { id: "supervised", icon: "", title: "Supervised", subtitle: "Predicting a specific value (Regression / Classification)" },
        { id: "unsupervised", icon: "◈", title: "Unsupervised", subtitle: "Finding hidden patterns and clusters" },
        { id: "timeseries", icon: "▲", title: "Time Series", subtitle: "Forecasting future trends over time" },
    ];

    const getTaskBucket = (): TaskBucket => {
        if (modelType === "timeseries" || gemini?.suggested_model_type === "timeseries") {
            return "timeseries";
        }

        if (modelType === "supervised" || gemini?.suggested_model_type === "supervised") {
            if (gemini?.problem_type === "regression") {
                return "regression";
            }
            return "classification";
        }

        const subtype = (gemini?.unsupervised_subtype || inferredUnsupervisedSubtype || "").toLowerCase();
        if (subtype.includes("cluster")) {
            return "clustering";
        }
        if (subtype.includes("dimension") || subtype.includes("pca") || subtype.includes("t-sne") || subtype.includes("umap")) {
            return "dimensionality_reduction";
        }
        if (subtype.includes("anomaly") || subtype.includes("association") || subtype.includes("apriori")) {
            return "association_anomaly";
        }
        return "clustering";
    };

    const taskBucket = getTaskBucket();
    const modelSelectionConfig = MODEL_LIBRARY[taskBucket];
    const recommendedModelName = modelSelectionConfig.models[0]?.name || "";

    useEffect(() => {
        if (stage !== "model_selection") return;
        if (selectedModels.length > 0) return;
        if (recommendedModelName) {
            setSelectedModels([recommendedModelName]);
        }
    }, [recommendedModelName, selectedModels.length, stage]);

    return (
        <div
            onClick={onClose}
            style={{
                position: "fixed", inset: 0, zIndex: 500,
                background: "rgba(0,0,0,0.75)", backdropFilter: "blur(10px)",
                display: "flex", alignItems: "center", justifyContent: "center",
                padding: "16px",
            }}
        >
            {/* Modal panel */}
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: "100%", maxWidth: "580px",
                    maxHeight: "92vh", overflowY: "auto",
                    background: "var(--color-glass-solid)",
                    border: "1px solid rgba(0,209,255,0.18)",
                    borderRadius: "20px",
                    boxShadow: "0 40px 120px rgba(0,0,0,0.6), 0 0 0 1px rgba(0,209,255,0.06)",
                    animation: "fadeInUp 0.3s ease",
                    position: "relative",
                }}
            >


                {/* ── Close button — inside modal, won't overlap dashboard ── */}
                <button
                    onClick={onClose}
                    style={{
                        position: "absolute", top: "14px", right: "14px",
                        width: "28px", height: "28px", borderRadius: "8px",
                        border: "1px solid var(--color-border)",
                        background: "var(--color-subtle)",
                        color: "var(--color-text-muted)",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                        zIndex: 10, transition: "all 0.15s",
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#F87171"; e.currentTarget.style.color = "#F87171"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-muted)"; }}
                >
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12" /></svg>
                </button>

                <div style={{ padding: "28px 28px 32px" }}>

                    {/* ── Step indicator ── */}
                    <div style={{ display: "flex", alignItems: "center", gap: "0", marginBottom: "28px" }}>
                        {steps.map((s, i) => (
                            <div key={s} style={{ display: "flex", alignItems: "center", flex: i < steps.length - 1 ? 1 : "none" }}>
                                <div style={{
                                    display: "flex", alignItems: "center", gap: "6px", flexShrink: 0,
                                }}>
                                    <div style={{
                                        width: "24px", height: "24px", borderRadius: "50%",
                                        background: i < activeStep ? "#00D1FF" : i === activeStep ? "rgba(0,209,255,0.15)" : "var(--color-subtle)",
                                        border: i === activeStep ? "2px solid #00D1FF" : i < activeStep ? "none" : "1px solid var(--color-border)",
                                        display: "flex", alignItems: "center", justifyContent: "center",
                                        fontSize: "0.65rem", fontWeight: 700,
                                        color: i < activeStep ? "#000" : i === activeStep ? "#00D1FF" : "var(--color-text-muted)",
                                        transition: "all 0.4s",
                                        boxShadow: i === activeStep ? "0 0 12px rgba(0,209,255,0.4)" : "none",
                                    }}>
                                        {i < activeStep ? "✓" : i + 1}
                                    </div>
                                    <span style={{
                                        fontSize: "0.68rem", fontWeight: i === activeStep ? 600 : 400,
                                        color: i === activeStep ? "#00D1FF" : i < activeStep ? "var(--color-text-secondary)" : "var(--color-text-muted)",
                                        whiteSpace: "nowrap",
                                    }}>{s}</span>
                                </div>
                                {i < steps.length - 1 && (
                                    <div style={{
                                        flex: 1, height: "1px", margin: "0 6px",
                                        background: i < activeStep ? "#00D1FF" : "var(--color-border)",
                                        transition: "background 0.4s",
                                    }} />
                                )}
                            </div>
                        ))}
                    </div>

                    {/* ════════════════════════════════════
              STAGE A — Processing
          ════════════════════════════════════ */}
                    {stage === "processing" && (
                        <div>
                            {/* Scanning circle */}
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: "24px" }}>
                                <div style={{
                                    width: "72px", height: "72px", borderRadius: "50%",
                                    border: "3px solid rgba(0,209,255,0.15)",
                                    borderTop: "3px solid #00D1FF",
                                    animation: "spin 1s linear infinite",
                                    marginBottom: "14px",
                                    boxShadow: "0 0 24px rgba(0,209,255,0.3)",
                                }} />
                                <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)", letterSpacing: "-0.02em" }}>
                                    {HEADER_STATES[headerIdx]}
                                </div>
                                <div style={{ fontSize: "0.78rem", color: "var(--color-text-muted)", marginTop: "4px" }}>
                                    {fileName}
                                </div>
                            </div>

                            {/* Progress bar */}
                            <div style={{ background: "var(--color-subtle)", borderRadius: "100px", height: "5px", marginBottom: "22px", overflow: "hidden" }}>
                                <div style={{
                                    height: "100%", borderRadius: "100px",
                                    background: "linear-gradient(90deg, #00D1FF, #8B5CF6)",
                                    width: `${progress}%`, transition: "width 0.6s ease",
                                    boxShadow: "0 0 8px rgba(0,209,255,0.5)",
                                }} />
                            </div>

                            {/* Checklist */}
                            <div style={{
                                background: "rgba(0,0,0,0.2)",
                                border: "1px solid var(--color-border)",
                                borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "column", gap: "10px",
                            }}>
                                {STEPS.map((step, i) => {
                                    const done = i < checkedCount;
                                    const active = i === checkedCount;
                                    return (
                                        <div key={step} style={{
                                            display: "flex", alignItems: "center", gap: "12px",
                                            opacity: done || active ? 1 : 0.35, transition: "opacity 0.4s",
                                        }}>
                                            <div style={{
                                                width: "20px", height: "20px", borderRadius: "50%", flexShrink: 0,
                                                border: done ? "none" : active ? "2px solid #00D1FF" : "1px solid var(--color-border)",
                                                background: done ? "linear-gradient(135deg,#00D1FF,#3ECF8E)" : "transparent",
                                                display: "flex", alignItems: "center", justifyContent: "center",
                                                boxShadow: active ? "0 0 10px rgba(0,209,255,0.4)" : done ? "0 0 8px rgba(0,209,255,0.3)" : "none",
                                                transition: "all 0.3s",
                                                animation: active ? "pulse-glow 1.2s ease-in-out infinite" : "none",
                                            }}>
                                                {done && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                                            </div>
                                            <span style={{
                                                fontSize: "0.85rem",
                                                fontWeight: done ? 500 : active ? 600 : 400,
                                                color: done ? "var(--color-text-primary)" : active ? "#00D1FF" : "var(--color-text-muted)",
                                                transition: "color 0.3s",
                                            }}>
                                                {step}
                                            </span>
                                            {done && (
                                                <span style={{ marginLeft: "auto", fontSize: "0.7rem", color: "#3ECF8E", fontWeight: 600 }}>Done</span>
                                            )}
                                            {active && (
                                                <span style={{ marginLeft: "auto" }}>
                                                    <span style={{ width: "5px", height: "5px", borderRadius: "50%", background: "#00D1FF", display: "inline-block", animation: "pulse-glow 0.8s ease-in-out infinite" }} />
                                                </span>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>

                            {processingError && (
                                <div style={{
                                    marginTop: "12px",
                                    padding: "10px 12px",
                                    borderRadius: "8px",
                                    fontSize: "0.8rem",
                                    color: "#F87171",
                                    background: "rgba(239,68,68,0.08)",
                                    border: "1px solid rgba(239,68,68,0.25)",
                                }}>
                                    {processingError}
                                </div>
                            )}
                        </div>
                    )}

                    {/* ════════════════════════════════════
              STAGE B — Recommendation
          ════════════════════════════════════ */}
                    {stage === "recommendation" && (
                        <div style={{ animation: "fadeInUp 0.35s ease" }}>
                            {/* Success header */}
                            <div style={{ textAlign: "center", marginBottom: "24px" }}>
                                <div style={{
                                    width: "56px", height: "56px", borderRadius: "50%",
                                    background: "linear-gradient(135deg,#3ECF8E22,#00D1FF22)",
                                    border: "2px solid #3ECF8E",
                                    display: "flex", alignItems: "center", justifyContent: "center",
                                    margin: "0 auto 12px",
                                    boxShadow: "0 0 24px rgba(62,207,142,0.3)",
                                }}>
                                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3ECF8E" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                                </div>
                                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "4px" }}>
                                    Preprocessing Complete!
                                </div>
                                <div style={{ fontSize: "0.8rem", color: "#3ECF8E", fontWeight: 500 }}>Model Optimized ✓</div>
                            </div>

                            {/* AI Insights panel */}
                            <div style={{
                                background: "rgba(0,209,255,0.04)",
                                border: "1px solid rgba(0,209,255,0.15)",
                                borderRadius: "12px", padding: "16px", marginBottom: "16px",
                            }}>
                                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#00D1FF", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "12px" }}>
                                    ✦ AI Insights
                                </div>
                                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "16px" }}>
                                    {[
                                        { label: "Data Type", value: dataTypeLabel, color: "#00D1FF" },
                                        { label: "Size", value: `${processingSummary?.rows_processed || 0} Rows`, color: "#8B5CF6" },
                                        { label: "Task Detected", value: detectedTask, color: "#3ECF8E", glow: true },
                                    ].map((badge) => (
                                        <div key={badge.label} style={{
                                            padding: "6px 12px", borderRadius: "8px",
                                            background: `${badge.color}10`,
                                            border: `1px solid ${badge.color}30`,
                                            boxShadow: badge.glow ? `0 0 12px ${badge.color}25` : "none",
                                        }}>
                                            <div style={{ fontSize: "0.65rem", color: badge.color, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>{badge.label}</div>
                                            <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--color-text-primary)", marginTop: "1px" }}>{badge.value}</div>
                                        </div>
                                    ))}
                                </div>

                                {processingSummary && (
                                    <div style={{
                                        marginBottom: "14px",
                                        background: "rgba(62,207,142,0.06)",
                                        border: "1px solid rgba(62,207,142,0.2)",
                                        borderRadius: "10px",
                                        padding: "10px 12px",
                                        fontSize: "0.74rem",
                                        color: "var(--color-text-secondary)",
                                        lineHeight: 1.55,
                                    }}>
                                        {sanitizedSummaryMessage || `Rows processed: ${processingSummary.rows_processed || 0}, duplicates removed: ${processingSummary.duplicates_removed || 0}, nulls filled: ${processingSummary.nulls_filled || 0}`}
                                    </div>
                                )}

                                {/* Recommendation box */}
                                <div style={{
                                    background: "rgba(139,92,246,0.06)",
                                    border: "1px solid rgba(139,92,246,0.2)",
                                    borderRadius: "10px", padding: "14px",
                                }}>
                                    <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                                        <div style={{
                                            width: "32px", height: "32px", borderRadius: "8px", flexShrink: 0,
                                            background: "linear-gradient(135deg,#8B5CF6,#00D1FF)",
                                            display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1rem",
                                        }}></div>
                                        <div>
                                            <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "4px" }}>
                                                AI Suggests:{" "}
                                                <span style={{ color: "#8B5CF6" }}>{modelLabel} {detectedTask !== "Unknown" ? detectedTask : "Model"}</span>
                                            </div>
                                            <div style={{ fontSize: "0.76rem", color: "var(--color-text-secondary)", lineHeight: 1.5 }}>
                                                {sanitizedReasoning || "Model suggestion generated from sampled cleaned data records."}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Manual override toggle */}
                            {!showOverride ? (
                                <button
                                    onClick={() => { setShowOverride(true); setStage("override"); }}
                                    style={{
                                        width: "100%", padding: "10px", borderRadius: "10px",
                                        border: "1px solid var(--color-border)",
                                        background: "var(--color-subtle)",
                                        color: "var(--color-text-secondary)",
                                        fontSize: "0.85rem", cursor: "pointer", transition: "all 0.2s",
                                        marginBottom: "12px",
                                    }}
                                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#8B5CF6"; e.currentTarget.style.color = "#8B5CF6"; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}
                                >
                                    🔧 I&apos;ll choose manually
                                </button>
                            ) : null}

                            {/* Label selector */}
                            <LabelSelector
                                filteredColumns={filteredColumns}
                                labelSearch={labelSearch}
                                setLabelSearch={setLabelSearch}
                                targetLabel={targetLabel}
                                setTargetLabel={setTargetLabel}
                                labelOpen={labelOpen}
                                setLabelOpen={setLabelOpen}
                                dropdownRef={dropdownRef}
                            />

                            {/* Generate Dashboard button */}
                            <button
                                onClick={handleGenerate}
                                className="cta-btn pulse-glow"
                                style={{
                                    width: "100%", padding: "15px", borderRadius: "12px",
                                    fontSize: "1rem", fontWeight: 700, cursor: "pointer",
                                    marginTop: "16px", display: "flex", alignItems: "center",
                                    justifyContent: "center", gap: "10px",
                                }}
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
                                <span>Generate Dashboard</span>
                            </button>
                        </div>
                    )}

                    {/* ════════════════════════════════════
              STAGE C — Manual Override
          ════════════════════════════════════ */}
                    {stage === "override" && (
                        <div style={{ animation: "fadeInUp 0.3s ease" }}>
                            <div style={{ marginBottom: "20px" }}>
                                <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "4px" }}>
                                    Choose Your Model Type
                                </div>
                                <div style={{ fontSize: "0.8rem", color: "var(--color-text-secondary)" }}>
                                    Override the AI recommendation and select manually
                                </div>
                            </div>

                            {/* Model type cards */}
                            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "20px" }}>
                                {modelCards.map((card) => (
                                    <button
                                        key={card.id}
                                        onClick={() => setModelType(card.id)}
                                        style={{
                                            display: "flex", alignItems: "center", gap: "14px",
                                            padding: "14px 16px", borderRadius: "12px", cursor: "pointer",
                                            border: modelType === card.id ? "1px solid rgba(0,209,255,0.4)" : "1px solid var(--color-border)",
                                            background: modelType === card.id ? "rgba(0,209,255,0.06)" : "var(--color-subtle)",
                                            textAlign: "left", transition: "all 0.2s",
                                            boxShadow: modelType === card.id ? "0 0 16px rgba(0,209,255,0.1)" : "none",
                                        }}
                                    >
                                        <div style={{
                                            width: "42px", height: "42px", borderRadius: "10px", flexShrink: 0,
                                            background: modelType === card.id ? "rgba(0,209,255,0.12)" : "rgba(255,255,255,0.04)",
                                            border: modelType === card.id ? "1px solid rgba(0,209,255,0.3)" : "1px solid var(--color-border)",
                                            display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.3rem",
                                        }}>
                                            {card.icon}
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <div style={{
                                                fontSize: "0.9rem", fontWeight: 600,
                                                color: modelType === card.id ? "#00D1FF" : "var(--color-text-primary)",
                                                marginBottom: "2px",
                                            }}>
                                                {card.title}
                                            </div>
                                            <div style={{ fontSize: "0.75rem", color: "var(--color-text-secondary)", lineHeight: 1.4 }}>
                                                {card.subtitle}
                                            </div>
                                        </div>
                                        {modelType === card.id && (
                                            <div style={{
                                                width: "20px", height: "20px", borderRadius: "50%",
                                                background: "#00D1FF", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                                            }}>
                                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                                            </div>
                                        )}
                                    </button>
                                ))}
                            </div>

                            {/* Label selector */}
                            <LabelSelector
                                filteredColumns={filteredColumns}
                                labelSearch={labelSearch}
                                setLabelSearch={setLabelSearch}
                                targetLabel={targetLabel}
                                setTargetLabel={setTargetLabel}
                                labelOpen={labelOpen}
                                setLabelOpen={setLabelOpen}
                                dropdownRef={dropdownRef}
                            />

                            {/* Generate Dashboard button */}
                            <button
                                onClick={handleGenerate}
                                className="cta-btn pulse-glow"
                                style={{
                                    width: "100%", padding: "15px", borderRadius: "12px",
                                    fontSize: "1rem", fontWeight: 700, cursor: "pointer",
                                    marginTop: "16px", display: "flex", alignItems: "center",
                                    justifyContent: "center", gap: "10px",
                                }}
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>
                                <span>Generate Dashboard</span>
                            </button>

                            {/* Back link */}
                            <button
                                onClick={() => { setStage("recommendation"); setShowOverride(false); }}
                                style={{
                                    width: "100%", marginTop: "10px", padding: "8px",
                                    background: "none", border: "none", cursor: "pointer",
                                    fontSize: "0.8rem", color: "var(--color-text-muted)", transition: "color 0.2s",
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.color = "var(--color-text-secondary)"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.color = "var(--color-text-muted)"; }}
                            >
                                ← Back to AI Recommendation
                            </button>
                        </div>
                    )}

                    {/* ════════════════════════════════════
              STAGE D — Training Models
          ════════════════════════════════════ */}
                    {stage === "training" && (
                        <div style={{ animation: "fadeInUp 0.3s ease" }}>
                            {/* Header */}
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: "24px" }}>
                                <div style={{
                                    width: "72px", height: "72px", borderRadius: "50%",
                                    border: "3px solid rgba(0,209,255,0.15)",
                                    borderTop: "3px solid #00D1FF",
                                    animation: "spin 1s linear infinite",
                                    marginBottom: "14px",
                                    boxShadow: "0 0 24px rgba(0,209,255,0.3)",
                                }} />
                                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "4px" }}>
                                    Training Models...
                                </div>
                                <div style={{ fontSize: "0.8rem", color: "var(--color-text-muted)", textAlign: "center" }}>
                                    {trainingMsg}
                                </div>
                            </div>

                            {/* Progress bar */}
                            <div style={{ background: "var(--color-subtle)", borderRadius: "100px", height: "5px", marginBottom: "22px", overflow: "hidden" }}>
                                <div style={{
                                    height: "100%", borderRadius: "100px",
                                    background: "linear-gradient(90deg, #00D1FF, #8B5CF6, #3ECF8E)",
                                    width: `${trainingProgress}%`, transition: "width 0.3s ease",
                                    boxShadow: "0 0 8px rgba(0,209,255,0.5)",
                                }} />
                            </div>

                            {/* Model training cards */}
                            <div style={{
                                background: "rgba(0,0,0,0.2)",
                                border: "1px solid var(--color-border)",
                                borderRadius: "12px", padding: "16px", display: "flex", flexDirection: "column", gap: "12px",
                            }}>
                                {trainedModels.map((model, i) => (
                                    <div key={model.name} style={{
                                        display: "flex", alignItems: "center", gap: "14px",
                                        padding: "14px 16px", borderRadius: "10px",
                                        background: model.status === "training" ? "rgba(0,209,255,0.06)" : model.status === "done" ? "rgba(62,207,142,0.04)" : "var(--color-subtle)",
                                        border: model.status === "training" ? "1px solid rgba(0,209,255,0.25)" : model.status === "done" ? "1px solid rgba(62,207,142,0.2)" : "1px solid var(--color-border)",
                                        transition: "all 0.4s",
                                        opacity: model.status === "pending" ? 0.4 : 1,
                                    }}>
                                        <div style={{
                                            width: "40px", height: "40px", borderRadius: "10px", flexShrink: 0,
                                            background: `${model.color}15`,
                                            border: `1px solid ${model.color}30`,
                                            display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.2rem",
                                        }}>
                                            {model.icon}
                                        </div>
                                        <div style={{ flex: 1 }}>
                                            <div style={{ fontSize: "0.88rem", fontWeight: 600, color: "var(--color-text-primary)", marginBottom: "2px" }}>
                                                {model.name}
                                            </div>
                                            <div style={{ fontSize: "0.72rem", color: model.status === "training" ? "#00D1FF" : model.status === "done" ? "#3ECF8E" : "var(--color-text-muted)" }}>
                                                {model.status === "pending" ? "Waiting..." : model.status === "training" ? "Training in progress..." : `Accuracy: ${model.accuracy}%`}
                                            </div>
                                        </div>
                                        <div style={{ flexShrink: 0 }}>
                                            {model.status === "pending" && (
                                                <div style={{ width: "20px", height: "20px", borderRadius: "50%", border: "1px solid var(--color-border)" }} />
                                            )}
                                            {model.status === "training" && (
                                                <div style={{
                                                    width: "20px", height: "20px", borderRadius: "50%",
                                                    border: "2px solid rgba(0,209,255,0.15)",
                                                    borderTop: "2px solid #00D1FF",
                                                    animation: "spin 0.8s linear infinite",
                                                }} />
                                            )}
                                            {model.status === "done" && (
                                                <div style={{
                                                    width: "20px", height: "20px", borderRadius: "50%",
                                                    background: "linear-gradient(135deg,#3ECF8E,#00D1FF)",
                                                    display: "flex", alignItems: "center", justifyContent: "center",
                                                    boxShadow: "0 0 8px rgba(62,207,142,0.3)",
                                                }}>
                                                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>

                            <div style={{ textAlign: "center", marginTop: "16px", fontSize: "0.75rem", color: "var(--color-text-muted)" }}>
                                Training {trainingIdx < 3 ? `${trainingIdx + 1}` : "3"} of 3 models...
                            </div>
                        </div>
                    )}

                    {/* ════════════════════════════════════
              STAGE E — Model Selection (results)
          ════════════════════════════════════ */}
                    {stage === "model_selection" && (
                        <div style={{ animation: "fadeInUp 0.35s ease" }}>
                            {/* Header */}
                            <div style={{ textAlign: "center", marginBottom: "24px" }}>
                                <div style={{
                                    width: "56px", height: "56px", borderRadius: "50%",
                                    background: "linear-gradient(135deg,#8B5CF622,#00D1FF22)",
                                    border: "2px solid #8B5CF6",
                                    display: "flex", alignItems: "center", justifyContent: "center",
                                    margin: "0 auto 12px",
                                    boxShadow: "0 0 24px rgba(139,92,246,0.25)",
                                }}>
                                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#8B5CF6" strokeWidth="2.3"><path d="M12 3v18" /><path d="M3 12h18" /></svg>
                                </div>
                                <div style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "4px" }}>
                                    Model Selection
                                </div>
                                <div style={{ fontSize: "0.8rem", color: "var(--color-text-secondary)", fontWeight: 500 }}>
                                    Based on Task Detected: <span style={{ color: "#3ECF8E" }}>{detectedTask}</span>
                                </div>
                            </div>

                            {/* Model family badge */}
                            <div style={{
                                background: "rgba(0,209,255,0.06)",
                                border: "1px solid rgba(0,209,255,0.2)",
                                borderRadius: "10px", padding: "12px 16px", marginBottom: "16px",
                                display: "flex", alignItems: "center", gap: "10px",
                            }}>
                                <span style={{ fontSize: "1rem" }}>🧩</span>
                                <div>
                                    <div style={{ fontSize: "0.75rem", color: "#00D1FF", fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase" }}>Model Family</div>
                                    <div style={{ fontSize: "0.88rem", fontWeight: 700, color: "var(--color-text-primary)" }}>
                                        {modelSelectionConfig.title}
                                    </div>
                                </div>
                            </div>

                            {/* Model recommendations */}
                            <div style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "8px" }}>
                                Select one or more models
                            </div>
                            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "20px" }}>
                                {modelSelectionConfig.models.map((model, i) => {
                                        const isSelected = selectedModels.includes(model.name);
                                        return (
                                            <button
                                                key={model.name}
                                                onClick={() => toggleModelSelection(model.name)}
                                                style={{
                                                    display: "flex", alignItems: "center", gap: "14px",
                                                    padding: "14px 16px", borderRadius: "12px", cursor: "pointer",
                                                    border: isSelected ? "1px solid rgba(139,92,246,0.6)" : "1px solid var(--color-border)",
                                                    background: isSelected ? "rgba(139,92,246,0.08)" : "var(--color-subtle)",
                                                    textAlign: "left", transition: "all 0.2s",
                                                    boxShadow: isSelected ? "0 0 20px rgba(139,92,246,0.18)" : "none",
                                                    position: "relative",
                                                }}
                                            >
                                                {i === 0 && (
                                                    <div style={{
                                                        position: "absolute", top: "-8px", right: "12px",
                                                        fontSize: "0.6rem", fontWeight: 700, color: "#000",
                                                        background: "linear-gradient(135deg,#3ECF8E,#00D1FF)",
                                                        borderRadius: "100px", padding: "2px 8px",
                                                        boxShadow: "0 2px 8px rgba(62,207,142,0.3)",
                                                    }}>
                                                        RECOMMENDED
                                                    </div>
                                                )}

                                                <div style={{
                                                    width: "42px", height: "42px", borderRadius: "10px", flexShrink: 0,
                                                    background: "rgba(0,209,255,0.12)",
                                                    border: "1px solid rgba(0,209,255,0.28)",
                                                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.3rem",
                                                }}>
                                                    {model.icon}
                                                </div>
                                                <div style={{ flex: 1 }}>
                                                    <div style={{
                                                        fontSize: "0.9rem", fontWeight: 600,
                                                        color: isSelected ? "#8B5CF6" : "var(--color-text-primary)",
                                                        marginBottom: "4px",
                                                    }}>
                                                        {model.name}
                                                    </div>
                                                    <div style={{ fontSize: "0.74rem", color: "var(--color-text-secondary)", lineHeight: 1.45, marginBottom: "3px" }}>
                                                        <strong style={{ color: "#00D1FF" }}>Best For:</strong> {model.bestFor}
                                                    </div>
                                                    <div style={{ fontSize: "0.74rem", color: "var(--color-text-secondary)", lineHeight: 1.45 }}>
                                                        <strong style={{ color: "#3ECF8E" }}>Why Choose It:</strong> {model.whyChoose}
                                                    </div>
                                                </div>
                                                {isSelected && (
                                                    <div style={{
                                                        width: "22px", height: "22px", borderRadius: "50%",
                                                        background: "#8B5CF6", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
                                                        boxShadow: "0 0 10px rgba(139,92,246,0.4)",
                                                    }}>
                                                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                                                    </div>
                                                )}
                                                {!isSelected && (
                                                    <div style={{
                                                        width: "22px", height: "22px", borderRadius: "50%",
                                                        border: "1.5px solid var(--color-border)", flexShrink: 0,
                                                    }} />
                                                )}
                                            </button>
                                        );
                                    })}
                            </div>

                            <div style={{
                                fontSize: "0.75rem",
                                color: "var(--color-text-secondary)",
                                marginBottom: "14px",
                            }}>
                                {selectedModels.length > 0
                                    ? `${selectedModels.length} model${selectedModels.length > 1 ? "s" : ""} selected`
                                    : "No model selected. Recommended model will be used."}
                            </div>

                            {/* Generate Dashboard button */}
                            <button
                                onClick={handleGenerate}
                                className="cta-btn pulse-glow"
                                style={{
                                    width: "100%", padding: "15px", borderRadius: "12px",
                                    fontSize: "1rem", fontWeight: 700, cursor: "pointer",
                                    display: "flex", alignItems: "center",
                                    justifyContent: "center", gap: "10px",
                                }}
                            >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                                <span>Generate Dashboard with Selected Model(s)</span>
                            </button>

                            {/* Back link */}
                            <button
                                onClick={() => setStage("recommendation")}
                                style={{
                                    width: "100%", marginTop: "10px", padding: "8px",
                                    background: "none", border: "none", cursor: "pointer",
                                    fontSize: "0.8rem", color: "var(--color-text-muted)", transition: "color 0.2s",
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.color = "var(--color-text-secondary)"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.color = "var(--color-text-muted)"; }}
                            >
                                ← Back to Configure
                            </button>
                        </div>
                    )}
                </div>

                {/* ── Keyframes ── */}
                <style>{`
          @keyframes spin { to { transform: rotate(360deg); } }
        `}</style>
            </div>

            {/* ── Success Toast ── */}
            {toastVisible && (
                <div style={{
                    position: "fixed", bottom: "32px", left: "50%", transform: "translateX(-50%)",
                    background: "linear-gradient(135deg,rgba(62,207,142,0.15),rgba(0,209,255,0.12))",
                    border: "1px solid rgba(62,207,142,0.4)",
                    borderRadius: "12px", padding: "14px 24px",
                    display: "flex", alignItems: "center", gap: "10px",
                    boxShadow: "0 16px 48px rgba(0,0,0,0.4)",
                    animation: "fadeInUp 0.3s ease",
                    zIndex: 600, whiteSpace: "nowrap",
                }}>
                    <span style={{ fontSize: "1.1rem" }}>✓</span>
                    <span style={{ fontSize: "0.9rem", fontWeight: 600, color: "#3ECF8E" }}>
                        Preprocessing Complete! Model Optimized.
                    </span>
                </div>
            )}
        </div>
    );
}

/* ─── Shared Label Selector sub-component ─── */
function LabelSelector({
    filteredColumns, labelSearch, setLabelSearch,
    targetLabel, setTargetLabel, labelOpen, setLabelOpen, dropdownRef,
}: {
    filteredColumns: string[];
    labelSearch: string;
    setLabelSearch: (v: string) => void;
    targetLabel: string;
    setTargetLabel: (v: string) => void;
    labelOpen: boolean;
    setLabelOpen: (v: boolean) => void;
    dropdownRef: React.RefObject<HTMLDivElement | null>;
}) {
    const isNoLabel = targetLabel === "No Target Label";
    return (
        <div ref={dropdownRef} style={{ position: "relative" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                <span style={{ fontSize: "0.75rem", fontWeight: 600, color: "var(--color-text-secondary)" }}>
                    Select Target Label (Y-Axis)
                </span>
                {isNoLabel && (
                    <span style={{ fontSize: "0.68rem", color: "var(--color-text-muted)", fontStyle: "italic" }}>
                        ✦ Will be auto-detected by backend
                    </span>
                )}
            </div>
            <button
                onClick={() => setLabelOpen(!labelOpen)}
                style={{
                    width: "100%", padding: "10px 14px", borderRadius: "10px",
                    border: isNoLabel ? "1px dashed var(--color-border)" : "1px solid var(--color-border)",
                    background: "var(--color-subtle)",
                    color: isNoLabel ? "var(--color-text-muted)" : "var(--color-text-primary)",
                    fontSize: "0.875rem", cursor: "pointer",
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    transition: "border-color 0.2s",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#00D1FF"; }}
                onMouseLeave={(e) => { if (!labelOpen) e.currentTarget.style.borderColor = isNoLabel ? "var(--color-border)" : "var(--color-border)"; }}
            >
                <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    {isNoLabel
                        ? <span style={{ fontSize: "0.8rem", color: "var(--color-text-muted)" }}>—</span>
                        : <span style={{ fontSize: "0.7rem", color: "#00D1FF" }}>⊛</span>
                    }
                    <span style={{ fontStyle: isNoLabel ? "italic" : "normal" }}>
                        {isNoLabel ? "No Target Label" : targetLabel}
                    </span>
                </span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
                    style={{ transform: labelOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s", color: "var(--color-text-muted)" }}>
                    <polyline points="6 9 12 15 18 9" />
                </svg>
            </button>

            {labelOpen && (
                <div style={{
                    position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0,
                    background: "var(--color-glass-solid)",
                    border: "1px solid rgba(0,209,255,0.2)",
                    borderRadius: "10px", overflow: "hidden",
                    boxShadow: "0 16px 48px rgba(0,0,0,0.4)",
                    zIndex: 10, animation: "fadeInUp 0.15s ease",
                }}>
                    <div style={{ padding: "8px" }}>
                        <input
                            autoFocus
                            value={labelSearch}
                            onChange={(e) => setLabelSearch(e.target.value)}
                            placeholder="Search columns…"
                            style={{
                                width: "100%", padding: "8px 10px", borderRadius: "8px",
                                border: "1px solid var(--color-border)",
                                background: "var(--color-subtle)",
                                color: "var(--color-text-primary)",
                                fontSize: "0.82rem", outline: "none",
                            }}
                        />
                    </div>
                    <div style={{ maxHeight: "180px", overflowY: "auto" }}>

                        {/* ── No Target Label option (always first) ── */}
                        {!labelSearch && (
                            <button
                                onClick={() => { setTargetLabel("No Target Label"); setLabelOpen(false); setLabelSearch(""); }}
                                style={{
                                    width: "100%", padding: "9px 16px", border: "none",
                                    borderBottom: "1px solid var(--color-border)",
                                    background: isNoLabel ? "rgba(255,255,255,0.04)" : "transparent",
                                    color: isNoLabel ? "var(--color-text-secondary)" : "var(--color-text-muted)",
                                    fontSize: "0.82rem", cursor: "pointer",
                                    textAlign: "left", transition: "all 0.15s",
                                    display: "flex", alignItems: "center", gap: "8px",
                                    fontStyle: "italic",
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-subtle)"; e.currentTarget.style.color = "var(--color-text-primary)"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = isNoLabel ? "rgba(255,255,255,0.04)" : "transparent"; e.currentTarget.style.color = isNoLabel ? "var(--color-text-secondary)" : "var(--color-text-muted)"; }}
                            >
                                {isNoLabel && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                                <span>— No Target Label</span>
                                <span style={{ marginLeft: "auto", fontSize: "0.65rem", color: "var(--color-text-muted)", fontStyle: "normal" }}>auto-detect</span>
                            </button>
                        )}

                        {/* ── Column options ── */}
                        {filteredColumns.map((col) => (
                            <button
                                key={col}
                                onClick={() => { setTargetLabel(col); setLabelOpen(false); setLabelSearch(""); }}
                                style={{
                                    width: "100%", padding: "9px 16px", border: "none",
                                    background: col === targetLabel ? "rgba(0,209,255,0.08)" : "transparent",
                                    color: col === targetLabel ? "#00D1FF" : "var(--color-text-secondary)",
                                    fontSize: "0.85rem", cursor: "pointer",
                                    textAlign: "left", transition: "all 0.15s",
                                    display: "flex", alignItems: "center", gap: "8px",
                                }}
                                onMouseEnter={(e) => { if (col !== targetLabel) { e.currentTarget.style.background = "var(--color-subtle)"; e.currentTarget.style.color = "var(--color-text-primary)"; } }}
                                onMouseLeave={(e) => { if (col !== targetLabel) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; } }}
                            >
                                {col === targetLabel && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#00D1FF" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                                {col}
                            </button>
                        ))}
                        {filteredColumns.length === 0 && (
                            <div style={{ padding: "12px 16px", fontSize: "0.8rem", color: "var(--color-text-muted)" }}>No columns found</div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
