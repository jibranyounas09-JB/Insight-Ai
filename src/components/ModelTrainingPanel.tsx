"use client";
import { useState, useEffect, useCallback, useMemo } from "react";
import TrainingReportModal from "./TrainingReportModal";
import { useTraining, normalizeTrainingApiBase } from "@/context/TrainingContext";

/* ─── Types ─── */
type TaskBucket =
    | "regression"
    | "classification"
    | "clustering"
    | "dimensionality_reduction"
    | "association_anomaly"
    | "timeseries";

interface ModelDef {
    name: string;
    bestFor: string;
    whyChoose: string;
    icon: string;
}

interface Props {
    jobId: string;
    apiBase?: string;
    accentColor?: string;
}

/* ─── Model Library (mirrors AIProcessingModal) ─── */
const MODEL_LIBRARY: Record<TaskBucket, { title: string; models: ModelDef[] }> = {
    regression: {
        title: "Regression Models",
        models: [
            { name: "Linear Regression", bestFor: "Simple, linear relationships.", whyChoose: "Fast to train and easy to interpret.", icon: "▲" },
            { name: "Ridge / Lasso", bestFor: "Many features, some irrelevant.", whyChoose: "Prevents overfitting.", icon: "≡" },
            { name: "Decision Tree Regressor", bestFor: "Complex, non-linear data.", whyChoose: "Handles outliers well.", icon: "🌳" },
            { name: "Random Forest Regressor", bestFor: "High accuracy on large datasets.", whyChoose: "Ensemble of trees, very stable.", icon: "🌲" },
        ],
    },
    classification: {
        title: "Classification Models",
        models: [
            { name: "Logistic Regression", bestFor: "Binary classification (Yes/No).", whyChoose: "Great baseline.", icon: "🧭" },
            { name: "Naive Bayes", bestFor: "Text classification.", whyChoose: "Probability-based, strong with text.", icon: "✉️" },
            { name: "K-Nearest Neighbors", bestFor: "Small datasets with clear groupings.", whyChoose: "Simple, intuitive.", icon: "🧲" },
            { name: "Support Vector Machines", bestFor: "High-dimensional data.", whyChoose: "Strong class boundary.", icon: "🧱" },
            { name: "XGBoost / LightGBM", bestFor: "Tabular structured data.", whyChoose: "Gold standard for accuracy.", icon: "⚡" },
        ],
    },
    clustering: {
        title: "Clustering Models",
        models: [
            { name: "K-Means Clustering", bestFor: "General segmentation.", whyChoose: "Simple when groups are known.", icon: "◎" },
            { name: "DBSCAN", bestFor: "Irregular shapes and noisy data.", whyChoose: "Density-based, handles outliers.", icon: "🌀" },
            { name: "Hierarchical Clustering", bestFor: "Taxonomy-style grouping.", whyChoose: "No need to pre-specify clusters.", icon: "🌿" },
        ],
    },
    dimensionality_reduction: {
        title: "Dimensionality Reduction",
        models: [
            { name: "PCA", bestFor: "Speeding up training, visualization.", whyChoose: "Compresses variables effectively.", icon: "◇" },
            { name: "t-SNE / UMAP", bestFor: "Visualizing high-dimensional clusters.", whyChoose: "Shows non-linear structures.", icon: "⬢" },
        ],
    },
    association_anomaly: {
        title: "Association & Anomaly Detection",
        models: [
            { name: "Apriori Algorithm", bestFor: "Market basket analysis.", whyChoose: "Interpretable association patterns.", icon: "⬡" },
            { name: "Isolation Forest", bestFor: "Fraud and anomaly detection.", whyChoose: "Isolates anomalous points.", icon: "🛡️" },
        ],
    },
    timeseries: {
        title: "Time Series Models",
        models: [
            { name: "Prophet", bestFor: "Business forecasting with seasonality.", whyChoose: "Robust with minimal tuning.", icon: "📆" },
            { name: "ARIMA", bestFor: "Classical univariate forecasting.", whyChoose: "Well-understood statistical model.", icon: "▦" },
            { name: "LSTM", bestFor: "Complex sequential dependencies.", whyChoose: "Captures non-linear dynamics.", icon: "🔗" },
        ],
    },
};

const TASK_LABELS: Record<TaskBucket, { label: string; color: string; icon: string }> = {
    regression: { label: "Regression", color: "#3B82F6", icon: "📈" },
    classification: { label: "Classification", color: "#8B5CF6", icon: "🏷️" },
    clustering: { label: "Clustering", color: "#10B981", icon: "🔮" },
    dimensionality_reduction: { label: "Dimensionality Reduction", color: "#F59E0B", icon: "🔬" },
    association_anomaly: { label: "Association & Anomaly", color: "#EF4444", icon: "🔍" },
    timeseries: { label: "Time Series", color: "#06B6D4", icon: "⏱️" },
};

/* ─── Component ─── */
export default function ModelTrainingPanel({ jobId, apiBase = "http://127.0.0.1:8000", accentColor = "#7C3AED" }: Props) {
    const normalizedApiBase = normalizeTrainingApiBase(apiBase);
    const {
        trainingStateVersion,
        getJobState,
        getBucketState,
        startTraining,
        resumeForJob,
        loadHistoryForJob,
        setActiveModel: setContextActiveModel,
        setSelectedModels: setContextSelectedModels,
        setActiveBucket: setContextActiveBucket,
        clearTrainError,
        setTrainError,
    } = useTraining();
    const [detectedTask, setDetectedTask] = useState<TaskBucket | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [jobStatus, setJobStatus] = useState<string | null>(null);
    const [cleanedFilename, setCleanedFilename] = useState<string | null>(null);

    const [selectedBucket, setSelectedBucket] = useState<TaskBucket | null>(null);
    const [showReportModal, setShowReportModal] = useState(false);

    const jobTraining = useMemo(() => getJobState(jobId), [getJobState, jobId, trainingStateVersion]);
    const activeBucket = selectedBucket || detectedTask || "clustering";
    const bucketState = useMemo(
        () => getBucketState(jobId, activeBucket),
        [getBucketState, jobId, activeBucket, trainingStateVersion]
    );
    const {
        trainResults,
        activeModel,
        trainingReport,
        selectedModels,
    } = bucketState;
    const { isTraining, progress: trainingProgress, msg: trainingMsg, trainError } = jobTraining;

    /* ── Detect task from job analysis ── */
    useEffect(() => {
        if (!jobId) { setLoading(false); return; }
        let cancelled = false;

        const detect = async () => {
            setLoading(true);
            setError(null);
            try {
                const res = await fetch(`${normalizedApiBase}/jobs/${encodeURIComponent(jobId)}`);
                if (!res.ok) throw new Error("Failed to fetch job info");
                const data = await res.json();
                if (cancelled) return;

                // Store job status and cleaned filename
                setJobStatus(data?.status || null);
                setCleanedFilename(data?.cleaned_filename || null);

                const ai = data?.summary?.gemini_analysis;
                let bucket: TaskBucket = "clustering";

                if (ai?.suggested_model_type === "timeseries") {
                    bucket = "timeseries";
                } else if (ai?.suggested_model_type === "supervised") {
                    bucket = ai?.problem_type === "regression" ? "regression" : "classification";
                } else {
                    const sub = (ai?.unsupervised_subtype || "").toLowerCase();
                    if (sub.includes("dimension") || sub.includes("pca")) bucket = "dimensionality_reduction";
                    else if (sub.includes("anomaly") || sub.includes("association")) bucket = "association_anomaly";
                    else bucket = "clustering";
                }

                setDetectedTask(bucket);
                const storedBucket = getJobState(jobId).activeBucket as TaskBucket | null;
                const initialBucket = storedBucket || bucket;
                setSelectedBucket(initialBucket);
                setContextActiveBucket(jobId, initialBucket);

                const validNames = MODEL_LIBRARY[bucket].models.reduce<Record<string, string>>((map, model) => {
                    map[model.name.toLowerCase()] = model.name;
                    return map;
                }, {});

                if (!cancelled) {
                    await resumeForJob(jobId, normalizedApiBase);
                    if (!cancelled) {
                        await loadHistoryForJob(jobId, normalizedApiBase, {
                            validModelNames: validNames,
                            activeBucket: bucket,
                        });
                    }
                }
            } catch (err) {
                if (!cancelled) setError(err instanceof Error ? err.message : "Failed to detect task");
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        void detect();
        return () => { cancelled = true; };
    }, [jobId, normalizedApiBase, resumeForJob, loadHistoryForJob, getJobState, setContextActiveBucket]);

    const config = MODEL_LIBRARY[activeBucket];
    const taskMeta = TASK_LABELS[activeBucket];

    const toggleModel = useCallback((name: string) => {
        const next = selectedModels.includes(name)
            ? selectedModels.filter((n) => n !== name)
            : [...selectedModels, name];
        setContextSelectedModels(jobId, activeBucket, next);
    }, [jobId, activeBucket, selectedModels, setContextSelectedModels]);

    const isModelTrained = useCallback(
        (name: string) => {
            const result = trainResults.find((r) => r.name === name);
            return result?.status === "done";
        },
        [trainResults]
    );

    const runTrainingForModels = useCallback(
        async (modelsToTrain: string[]) => {
            if (modelsToTrain.length === 0) return;
            if (jobStatus !== "completed") {
                setTrainError(
                    jobId,
                    `Dataset must be cleaned before training. Current status: ${jobStatus || "unknown"}`
                );
                return;
            }
            if (!cleanedFilename) {
                setTrainError(
                    jobId,
                    "Cleaned dataset file not found. Please wait for data cleaning to complete."
                );
                return;
            }

            clearTrainError(jobId);

            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 5000);
                const healthCheck = await fetch(`${normalizedApiBase}/health`, {
                    method: "GET",
                    signal: controller.signal,
                });
                clearTimeout(timeoutId);
                if (!healthCheck.ok) {
                    throw new Error(`Backend health check failed: ${healthCheck.status}`);
                }
            } catch (healthErr) {
                const errMsg = healthErr instanceof Error ? healthErr.message : String(healthErr);
                setTrainError(jobId, `Cannot connect to backend at ${normalizedApiBase}. Error: ${errMsg}`);
                return;
            }

            let targetLabel: string | null = null;
            if (activeBucket === "regression" || activeBucket === "classification") {
                try {
                    const jobRes = await fetch(`${normalizedApiBase}/jobs/${encodeURIComponent(jobId)}`);
                    if (jobRes.ok) {
                        const jobData = await jobRes.json();
                        targetLabel = jobData?.summary?.gemini_analysis?.target_label || null;
                    }
                } catch {
                    /* optional */
                }
            }

            await startTraining({
                jobId,
                apiBase: normalizedApiBase,
                activeBucket,
                modelsToTrain,
                modelType:
                    activeBucket === "regression" || activeBucket === "classification"
                        ? "supervised"
                        : "unsupervised",
                targetLabel,
            });
        },
        [
            activeBucket,
            normalizedApiBase,
            jobId,
            jobStatus,
            cleanedFilename,
            startTraining,
            clearTrainError,
            setTrainError,
        ]
    );

    const handleTrainSelected = useCallback(() => {
        const untrained = selectedModels.filter((name) => !isModelTrained(name));
        if (untrained.length > 0) {
            void runTrainingForModels(untrained);
            return;
        }
        if (selectedModels.length === 0) {
            void runTrainingForModels([config.models[0]?.name].filter(Boolean) as string[]);
        }
    }, [selectedModels, isModelTrained, config.models, runTrainingForModels]);

    const handleTrainModel = useCallback(
        (modelName: string) => {
            void runTrainingForModels([modelName]);
        },
        [runTrainingForModels]
    );

    const handleRetrainModel = useCallback(
        (modelName: string) => {
            void runTrainingForModels([modelName]);
        },
        [runTrainingForModels]
    );

    const untrainedSelected = useMemo(
        () => selectedModels.filter((name) => !isModelTrained(name)),
        [selectedModels, isModelTrained]
    );
    const trainedInBucket = useMemo(
        () => trainResults.filter((r) => r.status === "done"),
        [trainResults]
    );

    /* ── Activate model for chatbot ── */
    const handleActivateModel = useCallback((modelName: string) => {
        setContextActiveModel(jobId, modelName, activeBucket);
    }, [activeBucket, jobId, setContextActiveModel]);

    /* ── Styles ── */
    const card: React.CSSProperties = {
        background: "rgba(255,255,255,0.88)", border: "1px solid rgba(148,163,184,0.24)",
        borderRadius: "16px", boxShadow: "0 8px 24px rgba(15,23,42,0.06)",
        backdropFilter: "blur(14px)", overflow: "hidden",
    };

    if (loading) {
        return (
            <div style={{ padding: "60px 24px", display: "flex", flexDirection: "column", alignItems: "center", gap: "16px" }}>
                <div style={{ width: "48px", height: "48px", borderRadius: "50%", border: `3px solid rgba(124,58,237,0.15)`, borderTop: `3px solid ${accentColor}`, animation: "spin 1s linear infinite" }} />
                <div style={{ fontSize: "0.95rem", color: "var(--color-text-secondary)" }}>Detecting dataset task type...</div>
            </div>
        );
    }

    if (error) {
        return (
            <div style={{ padding: "40px 24px", ...card, margin: "20px 24px" }}>
                <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "8px" }}>Unable to load models</div>
                <div style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)", marginBottom: "16px" }}>{error}</div>
                <button onClick={() => window.location.reload()} style={{ padding: "8px 16px", borderRadius: "8px", border: `1px solid ${accentColor}30`, background: `${accentColor}10`, color: accentColor, fontWeight: 600, cursor: "pointer", fontSize: "0.85rem" }}>
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div style={{ minHeight: "100%", padding: "20px 24px" }}>
            <div style={{ maxWidth: "1200px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "20px" }}>

                {/* ── Header ── */}
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: "16px" }}>
                    <div>
                        <h2 style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--color-text-primary)", margin: 0, letterSpacing: "-0.02em" }}>
                            Model Training & Selection
                        </h2>
                        <p style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)", margin: "6px 0 0" }}>
                            Choose and train ML models for your dataset. The active model powers the AI chatbot.
                        </p>
                    </div>
                    {activeModel && (
                        <div style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 14px", borderRadius: "999px", background: "rgba(16,185,129,0.1)", border: "1px solid rgba(16,185,129,0.25)" }}>
                            <div style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#10B981", boxShadow: "0 0 8px rgba(16,185,129,0.5)" }} />
                            <span style={{ fontSize: "0.78rem", fontWeight: 700, color: "#10B981" }}>Active: {activeModel}</span>
                        </div>
                    )}
                </div>

                {/* ── Detected Task Badge ── */}
                <div style={{ ...card, padding: "18px 22px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                        <div style={{ width: "42px", height: "42px", borderRadius: "12px", background: `${taskMeta.color}15`, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1.3rem" }}>
                            {taskMeta.icon}
                        </div>
                        <div>
                            <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--color-text-muted)", textTransform: "uppercase", letterSpacing: "0.08em" }}>Detected Task</div>
                            <div style={{ fontSize: "1.05rem", fontWeight: 700, color: taskMeta.color }}>{taskMeta.label}</div>
                        </div>
                    </div>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                        {(Object.keys(MODEL_LIBRARY) as TaskBucket[]).map(bucket => {
                            const meta = TASK_LABELS[bucket];
                            const active = activeBucket === bucket;
                            return (
                                <button key={bucket} onClick={() => {
                                    setSelectedBucket(bucket);
                                    setContextActiveBucket(jobId, bucket);
                                }}
                                    style={{
                                        padding: "5px 12px", borderRadius: "999px", fontSize: "0.72rem", fontWeight: active ? 700 : 500,
                                        border: `1px solid ${active ? meta.color : "var(--color-border)"}`,
                                        background: active ? `${meta.color}15` : "transparent",
                                        color: active ? meta.color : "var(--color-text-secondary)",
                                        cursor: "pointer", transition: "all 0.15s",
                                    }}
                                >
                                    {meta.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* ── Models Grid ── */}
                <div>
                    <h3 style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)", margin: "0 0 14px", display: "flex", alignItems: "center", gap: "8px" }}>
                        {config.title}
                        <span style={{ fontSize: "0.72rem", fontWeight: 500, color: "var(--color-text-muted)" }}>— Select models to train</span>
                    </h3>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: "14px" }}>
                        {config.models.map(model => {
                            const selected = selectedModels.includes(model.name);
                            const trained = trainResults.find(r => r.name === model.name);
                            const isActive = activeModel === model.name;
                            const isDone = trained?.status === "done";
                            const isModelTraining = trained?.status === "training";
                            const showTrainBtn = selected && !isDone && !isTraining;
                            const showRetrainBtn = isDone && !isTraining;
                            return (
                                <div key={model.name} onClick={() => !isTraining && toggleModel(model.name)}
                                    style={{
                                        ...card, padding: "18px 20px", cursor: isTraining ? "default" : "pointer",
                                        borderColor: isActive ? "#10B981" : selected ? accentColor : "rgba(148,163,184,0.24)",
                                        borderWidth: isActive || selected ? "2px" : "1px",
                                        transition: "all 0.2s", position: "relative",
                                    }}
                                >
                                    {/* Checkbox */}
                                    <div style={{ position: "absolute", top: "12px", right: "14px" }}>
                                        <div style={{
                                            width: "20px", height: "20px", borderRadius: "6px",
                                            border: `2px solid ${selected ? accentColor : "var(--color-border)"}`,
                                            background: selected ? accentColor : "transparent",
                                            display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s",
                                        }}>
                                            {selected && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>}
                                        </div>
                                    </div>

                                    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
                                        <span style={{ fontSize: "1.4rem" }}>{model.icon}</span>
                                        <span style={{ fontSize: "0.92rem", fontWeight: 700, color: "var(--color-text-primary)" }}>{model.name}</span>
                                    </div>
                                    <div style={{ fontSize: "0.78rem", color: "var(--color-text-secondary)", lineHeight: 1.5, marginBottom: "6px" }}>
                                        <strong>Best for:</strong> {model.bestFor}
                                    </div>
                                    <div style={{ fontSize: "0.75rem", color: "var(--color-text-muted)", lineHeight: 1.5 }}>
                                        {model.whyChoose}
                                    </div>

                                    {/* Trained result badge */}
                                    {trained && trained.status === "error" && (
                                        <div style={{ marginTop: "12px", padding: "8px 12px", background: "rgba(239, 68, 68, 0.08)", border: "1px solid rgba(239, 68, 68, 0.2)", borderRadius: "8px", fontSize: "0.75rem", color: "#EF4444", lineHeight: 1.4 }}>
                                            <span style={{ fontWeight: 700 }}>Error:</span> {trained.error_message || "Training failed."}
                                        </div>
                                    )}
                                    {isModelTraining && (
                                        <div style={{ marginTop: "12px", fontSize: "0.75rem", color: accentColor, fontWeight: 600 }}>
                                            Training…
                                        </div>
                                    )}
                                    {trained && trained.status === "done" && (
                                        <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                                            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                                <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: model.name.includes("Apriori") ? "#8B5CF6" : trained.accuracy >= 90 ? "#10B981" : trained.accuracy >= 80 ? "#F59E0B" : "#EF4444" }} />
                                                <span style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--color-text-primary)" }}>
                                                    {model.name.includes("Apriori") ? "Rules Extracted" : `${trained.accuracy}% accuracy`}
                                                </span>
                                            </div>
                                            {isActive ? (
                                                <span style={{ fontSize: "0.7rem", fontWeight: 700, color: "#10B981", padding: "3px 10px", borderRadius: "999px", background: "rgba(16,185,129,0.1)", border: "1px solid rgba(16,185,129,0.2)" }}>
                                                    Active
                                                </span>
                                            ) : (
                                                <button onClick={(e) => { e.stopPropagation(); handleActivateModel(model.name); }}
                                                    style={{
                                                        fontSize: "0.7rem", fontWeight: 600, color: accentColor, padding: "3px 10px",
                                                        borderRadius: "999px", background: `${accentColor}10`, border: `1px solid ${accentColor}25`,
                                                        cursor: "pointer", transition: "all 0.15s",
                                                    }}
                                                >
                                                    Use for Chatbot
                                                </button>
                                            )}
                                            </div>
                                            {showRetrainBtn && (
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handleRetrainModel(model.name); }}
                                                    style={{
                                                        alignSelf: "flex-start",
                                                        fontSize: "0.7rem", fontWeight: 600, color: "#F59E0B", padding: "4px 12px",
                                                        borderRadius: "999px", background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.25)",
                                                        cursor: "pointer",
                                                    }}
                                                >
                                                    Retrain
                                                </button>
                                            )}
                                        </div>
                                    )}
                                    {showTrainBtn && (
                                        <button
                                            onClick={(e) => { e.stopPropagation(); handleTrainModel(model.name); }}
                                            style={{
                                                marginTop: "12px",
                                                fontSize: "0.7rem", fontWeight: 600, color: accentColor, padding: "4px 12px",
                                                borderRadius: "999px", background: `${accentColor}10`, border: `1px solid ${accentColor}25`,
                                                cursor: "pointer",
                                            }}
                                        >
                                            Train
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* ── Training Section ── */}
                <div style={{ ...card, padding: "22px 24px" }}>
                    {isTraining ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                <div style={{ width: "32px", height: "32px", borderRadius: "50%", border: `3px solid ${accentColor}25`, borderTop: `3px solid ${accentColor}`, animation: "spin 1s linear infinite" }} />
                                <div>
                                    <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Training in Progress</div>
                                    <div style={{ fontSize: "0.78rem", color: "var(--color-text-muted)" }}>{trainingMsg}</div>
                                </div>
                            </div>
                            <div style={{ height: "6px", borderRadius: "100px", background: "var(--color-subtle)", overflow: "hidden" }}>
                                <div style={{ height: "100%", borderRadius: "100px", background: `linear-gradient(90deg, ${accentColor}, #00D1FF)`, width: `${trainingProgress}%`, transition: "width 0.4s ease" }} />
                            </div>
                        </div>
                    ) : trainedInBucket.length > 0 && untrainedSelected.length === 0 ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                <div style={{ width: "28px", height: "28px", borderRadius: "50%", background: "rgba(16,185,129,0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10B981" strokeWidth="3"><polyline points="20 6 9 17 4 12" /></svg>
                                </div>
                                <div>
                                    <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--color-text-primary)" }}>{trainedInBucket.length} model{trainedInBucket.length > 1 ? "s" : ""} trained in {taskMeta.label}</div>
                                    <div style={{ fontSize: "0.78rem", color: "var(--color-text-muted)" }}>
                                        {activeModel
                                            ? `"${activeModel}" is active for the AI chatbot. Use Retrain on a model card to update it.`
                                            : "Select a trained model above to use with the chatbot."}
                                    </div>
                                </div>
                            </div>
                            {trainingReport && (
                                <div style={{ display: "flex", gap: "12px", marginTop: "4px" }}>
                                    <button onClick={() => setShowReportModal(true)}
                                        style={{
                                            padding: "8px 18px", borderRadius: "10px",
                                            border: `1px solid rgba(16,185,129,0.3)`, background: `rgba(16,185,129,0.08)`,
                                            color: "#10B981", fontSize: "0.82rem", fontWeight: 600, cursor: "pointer",
                                            display: "flex", alignItems: "center", gap: "6px"
                                        }}
                                    >
                                        <span>📊</span> View Detailed Report
                                    </button>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "12px" }}>
                            <div>
                                <div style={{ fontSize: "0.95rem", fontWeight: 700, color: "var(--color-text-primary)" }}>
                                    Ready to Train
                                </div>
                                <div style={{ fontSize: "0.78rem", color: "var(--color-text-muted)", marginTop: "4px" }}>
                                    {jobStatus !== 'completed' ? (
                                        <span style={{ color: "#F59E0B" }}>⏳ Dataset is being cleaned. Training will be available once cleaning completes.</span>
                                    ) : !cleanedFilename ? (
                                        <span style={{ color: "#EF4444" }}>⚠️ Cleaned dataset file not found. Please refresh the page.</span>
                                    ) : untrainedSelected.length > 0 ? (
                                        `${untrainedSelected.length} untrained model${untrainedSelected.length > 1 ? "s" : ""} selected — train individually or use the button below`
                                    ) : trainedInBucket.length > 0 ? (
                                        `${trainedInBucket.length} model${trainedInBucket.length > 1 ? "s" : ""} trained in this task. Select untrained models to train more.`
                                    ) : (
                                        "Select models above, or use Train on each card"
                                    )}
                                </div>
                            </div>
                            <button onClick={handleTrainSelected} disabled={!jobId || jobStatus !== 'completed' || !cleanedFilename || (untrainedSelected.length === 0 && selectedModels.length > 0)}
                                style={{
                                    padding: "10px 24px", borderRadius: "12px", border: "none",
                                    background: `linear-gradient(135deg, ${accentColor}, #00D1FF)`,
                                    color: "#fff", fontSize: "0.88rem", fontWeight: 700, 
                                    cursor: (jobId && jobStatus === 'completed' && cleanedFilename) ? "pointer" : "not-allowed",
                                    boxShadow: `0 4px 16px ${accentColor}40`, transition: "all 0.2s",
                                    opacity: (jobId && jobStatus === 'completed' && cleanedFilename) ? 1 : 0.5,
                                }}
                            >
                                {jobStatus !== 'completed' ? 'Cleaning Dataset...' : !cleanedFilename ? 'Waiting for Data...' : untrainedSelected.length > 0 ? `Train ${untrainedSelected.length} Model${untrainedSelected.length > 1 ? "s" : ""}` : selectedModels.length > 0 ? 'All Selected Trained' : 'Train Recommended'}
                            </button>
                        </div>
                    )}
                    {trainError && (
                        <div style={{ marginTop: "12px", padding: "10px 14px", borderRadius: "8px", background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", fontSize: "0.82rem", color: "#EF4444" }}>
                            {trainError}
                        </div>
                    )}
                </div>
            </div>
            
            {/* Import Report Modal */}
            {showReportModal && trainingReport && (
                <TrainingReportModal 
                    report={trainingReport} 
                    onClose={() => setShowReportModal(false)} 
                    accentColor={accentColor} 
                />
            )}
        </div>
    );
}
