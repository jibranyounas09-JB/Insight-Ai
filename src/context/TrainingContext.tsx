"use client";

import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
} from "react";

export interface TrainedResult {
    name: string;
    accuracy: number;
    status: "idle" | "training" | "done" | "error";
    error_message?: string;
}

export type TrainingReportPayload = Record<string, unknown>;

export interface BucketTrainingState {
    trainResults: TrainedResult[];
    selectedModels: string[];
    activeModel: string | null;
    trainingReport: TrainingReportPayload | null;
}

export interface JobTrainingState {
    isTraining: boolean;
    progress: number;
    msg: string;
    trainError: string | null;
    taskId: string | null;
    activeBucket: string | null;
    buckets: Record<string, BucketTrainingState>;
}

interface StartTrainingParams {
    jobId: string;
    apiBase: string;
    activeBucket: string;
    modelsToTrain: string[];
    modelType: "supervised" | "unsupervised";
    targetLabel: string | null;
}

interface TrainingContextValue {
    trainingStateVersion: number;
    getJobState: (jobId: string) => JobTrainingState;
    getBucketState: (jobId: string, bucket: string) => BucketTrainingState;
    startTraining: (params: StartTrainingParams) => Promise<void>;
    resumeForJob: (jobId: string, apiBase: string) => Promise<void>;
    loadHistoryForJob: (
        jobId: string,
        apiBase: string,
        options?: { validModelNames?: Record<string, string>; activeBucket?: string }
    ) => Promise<void>;
    setActiveModel: (jobId: string, modelName: string, activeBucket: string) => void;
    setSelectedModels: (jobId: string, bucket: string, models: string[]) => void;
    setActiveBucket: (jobId: string, bucket: string) => void;
    clearTrainError: (jobId: string) => void;
    setTrainError: (jobId: string, message: string) => void;
}

const STORAGE_PREFIX = "fyp_training_";

const defaultBucketState = (): BucketTrainingState => ({
    trainResults: [],
    selectedModels: [],
    activeModel: null,
    trainingReport: null,
});

const defaultJobState = (): JobTrainingState => ({
    isTraining: false,
    progress: 0,
    msg: "",
    trainError: null,
    taskId: null,
    activeBucket: null,
    buckets: {},
});

const TrainingContext = createContext<TrainingContextValue | null>(null);

export const normalizeTrainingApiBase = (base: string) => {
    const candidate = (base || "").trim().replace(/\/+$/, "");
    if (!candidate) return "http://127.0.0.1:8000";
    if (/^https?:\/\/localhost(?:[:\/]|$)/i.test(candidate)) {
        return candidate.replace(/^(https?:)\/\/localhost/i, "$1//127.0.0.1");
    }
    if (/^localhost(?:[:\/]|$)/i.test(candidate)) {
        return `http://${candidate}`;
    }
    return candidate;
};

function normalizeJobState(raw: Partial<JobTrainingState> & Record<string, unknown>): JobTrainingState {
    const base = defaultJobState();
    if (raw.buckets && typeof raw.buckets === "object") {
        return {
            ...base,
            isTraining: Boolean(raw.isTraining),
            progress: typeof raw.progress === "number" ? raw.progress : 0,
            msg: typeof raw.msg === "string" ? raw.msg : "",
            trainError: typeof raw.trainError === "string" ? raw.trainError : null,
            taskId: typeof raw.taskId === "string" ? raw.taskId : null,
            activeBucket: typeof raw.activeBucket === "string" ? raw.activeBucket : null,
            buckets: raw.buckets as Record<string, BucketTrainingState>,
        };
    }

    const bucket = (typeof raw.activeBucket === "string" && raw.activeBucket) || "clustering";
    const buckets: Record<string, BucketTrainingState> = {};
    const legacyResults = raw.trainResults as TrainedResult[] | undefined;
    const legacySelected = raw.selectedModels as string[] | undefined;
    if (legacyResults?.length || legacySelected?.length || raw.activeModel || raw.trainingReport) {
        buckets[bucket] = {
            trainResults: legacyResults || [],
            selectedModels: legacySelected || [],
            activeModel: (raw.activeModel as string) || null,
            trainingReport: (raw.trainingReport as TrainingReportPayload) || null,
        };
    }

    return {
        ...base,
        isTraining: Boolean(raw.isTraining),
        progress: typeof raw.progress === "number" ? raw.progress : 0,
        msg: typeof raw.msg === "string" ? raw.msg : "",
        trainError: typeof raw.trainError === "string" ? raw.trainError : null,
        taskId: typeof raw.taskId === "string" ? raw.taskId : null,
        activeBucket: typeof raw.activeBucket === "string" ? raw.activeBucket : null,
        buckets,
    };
}

function readSession(jobId: string): JobTrainingState | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = sessionStorage.getItem(`${STORAGE_PREFIX}${jobId}`);
        if (!raw) return null;
        return normalizeJobState(JSON.parse(raw) as Record<string, unknown>);
    } catch {
        return null;
    }
}

function writeSession(jobId: string, state: JobTrainingState) {
    if (typeof window === "undefined") return;
    try {
        sessionStorage.setItem(`${STORAGE_PREFIX}${jobId}`, JSON.stringify(state));
    } catch {
        /* ignore quota errors */
    }
}

function getBucketFromJob(job: JobTrainingState, bucket: string): BucketTrainingState {
    return job.buckets[bucket] ?? defaultBucketState();
}

function mergeTrainResults(existing: TrainedResult[], incoming: TrainedResult[]): TrainedResult[] {
    const byName = new Map(existing.map((r) => [r.name, r]));
    for (const result of incoming) {
        byName.set(result.name, result);
    }
    return Array.from(byName.values());
}

function markModelsTraining(existing: TrainedResult[], modelNames: string[]): TrainedResult[] {
    const trainingNames = new Set(modelNames);
    const preserved = existing.filter((r) => !trainingNames.has(r.name));
    const inFlight = modelNames.map((name) => ({
        name,
        accuracy: 0,
        status: "training" as const,
    }));
    return [...preserved, ...inFlight];
}

function markModelsFailed(existing: TrainedResult[], modelNames: string[], message: string): TrainedResult[] {
    const failedNames = new Set(modelNames);
    return existing.map((r) =>
        failedNames.has(r.name) && r.status === "training"
            ? { ...r, status: "error" as const, error_message: message }
            : r
    );
}

/** Per-job polling generation — increment to cancel an in-flight poll loop. */
const pollGeneration = new Map<string, number>();

function bumpPollGeneration(jobId: string): number {
    const next = (pollGeneration.get(jobId) || 0) + 1;
    pollGeneration.set(jobId, next);
    return next;
}

function isPollCurrent(jobId: string, generation: number): boolean {
    return pollGeneration.get(jobId) === generation;
}

async function pollTaskUntilDone(
    apiBase: string,
    jobId: string,
    taskId: string,
    generation: number,
    onUpdate: (patch: Partial<JobTrainingState>) => void
): Promise<{ ok: true; finalData: Record<string, unknown> } | { ok: false; error: string }> {
    let pollErrorCount = 0;

    while (isPollCurrent(jobId, generation)) {
        await new Promise((resolve) => setTimeout(resolve, 2000));

        if (!isPollCurrent(jobId, generation)) {
            return { ok: false, error: "Polling cancelled" };
        }

        try {
            const pollRes = await fetch(`${apiBase}/train/status/${encodeURIComponent(taskId)}`);
            if (!pollRes.ok) {
                pollErrorCount += 1;
                if (pollErrorCount > 3) {
                    return { ok: false, error: `Failed to poll status. HTTP ${pollRes.status}` };
                }
                continue;
            }

            pollErrorCount = 0;
            const statusData = await pollRes.json();

            if (statusData.status === "failed") {
                return { ok: false, error: statusData.error || "Training failed on server" };
            }

            const patch: Partial<JobTrainingState> = {};
            if (statusData.step) patch.msg = statusData.step;
            if (statusData.progress !== undefined) patch.progress = statusData.progress;
            onUpdate(patch);

            if (statusData.status === "completed") {
                return { ok: true, finalData: statusData };
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : "Training poll failed";
            return { ok: false, error: message };
        }
    }

    return { ok: false, error: "Polling cancelled" };
}

export function TrainingProvider({ children }: { children: ReactNode }) {
    const [states, setStates] = useState<Record<string, JobTrainingState>>({});
    const [trainingStateVersion, setTrainingStateVersion] = useState(0);
    const statesRef = useRef(states);
    statesRef.current = states;
    const trainingModelsRef = useRef<Record<string, string[]>>({});

    const patchJobState = useCallback((jobId: string, patch: Partial<JobTrainingState>) => {
        setStates((prev) => {
            const current = { ...defaultJobState(), ...prev[jobId], ...patch };
            writeSession(jobId, current);
            return { ...prev, [jobId]: current };
        });
        setTrainingStateVersion((v) => v + 1);
    }, []);

    const patchBucketState = useCallback(
        (jobId: string, bucket: string, patch: Partial<BucketTrainingState>) => {
            setStates((prev) => {
                const job = { ...defaultJobState(), ...prev[jobId] };
                const bucketState = { ...getBucketFromJob(job, bucket), ...patch };
                const current = {
                    ...job,
                    buckets: { ...job.buckets, [bucket]: bucketState },
                };
                writeSession(jobId, current);
                return { ...prev, [jobId]: current };
            });
            setTrainingStateVersion((v) => v + 1);
        },
        []
    );

    const getJobState = useCallback((jobId: string): JobTrainingState => {
        const fromMemory = statesRef.current[jobId];
        if (fromMemory) return fromMemory;
        const fromSession = readSession(jobId);
        if (fromSession) return fromSession;
        return defaultJobState();
    }, []);

    const getBucketState = useCallback(
        (jobId: string, bucket: string): BucketTrainingState => {
            return getBucketFromJob(getJobState(jobId), bucket);
        },
        [getJobState]
    );

    const applyCompletedTraining = useCallback(
        (
            jobId: string,
            finalData: Record<string, unknown>,
            activeBucket: string,
            modelsTrained: string[]
        ) => {
            const resultsPayload = finalData.results as {
                models?: Array<{ name: string; accuracy: number; status?: string; error_message?: string }>;
                best_model?: string;
            } | undefined;

            const incoming: TrainedResult[] = (resultsPayload?.models || []).map((m) => ({
                name: m.name,
                accuracy: m.accuracy,
                status: (m.status as TrainedResult["status"]) || "done",
                error_message: m.error_message,
            }));

            const job = statesRef.current[jobId] ?? defaultJobState();
            const bucket = getBucketFromJob(job, activeBucket);
            const mergedResults = mergeTrainResults(bucket.trainResults, incoming);
            const best = resultsPayload?.best_model || incoming[0]?.name || bucket.activeModel;

            patchJobState(jobId, {
                isTraining: false,
                progress: 100,
                msg: "Training complete!",
                trainError: null,
                taskId: null,
                activeBucket,
                buckets: {
                    ...job.buckets,
                    [activeBucket]: {
                        ...bucket,
                        trainResults: mergedResults,
                        activeModel: best,
                        selectedModels:
                            modelsTrained.length > 0 ? modelsTrained : bucket.selectedModels,
                        trainingReport: (finalData.report as TrainingReportPayload) ?? bucket.trainingReport,
                    },
                },
            });

            if (typeof window !== "undefined" && best) {
                const url = new URL(window.location.href);
                url.searchParams.set("model", activeBucket);
                url.searchParams.set("selected_model", best);
                const selected = job.buckets[activeBucket]?.selectedModels || modelsTrained;
                if (selected.length > 0) {
                    url.searchParams.set("selected_models", JSON.stringify(selected));
                }
                window.history.replaceState({}, "", url.toString());
            }
        },
        [patchJobState]
    );

    const runPolling = useCallback(
        async (
            jobId: string,
            apiBase: string,
            taskId: string,
            activeBucket: string,
            modelsTrained: string[]
        ) => {
            const generation = bumpPollGeneration(jobId);
            patchJobState(jobId, { isTraining: true, taskId, trainError: null, activeBucket });

            const outcome = await pollTaskUntilDone(apiBase, jobId, taskId, generation, (patch) => {
                patchJobState(jobId, patch);
            });

            if (!isPollCurrent(jobId, generation)) return;

            if (!outcome.ok) {
                if (outcome.error !== "Polling cancelled") {
                    const job = statesRef.current[jobId] ?? defaultJobState();
                    const bucket = getBucketFromJob(job, activeBucket);
                    const failedModels = trainingModelsRef.current[jobId] || modelsTrained;
                    patchJobState(jobId, {
                        isTraining: false,
                        trainError: outcome.error,
                        progress: 0,
                        taskId: null,
                        buckets: {
                            ...job.buckets,
                            [activeBucket]: {
                                ...bucket,
                                trainResults: markModelsFailed(bucket.trainResults, failedModels, outcome.error),
                            },
                        },
                    });
                }
                return;
            }

            applyCompletedTraining(jobId, outcome.finalData, activeBucket, modelsTrained);
        },
        [applyCompletedTraining, patchJobState]
    );

    const resumeForJob = useCallback(
        async (jobId: string, apiBase: string) => {
            const normalized = normalizeTrainingApiBase(apiBase);
            const session = readSession(jobId);
            const memory = statesRef.current[jobId];

            const resumeTask = (taskId: string, bucket: string, models: string[]) => {
                void runPolling(jobId, normalized, taskId, bucket, models);
            };

            if (memory?.isTraining && memory.taskId) {
                resumeTask(memory.taskId, memory.activeBucket || "clustering", trainingModelsRef.current[jobId] || []);
                return;
            }

            if (session?.isTraining && session.taskId) {
                patchJobState(jobId, {
                    ...session,
                    isTraining: true,
                    taskId: session.taskId,
                });
                const bucket = session.activeBucket || "clustering";
                const models = getBucketFromJob(session, bucket).selectedModels;
                resumeTask(session.taskId, bucket, models);
                return;
            }

            try {
                const activeRes = await fetch(
                    `${normalized}/jobs/${encodeURIComponent(jobId)}/training/active`
                );
                if (activeRes.ok) {
                    const active = await activeRes.json();
                    const taskId = active.task_id as string;
                    if (taskId) {
                        const bucket =
                            session?.activeBucket || memory?.activeBucket || "clustering";
                        const models = getBucketFromJob(session || memory || defaultJobState(), bucket)
                            .selectedModels;
                        patchJobState(jobId, {
                            isTraining: true,
                            taskId,
                            progress: active.progress ?? 0,
                            msg: active.step || "Training in progress...",
                            activeBucket: bucket,
                        });
                        resumeTask(taskId, bucket, models);
                    }
                }
            } catch {
                /* no active server task */
            }
        },
        [patchJobState, runPolling]
    );

    const loadHistoryForJob = useCallback(
        async (
            jobId: string,
            apiBase: string,
            options?: { validModelNames?: Record<string, string>; activeBucket?: string }
        ) => {
            const current = statesRef.current[jobId] ?? readSession(jobId);
            if (current?.isTraining) return;

            const bucket = options?.activeBucket;
            if (!bucket) return;

            const normalized = normalizeTrainingApiBase(apiBase);
            try {
                const trainingRes = await fetch(
                    `${normalized}/jobs/${encodeURIComponent(jobId)}/training`
                );
                if (!trainingRes.ok) return;

                const trainingData = await trainingRes.json();
                const validNames = options?.validModelNames || {};

                const restoredResults: TrainedResult[] = (trainingData.models || []).map(
                    (m: { name?: string; accuracy?: number }) => {
                        const normalizedName = validNames[(m.name || "").toLowerCase()] || m.name || "";
                        return {
                            name: normalizedName,
                            accuracy: m.accuracy ?? 0,
                            status: "done" as const,
                        };
                    }
                );

                const restoredSelectedModels = restoredResults
                    .map((result) => validNames[result.name.toLowerCase()] || result.name)
                    .filter((name) => Object.values(validNames).includes(name));

                const normalizedActiveName =
                    validNames[trainingData.best_model_name?.toLowerCase() || ""] ||
                    trainingData.best_model_name;
                const activeName =
                    normalizedActiveName ||
                    restoredSelectedModels[0] ||
                    restoredResults[0]?.name ||
                    null;

                const job = statesRef.current[jobId] ?? defaultJobState();
                const existingBucket = getBucketFromJob(job, bucket);

                patchJobState(jobId, {
                    progress: 100,
                    isTraining: false,
                    activeBucket: bucket,
                    buckets: {
                        ...job.buckets,
                        [bucket]: {
                            ...existingBucket,
                            trainResults: mergeTrainResults(existingBucket.trainResults, restoredResults),
                            selectedModels:
                                restoredSelectedModels.length > 0
                                    ? restoredSelectedModels
                                    : existingBucket.selectedModels,
                            activeModel: activeName ?? existingBucket.activeModel,
                        },
                    },
                });

                if (typeof window !== "undefined" && activeName) {
                    const url = new URL(window.location.href);
                    url.searchParams.set("model", bucket);
                    url.searchParams.set("selected_model", activeName);
                    if (restoredSelectedModels.length > 0) {
                        url.searchParams.set("selected_models", JSON.stringify(restoredSelectedModels));
                    }
                    window.history.replaceState({}, "", url.toString());
                }
            } catch {
                /* no history yet */
            }
        },
        [patchJobState]
    );

    const startTraining = useCallback(
        async (params: StartTrainingParams) => {
            const { jobId, apiBase, activeBucket, modelsToTrain, modelType, targetLabel } = params;
            const normalized = normalizeTrainingApiBase(apiBase);

            bumpPollGeneration(jobId);
            trainingModelsRef.current[jobId] = modelsToTrain;

            const job = statesRef.current[jobId] ?? defaultJobState();
            const bucket = getBucketFromJob(job, activeBucket);

            patchJobState(jobId, {
                isTraining: true,
                progress: 0,
                trainError: null,
                msg: "Preparing training pipeline...",
                activeBucket,
                taskId: null,
                buckets: {
                    ...job.buckets,
                    [activeBucket]: {
                        ...bucket,
                        trainResults: markModelsTraining(bucket.trainResults, modelsToTrain),
                        selectedModels: Array.from(new Set([...bucket.selectedModels, ...modelsToTrain])),
                    },
                },
            });

            try {
                const res = await fetch(`${normalized}/train`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Accept: "application/json" },
                    body: JSON.stringify({
                        job_id: jobId,
                        modelType,
                        targetLabel,
                        selectedModels: modelsToTrain,
                    }),
                });

                if (!res.ok) {
                    let errorText = "Unknown error";
                    try {
                        errorText = await res.text();
                    } catch {
                        errorText = `HTTP ${res.status}: ${res.statusText}`;
                    }

                    let userFriendlyError = errorText;
                    if (errorText.includes("Cleaned file not found")) {
                        userFriendlyError =
                            "Dataset cleaning is not complete yet. Please wait for the cleaning process to finish before training models.";
                    } else if (errorText.includes("Data must be cleaned before training")) {
                        userFriendlyError =
                            "Dataset must be cleaned before training. Please ensure the data cleaning step has completed successfully.";
                    }

                    const latest = statesRef.current[jobId] ?? defaultJobState();
                    const latestBucket = getBucketFromJob(latest, activeBucket);
                    patchJobState(jobId, {
                        isTraining: false,
                        trainError: `Training failed (${res.status}): ${userFriendlyError.substring(0, 300)}`,
                        progress: 0,
                        taskId: null,
                        buckets: {
                            ...latest.buckets,
                            [activeBucket]: {
                                ...latestBucket,
                                trainResults: markModelsFailed(
                                    latestBucket.trainResults,
                                    modelsToTrain,
                                    userFriendlyError
                                ),
                            },
                        },
                    });
                    return;
                }

                const startData = await res.json();
                const taskId = startData.task_id as string | undefined;
                if (!taskId) {
                    patchJobState(jobId, {
                        isTraining: false,
                        trainError: "No task_id returned from server",
                        progress: 0,
                        taskId: null,
                    });
                    return;
                }

                patchJobState(jobId, { taskId, msg: "Training started..." });
                await runPolling(jobId, normalized, taskId, activeBucket, modelsToTrain);
            } catch (err) {
                let errorMsg = "Training failed";
                if (err instanceof Error) {
                    if (err.name === "AbortError" || err.message.includes("aborted")) {
                        errorMsg = "Training request timed out. The dataset might be too large.";
                    } else if (err.message.includes("fetch")) {
                        errorMsg = `Cannot connect to backend at ${normalized}. Please ensure backend is running.`;
                    } else {
                        errorMsg = err.message;
                    }
                }

                const latest = statesRef.current[jobId] ?? defaultJobState();
                const latestBucket = getBucketFromJob(latest, activeBucket);
                patchJobState(jobId, {
                    isTraining: false,
                    trainError: errorMsg,
                    progress: 0,
                    taskId: null,
                    buckets: {
                        ...latest.buckets,
                        [activeBucket]: {
                            ...latestBucket,
                            trainResults: markModelsFailed(latestBucket.trainResults, modelsToTrain, errorMsg),
                        },
                    },
                });
            }
        },
        [patchJobState, runPolling]
    );

    const setActiveModel = useCallback(
        (jobId: string, modelName: string, activeBucket: string) => {
            patchBucketState(jobId, activeBucket, { activeModel: modelName });
            patchJobState(jobId, { activeBucket });
            if (typeof window !== "undefined") {
                const url = new URL(window.location.href);
                url.searchParams.set("selected_model", modelName);
                url.searchParams.set("model", activeBucket);
                window.history.replaceState({}, "", url.toString());
            }
        },
        [patchBucketState, patchJobState]
    );

    const setSelectedModels = useCallback(
        (jobId: string, bucket: string, models: string[]) => {
            patchBucketState(jobId, bucket, { selectedModels: models });
        },
        [patchBucketState]
    );

    const setActiveBucket = useCallback(
        (jobId: string, bucket: string) => {
            patchJobState(jobId, { activeBucket: bucket });
        },
        [patchJobState]
    );

    const clearTrainError = useCallback(
        (jobId: string) => {
            patchJobState(jobId, { trainError: null });
        },
        [patchJobState]
    );

    const setTrainError = useCallback(
        (jobId: string, message: string) => {
            patchJobState(jobId, { trainError: message, isTraining: false, progress: 0 });
        },
        [patchJobState]
    );

    useEffect(() => {
        if (typeof window === "undefined") return;
        const keys: string[] = [];
        for (let i = 0; i < sessionStorage.length; i += 1) {
            const key = sessionStorage.key(i);
            if (key?.startsWith(STORAGE_PREFIX)) {
                keys.push(key.slice(STORAGE_PREFIX.length));
            }
        }
        const apiBase = normalizeTrainingApiBase(
            process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://127.0.0.1:8000"
        );
        keys.forEach((jobId) => {
            const stored = readSession(jobId);
            if (stored?.isTraining && stored.taskId) {
                const bucket = stored.activeBucket || "clustering";
                const models = getBucketFromJob(stored, bucket).selectedModels;
                trainingModelsRef.current[jobId] = models;
                patchJobState(jobId, {
                    ...stored,
                    isTraining: true,
                    taskId: stored.taskId,
                });
                void runPolling(jobId, apiBase, stored.taskId, bucket, models);
            }
        });
    }, [runPolling, patchJobState]);

    const value = useMemo(
        () => ({
            trainingStateVersion,
            getJobState,
            getBucketState,
            startTraining,
            resumeForJob,
            loadHistoryForJob,
            setActiveModel,
            setSelectedModels,
            setActiveBucket,
            clearTrainError,
            setTrainError,
        }),
        [
            trainingStateVersion,
            getJobState,
            getBucketState,
            startTraining,
            resumeForJob,
            loadHistoryForJob,
            setActiveModel,
            setSelectedModels,
            setActiveBucket,
            clearTrainError,
            setTrainError,
        ]
    );

    return <TrainingContext.Provider value={value}>{children}</TrainingContext.Provider>;
}

export function useTraining() {
    const ctx = useContext(TrainingContext);
    if (!ctx) {
        throw new Error("useTraining must be used within TrainingProvider");
    }
    return ctx;
}
