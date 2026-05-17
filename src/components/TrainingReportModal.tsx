"use client";
import React, { useEffect, useState, useMemo } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";

interface Props {
    report: any;
    onClose: () => void;
    accentColor?: string;
}

export default function TrainingReportModal({ report, onClose, accentColor = "#10B981" }: Props) {
    const [isVisible, setIsVisible] = useState(false);

    useEffect(() => {
        setIsVisible(true);
        document.body.style.overflow = "hidden";
        return () => { document.body.style.overflow = "unset"; };
    }, []);

    const handleClose = () => {
        setIsVisible(false);
        setTimeout(onClose, 300);
    };

    if (!report) {
        return (
            <div 
                style={{ 
                    position: "fixed", inset: 0, zIndex: 1000, 
                    display: "flex", justifyContent: "flex-end", 
                    background: isVisible ? "rgba(15, 23, 42, 0.4)" : "rgba(15, 23, 42, 0)", 
                    backdropFilter: isVisible ? "blur(4px)" : "blur(0px)",
                    transition: "all 0.3s ease"
                }}
                onClick={handleClose}
            >
                <div 
                    style={{ 
                        width: "100%", maxWidth: "650px", height: "100%", 
                        background: "rgba(255, 255, 255, 0.95)",
                        backdropFilter: "blur(20px)",
                        boxShadow: "-8px 0 32px rgba(0,0,0,0.1)", 
                        transform: isVisible ? "translateX(0)" : "translateX(100%)",
                        transition: "transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
                        display: "flex", flexDirection: "column"
                    }}
                    onClick={e => e.stopPropagation()}
                >
                    <div style={{ padding: "24px 32px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(148, 163, 184, 0.2)" }}>
                        <h2 style={{ margin: 0, fontSize: "1.4rem", fontWeight: 800, color: "#0F172A" }}>Detailed Model Report</h2>
                        <button onClick={handleClose} style={{ background: "var(--color-subtle)", border: "1px solid var(--color-border)", borderRadius: "8px", width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#64748B" }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12" /></svg>
                        </button>
                    </div>
                    <div style={{ padding: "32px", textAlign: "center", color: "#64748B" }}>
                        Report data is still generating or unavailable.
                    </div>
                </div>
            </div>
        );
    }

    const { summary, feature_importance, cluster_centroids, confusion_matrix, classification_report, r2_score, rmse, silhouette_score } = report;

    // Parse Feature Importance
    const rawFeatureData = Array.isArray(feature_importance)
        ? feature_importance.map((item: any) => ({
            name: item.feature || item.name || "Unknown",
            value: Number(item.importance || item.value)
        }))
        : Object.entries(feature_importance || {}).map(([name, value]) => ({ name, value: Number(value) }));

    const featureData = rawFeatureData
        .filter(d => d && !isNaN(d.value))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10); // Top 10

    // Parse Classification Report
    const crRows = classification_report ? Object.entries(classification_report)
        .filter(([key]) => key !== "accuracy")
        .map(([key, metrics]: any) => ({
            label: key,
            precision: metrics.precision,
            recall: metrics.recall,
            f1: metrics["f1-score"] || metrics.f1,
            support: metrics.support
        })) : [];

    const isRegression = r2_score !== undefined;
    const isClustering = silhouette_score !== undefined;

    const topCentroids = useMemo(() => {
        if (!cluster_centroids || !Array.isArray(cluster_centroids)) return [];
        
        return [...cluster_centroids].map(item => {
            const numericValues = Object.entries(item)
                .filter(([k, v]) => k !== "feature" && typeof v === "number" && !isNaN(v))
                .map(([_, v]) => v as number);
            
            const max = numericValues.length > 0 ? Math.max(...numericValues) : 0;
            const min = numericValues.length > 0 ? Math.min(...numericValues) : 0;
            const spread = max - min;
            
            return { ...item, _spread: spread };
        })
        .sort((a, b) => b._spread - a._spread)
        .slice(0, 10);
    }, [cluster_centroids]);

    return (
        <div 
            style={{ 
                position: "fixed", inset: 0, zIndex: 1000, 
                display: "flex", justifyContent: "flex-end", 
                background: isVisible ? "rgba(15, 23, 42, 0.4)" : "rgba(15, 23, 42, 0)", 
                backdropFilter: isVisible ? "blur(4px)" : "blur(0px)",
                transition: "all 0.3s ease"
            }}
            onClick={handleClose}
        >
            <div 
                style={{ 
                    width: "100%", maxWidth: "650px", height: "100%", 
                    background: "rgba(255, 255, 255, 0.95)",
                    backdropFilter: "blur(20px)",
                    boxShadow: "-8px 0 32px rgba(0,0,0,0.1)", 
                    transform: isVisible ? "translateX(0)" : "translateX(100%)",
                    transition: "transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
                    display: "flex", flexDirection: "column"
                }}
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div style={{ padding: "24px 32px", display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "1px solid rgba(148, 163, 184, 0.2)" }}>
                    <div>
                        <h2 style={{ margin: 0, fontSize: "1.4rem", fontWeight: 800, color: "#0F172A", letterSpacing: "-0.02em" }}>Detailed Model Report</h2>
                        <p style={{ margin: "4px 0 0", fontSize: "0.85rem", color: "#64748B" }}>Generated by Insight AI Analysis Pipeline</p>
                    </div>
                    <button onClick={handleClose} style={{ background: "var(--color-subtle)", border: "1px solid var(--color-border)", borderRadius: "8px", width: "32px", height: "32px", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "#64748B", transition: "all 0.2s" }}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6L6 18M6 6l12 12" /></svg>
                    </button>
                </div>

                {/* Content */}
                <div style={{ padding: "32px", overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: "32px" }}>
                    
                    {/* AI Summary Section */}
                    {summary && (
                        <section>
                            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px", display: "flex", alignItems: "center", gap: "8px" }}>
                                <span>✨</span> AI Performance Summary
                            </h3>
                            <div style={{ padding: "16px 20px", background: "linear-gradient(135deg, rgba(16,185,129,0.08), rgba(0,209,255,0.08))", borderRadius: "12px", border: "1px solid rgba(16,185,129,0.2)", color: "#334155", fontSize: "0.95rem", lineHeight: 1.6 }}>
                                {summary}
                            </div>
                        </section>
                    )}

                    {/* Metrics Overview (Regression/Clustering) */}
                    {(isRegression || isClustering) && (
                        <section>
                            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px" }}>Key Metrics</h3>
                            <div style={{ display: "flex", gap: "16px" }}>
                                {isRegression && (
                                    <>
                                        <div style={{ flex: 1, padding: "16px", background: "#F8FAFC", borderRadius: "12px", border: "1px solid #E2E8F0" }}>
                                            <div style={{ fontSize: "0.8rem", color: "#64748B", fontWeight: 600, textTransform: "uppercase" }}>R² Score</div>
                                            <div style={{ fontSize: "1.5rem", fontWeight: 800, color: accentColor }}>{r2_score?.toFixed(3)}</div>
                                        </div>
                                        <div style={{ flex: 1, padding: "16px", background: "#F8FAFC", borderRadius: "12px", border: "1px solid #E2E8F0" }}>
                                            <div style={{ fontSize: "0.8rem", color: "#64748B", fontWeight: 600, textTransform: "uppercase" }}>RMSE</div>
                                            <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "#0F172A" }}>{rmse?.toFixed(3)}</div>
                                        </div>
                                    </>
                                )}
                                {isClustering && (
                                    <div style={{ flex: 1, padding: "16px", background: "#F8FAFC", borderRadius: "12px", border: "1px solid #E2E8F0" }}>
                                        <div style={{ fontSize: "0.8rem", color: "#64748B", fontWeight: 600, textTransform: "uppercase" }}>Silhouette Score</div>
                                        <div style={{ fontSize: "1.5rem", fontWeight: 800, color: accentColor }}>{silhouette_score?.toFixed(3)}</div>
                                    </div>
                                )}
                            </div>
                        </section>
                    )}

                    {/* Feature Importance / Cluster Profiles */}
                    <section>
                        {featureData.length > 0 ? (
                            <>
                                <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px" }}>Top Feature Importance</h3>
                                <div style={{ height: "300px", width: "100%", background: "#F8FAFC", borderRadius: "12px", border: "1px solid #E2E8F0", padding: "16px" }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart layout="vertical" data={featureData} margin={{ top: 40, right: 30, left: 40, bottom: 40 }}>
                                            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#CBD5E1" />
                                            <XAxis type="number" stroke="#64748B" fontSize={12} />
                                            <YAxis dataKey="name" type="category" stroke="#64748B" fontSize={12} width={100} tick={{fill: '#334155'}} />
                                            <Tooltip 
                                                cursor={{fill: 'rgba(148, 163, 184, 0.1)'}}
                                                contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                            />
                                            <Bar dataKey="value" fill={accentColor} radius={[0, 4, 4, 0]} barSize={20} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </>
                        ) : cluster_centroids && Array.isArray(cluster_centroids) && cluster_centroids.length > 0 ? (
                            <>
                                <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px" }}>Cluster Profiles (Centroids)</h3>
                                <div style={{ height: "400px", width: "100%", background: "#F8FAFC", borderRadius: "12px", border: "1px solid #E2E8F0", padding: "16px" }}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={topCentroids} margin={{ top: 40, right: 30, left: 20, bottom: 40 }}>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#CBD5E1" />
                                            <XAxis dataKey="feature" stroke="#64748B" fontSize={12} angle={-45} textAnchor="end" height={80} interval={0} tick={{ fontSize: 12 }} />
                                            <YAxis stroke="#64748B" fontSize={12} />
                                            <Tooltip 
                                                cursor={{fill: 'rgba(148, 163, 184, 0.1)'}}
                                                contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                            />
                                            <Legend verticalAlign="top" height={36} iconType="circle" />
                                            {Object.keys(cluster_centroids[0] || {}).filter(k => k !== 'feature').map((key, i) => (
                                                <Bar key={key} dataKey={key} fill={['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EF4444'][i % 5]} radius={[4, 4, 0, 0]} />
                                            ))}
                                        </BarChart>
                                    </ResponsiveContainer>
                                </div>
                            </>
                        ) : (
                            <>
                                <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px" }}>Top Feature Importance</h3>
                                <div style={{ padding: "20px", background: "#F8FAFC", borderRadius: "12px", border: "1px dashed #CBD5E1", color: "#64748B", textAlign: "center", fontSize: "0.9rem" }}>
                                    Feature Importance not available for this model type.
                                </div>
                            </>
                        )}
                    </section>

                    {/* Confusion Matrix */}
                    {confusion_matrix && Array.isArray(confusion_matrix) && confusion_matrix.length > 0 && (
                        <section>
                            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px" }}>Confusion Matrix</h3>
                            <div style={{ overflowX: "auto" }}>
                                <div style={{ 
                                    display: "grid", 
                                    gridTemplateColumns: `auto repeat(${confusion_matrix[0]?.length || 1}, minmax(60px, 1fr))`,
                                    gap: "4px", background: "#F8FAFC", padding: "16px", borderRadius: "12px", border: "1px solid #E2E8F0"
                                }}>
                                    <div />
                                    {confusion_matrix[0]?.map((_: any, i: number) => (
                                        <div key={`header-${i}`} style={{ textAlign: "center", fontSize: "0.75rem", fontWeight: 600, color: "#64748B" }}>Predicted {i}</div>
                                    ))}
                                    {confusion_matrix.map((row: number[], i: number) => (
                                        <React.Fragment key={`row-${i}`}>
                                            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: "12px", fontSize: "0.75rem", fontWeight: 600, color: "#64748B" }}>
                                                Actual {i}
                                            </div>
                                            {row.map((val, j) => {
                                                const flatMatrix = confusion_matrix.flat();
                                                const maxVal = flatMatrix.length > 0 ? Math.max(...flatMatrix) : 1;
                                                const opacity = Math.max(0.1, val / (maxVal || 1));
                                                return (
                                                    <div key={`cell-${i}-${j}`} style={{ 
                                                        background: i === j ? `${accentColor}${Math.round(opacity * 100).toString(16).padStart(2, '0')}` : `rgba(239, 68, 68, ${opacity * 0.3})`,
                                                        color: opacity > 0.5 && i === j ? "#fff" : "#1E293B",
                                                        padding: "12px 8px", borderRadius: "6px", textAlign: "center", fontWeight: 600, fontSize: "0.9rem",
                                                        border: "1px solid rgba(0,0,0,0.05)"
                                                    }}>
                                                        {val}
                                                    </div>
                                                );
                                            })}
                                        </React.Fragment>
                                    ))}
                                </div>
                            </div>
                        </section>
                    )}

                    {/* Classification Report Table */}
                    {crRows.length > 0 && (
                        <section>
                            <h3 style={{ fontSize: "1.05rem", fontWeight: 700, color: "#1E293B", margin: "0 0 12px" }}>Classification Report</h3>
                            <div style={{ background: "#fff", borderRadius: "12px", border: "1px solid #E2E8F0", overflow: "hidden" }}>
                                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "0.85rem" }}>
                                    <thead>
                                        <tr style={{ background: "#F8FAFC", borderBottom: "1px solid #E2E8F0" }}>
                                            <th style={{ padding: "12px 16px", color: "#64748B", fontWeight: 600 }}>Class</th>
                                            <th style={{ padding: "12px 16px", color: "#64748B", fontWeight: 600 }}>Precision</th>
                                            <th style={{ padding: "12px 16px", color: "#64748B", fontWeight: 600 }}>Recall</th>
                                            <th style={{ padding: "12px 16px", color: "#64748B", fontWeight: 600 }}>F1-Score</th>
                                            <th style={{ padding: "12px 16px", color: "#64748B", fontWeight: 600 }}>Support</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {crRows.map((row, i) => (
                                            <tr key={row.label} style={{ borderBottom: i === crRows.length - 1 ? "none" : "1px solid #F1F5F9" }}>
                                                <td style={{ padding: "12px 16px", fontWeight: 600, color: "#334155" }}>{row.label}</td>
                                                <td style={{ padding: "12px 16px", color: "#475569" }}>{row.precision?.toFixed(3) || "-"}</td>
                                                <td style={{ padding: "12px 16px", color: "#475569" }}>{row.recall?.toFixed(3) || "-"}</td>
                                                <td style={{ padding: "12px 16px", color: "#475569" }}>{row.f1?.toFixed(3) || "-"}</td>
                                                <td style={{ padding: "12px 16px", color: "#94A3B8" }}>{row.support || "-"}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </section>
                    )}

                </div>
            </div>
        </div>
    );
}
