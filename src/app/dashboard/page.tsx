"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import AIProcessingModal from "@/components/AIProcessingModal";
import { LayoutDashboard, FolderOpen, Settings, Sun, Moon, LogOut, Search, FolderUp, Layers, Brain, FileBarChart, RefreshCw, BarChart3 } from "lucide-react";

/* ─────────── Types ─────────── */
interface Project {
    id: string;
    name: string;
    type: string;
    model: string;
    status: "Analysis Ready" | "Model Trained" | "Processing" | "Queued" | "Failed";
    rows: number;
    edited: string;
    starred: boolean;
}

interface DatasetListItem {
    job_id: string;
    filename: string;
    status: string;
    progress: number;
    step: string;
    cleaned_filename?: string | null;
    error?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
    best_model_name?: string | null;
    best_model_accuracy?: number | null;
    rows_processed?: number | null;
}

function toRelativeTime(value: string | null | undefined): string {
    if (!value) return "just now";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "just now";

    const diffMs = Date.now() - parsed.getTime();
    if (diffMs < 30_000) return "just now";

    const minutes = Math.floor(diffMs / 60_000);
    if (minutes < 60) return `${Math.max(minutes, 1)} min ago`;

    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} hr ago`;

    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;

    const weeks = Math.floor(days / 7);
    if (weeks < 5) return `${weeks} week${weeks === 1 ? "" : "s"} ago`;

    const months = Math.floor(days / 30);
    if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;

    const years = Math.floor(days / 365);
    return `${years} year${years === 1 ? "" : "s"} ago`;
}

function mapStatus(rawStatus: string, bestModelName?: string | null): Project["status"] {
    const normalized = (rawStatus || "").trim().toLowerCase();
    if (normalized === "completed") {
        return bestModelName ? "Model Trained" : "Analysis Ready";
    }
    if (normalized === "processing") return "Processing";
    if (normalized === "failed") return "Failed";
    return "Queued";
}

function inferType(filename: string): string {
    const name = (filename || "").trim();
    const ext = name.includes(".") ? (name.split(".").pop() || "").toLowerCase() : "";
    if (!ext) return "csv";
    if (ext === "xls") return "xlsx";
    return ext;
}

function mapDatasetToProject(item: DatasetListItem): Project {
    const status = mapStatus(item.status, item.best_model_name);
    return {
        id: item.job_id || `${item.filename}-${item.created_at || "now"}`,
        name: item.filename || "uploaded_dataset.csv",
        type: inferType(item.filename || ""),
        model: (item.best_model_name || "").trim() || (status === "Failed" ? "Failed" : "Pending"),
        status,
        rows: Math.max(0, Number(item.rows_processed || 0)),
        edited: toRelativeTime(item.updated_at || item.created_at),
        starred: false,
    };
}

const STATUS_STYLES: Record<Project["status"], { bg: string; border: string; color: string }> = {
    "Analysis Ready": { bg: "rgba(62,207,142,0.1)", border: "rgba(62,207,142,0.25)", color: "#3ECF8E" },
    "Model Trained": { bg: "rgba(0,209,255,0.1)", border: "rgba(0,209,255,0.25)", color: "#00D1FF" },
    "Processing": { bg: "rgba(249,115,22,0.1)", border: "rgba(249,115,22,0.25)", color: "#F97316" },
    "Queued": { bg: "rgba(139,92,246,0.1)", border: "rgba(139,92,246,0.25)", color: "#8B5CF6" },
    "Failed": { bg: "rgba(239,68,68,0.12)", border: "rgba(239,68,68,0.28)", color: "#F87171" },
};

const MODEL_COLOR: Record<string, string> = {
    "Classification": "#00D1FF", "Regression": "#8B5CF6", "Clustering": "#F97316",
    "Time Series": "#3ECF8E", "NLP": "#EC4899", "Anomaly Detect.": "#FACC15",
};

const FILTER_TAGS = ["All", "xlsx", "csv", "Starred"];

/* ─────────── Sub-components ─────────── */
function FileIcon({ type }: { type: string }) {
    const colors: Record<string, string> = { xlsx: "#217346", csv: "#00D1FF", json: "#F97316" };
    const c = colors[type] ?? "#8B949E";
    return (
        <svg width="28" height="34" viewBox="0 0 28 34" fill="none">
            <rect width="28" height="34" rx="5" fill={`${c}18`} stroke={`${c}40`} strokeWidth="1" />
            <path d="M17 1v8h8" stroke={`${c}80`} strokeWidth="1.5" fill="none" strokeLinecap="round" />
            <text x="14" y="25" textAnchor="middle" fontSize="8" fontWeight="700" fill={c} fontFamily="monospace">
                {type.toUpperCase()}
            </text>
        </svg>
    );
}

function ThreeDotMenu({ onRename, onDelete }: { onRename: () => void; onDelete: () => void }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
        document.addEventListener("mousedown", close);
        return () => document.removeEventListener("mousedown", close);
    }, []);
    return (
        <div ref={ref} style={{ position: "relative" }}>
            <button onClick={(e) => { e.stopPropagation(); setOpen(!open); }} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-muted)", padding: "4px 6px", borderRadius: "6px", transition: "all 0.15s" }}
                onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-subtle)"; e.currentTarget.style.color = "var(--color-text-primary)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = "none"; e.currentTarget.style.color = "var(--color-text-muted)"; }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="12" cy="19" r="1.5" /></svg>
            </button>
            {open && (
                <div style={{ position: "absolute", right: 0, top: "32px", minWidth: "140px", background: "var(--color-glass)", backdropFilter: "blur(20px)", border: "1px solid var(--color-border)", borderRadius: "10px", padding: "6px", boxShadow: "var(--shadow-card)", zIndex: 50 }}>
                    {[
                        { icon: "Edit", label: "Rename", action: onRename },
                        { icon: "🗑️", label: "Delete", action: onDelete, danger: true },
                    ].map((item) => (
                        <button key={item.label} onClick={(e) => { e.stopPropagation(); item.action(); setOpen(false); }}
                            style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", padding: "7px 10px", borderRadius: "7px", background: "none", border: "none", cursor: "pointer", fontSize: "0.82rem", color: (item as { danger?: boolean }).danger ? "#F87171" : "var(--color-text-secondary)", textAlign: "left", transition: "all 0.15s" }}
                            onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-subtle)"; }}
                            onMouseLeave={(e) => { e.currentTarget.style.background = "none"; }}>
                            <span>{item.icon}</span> {item.label}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

const SKELETON_GRADIENT = "linear-gradient(90deg, rgba(255,255,255,0.02) 0%, rgba(0,209,255,0.12) 50%, rgba(255,255,255,0.02) 100%)";

function SkeletonBlock({ width, height, radius = "999px" }: { width: string; height: string; radius?: string }) {
    return (
        <div
            aria-hidden="true"
            style={{
                width,
                height,
                borderRadius: radius,
                background: SKELETON_GRADIENT,
                backgroundSize: "200% 100%",
                animation: "dashboardShimmer 1.8s linear infinite",
                filter: "blur(0.2px)",
                opacity: 0.92,
            }}
        />
    );
}

function DashboardStatSkeletonCard() {
    return (
        <div style={{ background: "var(--color-glass)", border: "1px solid var(--color-border)", borderRadius: "12px", padding: "16px", display: "flex", alignItems: "center", gap: "12px", backdropFilter: "blur(10px)" }}>
            <SkeletonBlock width="28px" height="28px" radius="8px" />
            <div style={{ flex: 1 }}>
                <SkeletonBlock width="48px" height="18px" radius="6px" />
                <div style={{ height: "6px" }} />
                <SkeletonBlock width="82px" height="10px" radius="999px" />
            </div>
        </div>
    );
}

function DashboardProjectSkeletonCard() {
    const barHeights = [55, 70, 45, 80, 60, 90, 50, 75, 65, 85];

    return (
        <div className="glass-card" aria-hidden="true" style={{ padding: "20px", position: "relative", overflow: "hidden", minHeight: "232px", background: "var(--color-glass)", backdropFilter: "blur(18px)", opacity: 0.96 }}>
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(120deg, transparent 0%, rgba(255,255,255,0.03) 35%, rgba(255,255,255,0.08) 50%, rgba(255,255,255,0.03) 65%, transparent 100%)", backgroundSize: "220% 100%", animation: "dashboardShimmer 2s linear infinite", pointerEvents: "none" }} />
            <div style={{ position: "relative" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "14px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <SkeletonBlock width="28px" height="34px" radius="5px" />
                    </div>
                    <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                        <SkeletonBlock width="16px" height="16px" radius="50%" />
                        <SkeletonBlock width="16px" height="16px" radius="50%" />
                    </div>
                </div>

                <div style={{ marginBottom: "10px" }}>
                    <SkeletonBlock width="64%" height="14px" radius="6px" />
                </div>

                <div style={{ height: "44px", marginBottom: "12px", display: "flex", alignItems: "flex-end", gap: "3px", padding: "0 2px", filter: "blur(0.2px)" }}>
                    {barHeights.map((height, index) => (
                        <div key={index} style={{ flex: 1, height: `${height}%`, borderRadius: "2px 2px 0 0", background: SKELETON_GRADIENT, backgroundSize: "200% 100%", animation: "dashboardShimmer 1.8s linear infinite", opacity: index >= 8 ? 0.9 : 0.58 }} />
                    ))}
                </div>

                <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
                    <SkeletonBlock width="58px" height="20px" radius="999px" />
                    <SkeletonBlock width="78px" height="20px" radius="999px" />
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--color-border)", paddingTop: "12px" }}>
                    <SkeletonBlock width="74px" height="10px" radius="999px" />
                    <SkeletonBlock width="66px" height="10px" radius="999px" />
                </div>
            </div>
        </div>
    );
}

function DashboardProjectSkeletonRow() {
    return (
        <tr aria-hidden="true" style={{ borderBottom: "1px solid var(--color-border)" }}>
            <td style={{ padding: "13px 16px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <SkeletonBlock width="28px" height="34px" radius="5px" />
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px", width: "100%" }}>
                        <SkeletonBlock width="68%" height="12px" radius="999px" />
                        <SkeletonBlock width="42%" height="10px" radius="999px" />
                    </div>
                </div>
            </td>
            <td style={{ padding: "13px 16px" }}><SkeletonBlock width="92px" height="20px" radius="999px" /></td>
            <td style={{ padding: "13px 16px" }}><SkeletonBlock width="84px" height="20px" radius="999px" /></td>
            <td style={{ padding: "13px 16px" }}><SkeletonBlock width="52px" height="12px" radius="999px" /></td>
            <td style={{ padding: "13px 16px" }}><SkeletonBlock width="64px" height="12px" radius="999px" /></td>
            <td style={{ padding: "13px 16px" }}><SkeletonBlock width="18px" height="18px" radius="50%" /></td>
        </tr>
    );
}

/* ─────────── Sidebar ─────────── */
const NAV_ITEMS = [
    { icon: <LayoutDashboard size={18} />, label: "Home", id: "home" },
    { icon: <FolderOpen size={18} />, label: "My Files", id: "files" },
];

const SETTINGS_ICON = <Settings size={18} />;

function Sidebar({ collapsed, activeNav, setActiveNav, user, logout, theme, toggleTheme, isMobile, closeMobile }:
    { collapsed: boolean; activeNav: string; setActiveNav: (id: string) => void; user: { name: string; avatar: string; role: string } | null; logout: () => void; theme: string; toggleTheme: () => void; isMobile: boolean; closeMobile: () => void }) {
    const router = useRouter();
    return (
        <aside style={{
            width: collapsed ? "68px" : "240px",
            minHeight: "100vh", flexShrink: 0,
            background: "var(--color-glass-solid)",
            borderRight: "1px solid var(--color-border)",
            display: "flex", flexDirection: "column",
            transition: "width 0.25s ease",
            position: isMobile ? "fixed" : "sticky",
            top: 0, left: 0, zIndex: isMobile ? 200 : 1,
            height: "100vh", overflowY: "auto", overflowX: "hidden",
        }}>
            {/* Logo */}
            <div style={{ padding: collapsed ? "20px 0" : "20px 16px", display: "flex", alignItems: "center", gap: "10px", borderBottom: "1px solid var(--color-border)", height: "64px", justifyContent: collapsed ? "center" : "flex-start" }}>
                <img src="/logo.jpg" alt="Insight AI" style={{ width: "32px", height: "32px", borderRadius: "8px", objectFit: "cover", flexShrink: 0, display: "block" }} />
                {!collapsed && <span style={{ fontWeight: 700, fontSize: "0.95rem", color: "var(--color-text-primary)", whiteSpace: "nowrap" }}>Insight <span style={{ color: "#00D1FF" }}>AI</span></span>}
                {isMobile && (
                    <button onClick={closeMobile} style={{ marginLeft: "auto", background: "none", border: "none", color: "var(--color-text-muted)", cursor: "pointer", flexShrink: 0 }}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                )}
            </div>

            {/* Nav items */}
            <nav className="ws-sidebar-nav" style={{ flex: 1, padding: "12px 8px", boxSizing: "border-box" }}>
                {NAV_ITEMS.map((item) => {
                    const active = activeNav === item.id;
                    return (
                        <button key={item.id} onClick={() => { setActiveNav(item.id); if (isMobile) closeMobile(); }}
                            title={collapsed ? item.label : ""}
                            style={{
                                display: "flex", alignItems: "center", gap: "12px",
                                width: "100%", padding: collapsed ? "10px 0" : "10px 12px",
                                justifyContent: collapsed ? "center" : "flex-start",
                                borderRadius: "10px", border: "none", cursor: "pointer",
                                background: active ? "rgba(0,209,255,0.1)" : "transparent",
                                color: active ? "#00D1FF" : "var(--color-text-secondary)",
                                fontSize: "0.875rem", fontWeight: active ? 600 : 400,
                                transition: "all 0.15s", marginBottom: "2px",
                                boxSizing: "border-box",
                                borderLeft: active ? "2px solid #00D1FF" : "2px solid transparent",
                            }}
                            onMouseEnter={(e) => { if (!active) { e.currentTarget.style.background = "var(--color-subtle)"; e.currentTarget.style.color = "var(--color-text-primary)"; } }}
                            onMouseLeave={(e) => { if (!active) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; } }}
                        >
                            <span style={{ flexShrink: 0 }}>{item.icon}</span>
                            {!collapsed && <span style={{ whiteSpace: "nowrap" }}>{item.label}</span>}
                        </button>
                    );
                })}
            </nav>

            {/* Bottom: settings + theme + logout + user */}
            <div style={{ padding: "12px 8px", borderTop: "1px solid var(--color-border)" }}>
                {/* Settings */}
                <button onClick={() => { setActiveNav("settings"); if (isMobile) closeMobile(); }} title="Settings"
                    style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", padding: collapsed ? "10px 0" : "10px 12px", justifyContent: collapsed ? "center" : "flex-start", borderRadius: "10px", border: "none", cursor: "pointer", background: "transparent", color: "var(--color-text-secondary)", fontSize: "0.875rem", transition: "all 0.15s", marginBottom: "4px" }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-subtle)"; e.currentTarget.style.color = "var(--color-text-primary)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}
                >
                    <span style={{ flexShrink: 0 }}>{SETTINGS_ICON}</span>
                    {!collapsed && <span style={{ whiteSpace: "nowrap" }}>Settings</span>}
                </button>

                {/* Theme toggle */}
                <button onClick={toggleTheme} title="Toggle theme"
                    style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", padding: collapsed ? "10px 0" : "10px 12px", justifyContent: collapsed ? "center" : "flex-start", borderRadius: "10px", border: "none", cursor: "pointer", background: "transparent", color: "var(--color-text-secondary)", fontSize: "0.875rem", transition: "all 0.15s", marginBottom: "4px" }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-subtle)"; e.currentTarget.style.color = "var(--color-text-primary)"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}
                >
                    {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
                    {!collapsed && <span>{theme === "dark" ? "Light Mode" : "Dark Mode"}</span>}
                </button>

                {/* Logout */}
                <button onClick={() => { logout(); router.push("/"); }}
                    title="Sign out"
                    style={{ display: "flex", alignItems: "center", gap: "12px", width: "100%", padding: collapsed ? "10px 0" : "10px 12px", justifyContent: collapsed ? "center" : "flex-start", borderRadius: "10px", border: "none", cursor: "pointer", background: "transparent", color: "var(--color-text-secondary)", fontSize: "0.875rem", transition: "all 0.15s", marginBottom: "8px" }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.08)"; e.currentTarget.style.color = "#F87171"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}
                >
                    <LogOut size={18} />
                    {!collapsed && <span>Sign Out</span>}
                </button>

                {/* User card */}
                {!collapsed && user && (
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 12px", borderRadius: "10px", background: "var(--color-subtle)", border: "1px solid var(--color-border)" }}>
                        <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: "linear-gradient(135deg,#00D1FF,#8B5CF6)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.7rem", color: "#000", flexShrink: 0 }}>{user.avatar}</div>
                        <div style={{ overflow: "hidden" }}>
                            <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--color-text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.name}</div>
                            <div style={{ fontSize: "0.7rem", color: "var(--color-text-muted)", whiteSpace: "nowrap" }}>{user.role}</div>
                        </div>
                    </div>
                )}
                {collapsed && user && (
                    <div style={{ display: "flex", justifyContent: "center", paddingTop: "4px" }}>
                        <div style={{ width: "32px", height: "32px", borderRadius: "50%", background: "linear-gradient(135deg,#00D1FF,#8B5CF6)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.7rem", color: "#000" }}>{user.avatar}</div>
                    </div>
                )}
            </div>
        </aside>
    );
}

/* ─────────── Main Page ─────────── */
export default function DashboardPage() {
    const { user, logout, updateName } = useAuth();
    const [editingName, setEditingName] = useState(false);
    const [nameVal, setNameVal] = useState("");
    const { theme, toggle } = useTheme();
    const router = useRouter();
    const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";

    const [projects, setProjects] = useState<Project[]>([]);
    const [isProjectsLoading, setIsProjectsLoading] = useState(true);
    const [projectsLoadError, setProjectsLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState("All");
    const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
    const [activeNav, setActiveNav] = useState("home");
    const [collapsed, setCollapsed] = useState(false);
    const [mobileSidebar, setMobileSidebar] = useState(false);
    const [renameId, setRenameId] = useState<string | null>(null);
    const [renameVal, setRenameVal] = useState("");
    const [showUpload, setShowUpload] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [uploadError, setUploadError] = useState("");
    const [showAnalysis, setShowAnalysis] = useState(false);
    const [analysisFile, setAnalysisFile] = useState("dataset.csv");
    const [processingJobId, setProcessingJobId] = useState<string | null>(null);
    const [openingProjectId, setOpeningProjectId] = useState<string | null>(null);
    const [showSettings, setShowSettings] = useState(false);
    const [settingsTab, setSettingsTab] = useState("account");
    const [deleteConfirm, setDeleteConfirm] = useState(false);
    const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null);
    const [isDragging, setIsDragging] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const hash = window.location.hash || "";
        const hasGooglePayload = hash.includes("id_token=") || hash.includes("error=");
        if (!hasGooglePayload) return;

        // Route any legacy dashboard callback payloads to the canonical callback handler.
        window.location.replace(`/auth/google/callback${window.location.search}${hash}`);
    }, []);

    const loadProjects = useCallback(async () => {
        setIsProjectsLoading(true);
        try {
            const headers: Record<string, string> = {};
            if (user?.email) headers["X-User-Email"] = user.email;
            const response = await fetch(`${processingApiBase}/datasets?limit=200`, { headers });
            const payload = await response.json().catch(() => ({ datasets: [] as DatasetListItem[] }));

            if (!response.ok) {
                const detail = payload && typeof payload === "object" && "detail" in payload
                    ? String((payload as { detail?: unknown }).detail || "")
                    : "";
                throw new Error(detail || "Failed to load datasets");
            }

            const datasets = Array.isArray((payload as { datasets?: unknown }).datasets)
                ? ((payload as { datasets?: DatasetListItem[] }).datasets || [])
                : [];

            setProjects(datasets.map(mapDatasetToProject));
            setProjectsLoadError("");
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load datasets";
            setProjects([]);
            setProjectsLoadError(msg);
        } finally {
            setIsProjectsLoading(false);
        }
    }, [processingApiBase, user?.email]);

    useEffect(() => {
        void loadProjects();
    }, [loadProjects]);

    const handleFileSelected = useCallback(async (file: File) => {
        const allowed = [".csv", ".xlsx", ".xls", ".json"];
        const ext = "." + file.name.split(".").pop()!.toLowerCase();
        if (!allowed.includes(ext)) { alert("Please select a CSV, XLSX, or JSON file."); return; }
        setUploadError("");
        setIsUploading(true);

        try {
            const formData = new FormData();
            formData.append("file", file);

            const uploadHeaders: Record<string, string> = {};
            if (user?.email) uploadHeaders["X-User-Email"] = user.email;
            const response = await fetch(`${processingApiBase}/upload`, {
                method: "POST",
                headers: uploadHeaders,
                body: formData,
            });

            const payload = await response.json();
            if (!response.ok) {
                throw new Error(payload?.detail || "Upload failed");
            }

            setShowUpload(false);
            setAnalysisFile(file.name);
            setProcessingJobId(payload.job_id || null);
            await loadProjects();
            setShowAnalysis(true);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Upload failed";
            setUploadError(msg);
        } finally {
            setIsUploading(false);
        }
    }, [loadProjects, processingApiBase, user?.email]);

    const handleNavClick = (id: string) => {
        if (id === "settings") { setShowSettings(true); return; }
        setActiveNav(id);
    };

    /* Redirect if not logged in */
    useEffect(() => {
        const hash = typeof window !== "undefined" ? window.location.hash : "";
        const waitingForGoogleCallback = hash.includes("id_token=") || hash.includes("error=");
        const t = setTimeout(() => {
            if (!localStorage.getItem("insight_session") && !waitingForGoogleCallback) {
                router.push("/login");
            }
        }, 250);
        return () => clearTimeout(t);
    }, [router]);

    /* Responsive collapse */
    useEffect(() => {
        const handler = () => {
            if (window.innerWidth < 900) setCollapsed(true);
            else setCollapsed(false);
        };
        handler();
        window.addEventListener("resize", handler);
        return () => window.removeEventListener("resize", handler);
    }, []);

    if (!user) return <div style={{ minHeight: "100vh", background: "var(--color-bg)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-text-secondary)" }}>Loading…</div>;

    /* Filtered projects */
    const filtered = projects.filter((p) => {
        const matchSearch = p.name.toLowerCase().includes(search.toLowerCase()) || p.model.toLowerCase().includes(search.toLowerCase());
        const matchFilter = filter === "All" ? true : filter === "Starred" ? p.starred : p.type === filter;
        return matchSearch && matchFilter;
    });

    const hour = new Date().getHours();
    const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
    const datasetCountLabel = isProjectsLoading
        ? "Loading datasets…"
        : `${filtered.length} dataset${filtered.length !== 1 ? "s" : ""}`;

    const handleDelete = async (id: string) => {
        if (!id || deletingProjectId === id) return;

        const target = projects.find((p) => p.id === id);

        setDeletingProjectId(id);
        try {
            const deleteHeaders: Record<string, string> = {};
            if (user?.email) deleteHeaders["X-User-Email"] = user.email;
            const response = await fetch(`${processingApiBase}/datasets/${encodeURIComponent(id)}`, {
                method: "DELETE",
                headers: deleteHeaders,
            });

            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                const detail = payload && typeof payload === "object" && "detail" in payload
                    ? String((payload as { detail?: unknown }).detail || "")
                    : "";
                throw new Error(detail || "Failed to delete dataset");
            }

            setProjects((prev) => prev.filter((p) => p.id !== id));
        } catch (err) {
            const message = err instanceof Error ? err.message : "Failed to delete dataset";
            alert(message);
        } finally {
            setDeletingProjectId((current) => (current === id ? null : current));
        }
    };
    const handleRename = (id: string) => {
        setProjects((prev) => prev.map((p) => p.id === id ? { ...p, name: renameVal || p.name } : p));
        setRenameId(null);
    };
    const handleStar = (id: string) => setProjects((prev) => prev.map((p) => p.id === id ? { ...p, starred: !p.starred } : p));

    const handleOpenProject = (project: Project) => {
        if (!project.id || openingProjectId === project.id) return;

        // If still processing, reopen the modal to show progress
        if (project.status === "Processing" || project.status === "Queued") {
            setAnalysisFile(project.name);
            setProcessingJobId(project.id);
            setShowAnalysis(true);
            return;
        }

        if (project.status === "Failed") {
            alert("This dataset failed processing. Please upload again or check the backend logs.");
            return;
        }

        setOpeningProjectId(project.id);

        // Navigate immediately, then let /analysis fetch saved dashboard state for this job.
        const params = new URLSearchParams();
        params.set("job_id", project.id);
        params.set("open_saved", "true");
        params.set("model", project.status === "Model Trained" ? "supervised" : "unsupervised");
        if (project.model && project.model !== "Pending" && project.model !== "Failed") {
            params.set("selected_model", project.model);
            params.set("selected_models", JSON.stringify([project.model]));
        }

        router.push(`/analysis?${params.toString()}`);
    };

    return (
        <div style={{ display: "flex", height: "100vh", overflow: "hidden", background: "var(--color-bg)", position: "relative" }}>

            {/* Mobile overlay */}
            {mobileSidebar && <div onClick={() => setMobileSidebar(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.6)", zIndex: 199, backdropFilter: "blur(4px)" }} />}

            {/* ── Sidebar ── */}
            {/* Static sidebar (hidden on mobile via CSS) */}
            <div className="ws-sidebar-static" style={{ display: "contents" }}>
                <Sidebar
                    collapsed={collapsed}
                    activeNav={activeNav}
                    setActiveNav={handleNavClick}
                    user={user}
                    logout={logout}
                    theme={theme}
                    toggleTheme={toggle}
                    isMobile={false}
                    closeMobile={() => setMobileSidebar(false)}
                />
            </div>
            {/* Mobile overlay sidebar */}
            {mobileSidebar && (
                <Sidebar
                    collapsed={false}
                    activeNav={activeNav}
                    setActiveNav={handleNavClick}
                    user={user}
                    logout={logout}
                    theme={theme}
                    toggleTheme={toggle}
                    isMobile={true}
                    closeMobile={() => setMobileSidebar(false)}
                />
            )}
            {/* ── Main content ── */}
            <div className="ws-main" style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, overflow: "hidden", height: "100%" }}>

                {/* Top nav bar */}
                <header className="ws-header" style={{ height: "64px", borderBottom: "1px solid var(--color-border)", background: "var(--color-glass)", backdropFilter: "blur(20px)", display: "flex", alignItems: "center", padding: "0 24px", gap: "12px", position: "sticky", top: 0, zIndex: 10, flexShrink: 0 }}>
                    {/* Hamburger (mobile) */}
                    <button onClick={() => setMobileSidebar(true)} style={{ display: "none", background: "none", border: "none", cursor: "pointer", color: "var(--color-text-secondary)", padding: "4px", flexShrink: 0 }} className="hamburger-ws">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 12h18M3 6h18M3 18h18" /></svg>
                    </button>

                    {/* Collapse toggle (desktop) */}
                    <button onClick={() => setCollapsed(!collapsed)} style={{ display: "flex", alignItems: "center", justifyContent: "center", width: "34px", height: "34px", background: "var(--color-subtle)", border: "1px solid var(--color-border)", borderRadius: "8px", cursor: "pointer", color: "var(--color-text-secondary)", flexShrink: 0, transition: "all 0.2s" }} className="collapse-btn"
                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#00D1FF"; e.currentTarget.style.color = "#00D1FF"; }}
                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            {collapsed ? <path d="M13 17l5-5-5-5M6 17l5-5-5-5" /> : <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />}
                        </svg>
                    </button>

                    {/* Search bar */}
                    <div className="ws-search" style={{ flex: 1, maxWidth: "460px", position: "relative" }}>
                        <div style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "var(--color-text-muted)", pointerEvents: "none" }}>
                            <Search size={16} />
                        </div>
                        <input
                            type="search" value={search} onChange={(e) => setSearch(e.target.value)}
                            placeholder="Search datasets, models…"
                            style={{ width: "100%", padding: "9px 14px 9px 38px", borderRadius: "10px", background: "var(--color-subtle)", border: "1px solid var(--color-border)", color: "var(--color-text-primary)", fontSize: "0.875rem", outline: "none", transition: "all 0.2s" }}
                            onFocus={(e) => { e.target.style.borderColor = "#00D1FF"; e.target.style.boxShadow = "0 0 0 3px rgba(0,209,255,0.08)"; }}
                            onBlur={(e) => { e.target.style.borderColor = "var(--color-border)"; e.target.style.boxShadow = "none"; }}
                        />
                    </div>

                    <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "10px" }}>
                        {/* View toggle */}
                        <div className="ws-view-toggle" style={{ display: "flex", border: "1px solid var(--color-border)", borderRadius: "8px", overflow: "hidden" }}>
                            {(["grid", "list"] as const).map((v) => (
                                <button key={v} onClick={() => setViewMode(v)} style={{ padding: "7px 10px", background: viewMode === v ? "rgba(0,209,255,0.12)" : "transparent", border: "none", cursor: "pointer", color: viewMode === v ? "#00D1FF" : "var(--color-text-muted)", transition: "all 0.15s" }}>
                                    {v === "grid"
                                        ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg>
                                        : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="8" y1="6" x2="21" y2="6" /><line x1="8" y1="12" x2="21" y2="12" /><line x1="8" y1="18" x2="21" y2="18" /><line x1="3" y1="6" x2="3.01" y2="6" /><line x1="3" y1="12" x2="3.01" y2="12" /><line x1="3" y1="18" x2="3.01" y2="18" /></svg>
                                    }
                                </button>
                            ))}
                        </div>

                        {/* User avatar */}
                        <div style={{ width: "34px", height: "34px", borderRadius: "50%", background: "linear-gradient(135deg,#00D1FF,#8B5CF6)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: "0.72rem", color: "#000", border: "2px solid rgba(0,209,255,0.3)", flexShrink: 0 }}>
                            {user.avatar}
                        </div>
                    </div>
                </header>

                {/* Page content */}
                <main className="ws-main-content" style={{ flex: 1, padding: "32px", overflowY: "auto" }}>

                    {/* Welcome header */}
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "32px", flexWrap: "wrap", gap: "16px" }}>
                        <div>
                            {activeNav === "home" && (
                                <p style={{ fontSize: "0.85rem", color: "var(--color-text-muted)", marginBottom: "4px" }}>{greeting}</p>
                            )}
                            <h1 style={{ fontSize: "clamp(1.4rem, 3vw, 2rem)", fontWeight: 800, color: "var(--color-text-primary)", letterSpacing: "-0.03em", lineHeight: 1.2 }}>
                                {activeNav === "files"
                                    ? <><span className="gradient-text">My Files</span></>
                                    : <>{activeNav === "settings" ? "Settings" : <>Welcome back, <span className="gradient-text">{user.name.split(" ")[0]}!</span></>}</>}
                            </h1>
                            <p style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)", marginTop: "6px" }}>
                                {activeNav === "files" ? `${projects.length} datasets · all your previous work` : activeNav === "home" ? "What are we analyzing today?" : ""}
                            </p>
                        </div>

                        {/* Upload CTA */}
                        <button onClick={() => setShowUpload(true)} className="cta-btn pulse-glow" style={{ padding: "12px 24px", borderRadius: "12px", fontSize: "0.925rem", cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
                            <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                                Upload Dataset
                            </span>
                        </button>
                    </div>

                    {/* Stats bar */}
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: "12px", marginBottom: "28px" }} className="stats-grid">
                        {isProjectsLoading ? (
                            Array.from({ length: 4 }).map((_, index) => <DashboardStatSkeletonCard key={`stat-skeleton-${index}`} />)
                        ) : (
                            [
                                { label: "Total Datasets", val: projects.length.toString(), icon: <Layers size={22} />, color: "#00D1FF" },
                                { label: "Models Trained", val: projects.filter(p => p.status === "Model Trained").length.toString(), icon: <Brain size={22} />, color: "#8B5CF6" },
                                { label: "Ready Reports", val: projects.filter(p => p.status === "Analysis Ready" || p.status === "Model Trained").length.toString(), icon: <FileBarChart size={22} />, color: "#3ECF8E" },
                                { label: "Processing", val: projects.filter(p => p.status === "Processing" || p.status === "Queued").length.toString(), icon: <RefreshCw size={22} className="spin-slow" />, color: "#F97316" },
                            ].map((s) => (
                                <div key={s.label} style={{ background: "var(--color-glass)", border: "1px solid var(--color-border)", borderRadius: "12px", padding: "16px", display: "flex", alignItems: "center", gap: "12px", backdropFilter: "blur(10px)" }}>
                                    <div style={{ fontSize: "1.4rem", flexShrink: 0 }}>{s.icon}</div>
                                    <div>
                                        <div style={{ fontSize: "1.4rem", fontWeight: 800, color: s.color, lineHeight: 1 }}>{s.val}</div>
                                        <div style={{ fontSize: "0.72rem", color: "var(--color-text-muted)", marginTop: "2px" }}>{s.label}</div>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Filter chips + count */}
                    <div className="ws-filter-bar" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px", flexWrap: "wrap", gap: "12px" }}>
                        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                            {FILTER_TAGS.map((tag) => (
                                <button key={tag} onClick={() => setFilter(tag)} style={{
                                    padding: "6px 14px", borderRadius: "100px", fontSize: "0.8rem", fontWeight: 500,
                                    cursor: "pointer", transition: "all 0.2s", border: "1px solid",
                                    background: filter === tag ? "rgba(0,209,255,0.12)" : "transparent",
                                    borderColor: filter === tag ? "rgba(0,209,255,0.4)" : "var(--color-border)",
                                    color: filter === tag ? "#00D1FF" : "var(--color-text-secondary)",
                                }}>
                                    {tag === "Starred" && ""}{tag}
                                </button>
                            ))}
                        </div>
                        <span style={{ fontSize: "0.8rem", color: "var(--color-text-muted)" }}>
                            {datasetCountLabel}
                        </span>
                    </div>

                    {projectsLoadError && (
                        <div style={{
                            marginBottom: "12px",
                            padding: "10px 12px",
                            borderRadius: "8px",
                            fontSize: "0.82rem",
                            color: "#F87171",
                            background: "rgba(239,68,68,0.08)",
                            border: "1px solid rgba(239,68,68,0.25)",
                        }}>
                            Failed to load datasets from Neon: {projectsLoadError}
                        </div>
                    )}

                    {/* Project grid / list */}
                    {isProjectsLoading ? (
                        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                            <div style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)", marginBottom: "4px" }}>Loading datasets…</div>
                            {viewMode === "grid" ? (
                                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "16px" }}>
                                    {Array.from({ length: 6 }).map((_, index) => <DashboardProjectSkeletonCard key={`project-skeleton-${index}`} />)}
                                </div>
                            ) : (
                                <div style={{ background: "var(--color-glass)", border: "1px solid var(--color-border)", borderRadius: "12px", overflow: "hidden", backdropFilter: "blur(10px)" }}>
                                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                        <thead>
                                            <tr style={{ background: "var(--color-subtle)" }}>
                                                {["File", "Model", "Status", "Rows", "Last Edited", ""].map((h) => (
                                                    <th key={h} style={{ padding: "11px 16px", textAlign: "left", fontSize: "0.72rem", fontWeight: 600, color: "var(--color-text-muted)", letterSpacing: "0.06em", textTransform: "uppercase", borderBottom: "1px solid var(--color-border)" }}>{h}</th>
                                                ))}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {Array.from({ length: 5 }).map((_, index) => <DashboardProjectSkeletonRow key={`row-skeleton-${index}`} />)}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    ) : filtered.length === 0 ? (
                        <div style={{ textAlign: "center", padding: "80px 24px", color: "var(--color-text-muted)" }}>
                            <div style={{ fontSize: "2.5rem", marginBottom: "12px" }}>🔍</div>
                            <div style={{ fontSize: "1rem", marginBottom: "6px", color: "var(--color-text-secondary)" }}>No datasets found</div>
                            <div style={{ fontSize: "0.85rem" }}>Try a different search or filter</div>
                        </div>
                    ) : viewMode === "grid" ? (
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "16px" }}>
                            {filtered.map((project) => (
                                <div key={project.id} className="glass-card" role="button" tabIndex={0} aria-busy={openingProjectId === project.id}
                                    style={{ padding: "20px", cursor: "pointer", position: "relative", transition: "all 0.25s", overflow: "hidden", opacity: openingProjectId === project.id ? 0.75 : 1 }}
                                    onClick={() => { void handleOpenProject(project); }}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            void handleOpenProject(project);
                                        }
                                    }}
                                    onMouseEnter={(e) => { e.currentTarget.style.borderColor = "rgba(0,209,255,0.25)"; e.currentTarget.style.transform = "translateY(-2px)"; e.currentTarget.style.boxShadow = "0 12px 40px rgba(0,209,255,0.08)"; }}
                                    onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.transform = ""; e.currentTarget.style.boxShadow = ""; }}>

                                    {/* Card header */}
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "14px" }}>
                                        <FileIcon type={project.type} />
                                        <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                                            <button onClick={(e) => { e.stopPropagation(); handleStar(project.id); }} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "0.9rem", opacity: project.starred ? 1 : 0.35, transition: "opacity 0.2s" }} title={project.starred ? "Unstar" : "Star"}>
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill={project.starred ? "#F59E0B" : "none"} stroke={project.starred ? "#F59E0B" : "currentColor"} strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>
                                            </button>
                                            <ThreeDotMenu
                                                onRename={() => { setRenameId(project.id); setRenameVal(project.name); }}
                                                onDelete={() => { void handleDelete(project.id); }}
                                            />
                                        </div>
                                    </div>

                                    {/* File name */}
                                    {renameId === project.id ? (
                                        <form onSubmit={(e) => { e.preventDefault(); handleRename(project.id); }} onClick={(e) => e.stopPropagation()} style={{ marginBottom: "10px" }}>
                                            <input autoFocus value={renameVal} onChange={(e) => setRenameVal(e.target.value)} onBlur={() => handleRename(project.id)} onClick={(e) => e.stopPropagation()}
                                                style={{ width: "100%", padding: "4px 8px", borderRadius: "6px", border: "1px solid #00D1FF", background: "var(--color-subtle)", color: "var(--color-text-primary)", fontSize: "0.875rem", outline: "none" }} />
                                        </form>
                                    ) : (
                                        <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--color-text-primary)", marginBottom: "10px", wordBreak: "break-word" }}>{project.name}</div>
                                    )}

                                    {/* Mini chart preview */}
                                    <div style={{ height: "44px", marginBottom: "12px", display: "flex", alignItems: "flex-end", gap: "3px", padding: "0 2px" }}>
                                        {[55, 70, 45, 80, 60, 90, 50, 75, 65, 85].map((h, i) => (
                                            <div key={i} style={{ flex: 1, height: `${h}%`, borderRadius: "2px 2px 0 0", background: i >= 8 ? MODEL_COLOR[project.model] ?? "#00D1FF" : `${MODEL_COLOR[project.model] ?? "#00D1FF"}30`, transition: "height 0.3s" }} />
                                        ))}
                                    </div>

                                    {/* Badges row */}
                                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "12px" }}>
                                        <span style={{ fontSize: "0.7rem", fontWeight: 600, padding: "3px 9px", borderRadius: "100px", background: `${MODEL_COLOR[project.model] ?? "#00D1FF"}14`, border: `1px solid ${MODEL_COLOR[project.model] ?? "#00D1FF"}30`, color: MODEL_COLOR[project.model] ?? "#00D1FF" }}>
                                            {project.model}
                                        </span>
                                        <span style={{ fontSize: "0.7rem", fontWeight: 500, padding: "3px 9px", borderRadius: "100px", background: STATUS_STYLES[project.status].bg, border: `1px solid ${STATUS_STYLES[project.status].border}`, color: STATUS_STYLES[project.status].color }}>
                                            {project.status}
                                        </span>
                                    </div>

                                    {/* Footer */}
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderTop: "1px solid var(--color-border)", paddingTop: "12px" }}>
                                        <span style={{ fontSize: "0.72rem", color: "var(--color-text-muted)" }}>{project.rows.toLocaleString()} rows</span>
                                        <span style={{ fontSize: "0.72rem", color: "var(--color-text-muted)" }}>📅 {project.edited}</span>
                                    </div>
                                </div>
                            ))}

                            {/* Add new card */}
                            <button onClick={() => setShowUpload(true)} style={{
                                border: "2px dashed var(--color-border)", borderRadius: "12px", padding: "20px",
                                display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
                                gap: "10px", cursor: "pointer", background: "transparent", transition: "all 0.2s",
                                minHeight: "200px",
                            }}
                                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#00D1FF"; e.currentTarget.style.background = "rgba(0,209,255,0.04)"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.background = "transparent"; }}>
                                <div style={{ width: "44px", height: "44px", borderRadius: "12px", background: "rgba(0,209,255,0.08)", border: "1px solid rgba(0,209,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#00D1FF" strokeWidth="2"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                                </div>
                                <div style={{ fontSize: "0.85rem", fontWeight: 600, color: "#00D1FF" }}>New Dataset</div>
                                <div style={{ fontSize: "0.75rem", color: "var(--color-text-muted)" }}>Upload & analyze</div>
                            </button>
                        </div>
                    ) : (
                        /* List view */
                        <div style={{ background: "var(--color-glass)", border: "1px solid var(--color-border)", borderRadius: "12px", overflow: "hidden", backdropFilter: "blur(10px)" }}>
                            <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                <thead>
                                    <tr style={{ background: "var(--color-subtle)" }}>
                                        {["File", "Model", "Status", "Rows", "Last Edited", ""].map((h) => (
                                            <th key={h} style={{ padding: "11px 16px", textAlign: "left", fontSize: "0.72rem", fontWeight: 600, color: "var(--color-text-muted)", letterSpacing: "0.06em", textTransform: "uppercase", borderBottom: "1px solid var(--color-border)" }}>{h}</th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {filtered.map((p, i) => (
                                        <tr key={p.id} style={{ borderBottom: i < filtered.length - 1 ? "1px solid var(--color-border)" : "none", transition: "background 0.15s", cursor: "pointer", opacity: openingProjectId === p.id ? 0.75 : 1 }}
                                            onClick={() => { void handleOpenProject(p); }}
                                            onMouseEnter={(e) => { e.currentTarget.style.background = "var(--color-subtle)"; }}
                                            onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}>
                                            <td style={{ padding: "13px 16px" }}>
                                                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                                    <FileIcon type={p.type} />
                                                    <div>
                                                        <div style={{ fontSize: "0.875rem", fontWeight: 500, color: "var(--color-text-primary)" }}>{p.name}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td style={{ padding: "13px 16px" }}><span style={{ fontSize: "0.78rem", padding: "3px 9px", borderRadius: "100px", background: `${MODEL_COLOR[p.model] ?? '#00D1FF'}14`, color: MODEL_COLOR[p.model] ?? '#00D1FF', border: `1px solid ${MODEL_COLOR[p.model] ?? '#00D1FF'}30` }}>{p.model}</span></td>
                                            <td style={{ padding: "13px 16px" }}><span style={{ fontSize: "0.78rem", padding: "3px 9px", borderRadius: "100px", background: STATUS_STYLES[p.status].bg, color: STATUS_STYLES[p.status].color, border: `1px solid ${STATUS_STYLES[p.status].border}` }}>{p.status}</span></td>
                                            <td style={{ padding: "13px 16px", fontSize: "0.85rem", color: "var(--color-text-secondary)" }}>{p.rows.toLocaleString()}</td>
                                            <td style={{ padding: "13px 16px", fontSize: "0.82rem", color: "var(--color-text-muted)" }}>{p.edited}</td>
                                            <td style={{ padding: "13px 16px" }}>
                                                <ThreeDotMenu onRename={() => { setRenameId(p.id); setRenameVal(p.name); }} onDelete={() => { void handleDelete(p.id); }} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </main>
            </div>

            {/* Hidden file input */}
            <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.xlsx,.xls,.json"
                style={{ display: "none" }}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFileSelected(f); e.target.value = ""; }}
            />

            {/* Upload Dataset Modal */}
            {showUpload && (
                <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(6px)", zIndex: 300, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" }} onClick={() => setShowUpload(false)}>
                    <div className="glass-card" style={{ maxWidth: "480px", width: "100%", padding: "40px", boxShadow: "var(--shadow-card)", animation: "fadeInUp 0.3s ease" }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ textAlign: "center", marginBottom: "28px" }}>
                            <div style={{ width: "60px", height: "60px", borderRadius: "16px", background: "linear-gradient(135deg,#00D1FF,#8B5CF6)", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px", boxShadow: "0 0 30px rgba(0,209,255,0.3)" }}>
                                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
                            </div>
                            <h2 style={{ fontSize: "1.4rem", fontWeight: 800, color: "var(--color-text-primary)", marginBottom: "8px" }}>Upload Dataset</h2>
                            <p style={{ fontSize: "0.875rem", color: "var(--color-text-secondary)" }}>Drag and drop your file, or click to browse</p>
                        </div>

                        {/* Drop zone */}
                        <div
                            onClick={() => fileInputRef.current?.click()}
                            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                            onDragLeave={() => setIsDragging(false)}
                            onDrop={(e) => {
                                e.preventDefault(); setIsDragging(false);
                                const f = e.dataTransfer.files?.[0];
                                if (f) void handleFileSelected(f);
                            }}
                            style={{
                                border: isDragging ? "2px dashed #00D1FF" : "2px dashed rgba(0,209,255,0.3)",
                                borderRadius: "12px", padding: "40px", textAlign: "center", marginBottom: "20px",
                                background: isDragging ? "rgba(0,209,255,0.1)" : "rgba(0,209,255,0.04)",
                                cursor: "pointer", transition: "all 0.2s",
                            }}
                            onMouseEnter={(e) => { if (!isDragging) { e.currentTarget.style.borderColor = "#00D1FF"; e.currentTarget.style.background = "rgba(0,209,255,0.07)"; } }}
                            onMouseLeave={(e) => { if (!isDragging) { e.currentTarget.style.borderColor = "rgba(0,209,255,0.3)"; e.currentTarget.style.background = "rgba(0,209,255,0.04)"; } }}
                        >
                            <div style={{ display: "flex", justifyContent: "center", marginBottom: "8px" }}>
                                <FolderUp size={48} className="text-purple-500" style={{ color: isDragging ? "#00D1FF" : "var(--color-text-muted)" }} />
                            </div>
                            <div style={{ fontSize: "0.875rem", fontWeight: 600, color: "var(--color-text-secondary)", marginBottom: "4px" }}>
                                {isDragging ? "Release to upload" : "Drop your file here"}
                            </div>
                            <div style={{ fontSize: "0.78rem", color: "var(--color-text-muted)" }}>CSV, XLSX — large files supported</div>
                        </div>

                        {uploadError && (
                            <div style={{
                                marginBottom: "12px",
                                padding: "10px 12px",
                                borderRadius: "8px",
                                fontSize: "0.82rem",
                                color: "#F87171",
                                background: "rgba(239,68,68,0.08)",
                                border: "1px solid rgba(239,68,68,0.25)",
                            }}>
                                {uploadError}
                            </div>
                        )}

                        <div style={{ display: "flex", gap: "10px" }}>
                            <button onClick={() => setShowUpload(false)} disabled={isUploading} className="ghost-btn" style={{ flex: 1, padding: "11px", borderRadius: "10px", fontSize: "0.9rem", cursor: isUploading ? "not-allowed" : "pointer", opacity: isUploading ? 0.6 : 1 }}>Cancel</button>
                            <button className="cta-btn" style={{ flex: 2, padding: "11px", borderRadius: "10px", fontSize: "0.9rem", cursor: "pointer" }}
                                disabled={isUploading}
                                onClick={() => fileInputRef.current?.click()}>
                                <span>{isUploading ? "Uploading..." : "Browse Files"}</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── AI Processing Modal ── */}
            {showAnalysis && (
                <AIProcessingModal
                    fileName={analysisFile}
                    onClose={() => setShowAnalysis(false)}
                    processingJobId={processingJobId}
                    processingApiBase={processingApiBase}
                    onGenerate={({ modelType, targetLabel, selectedModel, selectedModels }) => {
                        const activeJobId = (processingJobId || "").trim();
                        if (!activeJobId) {
                            alert("No dataset processing job was found. Please upload your file again.");
                            return;
                        }

                        setShowAnalysis(false);
                        const normalizedSelectedModels = (selectedModels && selectedModels.length > 0)
                            ? selectedModels
                            : (selectedModel ? [selectedModel] : []);
                        const selectedParam = selectedModel ? `&selected_model=${encodeURIComponent(selectedModel)}` : "";
                        const selectedModelsParam = normalizedSelectedModels.length > 0
                            ? `&selected_models=${encodeURIComponent(JSON.stringify(normalizedSelectedModels))}`
                            : "";
                        router.push(`/analysis?model=${modelType}&label=${encodeURIComponent(targetLabel)}&generating=true&job_id=${encodeURIComponent(activeJobId)}${selectedParam}${selectedModelsParam}`);
                    }}
                />
            )}

            {/* ── Settings Modal ── */}
            {showSettings && (
                <div onClick={() => { setShowSettings(false); setDeleteConfirm(false); }} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", backdropFilter: "blur(6px)", zIndex: 400, display: "flex", alignItems: "center", justifyContent: "center", padding: "24px" }}>
                    <div onClick={(e) => e.stopPropagation()} className="settings-modal-inner" style={{ width: "100%", maxWidth: "760px", maxHeight: "88vh", background: "var(--color-glass-solid)", border: "1px solid var(--color-border)", borderRadius: "16px", display: "flex", overflow: "hidden", boxShadow: "0 32px 100px rgba(0,0,0,0.5)", animation: "fadeInUp 0.25s ease" }}>

                        {/* Left panel */}
                        <div className="settings-modal-left" style={{ width: "220px", flexShrink: 0, borderRight: "1px solid var(--color-border)", padding: "24px 12px", display: "flex", flexDirection: "column", background: "var(--color-subtle)" }}>
                            <h2 style={{ fontSize: "1.1rem", fontWeight: 700, color: "var(--color-text-primary)", margin: "0 0 6px 8px" }}>Settings</h2>
                            <p style={{ fontSize: "0.75rem", color: "#00D1FF", margin: "0 0 20px 8px", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.email}</p>

                            {/* Account group */}
                            {[{ id: "account", label: "Account", icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg> },
                            { id: "billing", label: "Billing", icon: <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="1" y="4" width="22" height="16" rx="2" /><line x1="1" y1="10" x2="23" y2="10" /></svg> },
                            ].map((tab) => (
                                <button key={tab.id} onClick={() => setSettingsTab(tab.id)} style={{ display: "flex", alignItems: "center", gap: "10px", width: "100%", padding: "9px 12px", borderRadius: "8px", border: "none", cursor: "pointer", fontSize: "0.875rem", fontWeight: settingsTab === tab.id ? 600 : 400, background: settingsTab === tab.id ? "rgba(0,209,255,0.1)" : "transparent", color: settingsTab === tab.id ? "#00D1FF" : "var(--color-text-secondary)", transition: "all 0.15s", textAlign: "left", marginBottom: "2px" }}
                                    onMouseEnter={(e) => { if (settingsTab !== tab.id) { e.currentTarget.style.background = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-primary)"; } }}
                                    onMouseLeave={(e) => { if (settingsTab !== tab.id) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; } }}>
                                    {tab.icon} {tab.label}
                                </button>
                            ))}


                        </div>

                        {/* Right panel */}
                        <div style={{ flex: 1, padding: "32px", overflowY: "auto", position: "relative" }}>
                            {/* Close button */}
                            <button onClick={() => { setShowSettings(false); setDeleteConfirm(false); }} style={{ position: "absolute", top: "20px", right: "20px", width: "32px", height: "32px", borderRadius: "8px", border: "1px solid var(--color-border)", background: "var(--color-subtle)", color: "var(--color-text-secondary)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.15s" }}
                                onMouseEnter={(e) => { e.currentTarget.style.borderColor = "#F87171"; e.currentTarget.style.color = "#F87171"; }}
                                onMouseLeave={(e) => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
                            </button>

                            {settingsTab === "account" && (
                                <>
                                    {/* Profile section */}
                                    <p style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--color-text-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "16px" }}>Profile</p>
                                    <div style={{ display: "flex", alignItems: "center", gap: "16px", marginBottom: "32px" }}>
                                        <div style={{ width: "64px", height: "64px", borderRadius: "50%", background: "linear-gradient(135deg,#00D1FF,#8B5CF6)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: "1.1rem", color: "#000", flexShrink: 0, boxShadow: "0 0 24px rgba(0,209,255,0.35)" }}>
                                            {user.avatar}
                                        </div>
                                        <div>
                                            <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)" }}>{user.name}</div>
                                            <div style={{ fontSize: "0.8rem", color: "var(--color-text-secondary)", marginTop: "2px" }}>{user.role}</div>
                                        </div>
                                    </div>

                                    {/* Personal info */}
                                    <p style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--color-text-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "14px" }}>Personal Info</p>
                                    <div style={{ background: "var(--color-subtle)", border: "1px solid var(--color-border)", borderRadius: "12px", overflow: "hidden", marginBottom: "28px" }}>
                                        {[{ label: "Full Name", value: user.name, editable: true }, { label: "Email", value: user.email, editable: false }].map((row, i, arr) => (
                                            <div key={row.label} style={{ display: "flex", alignItems: "center", padding: "14px 16px", borderBottom: i < arr.length - 1 ? "1px solid var(--color-border)" : "none" }}>
                                                <span style={{ width: "110px", fontSize: "0.82rem", color: "var(--color-text-muted)", flexShrink: 0 }}>{row.label}</span>
                                                {row.editable && editingName ? (
                                                    <form onSubmit={(e) => { e.preventDefault(); updateName(nameVal); setEditingName(false); }} style={{ display: "flex", gap: "8px", flex: 1 }}>
                                                        <input autoFocus value={nameVal} onChange={(e) => setNameVal(e.target.value)}
                                                            style={{ flex: 1, padding: "4px 8px", borderRadius: "6px", border: "1px solid #00D1FF", background: "var(--color-bg)", color: "var(--color-text-primary)", fontSize: "0.875rem", outline: "none" }} />
                                                        <button type="submit" style={{ padding: "4px 12px", borderRadius: "6px", border: "none", background: "#00D1FF", color: "#000", fontWeight: 600, fontSize: "0.8rem", cursor: "pointer" }}>Save</button>
                                                        <button type="button" onClick={() => setEditingName(false)} style={{ padding: "4px 10px", borderRadius: "6px", border: "1px solid var(--color-border)", background: "transparent", color: "var(--color-text-secondary)", fontSize: "0.8rem", cursor: "pointer" }}>Cancel</button>
                                                    </form>
                                                ) : (
                                                    <div style={{ display: "flex", alignItems: "center", gap: "10px", flex: 1 }}>
                                                        <span style={{ fontSize: "0.875rem", color: "var(--color-text-primary)", fontWeight: 500 }}>{row.value}</span>
                                                        {row.editable && (
                                                            <button onClick={() => { setNameVal(user.name); setEditingName(true); }} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-muted)", padding: "2px 6px", borderRadius: "5px", fontSize: "0.75rem", transition: "all 0.15s" }}
                                                                onMouseEnter={(e) => { e.currentTarget.style.color = "#00D1FF"; e.currentTarget.style.background = "rgba(0,209,255,0.08)"; }}
                                                                onMouseLeave={(e) => { e.currentTarget.style.color = "var(--color-text-muted)"; e.currentTarget.style.background = "none"; }}>
                                                                Edit
                                                            </button>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>

                                    {/* Logout */}
                                    <button onClick={() => { logout(); setShowSettings(false); router.push("/"); }} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 18px", borderRadius: "8px", border: "1px solid rgba(239,68,68,0.3)", background: "rgba(239,68,68,0.08)", color: "#F87171", cursor: "pointer", fontSize: "0.875rem", fontWeight: 600, transition: "all 0.2s", marginBottom: "32px" }}
                                        onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.15)"; e.currentTarget.style.borderColor = "rgba(239,68,68,0.5)"; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.08)"; e.currentTarget.style.borderColor = "rgba(239,68,68,0.3)"; }}>
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></svg>
                                        Log Out
                                    </button>

                                    {/* Deactivate */}
                                    <p style={{ fontSize: "0.7rem", fontWeight: 700, color: "var(--color-text-muted)", letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "8px" }}>Deactivate</p>
                                    <p style={{ fontSize: "0.82rem", color: "var(--color-text-secondary)", marginBottom: "12px" }}>Permanently delete my account and all data.</p>
                                    {!deleteConfirm ? (
                                        <button onClick={() => setDeleteConfirm(true)} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "10px 18px", borderRadius: "8px", border: "1px solid rgba(239,68,68,0.3)", background: "rgba(239,68,68,0.08)", color: "#F87171", cursor: "pointer", fontSize: "0.875rem", fontWeight: 600, transition: "all 0.2s" }}
                                            onMouseEnter={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.15)"; }}
                                            onMouseLeave={(e) => { e.currentTarget.style.background = "rgba(239,68,68,0.08)"; }}>
                                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6M14 11v6" /><path d="M9 6V4h6v2" /></svg>
                                            Delete my account
                                        </button>
                                    ) : (
                                        <div style={{ padding: "14px 16px", borderRadius: "10px", background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.2)" }}>
                                            <p style={{ fontSize: "0.85rem", color: "#F87171", marginBottom: "12px", fontWeight: 500 }}>Are you sure? This cannot be undone.</p>
                                            <div style={{ display: "flex", gap: "8px" }}>
                                                <button onClick={() => setDeleteConfirm(false)} style={{ padding: "8px 14px", borderRadius: "7px", border: "1px solid var(--color-border)", background: "transparent", color: "var(--color-text-secondary)", cursor: "pointer", fontSize: "0.82rem" }}>Cancel</button>
                                                <button onClick={async () => {
                                                    try {
                                                        const response = await fetch(`${processingApiBase}/auth/account`, {
                                                            method: 'DELETE',
                                                            headers: { 'Content-Type': 'application/json' },
                                                            body: JSON.stringify({ email: user.email })
                                                        });
                                                        if (!response.ok) {
                                                            const errorData = await response.json().catch(() => ({}));
                                                            throw new Error(errorData?.detail || 'Failed to delete account');
                                                        }
                                                        logout();
                                                        setShowSettings(false);
                                                        router.push('/');
                                                    } catch (err) {
                                                        alert('Failed to delete account: ' + (err instanceof Error ? err.message : 'Unknown error'));
                                                    }
                                                }} style={{ padding: "8px 14px", borderRadius: "7px", border: "none", background: "#EF4444", color: "#fff", cursor: "pointer", fontSize: "0.82rem", fontWeight: 600 }}>Yes, delete</button>
                                            </div>
                                        </div>
                                    )}

                                    <p style={{ fontSize: "0.72rem", color: "var(--color-text-muted)", marginTop: "32px" }}>v1.0.0 · Insight AI</p>
                                </>
                            )}

                            {settingsTab === "billing" && (
                                <div style={{ textAlign: "center", padding: "48px 0" }}>
                                    <div style={{ fontSize: "2.5rem", marginBottom: "12px" }}>💳</div>
                                    <p style={{ fontSize: "1rem", fontWeight: 600, color: "var(--color-text-primary)", marginBottom: "6px" }}>Free Plan</p>
                                    <p style={{ fontSize: "0.85rem", color: "var(--color-text-secondary)" }}>You are on the free tier. Upgrade for unlimited datasets and priority AI processing.</p>
                                    <button className="cta-btn" style={{ marginTop: "20px", padding: "11px 28px", borderRadius: "10px", cursor: "pointer" }}><span>Upgrade to Pro</span></button>
                                </div>
                            )}

                            {settingsTab === "org" && (
                                <div style={{ textAlign: "center", padding: "48px 0" }}>
                                    <div style={{ fontSize: "2.5rem", marginBottom: "12px" }}></div>
                                    <p style={{ fontSize: "1rem", fontWeight: 600, color: "var(--color-text-primary)", marginBottom: "6px" }}>Organization Settings</p>
                                    <p style={{ fontSize: "0.85rem", color: "var(--color-text-secondary)" }}>Invite team members and manage roles. Available on the Pro plan.</p>
                                </div>
                            )}

                            {settingsTab === "connectors" && (
                                <div style={{ textAlign: "center", padding: "48px 0" }}>
                                    <div style={{ fontSize: "2.5rem", marginBottom: "12px" }}></div>
                                    <p style={{ fontSize: "1rem", fontWeight: 600, color: "var(--color-text-primary)", marginBottom: "6px" }}>Data Connectors</p>
                                    <p style={{ fontSize: "0.85rem", color: "var(--color-text-secondary)" }}>Connect Google Sheets, BigQuery, Snowflake, and more. Coming soon.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            <style>{`
        /* ── Sidebar nav: lock padding so it always matches bottom section ── */
        .ws-sidebar-nav {
          padding: 12px 8px !important;
          box-sizing: border-box !important;
        }

        /* ── Tablet (iPad): collapse sidebar to icons, 2-col grid ── */
        @media (max-width: 1024px) {
          .collapse-btn { display: none !important; }
        }

        /* ── Mobile (768px): hamburger, sidebar as overlay ── */
        @media (max-width: 768px) {
          .hamburger-ws  { display: flex !important; }
          .collapse-btn  { display: none !important; }

          /* Don't hide sidebar entirely — it's a fixed overlay when mobileSidebar=true */
          aside.ws-sidebar-static { display: none !important; }

          .stats-grid { grid-template-columns: 1fr 1fr !important; }
          .ws-main-content { padding: 20px 16px !important; }
          .ws-header { padding: 0 16px !important; }
          .ws-search { max-width: 180px !important; }
          .ws-view-toggle { display: none !important; }
          .ws-welcome-title { font-size: 1.4rem !important; }
          .ws-upload-btn span { font-size: 0 !important; }
          .ws-upload-btn svg { margin: 0 !important; }
          .ws-upload-btn { padding: 10px 14px !important; border-radius: 10px !important; }
        }

        /* ── Small mobile (480px): 1-col grid ── */
        @media (max-width: 480px) {
          .stats-grid { grid-template-columns: 1fr !important; }
          .ws-main-content { padding: 16px 12px !important; }
          .ws-search { display: none !important; }
          .ws-filter-bar { gap: 6px !important; }
          .ws-filter-chip { padding: 5px 10px !important; font-size: 0.75rem !important; }
          .ws-project-grid { grid-template-columns: 1fr !important; }
        }

                @keyframes dashboardShimmer {
                    0% { background-position: -200% 0; }
                    100% { background-position: 200% 0; }
                }
      `}</style>
        </div>
    );
}
