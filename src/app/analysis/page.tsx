"use client";
import { useState, useRef, useCallback, useEffect, useLayoutEffect, type CSSProperties } from "react";
import { Target, Database, Activity, Brain } from "lucide-react";
import ModelTrainingPanel from "@/components/ModelTrainingPanel";
import { formatAxisNumber } from "@/lib/formatNumber";
import { ScrollableLegend } from "@/components/ScrollableLegend";
import {
    BoundedTooltip,
    buildXAxisLabelProps,
    buildYAxisLabelProps,
    expandChartMargin,
    formatReadableLabel,
    resolveTooltipPointIndex,
} from "@/components/BoundedChartTooltip";

const CHART_TOOLTIP_WRAPPER_STYLE = {
    zIndex: 9999,
    pointerEvents: "none" as const,
    outline: "none",
    overflow: "visible" as const,
};

const CHART_TOOLTIP_ALLOW_ESCAPE = { x: true, y: true };

/** Prevents Recharts resize/animation jitter when hovering or clicking data points. */
const CHART_ANIMATION_OFF = { isAnimationActive: false } as const;
const STABLE_CHART_DOT = { r: 4, strokeWidth: 0 } as const;
const STABLE_CHART_ACTIVE_DOT = { r: 4, strokeWidth: 0 } as const;

import {
    BarChart, Bar, LineChart, Line, PieChart as RechartsPieChart, Pie,
                Cell, XAxis, YAxis, ZAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, ResponsiveContainer,
    ScatterChart, Scatter, Treemap, FunnelChart, Funnel, RadialBarChart, RadialBar
} from "recharts";

function DynamicChart({ payload, theme, hideControls, fillHeight }: { payload: any, theme: any, hideControls?: boolean, fillHeight?: boolean }) {
    const [currentType, setCurrentType] = useState(String(payload?.chartType || "bar").toLowerCase());

    useEffect(() => {
        if (payload?.chartType) {
            setCurrentType(String(payload.chartType).toLowerCase());
        }
    }, [payload?.chartType]);

    if (!payload || !payload.chartType || !payload.data) return <div style={{padding: "20px", textAlign: "center"}}>Invalid Chart Data</div>;
    const { data, xKey, yKey, nameKey, dataKey } = payload;
    const safeData = Array.isArray(data) ? data : [];
    const normalizedPayloadType = String(payload?.chartType || "bar").toLowerCase();
    const metricKey = dataKey || yKey || "value";
    const dimensionKey = nameKey || xKey || "name";
    const categoryAxisKey = String(xKey || dimensionKey || "");
    const chartTooltipProps = {
        dataCount: safeData.length,
        categoryKey: categoryAxisKey,
        categoryValues: safeData.map((row: any) => row?.[categoryAxisKey]),
    };
    const allTypes = ["bar", "column", "line", "area", "pie", "donut", "treemap", "map", "scatter", "waterfall", "funnel", "gauge", "matrix", "ribbon", "decomposition"];
    const colors = [theme.primary, theme.secondary, theme.accent, "#F59E0B", "#10B981"];
    const pieColors = [
        theme.primary,
        theme.secondary,
        theme.positive,
        theme.negative,
        "#60A5FA",
        "#34D399",
        "#F59E0B",
        "#FB7185",
        "#A78BFA",
        "#22D3EE",
        "#F472B6",
        "#FCD34D",
    ];
    const pieValueKey = String(dataKey || yKey || "value");
    const pieTotalValue = safeData.reduce((sum: number, row: any) => {
        const numericValue = Number(row?.[pieValueKey]);
        return Number.isFinite(numericValue) ? sum + numericValue : sum;
    }, 0);

    const aggregatedPieData = (() => {
        if (!["pie", "donut"].includes(currentType) || pieTotalValue === 0) return safeData;
        const main: any[] = [];
        let otherValue = 0;
        const threshold = 0.035;
        const dimKey = String(nameKey || xKey || "name");
        for (const row of safeData) {
            const val = Number(row?.[pieValueKey]) || 0;
            if (val / pieTotalValue < threshold) {
                otherValue += val;
            } else {
                main.push(row);
            }
        }
        if (otherValue > 0) {
            const otherRow = { ...safeData[0] };
            for (const k in otherRow) {
                if (k !== pieValueKey && k !== dimKey) otherRow[k] = null;
            }
            otherRow[dimKey] = "Other";
            otherRow[pieValueKey] = otherValue;
            main.push(otherRow);
        }
        return main.sort((a, b) => (b[pieValueKey] || 0) - (a[pieValueKey] || 0));
    })();

    const fallbackTypes = (() => {
        if (["bar", "column"].includes(normalizedPayloadType)) return ["bar", "column", "line", "area"];
        if (["line", "area"].includes(normalizedPayloadType)) return ["line", "area", "bar"];
        if (["pie", "donut", "treemap"].includes(normalizedPayloadType)) return ["pie", "donut", "treemap", "funnel"];
        if (["scatter", "map"].includes(normalizedPayloadType)) return ["scatter", "map", "bar"];
        if (["waterfall", "funnel", "gauge", "matrix", "ribbon", "decomposition"].includes(normalizedPayloadType)) {
            return [normalizedPayloadType, "bar"];
        }
        return ["bar", "line", "pie", "scatter"];
    })();

    const payloadTypes = Array.isArray(payload?.supportedTypes)
        ? payload.supportedTypes
            .map((entry: any) => String(entry || "").toLowerCase())
            .filter((entry: string) => allTypes.includes(entry))
        : [];

    const types = payloadTypes.length > 0 ? payloadTypes : fallbackTypes;

    useEffect(() => {
        if (!types.includes(currentType)) {
            setCurrentType(types[0] || "bar");
        }
    }, [currentType, types]);

    const dynamicAxisKey = xKey || dimensionKey;
    const dynamicXAxisConfig = buildCategoryXAxisConfig(
        safeData.map((row: any) => String(row?.[dynamicAxisKey] ?? "Unknown"))
    );

    const renderPieLabel = ({ cx, cy, midAngle, outerRadius, percent }: any) => {
        if (!Number.isFinite(percent) || percent < 0.04) return null;
        const RADIAN = Math.PI / 180;
        const radius = outerRadius + 14;
        const x = cx + radius * Math.cos(-midAngle * RADIAN);
        const y = cy + radius * Math.sin(-midAngle * RADIAN);
        const textAnchor = x > cx ? "start" : "end";
        return (
            <text
                x={x}
                y={y}
                textAnchor={textAnchor}
                dominantBaseline="central"
                fill="var(--color-text-secondary)"
                fontSize={11}
                fontWeight={600}
            >
                {(percent * 100).toFixed(2)}%
            </text>
        );
    };

    const renderPieTooltip = ({ active, payload, coordinate, viewBox }: any) => {
        if (!active || !payload || !payload.length) return null;

        const item = payload[0] || {};
        const rawValue = Number(item?.value);
        const label = formatReadableLabel(item?.name || item?.payload?.[nameKey || xKey || "name"], "Unknown");
        const valueText = Number.isFinite(rawValue) ? rawValue.toLocaleString() : String(item?.value ?? "0");
        const computedPercent = pieTotalValue > 0 && Number.isFinite(rawValue) ? (rawValue / pieTotalValue) * 100 : Number(item?.percent) * 100;
        const percentText = Number.isFinite(computedPercent) ? `${computedPercent.toFixed(2)}%` : "0.00%";
        const swatch = item?.color || pieColors[0] || theme.primary;

        return (
            <BoundedTooltip
                active={active}
                coordinate={coordinate}
                viewBox={viewBox}
                mode="polar"
            >
            <div
                style={{
                    minWidth: "170px",
                    padding: "10px 12px",
                    background: "var(--color-glass)",
                    border: "1px solid var(--color-border)",
                    borderRadius: "10px",
                    boxShadow: "0 10px 24px rgba(0,0,0,0.12)",
                    backdropFilter: "blur(12px)",
                    position: "relative",
                    zIndex: 99999,
                    pointerEvents: "none",
                }}
            >
                <div title={label} style={{ fontSize: "0.86rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "8px", lineHeight: 1.3 }}>
                    {label}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--color-text-secondary)", fontSize: "0.78rem" }}>
                            <span style={{ width: "10px", height: "10px", borderRadius: "999px", background: swatch, flexShrink: 0 }} />
                            Value
                        </span>
                        <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--color-text-primary)" }}>{valueText}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
                        <span style={{ color: "var(--color-text-secondary)", fontSize: "0.78rem" }}>Percentage</span>
                        <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--color-text-primary)" }}>{percentText}</span>
                    </div>
                </div>
            </div>
            </BoundedTooltip>
        );
    };

    const renderSeriesTooltip = ({ active, payload, label, coordinate, viewBox }: any) => {
        if (!active || !payload || !payload.length) return null;

        const seriesPointIndex = resolveTooltipPointIndex(label, safeData, categoryAxisKey);

        return (
            <BoundedTooltip
                active={active}
                coordinate={coordinate}
                viewBox={viewBox}
                activePointIndex={seriesPointIndex >= 0 ? seriesPointIndex : undefined}
                dataPointCount={safeData.length}
            >
            <div
                style={{
                    minWidth: "170px",
                    padding: "8px 10px",
                    background: "rgba(255,255,255,0.98)",
                    border: "1px solid rgba(148,163,184,0.28)",
                    borderRadius: "8px",
                    boxShadow: "0 12px 28px rgba(15,23,42,0.12)",
                    position: "relative",
                    zIndex: 99999,
                    pointerEvents: "none",
                }}
            >
                {label ? (
                    <div title={label} style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "6px", lineHeight: 1.25, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {truncateAxisLabel(label, 24)}
                    </div>
                ) : null}
                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {payload.map((entry: any, index: number) => {
                        const numericValue = Number(entry?.value);
                        const valueText = Number.isFinite(numericValue)
                            ? numericValue.toLocaleString(undefined, { maximumFractionDigits: 2 })
                            : String(entry?.value ?? "");
                        const seriesLabel = formatReadableLabel(entry?.name || entry?.dataKey, "Value");
                        const swatch = entry?.color || entry?.stroke || entry?.fill || colors[index % colors.length];

                        return (
                            <div key={`${seriesLabel}_${index}`} style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", alignItems: "center", gap: "8px" }}>
                                <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: swatch, flexShrink: 0 }} />
                                <span style={{ fontSize: "0.78rem", color: "var(--color-text-secondary)", fontWeight: 500, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>
                                    {seriesLabel}
                                </span>
                                <span style={{ fontSize: "0.84rem", fontWeight: 700, color: "var(--color-text-primary)", flexShrink: 0, marginLeft: "10px" }}>
                                    {valueText}
                                </span>
                            </div>
                        );
                    })}
                </div>
            </div>
            </BoundedTooltip>
        );
    };

    const renderFunnelLabel = ({ x, y, width, height, value }: any) => {
        const label = truncateAxisLabel(value, 26);
        if (!label) return null;

        const labelX = Number(x || 0) + Number(width || 0) + 10;
        const labelY = Number(y || 0) + (Number(height || 0) / 2);

        return (
            <text
                x={labelX}
                y={labelY}
                fill="var(--color-text-secondary)"
                fontSize={10}
                fontWeight={600}
                dominantBaseline="middle"
                textAnchor="start"
            >
                <title>{String(value ?? "")}</title>
                {label}
            </text>
        );
    };

    const renderPieActiveShape = (props: any) => {
        const { cx, cy, innerRadius, outerRadius, startAngle, endAngle, fill } = props;
        return (
            <Sector
                cx={cx}
                cy={cy}
                innerRadius={innerRadius}
                outerRadius={outerRadius + 7}
                startAngle={startAngle}
                endAngle={endAngle}
                fill={fill}
            />
        );
    };

    const scatterHueKey = typeof payload?.hueKey === "string" ? String(payload.hueKey) : "";
    const scatterZKey = typeof payload?.zKey === "string" ? String(payload.zKey) : "";
    const groupedSeries = scatterHueKey
        ? Object.entries(
            safeData.reduce((acc: Record<string, any[]>, row: any) => {
                const key = String(row?.[scatterHueKey] ?? "Unknown");
                if (!acc[key]) acc[key] = [];
                acc[key].push(row);
                return acc;
            }, {} as Record<string, any[]>)
        )
        : [];

    const mapMode = String(payload?.mode || "").toLowerCase();
    const mapIsGeo = mapMode === "geo" && Boolean(xKey) && Boolean(yKey);
    const scatterXAxisType = mapIsGeo || currentType === "scatter" ? "number" : "category";
    const scatterXAxisConfig = scatterXAxisType === "category"
        ? buildCategoryXAxisConfig(
            safeData.map((row: any) => String(row?.[dynamicAxisKey] ?? "Unknown"))
        )
        : null;

    const matrixRowKey = String(payload?.rowKey || xKey || dimensionKey || "row");
    const matrixColKey = String(payload?.colKey || payload?.hueKey || "");
    const matrixValueKey = String(payload?.valueKey || metricKey || "value");

    const matrixRowValues = Array.from(new Set(safeData.map((row: any) => String(row?.[matrixRowKey] ?? "Unknown"))));
    const matrixColValues = matrixColKey
        ? Array.from(new Set(safeData.map((row: any) => String(row?.[matrixColKey] ?? "Unknown"))))
        : [];
    const matrixLookup = safeData.reduce((acc: Record<string, number>, row: any) => {
        const rowValue = String(row?.[matrixRowKey] ?? "Unknown");
        const colValue = matrixColKey ? String(row?.[matrixColKey] ?? "Unknown") : "_";
        const numericValue = Number(row?.[matrixValueKey]);
        if (!Number.isFinite(numericValue)) return acc;
        acc[`${rowValue}::${colValue}`] = numericValue;
        return acc;
    }, {} as Record<string, number>);
    const matrixMax = Math.max(1, ...Object.values(matrixLookup).map((value) => Math.abs(value)));

    const ribbonXKey = String(xKey || dimensionKey || "x");
    const ribbonHueKey = String(payload?.hueKey || "");
    const ribbonMetricKey = String(metricKey || "value");
    const ribbonData = (() => {
        if (!ribbonHueKey) return safeData;

        const hueValues = Array.from(new Set(safeData.map((row: any) => String(row?.[ribbonHueKey] ?? "Unknown"))));
        const xValues = Array.from(new Set(safeData.map((row: any) => String(row?.[ribbonXKey] ?? "Unknown"))));
        const lookup = safeData.reduce((acc: Record<string, number>, row: any) => {
            const xValue = String(row?.[ribbonXKey] ?? "Unknown");
            const hueValue = String(row?.[ribbonHueKey] ?? "Unknown");
            const numeric = Number(row?.[ribbonMetricKey]);
            if (!Number.isFinite(numeric)) return acc;
            acc[`${xValue}::${hueValue}`] = (acc[`${xValue}::${hueValue}`] || 0) + numeric;
            return acc;
        }, {} as Record<string, number>);

        return xValues.map((xValue) => {
            const item: Record<string, any> = { [ribbonXKey]: xValue };
            hueValues.forEach((hueValue) => {
                item[hueValue] = lookup[`${xValue}::${hueValue}`] || 0;
            });
            return item;
        });
    })();
    const ribbonSeries = ribbonHueKey
        ? Array.from(new Set(safeData.map((row: any) => String(row?.[ribbonHueKey] ?? "Unknown"))))
        : [];
    const ribbonXAxisConfig = buildCategoryXAxisConfig(
        ribbonData.map((row: any) => String(row?.[ribbonXKey] ?? "Unknown"))
    );
    const shouldUseRangeStyleForSeries = ribbonSeries.length > 1;
    const [hiddenRangeSeries, setHiddenRangeSeries] = useState<string[]>([]);
    const rangeLegendScrollRef = useRef<HTMLDivElement | null>(null);

    const scrollRangeLegend = useCallback((offset: number) => {
        rangeLegendScrollRef.current?.scrollBy({ left: offset, behavior: "smooth" });
    }, []);

    const toggleRangeSeries = useCallback((seriesName: string) => {
        setHiddenRangeSeries((current) => (
            current.includes(seriesName)
                ? current.filter((name) => name !== seriesName)
                : [...current, seriesName]
        ));
    }, []);

    const visibleRangeSeries = ribbonSeries.filter((seriesName) => !hiddenRangeSeries.includes(seriesName));

    const renderRangeLegend = () => {
        if (!shouldUseRangeStyleForSeries) return null;

        return (
            <div style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", minWidth: 0, padding: "0 2px" }}>
                <button
                    type="button"
                    aria-label="Scroll legend left"
                    onClick={() => scrollRangeLegend(-180)}
                    style={{
                        width: "28px",
                        height: "28px",
                        borderRadius: "999px",
                        border: "1px solid var(--color-border)",
                        background: "var(--color-surface)",
                        color: "var(--color-text-secondary)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        cursor: "pointer",
                    }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="15 18 9 12 15 6" />
                    </svg>
                </button>
                <div
                    ref={rangeLegendScrollRef}
                    style={{
                        flex: 1,
                        minWidth: 0,
                        overflowX: "auto",
                        overflowY: "hidden",
                        scrollbarWidth: "thin",
                        msOverflowStyle: "auto",
                    }}
                >
                    <div style={{ display: "inline-flex", alignItems: "center", gap: "14px", minWidth: "max-content", padding: "2px 0" }}>
                        {ribbonSeries.map((seriesName, index) => {
                            const isHidden = hiddenRangeSeries.includes(seriesName);
                            const seriesColor = isHidden ? "#CBD5E1" : colors[index % colors.length];
                            return (
                                <button
                                    type="button"
                                    key={seriesName}
                                    title={seriesName}
                                    aria-pressed={!isHidden}
                                    onClick={() => toggleRangeSeries(seriesName)}
                                    style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "6px",
                                        minWidth: 0,
                                        maxWidth: "150px",
                                        border: "none",
                                        background: "transparent",
                                        padding: 0,
                                        cursor: "pointer",
                                        color: isHidden ? "var(--color-text-muted)" : "var(--color-text-secondary)",
                                        fontSize: "12px",
                                        fontWeight: 600,
                                        whiteSpace: "nowrap",
                                        opacity: isHidden ? 0.75 : 1,
                                    }}
                                >
                                    <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: seriesColor, flexShrink: 0 }} />
                                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                        {truncateAxisLabel(seriesName, 22)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
                <button
                    type="button"
                    aria-label="Scroll legend right"
                    onClick={() => scrollRangeLegend(180)}
                    style={{
                        width: "28px",
                        height: "28px",
                        borderRadius: "999px",
                        border: "1px solid var(--color-border)",
                        background: "var(--color-surface)",
                        color: "var(--color-text-secondary)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        cursor: "pointer",
                    }}
                >
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="9 18 15 12 9 6" />
                    </svg>
                </button>
            </div>
        );
    };

    const renderRangeSeriesChart = () => (
        <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", minHeight: 0, gap: "6px" }}>
            {renderRangeLegend()}
            <div style={{ flex: 1, minHeight: 0 }}>
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <AreaChart data={ribbonData} margin={labeledChartMargin} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                        <XAxis dataKey={ribbonXKey} axisLine={false} tickLine={false} {...ribbonXAxisConfig.axisProps} {...buildXAxisLabelProps(ribbonXKey)} />
                        <YAxis tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={80} tickFormatter={formatAxisNumber} {...buildYAxisLabelProps(yAxisTitle)} />
                        <RechartsTooltip content={renderSeriesTooltip} cursor={{ stroke: "rgba(124,58,237,0.18)", strokeWidth: 1 }} wrapperStyle={{ outline: "none", zIndex: 9999, pointerEvents: "none", overflow: "visible" }} allowEscapeViewBox={{ x: true, y: true }} />
                        {shouldUseRangeStyleForSeries ? visibleRangeSeries.map((seriesName, index) => {
                            const sourceIndex = ribbonSeries.indexOf(seriesName);
                            const seriesColor = colors[sourceIndex % colors.length];
                            return (
                            <Area
                                key={seriesName}
                                type="monotone"
                                dataKey={seriesName}
                                stackId="ribbon"
                                stroke={seriesColor}
                                fill={seriesColor}
                                fillOpacity={0.45}
                            />
                            );
                        }) : (
                            <Area type="monotone" dataKey={ribbonMetricKey} stroke={theme.primary} fill={`${theme.primary}66`} />
                        )}
                    </AreaChart>
                </ResponsiveContainer>
            </div>
        </div>
    );

    const decompositionPrimaryKey = String(xKey || dimensionKey || "segment");
    const decompositionMetricKey = String(metricKey || "value");
    const decompositionSecondaryKey = String(payload?.hueKey || "");
    const decompositionTree = safeData.reduce((acc: Record<string, { total: number; children: Record<string, number> }>, row: any) => {
        const rootName = String(row?.[decompositionPrimaryKey] ?? "Unknown");
        const childName = decompositionSecondaryKey ? String(row?.[decompositionSecondaryKey] ?? "Other") : "Contribution";
        const numeric = Number(row?.[decompositionMetricKey]);
        if (!Number.isFinite(numeric)) return acc;
        if (!acc[rootName]) {
            acc[rootName] = { total: 0, children: {} };
        }
        acc[rootName].total += numeric;
        acc[rootName].children[childName] = (acc[rootName].children[childName] || 0) + numeric;
        return acc;
    }, {} as Record<string, { total: number; children: Record<string, number> }>);

    const gaugeValue = Number(payload?.value ?? safeData?.[0]?.value ?? 0);
    const gaugeMin = Number(payload?.min ?? 0);
    let gaugeMax = Number(payload?.max ?? 100);
    if (!Number.isFinite(gaugeMax) || gaugeMax <= gaugeMin) gaugeMax = gaugeMin + 1;
    const gaugePercent = Math.max(0, Math.min(1, (gaugeValue - gaugeMin) / (gaugeMax - gaugeMin)));

    const waterfallDeltaKey = String(payload?.deltaKey || "delta");
    const waterfallEndKey = String(payload?.cumulativeKey || "end");


    const chartMargin = fillHeight ? { top: 16, right: 16, left: 16, bottom: 24 } : { top: 40, right: 30, left: 30, bottom: 40 };
    const pieFunnelMargin = fillHeight ? { top: 16, right: 16, bottom: 16, left: 16 } : { top: 40, right: 20, bottom: 40, left: 20 };
    const xAxisTitle = String(xKey || dimensionKey || "category");
    const yAxisTitle = String(yKey || metricKey || dataKey || "value");
    const labeledChartMargin = expandChartMargin(chartMargin);
    const xAxisLabelProps = buildXAxisLabelProps(xAxisTitle);
    const yAxisLabelProps = buildYAxisLabelProps(yAxisTitle);
    return (
        <div style={{ position: "relative", width: "100%", height: fillHeight ? "100%" : "300px", minHeight: fillHeight ? 0 : undefined, overflow: "visible", zIndex: 1 }}>
            <div style={{ position: "absolute", top: fillHeight ? 4 : -35, right: fillHeight ? 4 : 0, zIndex: 10 }}>
                <ChartTypeToggle currentType={currentType} types={types} onChange={(t) => setCurrentType(t)} hideControls={hideControls} />
            </div>
            {(currentType === "bar" || currentType === "column") && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <BarChart data={safeData} margin={labeledChartMargin} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                        <XAxis dataKey={xKey!} axisLine={false} tickLine={false} {...dynamicXAxisConfig.axisProps} {...xAxisLabelProps} />
                        <YAxis tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={80} tickFormatter={formatAxisNumber} {...yAxisLabelProps} />
                        <RechartsTooltip content={(props) => <UniversalTooltip {...props} {...chartTooltipProps} />} cursor={{ fill: "var(--color-subtle)" }} wrapperStyle={CHART_TOOLTIP_WRAPPER_STYLE} allowEscapeViewBox={CHART_TOOLTIP_ALLOW_ESCAPE} />
                        <Bar dataKey={yKey!} fill={theme.primary} radius={[4, 4, 0, 0] as any} />
                    </BarChart>
                </ResponsiveContainer>
            )}
            {currentType === "line" && !shouldUseRangeStyleForSeries && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <LineChart data={safeData} margin={labeledChartMargin} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                        <XAxis dataKey={xKey!} axisLine={false} tickLine={false} {...dynamicXAxisConfig.axisProps} {...xAxisLabelProps} />
                        <YAxis tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={80} tickFormatter={formatAxisNumber} {...yAxisLabelProps} />
                        <RechartsTooltip content={renderSeriesTooltip} cursor={{ stroke: "rgba(124,58,237,0.18)", strokeWidth: 1 }} wrapperStyle={{ outline: "none", zIndex: 9999, pointerEvents: "none", overflow: "visible" }} allowEscapeViewBox={{ x: true, y: true }} />
                        <Line type="monotone" dataKey={yKey!} stroke={theme.secondary} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.secondary }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.secondary }} />
                    </LineChart>
                </ResponsiveContainer>
            )}
            {currentType === "area" && !shouldUseRangeStyleForSeries && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <AreaChart data={safeData} margin={labeledChartMargin} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                        <XAxis dataKey={xKey!} axisLine={false} tickLine={false} {...dynamicXAxisConfig.axisProps} {...xAxisLabelProps} />
                        <YAxis tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={80} tickFormatter={formatAxisNumber} {...yAxisLabelProps} />
                        <RechartsTooltip content={renderSeriesTooltip} cursor={{ stroke: "rgba(124,58,237,0.18)", strokeWidth: 1 }} wrapperStyle={{ outline: "none", zIndex: 9999, pointerEvents: "none", overflow: "visible" }} allowEscapeViewBox={{ x: true, y: true }} />
                        <Area type="monotone" dataKey={yKey!} stroke={theme.primary} fill={`${theme.primary}55`} strokeWidth={2} />
                    </AreaChart>
                </ResponsiveContainer>
            )}
            {((currentType === "line" || currentType === "area") && shouldUseRangeStyleForSeries) && renderRangeSeriesChart()}
            {(currentType === "pie" || currentType === "donut") && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <RechartsPieChart margin={pieFunnelMargin} {...CHART_ANIMATION_OFF}>
                        <Pie
                            data={aggregatedPieData}
                            dataKey={dataKey! || yKey! || "value"}
                            nameKey={nameKey! || xKey! || "name"}
                            cx="65%"
                            cy="50%"
                            innerRadius={currentType === "donut" ? "40%" : 0}
                            outerRadius="65%"
                            paddingAngle={0}
                            cornerRadius={0}
                            label={renderPieLabel}
                            labelLine={{ stroke: "var(--color-text-muted)", strokeWidth: 1 }}
                            startAngle={90}
                            endAngle={-270}
                            stroke="none"
                            {...CHART_ANIMATION_OFF}
                        >
                            {aggregatedPieData.map((entry: any, index: number) => (
                                <Cell
                                    key={index}
                                    fill={pieColors[index % pieColors.length]}
                                    stroke="none"
                                />
                            ))}
                        </Pie>
                        <RechartsTooltip content={renderPieTooltip} cursor={{ fill: "rgba(124,58,237,0.05)" }} wrapperStyle={CHART_TOOLTIP_WRAPPER_STYLE} allowEscapeViewBox={CHART_TOOLTIP_ALLOW_ESCAPE} />
                        <Legend
                            layout="vertical"
                            align="left"
                            verticalAlign="middle"
                            wrapperStyle={{
                                maxWidth: "45%",
                                overflow: "visible",
                                paddingRight: "10px",
                                fontSize: aggregatedPieData.length > 10 ? "9px" : aggregatedPieData.length > 6 ? "10px" : "12px",
                                lineHeight: aggregatedPieData.length > 10 ? "1.2" : aggregatedPieData.length > 6 ? "1.3" : "1.4",
                            }}
                            content={(props: any) => <ScrollableLegend {...props} layout="vertical" scrollDirection="vertical" iconType="circle" maxLabelChars={8} />}
                        />
                    </RechartsPieChart>
                </ResponsiveContainer>
            )}
            {currentType === "treemap" && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <Treemap data={safeData} dataKey={metricKey} nameKey={dimensionKey} stroke="var(--color-border)" fill={theme.primary} />
                </ResponsiveContainer>
            )}
            {currentType === "funnel" && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <FunnelChart margin={fillHeight ? { top: 16, right: 120, bottom: 16, left: 16 } : { top: 40, right: 220, bottom: 40, left: 18 }}>
                        <defs>
                            {safeData.map((_: any, index: number) => {
                                const funnelShadePalette = [
                                    theme.primary,
                                    theme.secondary,
                                    theme.accent || theme.primary,
                                    "#8B5CF6",
                                    "#3B82F6",
                                    "#10B981",
                                ];
                                const startColor = funnelShadePalette[index % funnelShadePalette.length];
                                const endColor = funnelShadePalette[(index + 2) % funnelShadePalette.length];

                                return (
                                    <linearGradient
                                        key={`funnel-shade-${index}`}
                                        id={`funnel-shade-${index}`}
                                        x1="0%"
                                        y1="0%"
                                        x2="100%"
                                        y2="100%"
                                    >
                                        <stop offset="0%" stopColor={startColor} stopOpacity={0.98} />
                                        <stop offset="100%" stopColor={endColor} stopOpacity={0.55} />
                                    </linearGradient>
                                );
                            })}
                        </defs>
                        <RechartsTooltip content={renderSeriesTooltip} cursor={{ fill: "rgba(124,58,237,0.05)" }} wrapperStyle={{ outline: "none", zIndex: 9999, pointerEvents: "none", overflow: "visible" }} allowEscapeViewBox={{ x: true, y: true }} />
                        <Funnel dataKey={metricKey} data={safeData} fill={theme.primary} {...CHART_ANIMATION_OFF}>
                            <LabelList dataKey={dimensionKey} content={renderFunnelLabel} />
                            {safeData.map((_: any, index: number) => (
                                <Cell key={`funnel-cell-${index}`} fill={`url(#funnel-shade-${index})`} stroke="rgba(255,255,255,0.7)" strokeWidth={1} />
                            ))}
                        </Funnel>
                    </FunnelChart>
                </ResponsiveContainer>
            )}
            {currentType === "waterfall" && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <BarChart data={safeData} margin={labeledChartMargin} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                        <XAxis dataKey={xKey! || dimensionKey} axisLine={false} tickLine={false} {...dynamicXAxisConfig.axisProps} {...xAxisLabelProps} />
                        <YAxis tick={{ fontSize: 12, fill: "var(--color-text-muted)" }} axisLine={false} tickLine={false} width={80} tickFormatter={formatAxisNumber} {...yAxisLabelProps} />
                        <RechartsTooltip content={(props) => <UniversalTooltip {...props} {...chartTooltipProps} />} wrapperStyle={CHART_TOOLTIP_WRAPPER_STYLE} allowEscapeViewBox={CHART_TOOLTIP_ALLOW_ESCAPE} />
                        <Bar dataKey={waterfallDeltaKey} radius={[4, 4, 0, 0]}>
                            {safeData.map((entry: any, index: number) => {
                                const deltaValue = Number(entry?.[waterfallDeltaKey]);
                                return <Cell key={index} fill={deltaValue >= 0 ? theme.primary : "#EF4444"} />;
                            })}
                        </Bar>
                        {safeData.length > 0 && safeData.some((entry: any) => Number.isFinite(Number(entry?.[waterfallEndKey]))) && (
                            <Line type="monotone" dataKey={waterfallEndKey} stroke={theme.secondary} strokeWidth={2} dot={{ r: 2, fill: theme.secondary }} />
                        )}
                    </BarChart>
                </ResponsiveContainer>
            )}
            {currentType === "gauge" && (
                <div style={{ width: "100%", height: "100%", position: "relative", overflow: "hidden" }}>
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                        <RadialBarChart
                            data={[{ name: "value", value: gaugePercent * 100 }]}
                            innerRadius="58%"
                            outerRadius="95%"
                            startAngle={225}
                            endAngle={-45}
                            {...CHART_ANIMATION_OFF}
                        >
                            <RadialBar dataKey="value" cornerRadius={10} fill={theme.primary} background={{ fill: "rgba(148,163,184,0.2)" }} />
                        </RadialBarChart>
                    </ResponsiveContainer>
                    <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
                        <div style={{ fontSize: "1.35rem", fontWeight: 800, color: "var(--color-text-primary)" }}>{gaugeValue.toLocaleString()}</div>
                        <div style={{ fontSize: "0.72rem", color: "var(--color-text-secondary)" }}>{Math.round(gaugePercent * 100)}%</div>
                    </div>
                </div>
            )}
            {currentType === "matrix" && (
                <div style={{ width: "100%", height: "100%", overflow: "auto" }}>
                    {matrixColValues.length > 0 ? (
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.72rem" }}>
                            <thead>
                                <tr>
                                    <th style={{ textAlign: "left", padding: "8px", borderBottom: "1px solid var(--color-border)", color: "var(--color-text-secondary)" }}>{matrixRowKey}</th>
                                    {matrixColValues.map((columnValue) => (
                                        <th key={columnValue} style={{ textAlign: "center", padding: "8px", borderBottom: "1px solid var(--color-border)", color: "var(--color-text-secondary)" }}>
                                            {columnValue}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {matrixRowValues.map((rowValue) => (
                                    <tr key={rowValue}>
                                        <td style={{ padding: "8px", borderBottom: "1px solid var(--color-border)", fontWeight: 600, color: "var(--color-text-primary)" }}>{rowValue}</td>
                                        {matrixColValues.map((columnValue) => {
                                            const key = `${rowValue}::${columnValue}`;
                                            const rawValue = matrixLookup[key] || 0;
                                            const intensity = Math.min(1, Math.abs(rawValue) / matrixMax);
                                            return (
                                                <td
                                                    key={key}
                                                    style={{
                                                        padding: "8px",
                                                        textAlign: "center",
                                                        borderBottom: "1px solid var(--color-border)",
                                                        background: `rgba(124,58,237,${0.08 + (0.45 * intensity)})`,
                                                        color: "var(--color-text-primary)",
                                                    }}
                                                >
                                                    {rawValue.toLocaleString()}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <div style={{ padding: "22px", color: "var(--color-text-secondary)", textAlign: "center" }}>Matrix needs X and Hue dimensions.</div>
                    )}
                </div>
            )}
            {currentType === "ribbon" && renderRangeSeriesChart()}
            {currentType === "decomposition" && (
                <div style={{ width: "100%", height: "100%", overflow: "auto", padding: "8px 6px" }}>
                    {Object.entries(decompositionTree).length === 0 ? (
                        <div style={{ padding: "22px", color: "var(--color-text-secondary)", textAlign: "center" }}>No decomposition data available.</div>
                    ) : (
                        Object.entries(decompositionTree)
                            .sort((a, b) => b[1].total - a[1].total)
                            .slice(0, 24)
                            .map(([root, node]) => (
                                <div key={root} style={{ marginBottom: "10px", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "8px 10px", background: "var(--color-surface)" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
                                        <div style={{ fontWeight: 700, color: "var(--color-text-primary)", fontSize: "0.8rem" }}>{root}</div>
                                        <div style={{ fontWeight: 700, color: theme.primary, fontSize: "0.78rem" }}>{node.total.toLocaleString()}</div>
                                    </div>
                                    <div style={{ marginTop: "7px", display: "flex", flexDirection: "column", gap: "4px" }}>
                                        {Object.entries(node.children)
                                            .sort((a, b) => b[1] - a[1])
                                            .slice(0, 6)
                                            .map(([child, value], index) => (
                                                <div key={`${root}_${child}`} style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: "8px" }}>
                                                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                                                        <div style={{ width: "7px", height: "7px", borderRadius: "50%", background: colors[index % colors.length] }} />
                                                        <span style={{ fontSize: "0.72rem", color: "var(--color-text-secondary)" }}>{child}</span>
                                                    </div>
                                                    <span style={{ fontSize: "0.72rem", color: "var(--color-text-primary)", fontWeight: 600 }}>{value.toLocaleString()}</span>
                                                </div>
                                            ))}
                                    </div>
                                </div>
                            ))
                    )}
                </div>
            )}
            {(currentType === "scatter" || currentType === "map") && (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <ScatterChart margin={expandChartMargin(fillHeight ? { top: 16, right: 10, left: 16, bottom: 24 } : { top: 40, right: 10, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border)" />
                        <XAxis
                            type={scatterXAxisType}
                            dataKey={xKey!}
                            axisLine={false}
                            tickLine={false}
                            {...(scatterXAxisConfig?.axisProps ?? {})}
                            {...buildXAxisLabelProps(xAxisTitle)}
                            name={xKey}
                        />
                        <YAxis
                            type="number"
                            dataKey={yKey!}
                            tick={{ fontSize: 12, fill: "var(--color-text-muted)" }}
                            axisLine={false}
                            tickLine={false}
                            width={80}
                            tickFormatter={formatAxisNumber}
                            {...buildYAxisLabelProps(yAxisTitle)}
                            name={yKey}
                        />
                        {scatterZKey && (
                            <ZAxis type="number" dataKey={scatterZKey} range={[60, 260]} name={scatterZKey} />
                        )}
                        <RechartsTooltip content={(props) => <UniversalTooltip {...props} {...chartTooltipProps} />} cursor={{ strokeDasharray: "3 3" }} wrapperStyle={CHART_TOOLTIP_WRAPPER_STYLE} allowEscapeViewBox={CHART_TOOLTIP_ALLOW_ESCAPE} />
                        {scatterHueKey && groupedSeries.length > 0 ? (
                            <>
                                <Legend 
                                    verticalAlign="top" 
                                    height={28}
                                    wrapperStyle={{ width: "100%", overflow: "hidden" }}
                                    content={(props: any) => (
                                        <ScrollableLegend
                                            {...props}
                                            layout="horizontal"
                                        />
                                    )}
                                />
                                {groupedSeries.map(([groupName, rows], index) => (
                                    <Scatter
                                        key={`${scatterHueKey}_${groupName}`}
                                        name={`${scatterHueKey}: ${groupName}`}
                                        data={rows}
                                        fill={colors[index % colors.length]}
                                    />
                                ))}
                            </>
                        ) : (
                            <Scatter data={safeData} fill={theme.primary} />
                        )}
                    </ScatterChart>
                </ResponsiveContainer>
            )}
            {!allTypes.includes(currentType) && (
                <div style={{padding: "20px"}}>Unsupported chart type: {currentType}</div>
            )}
        </div>
    );
}

import { useRouter } from "next/navigation";
import { useTheme } from "../../context/ThemeContext";

import { AreaChart, Area, ComposedChart, LabelList } from 'recharts';

/* ------------------------------------
   THEME PREVIEWS (for design menu)
------------------------------------ */
const THEME_PREVIEWS: Record<string, { bg: string, color: string, dots: string[] }> = {
    default: { bg: "#DCDDFA", color: "#637BF2", dots: ["#FFFFFF", "#637BF2", "#A3D39C"] },
    energetic: { bg: "#51E1A3", color: "#0B2638", dots: ["#FFFFFF", "#D2F4E8", "#0B2638"] },
    professional: { bg: "#023467", color: "#FFFFFF", dots: ["#FFFFFF", "#B89679", "#007AB8"] },
    dark: { bg: "#1B2E42", color: "#4A90E2", dots: ["#3E658C", "#F5A623", "#FFFFFF"] },
    business: { bg: "#507A7C", color: "#FDEBBA", dots: ["#FFFFFF", "#E8DFCA", "#80A89A"] },
    minimalist: { bg: "#E3E0DE", color: "#2B3A4A", dots: ["#C0C0C0", "#808080", "#4D4D4D"] },
    corporate: { bg: "#232323", color: "#FFFFFF", dots: ["#FFFFFF", "#BAE2FF", "#85BAE5"] },
    creative: { bg: "#CFBFFF", color: "#FFFFFF", dots: ["#E2DAFF", "#C5E6FF", "#A7F6E9"] },
};

/* ------------------------------------
   COLOR THEMES (for charts)
------------------------------------ */
const COLOR_THEMES: Record<string, { primary: string; secondary: string; positive: string; negative: string; label: string; bg: string }> = {
    default: { label: "Default", bg: "#EFF6FF", primary: "#3B82F6", secondary: "#93C5FD", positive: "#06B6D4", negative: "#F87171" },
    energetic: { label: "Energetic", bg: "#ECFDF5", primary: "#10B981", secondary: "#6EE7B7", positive: "#34D399", negative: "#F87171" },
    professional: { label: "Professional", bg: "#1E293B", primary: "#4A90D9", secondary: "#1E3A5F", positive: "#38BDF8", negative: "#F97316" },
    dark: { label: "Dark", bg: "#0F172A", primary: "#F97316", secondary: "#7C3AED", positive: "#FB923C", negative: "#818CF8" },
    business: { label: "Business", bg: "#FFFBEB", primary: "#D97706", secondary: "#F59E0B", positive: "#10B981", negative: "#EF4444" },
    minimalist: { label: "Minimalist", bg: "#F9FAFB", primary: "#6B7280", secondary: "#D1D5DB", positive: "#4B5563", negative: "#9CA3AF" },
    corporate: { label: "Corporate", bg: "#FAF5FF", primary: "#7C3AED", secondary: "#A78BFA", positive: "#2DD4BF", negative: "#F87171" },
    creative: { label: "Creative", bg: "#FDF2F8", primary: "#EC4899", secondary: "#8B5CF6", positive: "#06B6D4", negative: "#F97316" },
};
type ThemeKey = keyof typeof COLOR_THEMES;

/* ------------------------------------
   DATA
------------------------------------ */
const REGIONS = [
    { name: "North", revenue: 397400, units: 3900 },
    { name: "East", revenue: 361100, units: 3610 },
    { name: "West", revenue: 336800, units: 3410 },
    { name: "South", revenue: 317800, units: 3190 },
];

const MOM = [
    { m: "Jan", delta: 125000 }, { m: "Feb", delta: -27000 }, { m: "Mar", delta: -8200 },
    { m: "Apr", delta: 28100 }, { m: "May", delta: -30900 }, { m: "Jun", delta: 15700 },
    { m: "Jul", delta: -6300 }, { m: "Aug", delta: 33100 }, { m: "Sep", delta: 15100 },
    { m: "Oct", delta: -9800 }, { m: "Nov", delta: -600 }, { m: "Dec", delta: 126200 },
];

const MONTHLY_TABLE = [
    { month: "1/1/2025", rev: 125000, units: 1200, revN: "61.0%", unitsN: "52.0%", callout: 0 },
    { month: "2/1/2025", rev: 98000, units: 980, revN: "0.0%", unitsN: "0.0%", callout: 1 },
    { month: "3/1/2025", rev: 110500, units: 1100, revN: "28.0%", unitsN: "29.0%", callout: 1 },
    { month: "4/1/2025", rev: 102300, units: 1050, revN: "10.0%", unitsN: "17.0%", callout: 1 },
    { month: "5/1/2025", rev: 130400, units: 1300, revN: "74.0%", unitsN: "76.0%", callout: 0 },
    { month: "6/1/2025", rev: 99500, units: 1000, revN: "3.0%", unitsN: "5.0%", callout: 1 },
    { month: "7/1/2025", rev: 115200, units: 1150, revN: "39.0%", unitsN: "40.0%", callout: 0 },
    { month: "8/1/2025", rev: 108900, units: 1090, revN: "20.0%", unitsN: "26.0%", callout: 0 },
    { month: "9/1/2025", rev: 142000, units: 1400, revN: "100.0%", unitsN: "100.0%", callout: 1 },
    { month: "10/1/2025", rev: 120300, units: 1210, revN: "51.0%", unitsN: "55.0%", callout: 0 },
    { month: "11/1/2025", rev: 133400, units: 1360, revN: "83.0%", unitsN: "90.0%", callout: 1 },
    { month: "12/1/2025", rev: 125600, units: 1270, revN: "63.0%", unitsN: "69.0%", callout: 0 },
];

const KPI_CARDS = [
    { label: "Model Accuracy", value: "92.4%", sub: "+3.1% from baseline", icon: <Target size={20} className="text-slate-400" /> },
    { label: "Total Records", value: "45,000", sub: "Processed & cleaned", icon: <Database size={20} className="text-slate-400" /> },
    { label: "Avg Confidence", value: "88.7%", sub: "Per prediction", icon: <Activity size={20} className="text-slate-400" /> },
    { label: "Detected Task", value: "Regression", sub: "Supervised learning", icon: <Brain size={20} className="text-slate-400" /> },
];

const KEY_INSIGHTS = [
    "Revenue is dominated by North and East, with North alone contributing about $397K.",
    "Units Sold correlate strongly with Revenue (r ? 0.99) across all regions.",
    "Revenue peaks in September ($142K) and troughs in February ($98K).",
    "Several months show Revenue Callout = 1, signaling statistical outliers.",
    "Month-over-month variance swings between -$30.9K (May) and +$126.2K (Dec).",
];

const PRODUCTS = [
    { name: "Widget Pro", revenue: 285000, units: 2800 },
    { name: "Gadget X", revenue: 215000, units: 2100 },
    { name: "Sensor V2", revenue: 198000, units: 1950 },
    { name: "Module Z", revenue: 168000, units: 1700 },
    { name: "Adapter Q", revenue: 142000, units: 1400 },
    { name: "Cable Plus", revenue: 105000, units: 1050 },
];

const LOCATIONS = [
    { name: "North America", value: 38, color: "#7C3AED" },
    { name: "Europe", value: 27, color: "#3B82F6" },
    { name: "Asia Pacific", value: 22, color: "#10B981" },
    { name: "Other", value: 13, color: "#F59E0B" },
];

const CATEGORIES = [
    { name: "Electronics", revenue: 420000, returns: 18200 },
    { name: "Hardware", revenue: 345000, returns: 12800 },
    { name: "Accessories", revenue: 278000, returns: 22100 },
    { name: "Software", revenue: 198000, returns: 5200 },
];

const MONTHLY_MIX = [
    { month: "Jan", north: 38, east: 28, west: 20, south: 14 },
    { month: "Feb", north: 35, east: 30, west: 21, south: 14 },
    { month: "Mar", north: 40, east: 26, west: 19, south: 15 },
    { month: "Apr", north: 37, east: 29, west: 22, south: 12 },
    { month: "May", north: 33, east: 31, west: 23, south: 13 },
    { month: "Jun", north: 36, east: 27, west: 24, south: 13 },
    { month: "Jul", north: 39, east: 25, west: 20, south: 16 },
    { month: "Aug", north: 34, east: 30, west: 22, south: 14 },
    { month: "Sep", north: 41, east: 26, west: 18, south: 15 },
    { month: "Oct", north: 36, east: 28, west: 23, south: 13 },
    { month: "Nov", north: 38, east: 27, west: 21, south: 14 },
    { month: "Dec", north: 42, east: 24, west: 19, south: 15 },
];

const CUSTOMER_SEGMENTS = [
    { segment: "Enterprise", customers: 245, avgValue: "$12,400", ltv: "$186,000", growth: "+14.2%" },
    { segment: "Mid-Market", customers: 890, avgValue: "$4,200", ltv: "$50,400", growth: "+8.7%" },
    { segment: "SMB", customers: 2340, avgValue: "$1,100", ltv: "$13,200", growth: "+22.1%" },
    { segment: "Startup", customers: 1560, avgValue: "$680", ltv: "$8,160", growth: "+31.5%" },
];

const OVERVIEW_TEXT = "This report analyzes key sales, product, and customer metrics to provide actionable insights. The dataset covers 45,000 records across multiple regions, product lines, and customer segments. Key performance indicators reveal strong revenue growth with a model accuracy of 92.4%.";

const BRAND_INSIGHTS = [
    "Revenue growth is strongest in Q4, driven by holiday demand and enterprise contract renewals.",
    "North region consistently outperforms other segments, contributing 28% of total revenue.",
    "Electronics category shows the highest revenue ($420K) but Accessories has the highest return rate.",
    "Customer acquisition is accelerating, with Startup segment growing at 31.5% YoY.",
    "Month-over-month variance shows seasonal patterns with December as the strongest month (+$126.2K).",
];

const fmtDollar = (n: number) => `$${n.toLocaleString()}.00`;
const fmt = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);

const truncateAxisLabel = (value: any, maxChars: number): string => {
    const label = formatReadableLabel(value);
    if (!label) return "";
    if (label.length <= maxChars) return label;

    const cutoff = Math.max(0, maxChars - 3);
    const sliced = label.slice(0, cutoff).trimEnd();
    const lastSpace = sliced.lastIndexOf(" ");
    const shortened = lastSpace > 4 ? sliced.slice(0, lastSpace) : sliced;
    return `${shortened.trimEnd()}...`;
};

const buildCategoryXAxisConfig = (
    labels: Array<string | number | null | undefined>,
    tickFill = "var(--color-text-muted)",
    tickOpacity = 1
) => {
    const normalizedLabels = labels
        .map((label) => String(label ?? "").trim())
        .filter(Boolean);
    const longestLabelLength = normalizedLabels.reduce((max, label) => Math.max(max, label.length), 0);
    const isDense = normalizedLabels.length > 8 || longestLabelLength > 12;
    const maxChars = isDense ? 14 : 20;

    const state = {
        isDense,
        axisProps: {
            tickFormatter: (value: any) => truncateAxisLabel(value, maxChars),
            tick: {
                fontSize: isDense ? 10 : 11,
                fill: tickFill,
                opacity: tickOpacity,
                angle: isDense ? -45 : 0,
                textAnchor: isDense ? "end" : "middle",
            },
            height: isDense ? 74 : 42,
            interval: 0,
            minTickGap: isDense ? 0 : 8,
            tickMargin: isDense ? 14 : 8,
        } as const,
    };
    return state;
};

/* ------------------------------------
   UNIVERSAL TOOLTIP FOR RECHARTS
------------------------------------ */
const UniversalTooltip = ({
    active,
    payload,
    label,
    formatter,
    coordinate,
    viewBox,
    dataCount,
    categoryKey,
    categoryValues,
}: any) => {
    if (active && payload && payload.length) {
        let activePointIndex: number | undefined;
        if (typeof dataCount === "number" && dataCount > 0 && label != null && categoryKey && Array.isArray(categoryValues)) {
            const idx = categoryValues.findIndex((value: any) => String(value) === String(label));
            if (idx >= 0) activePointIndex = idx;
        }

        return (
            <BoundedTooltip
                active={active}
                coordinate={coordinate}
                viewBox={viewBox}
                activePointIndex={activePointIndex}
                dataPointCount={dataCount}
            >
            <div style={{ minWidth: "170px", padding: "8px 10px", background: "rgba(255,255,255,0.98)", border: "1px solid rgba(148,163,184,0.28)", borderRadius: "8px", boxShadow: "0 12px 28px rgba(15,23,42,0.12)", zIndex: 99999, position: "relative", pointerEvents: "none" }}>
                {label && <div style={{ fontSize: "0.8rem", color: "var(--color-text-primary)", marginBottom: "6px", fontWeight: 700, lineHeight: 1.25 }}>{formatReadableLabel(label)}</div>}
                <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    {payload.map((p: any, i: number) => {
                        let valStr = String(p.value);
                        if (formatter) {
                            valStr = formatter(p.value, p.name, p);
                        } else {
                            if (typeof p.value === "number") {
                                if (p.value > 1000) valStr = (p.name.toLowerCase().includes("revenue") || p.name.toLowerCase().includes("returns") || String(p.formatter).includes("$")) ? `$${(p.value/1000).toFixed(1)}K` : p.value.toLocaleString();
                                else valStr = p.value.toLocaleString();
                            }
                        }
                        
                        return (
                            <div key={i} style={{ display: "grid", gridTemplateColumns: "auto 1fr auto", alignItems: "center", gap: "8px" }}>
                                <div style={{ width: "8px", height: "8px", borderRadius: "999px", background: p.color || p.payload?.fill || "#94A3B8", flexShrink: 0 }} />
                                <span style={{ fontSize: "0.78rem", color: "var(--color-text-secondary)", fontFamily: "Inter,sans-serif", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{formatReadableLabel(p.name)}</span>
                                <span style={{ fontSize: "0.84rem", color: "var(--color-text-primary)", fontWeight: 700, fontFamily: "Inter,sans-serif", marginLeft: "10px", flexShrink: 0 }}>{valStr}</span>
                            </div>
                        );
                    })}
                </div>
            </div>
            </BoundedTooltip>
        );
    }
    return null;
};

/* ------------------------------------
   CHART TYPE TOGGLE OVERLAY
------------------------------------ */
function ChartTypeToggle({ currentType, types, onChange, hideControls }: { currentType: string, types: string[], onChange: (type: string) => void, hideControls?: boolean }) {
    if (hideControls) return null;
    if (types.length <= 1) return null;

    const typeLabels: Record<string, string> = {
        bar: "Bar",
        column: "Column",
        line: "Line",
        area: "Area",
        pie: "Pie",
        donut: "Donut",
        treemap: "Treemap",
        map: "Map",
        scatter: "Scatter",
        waterfall: "Waterfall",
        funnel: "Funnel",
        gauge: "Gauge",
        matrix: "Matrix",
        ribbon: "Ribbon",
        decomposition: "Decomposition",
    };

    return (
        <div style={{ position: "absolute", top: 0, right: 0, zIndex: 50, display: "flex", alignItems: "center", gap: "2px", background: "var(--color-surface)", borderRadius: "6px", padding: "2px", border: "1px solid var(--color-border)", boxShadow: "0 2px 8px rgba(0,0,0,0.05)" }}>
            <button onClick={() => onChange(types[(types.indexOf(currentType) - 1 + types.length) % types.length])} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-secondary)", padding: "2px 4px", borderRadius: "4px", display: "flex" }} onMouseEnter={e => e.currentTarget.style.color = "var(--color-text-primary)"} onMouseLeave={e => e.currentTarget.style.color = "var(--color-text-secondary)"}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <span style={{ fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)", textTransform: "capitalize", minWidth: "74px", textAlign: "center", display: "inline-block", userSelect: "none" }}>{typeLabels[currentType] || currentType}</span>
            <button onClick={() => onChange(types[(types.indexOf(currentType) + 1) % types.length])} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-secondary)", padding: "2px 4px", borderRadius: "4px", display: "flex" }} onMouseEnter={e => e.currentTarget.style.color = "var(--color-text-primary)"} onMouseLeave={e => e.currentTarget.style.color = "var(--color-text-secondary)"}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
        </div>
    );
}

/* ------------------------------------
   GROUPED BAR CHART
------------------------------------ */
function GroupedBarChart({ theme, hideControls }: { theme: typeof COLOR_THEMES[ThemeKey], hideControls?: boolean }) {
    const [chartType, setChartType] = useState<"bar" | "line" | "area">("bar");
    const groupedXAxisConfig = buildCategoryXAxisConfig(REGIONS.map((region) => region.name), "currentColor", 0.55);


    return (
        <div style={{ position: "relative", width: "100%", height: "100%", minHeight: "0", overflow: "hidden" }}>
            <ChartTypeToggle currentType={chartType} types={["bar", "line", "area"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <ComposedChart data={REGIONS} margin={expandChartMargin({ top: 40, right: 30, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(128,128,128,0.15)" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} {...groupedXAxisConfig.axisProps} {...buildXAxisLabelProps("Region")} />
                    <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.45 }} tickFormatter={formatAxisNumber} width={80} {...buildYAxisLabelProps("Revenue")} />
                    <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: theme.secondary, opacity: 0.8 }} tickFormatter={formatAxisNumber} width={80} {...buildYAxisLabelProps("Units Sold")} />
                    <RechartsTooltip content={<UniversalTooltip />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                    <Legend 
                        wrapperStyle={{ fontSize: "11px", opacity: 0.8, width: "100%", overflow: "hidden" }}
                        content={(props: any) => (
                            <ScrollableLegend
                                {...props}
                            />
                        )}
                    />
                    
                    {chartType === "bar" && (
                        <>
                            <Bar yAxisId="left" dataKey="revenue" name="Revenue" radius={[4, 4, 0, 0]} barSize={24} fill={theme.primary} />
                            <Bar yAxisId="right" dataKey="units" name="Units Sold" radius={[4, 4, 0, 0]} barSize={24} fill={theme.secondary} />
                        </>
                    )}
                    {chartType === "line" && (
                        <>
                            <Line yAxisId="left" type="monotone" dataKey="revenue" name="Revenue" stroke={theme.primary} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.primary }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.primary }} />
                            <Line yAxisId="right" type="monotone" dataKey="units" name="Units Sold" stroke={theme.secondary} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.secondary }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.secondary }} />
                        </>
                    )}
                    {chartType === "area" && (
                        <>
                            <Area yAxisId="left" type="monotone" dataKey="revenue" name="Revenue" fill={theme.primary} stroke={theme.primary} fillOpacity={0.4} strokeWidth={2} />
                            <Area yAxisId="right" type="monotone" dataKey="units" name="Units Sold" fill={theme.secondary} stroke={theme.secondary} fillOpacity={0.4} strokeWidth={2} />
                        </>
                    )}
                </ComposedChart>
            </ResponsiveContainer>
        </div>
    );
}

/* ------------------------------------
   WATERFALL CHART
------------------------------------ */
function WaterfallChart({ theme }: { theme: typeof COLOR_THEMES[ThemeKey] }) {
    const cumulative = MOM.reduce((acc, m, i) => { acc.push((acc[i - 1] ?? 120000) + m.delta); return acc; }, [] as number[]);
    const waterfallData = MOM.map((m, i) => {
        const prev = i === 0 ? 120000 : cumulative[i - 1];
        const curr = prev + m.delta;
        const base = Math.min(prev, curr);
        const value = Math.abs(m.delta);
        const isPos = m.delta >= 0;
        const state = { name: m.m, base, value, isPos, rawDelta: m.delta };
        return state;
    });
    const waterfallXAxisConfig = buildCategoryXAxisConfig(waterfallData.map((entry) => entry.name), "currentColor", 0.55);


    return (
        <div style={{ width: "100%", height: "100%", minHeight: "0", overflow: "hidden", position: "relative" }}>
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={waterfallData} margin={expandChartMargin({ top: 40, right: 20, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(128,128,128,0.15)" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} {...waterfallXAxisConfig.axisProps} {...buildXAxisLabelProps("Month")} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.45 }} tickFormatter={formatAxisNumber} width={80} domain={["auto", "auto"]} {...buildYAxisLabelProps("Change")} />
                    <RechartsTooltip content={<UniversalTooltip formatter={(val: any, name: any, props: any) => `${props.payload.isPos ? "+" : ""}${fmt(props.payload.rawDelta)}`} />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                    <Bar dataKey="base" stackId="a" fill="transparent" />
                    <Bar dataKey="value" name="Delta" stackId="a" radius={3} barSize={34}>
                        {waterfallData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.isPos ? theme.positive : theme.negative} />
                        ))}
                    </Bar>
                </BarChart>
            </ResponsiveContainer>
            <div style={{ position: "absolute", bottom: 4, left: 0, right: 0, display: "flex", justifyContent: "center", gap: "16px", zIndex: 10 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <div style={{ width: "10px", height: "10px", borderRadius: "2px", background: theme.positive }} />
                    <span style={{ fontSize: "11px", color: "currentColor", opacity: 0.6, fontFamily: "Inter,sans-serif" }}>Positive</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <div style={{ width: "10px", height: "10px", borderRadius: "2px", background: theme.negative }} />
                    <span style={{ fontSize: "11px", color: "currentColor", opacity: 0.6, fontFamily: "Inter,sans-serif" }}>Negative</span>
                </div>
            </div>
        </div>
    );
}

/* ------------------------------------
   PIE / DONUT CHART ? Customer Distribution
------------------------------------ */
function PieChart({ hideControls }: { hideControls?: boolean } = {}) {
    const [chartType, setChartType] = useState<"donut" | "pie">("donut");


    return (
        <div style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", width: "100%", height: "100%", minHeight: "0", overflow: "hidden" }}>
            <ChartTypeToggle currentType={chartType} types={["donut", "pie"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <RechartsPieChart margin={{ top: 40, right: 30, left: 10, bottom: 40 }} {...CHART_ANIMATION_OFF}>
                    <Pie data={LOCATIONS} dataKey="value" nameKey="name" cx="70%" cy="50%" innerRadius={chartType === "donut" ? "40%" : 0} outerRadius="65%" paddingAngle={2} stroke="none" {...CHART_ANIMATION_OFF}>
                        {LOCATIONS.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
                        ))}
                    </Pie>
                    <RechartsTooltip
                        content={({ active, payload, coordinate, viewBox }: any) => {
                            if (!active || !payload?.length) return null;
                            const item = payload[0];
                            const label = formatReadableLabel(item?.name, "");
                            const val = item?.value;
                            return (
                                <BoundedTooltip active={active} coordinate={coordinate} viewBox={viewBox} mode="polar">
                                    <div style={{ minWidth: "150px", padding: "8px 10px", background: "rgba(255,255,255,0.98)", border: "1px solid rgba(148,163,184,0.28)", borderRadius: "8px", boxShadow: "0 12px 28px rgba(15,23,42,0.12)", pointerEvents: "none" }}>
                                        {label ? <div style={{ fontSize: "0.8rem", fontWeight: 700, color: "var(--color-text-primary)", marginBottom: "6px" }}>{label}</div> : null}
                                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                                            <span style={{ width: "8px", height: "8px", borderRadius: "999px", background: item?.payload?.fill || item?.color }} />
                                            <span style={{ fontSize: "0.78rem", color: "var(--color-text-secondary)" }}>Share</span>
                                            <span style={{ fontSize: "0.84rem", fontWeight: 700, marginLeft: "auto" }}>{val}%</span>
                                        </div>
                                    </div>
                                </BoundedTooltip>
                            );
                        }}
                        wrapperStyle={CHART_TOOLTIP_WRAPPER_STYLE}
                        allowEscapeViewBox={CHART_TOOLTIP_ALLOW_ESCAPE}
                    />
                    <Legend 
                        layout="vertical" 
                        verticalAlign="middle" 
                        align="left" 
                        wrapperStyle={{
                            maxWidth: "45%",
                            overflow: "visible",
                            paddingRight: "10px",
                            fontSize: LOCATIONS.length > 10 ? "9px" : LOCATIONS.length > 6 ? "10px" : "11px",
                            lineHeight: LOCATIONS.length > 10 ? "1.2" : LOCATIONS.length > 6 ? "1.3" : "1.4",
                            opacity: 0.8,
                        }} 
                        content={(props: any) => <ScrollableLegend {...props} layout="vertical" scrollDirection="vertical" iconType="rect" maxLabelChars={8} />}
                    />
                </RechartsPieChart>
            </ResponsiveContainer>
        </div>
    );
}

/* ------------------------------------
   PRODUCT BAR CHART ? Revenue Share By Product
------------------------------------ */
function ProductBarChart({ theme, hideControls }: { theme: typeof COLOR_THEMES[ThemeKey], hideControls?: boolean }) {
    const [chartType, setChartType] = useState<"horizontal bar" | "line" | "area">("horizontal bar");


    return (
        <div style={{ position: "relative", width: "100%", height: "100%", minHeight: "0", minWidth: 200, overflow: "hidden" }}>
            <ChartTypeToggle currentType={chartType} types={["horizontal bar", "line", "area"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <ComposedChart layout="vertical" data={PRODUCTS} margin={expandChartMargin({ top: 40, right: 30, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(128,128,128,0.15)" />
                    <XAxis type="number" hide {...buildXAxisLabelProps("Revenue")} />
                    <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.7 }} width={80} {...buildYAxisLabelProps("Product")} />
                    <RechartsTooltip content={<UniversalTooltip />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                    {chartType === "horizontal bar" && (
                        <Bar dataKey="revenue" name="Revenue" radius={[0, 4, 4, 0]} barSize={16} fill={theme.primary} />
                    )}
                    {chartType === "line" && (
                        <Line type="monotone" dataKey="revenue" name="Revenue" stroke={theme.primary} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.primary }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.primary }} />
                    )}
                    {chartType === "area" && (
                        <Area type="monotone" dataKey="revenue" name="Revenue" fill={theme.primary} stroke={theme.primary} fillOpacity={0.4} strokeWidth={2} />
                    )}
                </ComposedChart>
            </ResponsiveContainer>
        </div>
    );
}

/* ------------------------------------
   PRICE CHART ? Individual Price By Product
------------------------------------ */
function PriceChart({ theme, hideControls }: { theme: typeof COLOR_THEMES[ThemeKey], hideControls?: boolean }) {
    const [chartType, setChartType] = useState<"horizontal bar" | "line" | "area">("horizontal bar");
    const data = PRODUCTS.map(p => ({
        name: p.name,
        price: Number((p.revenue / p.units).toFixed(0))
    }));


    return (
        <div style={{ position: "relative", width: "100%", height: "100%", minHeight: "0", minWidth: 200, overflow: "hidden" }}>
            <ChartTypeToggle currentType={chartType} types={["horizontal bar", "line", "area"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <ComposedChart layout="vertical" data={data} margin={expandChartMargin({ top: 40, right: 50, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(128,128,128,0.15)" />
                    <XAxis type="number" hide {...buildXAxisLabelProps("Avg Price")} />
                    <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.7 }} width={80} {...buildYAxisLabelProps("Product")} />
                    <RechartsTooltip content={<UniversalTooltip formatter={(val: any) => `$${val}`} />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                    {chartType === "horizontal bar" && (
                        <Bar dataKey="price" name="Avg Price" radius={[0, 4, 4, 0]} barSize={16} fill={theme.secondary}>
                            <LabelList dataKey="price" position="right" formatter={(v: any) => `$${v}`} style={{ fontSize: "11px", fontWeight: 700, fill: theme.secondary }} />
                        </Bar>
                    )}
                    {chartType === "line" && (
                        <Line type="monotone" dataKey="price" name="Avg Price" stroke={theme.secondary} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.secondary }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.secondary }}>
                            <LabelList dataKey="price" position="top" formatter={(v: any) => `$${v}`} style={{ fontSize: "11px", fontWeight: 700, fill: theme.secondary }} />
                        </Line>
                    )}
                    {chartType === "area" && (
                        <Area type="monotone" dataKey="price" name="Avg Price" fill={theme.secondary} stroke={theme.secondary} fillOpacity={0.4} strokeWidth={2}>
                            <LabelList dataKey="price" position="top" formatter={(v: any) => `$${v}`} style={{ fontSize: "11px", fontWeight: 700, fill: theme.secondary }} />
                        </Area>
                    )}
                </ComposedChart>
            </ResponsiveContainer>
        </div>
    );
}

/* ------------------------------------
   CATEGORY REVENUE & RETURNS CHART
------------------------------------ */
function CategoryChart({ theme, hideControls }: { theme: typeof COLOR_THEMES[ThemeKey], hideControls?: boolean }) {
    const [chartType, setChartType] = useState<"bar" | "line" | "area">("bar");
    const categoryXAxisConfig = buildCategoryXAxisConfig(CATEGORIES.map((category) => category.name), "currentColor", 0.55);


    return (
        <div style={{ position: "relative", width: "100%", height: "100%", minHeight: "0", overflow: "hidden" }}>
            <ChartTypeToggle currentType={chartType} types={["bar", "line", "area"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <ComposedChart data={CATEGORIES} margin={expandChartMargin({ top: 40, right: 20, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(128,128,128,0.15)" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} {...categoryXAxisConfig.axisProps} {...buildXAxisLabelProps("Category")} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.45 }} tickFormatter={formatAxisNumber} width={80} {...buildYAxisLabelProps("Amount")} />
                    <RechartsTooltip content={<UniversalTooltip />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                    <Legend 
                        wrapperStyle={{ fontSize: "11px", opacity: 0.8, width: "100%", overflow: "hidden" }}
                        content={(props: any) => (
                            <ScrollableLegend
                                {...props}
                            />
                        )}
                    />
                    
                    {chartType === "bar" && (
                        <>
                            <Bar dataKey="revenue" name="Revenue" radius={[4, 4, 0, 0]} barSize={28} fill={theme.primary} />
                            <Bar dataKey="returns" name="Returns" radius={[4, 4, 0, 0]} barSize={28} fill={theme.negative} />
                        </>
                    )}
                    {chartType === "line" && (
                        <>
                            <Line type="monotone" dataKey="revenue" name="Revenue" stroke={theme.primary} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.primary }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.primary }} />
                            <Line type="monotone" dataKey="returns" name="Returns" stroke={theme.negative} strokeWidth={3} dot={{ ...STABLE_CHART_DOT, fill: theme.negative }} activeDot={{ ...STABLE_CHART_ACTIVE_DOT, fill: theme.negative }} />
                        </>
                    )}
                    {chartType === "area" && (
                        <>
                            <Area type="monotone" dataKey="revenue" name="Revenue" fill={theme.primary} stroke={theme.primary} fillOpacity={0.4} strokeWidth={2} />
                            <Area type="monotone" dataKey="returns" name="Returns" fill={theme.negative} stroke={theme.negative} fillOpacity={0.4} strokeWidth={2} />
                        </>
                    )}
                </ComposedChart>
            </ResponsiveContainer>
        </div>
    );
}

/* ------------------------------------
   STACKED BAR CHART ? Monthly Revenue Mix By Region
------------------------------------ */
function StackedBarChart({ hideControls }: { hideControls?: boolean } = {}) {
    const [chartType, setChartType] = useState<"stacked bar" | "stacked area">("stacked bar");
    const colors = ["#7C3AED", "#3B82F6", "#10B981", "#F59E0B"];
    const labels = ["North", "East", "West", "South"];
    const stackedXAxisConfig = buildCategoryXAxisConfig(MONTHLY_MIX.map((entry) => entry.month), "currentColor", 0.55);


    return (
        <div style={{ position: "relative", width: "100%", height: "100%", minHeight: "0", overflow: "hidden" }}>
            <ChartTypeToggle currentType={chartType} types={["stacked bar", "stacked area"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />
            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                {chartType === "stacked bar" ? (
                    <BarChart data={MONTHLY_MIX} margin={expandChartMargin({ top: 40, right: 20, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(128,128,128,0.15)" />
                        <XAxis dataKey="month" axisLine={false} tickLine={false} {...stackedXAxisConfig.axisProps} {...buildXAxisLabelProps("Month")} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.45 }} tickFormatter={(v: any) => `${formatAxisNumber(v)}%`} width={80} {...buildYAxisLabelProps("Revenue Share")} />
                        <RechartsTooltip content={<UniversalTooltip formatter={(v: any) => String(v) + "%"} />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                        <Legend 
                            wrapperStyle={{ fontSize: "11px", opacity: 0.8, width: "100%", overflow: "hidden" }}
                            content={(props: any) => (
                                <ScrollableLegend
                                    {...props}
                                />
                            )}
                        />
                        {["north", "east", "west", "south"].map((reg, i) => (
                            <Bar key={reg} dataKey={reg} name={labels[i]} stackId="a" fill={colors[i]} barSize={34} />
                        ))}
                    </BarChart>
                ) : (
                    <AreaChart data={MONTHLY_MIX} margin={expandChartMargin({ top: 40, right: 20, left: 30, bottom: 40 })} {...CHART_ANIMATION_OFF}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(128,128,128,0.15)" />
                        <XAxis dataKey="month" axisLine={false} tickLine={false} {...stackedXAxisConfig.axisProps} {...buildXAxisLabelProps("Month")} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "currentColor", opacity: 0.45 }} tickFormatter={(v: any) => `${formatAxisNumber(v)}%`} width={80} {...buildYAxisLabelProps("Revenue Share")} />
                        <RechartsTooltip content={<UniversalTooltip formatter={(v: any) => String(v) + "%"} />} cursor={{ fill: "rgba(128,128,128,0.05)" }} />
                        <Legend 
                            wrapperStyle={{ fontSize: "11px", opacity: 0.8, width: "100%", overflow: "hidden" }}
                            content={(props: any) => (
                                <ScrollableLegend
                                    {...props}
                                />
                            )}
                        />
                        {["north", "east", "west", "south"].map((reg, i) => (
                            <Area type="monotone" key={reg} dataKey={reg} name={labels[i]} stackId="a" fill={colors[i]} stroke={colors[i]} fillOpacity={0.6} strokeWidth={2} />
                        ))}
                    </AreaChart>
                )}
            </ResponsiveContainer>
        </div>
    );
}

/* ------------------------------------
   KEY INSIGHTS BOX ? reusable side panel
------------------------------------ */
type PresentationInsightItem = {
    insight: string;
    recommendation: string;
};

function InsightsBox({
    insights,
    theme,
    editable = false,
    onEditLine,
}: {
    insights: PresentationInsightItem[];
    theme: typeof COLOR_THEMES[ThemeKey];
    editable?: boolean;
    onEditLine?: (index: number, nextText: string) => void;
}) {
    const summaryItem = insights[0];
    const bulletStartIndex = insights.length > 1 ? 1 : 0;
    const bulletItems = insights.slice(bulletStartIndex, bulletStartIndex + 4);
    const recommendationItems = insights.slice(0, 3);

    return (
        <div style={{
            background: "transparent",
            border: "none",
            borderRadius: "0", padding: "30px 0 0 16px",
        }}>
            <div style={{ fontSize: "0.85rem", fontWeight: 700, color: theme.primary, marginBottom: "16px", textTransform: "uppercase", letterSpacing: "0.05em" }}>Key Insights</div>

            {summaryItem && (
                <div style={{
                    fontSize: "0.84rem",
                    lineHeight: 1.6,
                    color: "var(--color-text-secondary)",
                    marginBottom: "12px",
                }}>
                    {summaryItem.insight}
                </div>
            )}

            <ul style={{ padding: "0 0 0 18px", margin: 0, display: "flex", flexDirection: "column", gap: "8px", listStyle: "disc" }}>
                {bulletItems.map((item, i) => {
                    const actualIndex = bulletStartIndex + i;
                    return (
                    <li
                        key={actualIndex}
                        style={{
                            color: "var(--color-text-secondary)",
                            lineHeight: 1.5,
                        }}
                    >
                        <div
                            contentEditable={editable}
                            suppressContentEditableWarning={editable}
                            onBlur={(e) => {
                                if (!editable || !onEditLine) return;
                                onEditLine(actualIndex, e.currentTarget.innerText);
                            }}
                            style={{
                                fontSize: "0.8rem",
                                fontWeight: 500,
                                color: "var(--color-text-secondary)",
                                outline: "none",
                                cursor: editable ? "text" : "default",
                            }}
                        >
                            {item.insight}
                        </div>
                    </li>
                    );
                })}
            </ul>

            {recommendationItems.length > 0 && (
                <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: `1px solid ${theme.primary}18` }}>
                    <div style={{ fontSize: "0.78rem", fontWeight: 700, color: theme.primary, marginBottom: "10px" }}>Recommendations</div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                        {recommendationItems.map((item, i) => (
                            <p key={i} style={{ margin: 0, fontSize: "0.8rem", lineHeight: 1.65, color: "var(--color-text-secondary)" }}>
                                {item.recommendation}
                            </p>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

/* ------------------------------------
   DRAG WIDGET WRAPPER
------------------------------------ */
interface WidgetStyles {
    background?: string;
    fontFamily?: string;
    fontSize?: string;
    fontWeight?: string;
    fontStyle?: string;
    textDecoration?: string;
    textAlign?: "left" | "center" | "right" | "justify";
    color?: string;
    bodyFontFamily?: string;
    bodyFontSize?: string;
    bodyFontWeight?: string;
    bodyFontStyle?: string;
    bodyTextDecoration?: string;
    bodyTextAlign?: "left" | "center" | "right" | "justify";
    bodyColor?: string;
    bodyLineHeight?: string;
}

interface DashboardShareState {
    version: number;
    projectTitle?: string;
    chartTheme?: ThemeKey;
    stylingBgColor?: string;
    widgetConfigs?: any[];
    widgetOrder?: number[];
    widgetLayouts?: Record<number, WidgetGridPosition>;
    blockStyles?: Record<number, WidgetStyles>;
    widgetHeights?: Record<number, number>;
    presentationInsightOverrides?: Record<number, string[]>;
    widgetImages?: Record<number, string>;
    slideElementLayouts?: Record<number, Record<string, {x:number,y:number,w:number,h:number}>>;
}

interface DatasetPreviewColumn {
    name: string;
    dtype: string;
}

interface DatasetPreviewState {
    jobId: string;
    filename: string;
    cleanedFilename: string;
    status: string;
    rowCount: number;
    previewRowCount: number;
    columnCount: number;
    columns: DatasetPreviewColumn[];
    rows: Record<string, string>[];
}

type WidgetSizeValue = number | "narrow" | "medium" | "full";

interface WidgetGridPosition {
    x: number;
    y: number;
    w: number;
    h: number;
}

const GRID_COLUMN_COUNT = 12;
const GRID_GAP_PX = 16;
const GRID_ROW_HEIGHT_PX = 24;
const DEFAULT_WIDGET_HEIGHT_PX = 360;
const MIN_WIDGET_HEIGHT_PX = 48;

const clampNumber = (value: number, min: number, max: number): number => {
    if (Number.isNaN(value)) return min;
    if (value < min) return min;
    if (value > max) return max;
    return value;
};

const sizeToSpan = (size?: WidgetSizeValue): number => {
    if (typeof size === "number") return clampNumber(Math.round(size), 1, GRID_COLUMN_COUNT);
    if (size === "narrow") return 3;
    if (size === "medium") return 6;
    return GRID_COLUMN_COUNT;
};

const coerceWidgetSize = (value: any): WidgetSizeValue | null => {
    if (typeof value === "number" && Number.isFinite(value)) {
        return clampNumber(Math.round(value), 1, GRID_COLUMN_COUNT);
    }
    if (value === "narrow" || value === "medium" || value === "full") {
        return value;
    }
    return null;
};

const getWidgetTypeName = (widget: any): string => String(widget?.type || "").toLowerCase();
const getDynamicChartSubtype = (widget: any): string => String(widget?.payload?.chartType || "").toLowerCase();

const isMetricWidgetType = (widget: any): boolean => {
    const widgetType = getWidgetTypeName(widget);
    if (widgetType === "kpi_card" || widgetType === "regional_card" || widgetType === "stat_card") {
        return true;
    }
    if (widgetType !== "dynamic_chart") {
        return false;
    }
    return getDynamicChartSubtype(widget) === "gauge";
};

const resolveInitialWidgetSize = (widget: any): WidgetSizeValue => {
    const widgetType = getWidgetTypeName(widget);
    const explicit = coerceWidgetSize(widget?.size);
    const chartSubtype = getDynamicChartSubtype(widget);

    if (widgetType === "title_widget") return "full";
    if (widgetType === "overview_text" || widgetType === "brand_insights" || widgetType === "table_customer" || widgetType === "data_table") {
        return explicit ?? "full";
    }
    if (widgetType === "insights_table") {
        return explicit && explicit !== "full" ? explicit : "medium";
    }
    if (isMetricWidgetType(widget)) {
        return explicit ?? "narrow";
    }
    if (widgetType === "dynamic_chart") {
        if (chartSubtype === "pie" || chartSubtype === "donut") {
            return explicit ?? "full";
        }
        if (chartSubtype === "matrix" || chartSubtype === "decomposition") {
            return explicit ?? "full";
        }
        if (chartSubtype === "gauge") {
            return explicit ?? "narrow";
        }
        return explicit ?? "medium";
    }
    if (widgetType === "chart_pie" || widgetType === "pie_chart" || widgetType === "donut_chart") {
        return explicit ?? "full";
    }
    if (widgetType.startsWith("chart_") || widgetType.includes("chart")) {
        return explicit ?? "medium";
    }
    if (widgetType === "visual_board") {
        return explicit ?? "full";
    }
    return explicit ?? "medium";
};

const resolveInitialWidgetHeightPx = (widget: any): number => {
    const widgetType = getWidgetTypeName(widget);
    const chartSubtype = getDynamicChartSubtype(widget);

    let target = DEFAULT_WIDGET_HEIGHT_PX;

    if (widgetType === "title_widget") target = 112;
    else if (widgetType === "overview_text") target = 220;
    else if (widgetType === "brand_insights") target = 260;
    else if (widgetType === "insights_table") target = 320;
    else if (widgetType === "table_customer" || widgetType === "data_table") target = 340;
    else if (widgetType === "new_block_placeholder" || widgetType === "text_editor" || widgetType === "image_upload" || widgetType === "visual_board") target = 240;
    else if (isMetricWidgetType(widget)) target = 156;
    else if (widgetType === "chart_stacked") target = 340;
    else if (widgetType === "dynamic_chart") {
        if (chartSubtype === "pie" || chartSubtype === "donut") target = 380;
        else if (chartSubtype === "gauge") target = 186;
        else if (chartSubtype === "matrix" || chartSubtype === "decomposition") target = 360;
        else if (chartSubtype === "waterfall" || chartSubtype === "ribbon" || chartSubtype === "map" || chartSubtype === "scatter") target = 330;
        else if (chartSubtype === "funnel" || chartSubtype === "treemap") target = 320;
        else target = 310;
    } else if (widgetType === "chart_pie" || widgetType === "pie_chart" || widgetType === "donut_chart") {
        target = 380;
    } else if (widgetType === "chart_product_bar" || widgetType === "chart_category" || widgetType === "chart_price" || widgetType === "bar_chart" || widgetType === "line_chart" || widgetType === "area_chart" || widgetType === "scatter_plot") {
        target = 310;
    }

    return Math.max(120, Math.round(target));
};

const buildInitialWidgetHeights = (widgets: any[]): Record<number, number> => {
    return Object.fromEntries(
        (Array.isArray(widgets) ? widgets : [])
            .filter((widget) => widget && typeof widget.id === "number")
            .map((widget) => [widget.id, resolveInitialWidgetHeightPx(widget)])
    ) as Record<number, number>;
};

const rowsToPixels = (rows: number): number => {
    const safeRows = Math.max(1, Math.round(rows));
    return (safeRows * GRID_ROW_HEIGHT_PX) + ((safeRows - 1) * GRID_GAP_PX);
};

const pixelsToRows = (heightPx: number): number => {
    const safeHeight = Math.max(MIN_WIDGET_HEIGHT_PX, Math.round(heightPx));
    const rowUnit = GRID_ROW_HEIGHT_PX + GRID_GAP_PX;
    return Math.max(1, Math.round((safeHeight + GRID_GAP_PX) / rowUnit));
};

const positionsOverlap = (a: WidgetGridPosition, b: WidgetGridPosition): boolean => {
    const noHorizontalOverlap = a.x + a.w <= b.x || b.x + b.w <= a.x;
    const noVerticalOverlap = a.y + a.h <= b.y || b.y + b.h <= a.y;
    return !(noHorizontalOverlap || noVerticalOverlap);
};

const hasGridCollision = (
    candidate: WidgetGridPosition,
    layoutMap: Record<number, WidgetGridPosition>,
    ignoreId?: number
): boolean => {
    return Object.entries(layoutMap).some(([rawId, placed]) => {
        const id = Number(rawId);
        if (ignoreId !== undefined && id === ignoreId) return false;
        return positionsOverlap(candidate, placed);
    });
};

const findFirstFitPosition = (
    layoutMap: Record<number, WidgetGridPosition>,
    width: number,
    height: number,
    startY = 0,
    ignoreId?: number
): Pick<WidgetGridPosition, "x" | "y"> => {
    const maxStartX = Math.max(0, GRID_COLUMN_COUNT - width);
    for (let y = Math.max(0, startY); y < 5000; y += 1) {
        for (let x = 0; x <= maxStartX; x += 1) {
            const candidate: WidgetGridPosition = { x, y, w: width, h: height };
            if (!hasGridCollision(candidate, layoutMap, ignoreId)) {
                const state = { x, y };
                return state;
            }
        }
    }
    const state = { x: 0, y: 0 };
    return state;
};

const normalizeWidgetLayoutMap = (
    layoutMap: Record<number, WidgetGridPosition>,
    orderedIds: number[],
    pinnedId?: number | null
): { layoutMap: Record<number, WidgetGridPosition>; orderedIds: number[] } => {
    const inOrder = orderedIds.filter((id) => Boolean(layoutMap[id]));
    const missing = Object.keys(layoutMap)
        .map((raw) => Number(raw))
        .filter((id) => !inOrder.includes(id));
    const allIds = [...inOrder, ...missing];

    const normalized: Record<number, WidgetGridPosition> = {};

    for (const id of allIds) {
        const incoming = layoutMap[id];
        if (!incoming) continue;

        const safeW = clampNumber(Math.round(incoming.w || 1), 1, GRID_COLUMN_COUNT);
        const safeH = Math.max(1, Math.round(incoming.h || 1));
        let safeX = clampNumber(Math.round(incoming.x || 0), 0, GRID_COLUMN_COUNT - safeW);
        let safeY = Math.max(0, Math.round(incoming.y || 0));

        while (hasGridCollision({ x: safeX, y: safeY, w: safeW, h: safeH }, normalized)) {
            safeY += 1;
        }

        const canCompact = pinnedId === undefined || pinnedId === null || id !== pinnedId;
        if (canCompact) {
            while (
                safeY > 0 &&
                !hasGridCollision({ x: safeX, y: safeY - 1, w: safeW, h: safeH }, normalized)
            ) {
                safeY -= 1;
            }
        }

        normalized[id] = { x: safeX, y: safeY, w: safeW, h: safeH };
    }

    const compactOrder = Object.keys(normalized)
        .map((raw) => Number(raw))
        .sort((a, b) => {
            const first = normalized[a];
            const second = normalized[b];
            if (first.y !== second.y) return first.y - second.y;
            if (first.x !== second.x) return first.x - second.x;
            return a - b;
        });

    const state = { layoutMap: normalized, orderedIds: compactOrder };
    return state;
};

const buildLayoutFromWidgets = (
    widgets: Array<{ id: number; size?: WidgetSizeValue }>,
    order: number[],
    widgetHeights: Record<number, number>
): Record<number, WidgetGridPosition> => {
    const widgetById = new Map(widgets.map((widget) => [widget.id, widget]));
    const seed: Record<number, WidgetGridPosition> = {};

    for (const id of order) {
        const widget = widgetById.get(id);
        if (!widget) continue;

        const width = sizeToSpan(widget.size);
        const rows = pixelsToRows(widgetHeights[id] ?? DEFAULT_WIDGET_HEIGHT_PX);
        const slot = findFirstFitPosition(seed, width, rows, 0);
        seed[id] = { x: slot.x, y: slot.y, w: width, h: rows };
    }

    return normalizeWidgetLayoutMap(seed, order).layoutMap;
};

const buildWidgetHeightsFromLayout = (
    layoutMap: Record<number, WidgetGridPosition>
): Record<number, number> => {
    const next: Record<number, number> = {};
    for (const [rawId, layout] of Object.entries(layoutMap)) {
        next[Number(rawId)] = rowsToPixels(layout.h);
    }
    return next;
};

function getDefaultWidgetTypography(widgetType: string): WidgetStyles {
    const base: WidgetStyles = {
        fontFamily: "Inter, sans-serif",
        fontSize: "1.2rem",
        fontWeight: "700",
        fontStyle: "normal",
        textDecoration: "none",
        textAlign: "left",
        color: "var(--color-text-primary)",
        bodyFontFamily: "Inter, sans-serif",
        bodyFontSize: "0.95rem",
        bodyFontWeight: "400",
        bodyFontStyle: "normal",
        bodyTextDecoration: "none",
        bodyTextAlign: "left",
        bodyColor: "var(--color-text-secondary)",
        bodyLineHeight: "1.7",
    };

    if (widgetType === "title_widget") {
        return {
            ...base,
            background: "theme-primary",
            color: "#ffffff",
            textAlign: "center" as const,
            fontSize: "2.2rem",
            fontWeight: "800",
            bodyColor: "#ffffff",
        };
    }

    if (widgetType === "insights_table") {
        const state = {
            ...base,
            bodyColor: "var(--color-text-primary)",
        };
        return state;
    }

    return base;
}

function Widget({ id, title, subtitle, explanation, onDragStart, onDragEnd, onDelete, onEditTitle, onEditSubtitle, onEditExplanation, layout = "Blocks", isSelected, onClick, customStyles, size = "full", themeColor, hideHeader = false, widgetHeight = 360, onHeightChange, onWidthChange, onResizeStart, onResizeEnd, onAddAbove, gridPlacement, isDragging, isDragTarget, children }: {
    id: number; title: string; subtitle?: string; explanation?: string;
    onDragStart: (event: React.DragEvent<HTMLDivElement>) => void; onDragEnd?: () => void; onDelete?: () => void; 
    onEditTitle?: (newTitle: string) => void; onEditSubtitle?: (newText: string) => void; onEditExplanation?: (newText: string) => void;
    layout?: string; isSelected?: boolean; onClick?: () => void; customStyles?: WidgetStyles; size?: number | "narrow" | "medium" | "full"; themeColor: string; hideHeader?: boolean;
    widgetHeight?: number; onHeightChange?: (h: number) => void;
    onAddAbove?: () => void;
    onWidthChange?: (size: number | "narrow" | "medium" | "full") => void;
    onResizeStart?: () => void; onResizeEnd?: () => void;
    gridPlacement?: WidgetGridPosition;
    isDragging?: boolean;
    isDragTarget?: boolean;
    children: React.ReactNode;
}) {
    const [over, setOver] = useState(false);
    const [expanded, setExpanded] = useState(true);
    const [isEditingTitle, setIsEditingTitle] = useState(false);
    const [titleVal, setTitleVal] = useState(title);
    
    const [isEditingSub, setIsEditingSub] = useState(false);
    const [subVal, setSubVal] = useState(subtitle || "");

    const [isEditingExpl, setIsEditingExpl] = useState(false);
    const [explVal, setExplVal] = useState(explanation || "");

    const [isHovered, setIsHovered] = useState(false);

    // Resize state ? height is pixel-perfect, width maps to grid snaps
    const cardRef = useRef<HTMLDivElement>(null);
    const resizeRef = useRef<{ startX: number; startY: number; startW: number; startH: number; dir: string; startCols: number } | null>(null);

    const startResize = (e: React.MouseEvent, dir: string) => {
        e.preventDefault();
        e.stopPropagation();
        if (onResizeStart) onResizeStart();
        const rect = cardRef.current!.getBoundingClientRect();
        let startCols = typeof size === 'number' ? size : size === "narrow" ? 3 : size === "medium" ? 6 : 12;

        resizeRef.current = { startX: e.clientX, startY: e.clientY, startW: rect.width, startH: rect.height, dir, startCols };
        document.body.style.userSelect = 'none';
        
        const cursors: Record<string, string> = {
            'top': 'ns-resize', 'bottom': 'ns-resize',
            'left': 'ew-resize', 'right': 'ew-resize',
            'top-left': 'nwse-resize', 'bottom-right': 'nwse-resize',
            'top-right': 'nesw-resize', 'bottom-left': 'nesw-resize',
            'corner': 'nwse-resize'
        };
        document.body.style.cursor = cursors[dir] || 'default';
        
        let currentSize = size as number | string; // Tracks emitted size to avoid stale closure during continuous drag
        
        const onMove = (ev: MouseEvent) => {
            if (!resizeRef.current) return;
            const { startX, startY, startW, startH, dir: d, startCols } = resizeRef.current;
            const dx = ev.clientX - startX, dy = ev.clientY - startY;
            
            // Width snaps to granular 1-12 columns boundaries
            if ((d.includes('right') || d.includes('left') || d === 'corner') && onWidthChange) {
                const diffX = d.includes('left') ? -dx : dx;
                const targetPixelW = startW + diffX;
                const colW = startW / startCols;
                let targetSpan = Math.round(targetPixelW / colW);
                if (targetSpan < 1) targetSpan = 1;
                if (targetSpan > GRID_COLUMN_COUNT) targetSpan = GRID_COLUMN_COUNT;
                
                if (targetSpan !== currentSize) {
                    onWidthChange(targetSpan);
                    currentSize = targetSpan;
                }
            }
            
            // Height is shared with parent so row neighbors auto-stretch
            if ((d.includes('bottom') || d.includes('top') || d === 'corner') && onHeightChange) {
                const diffY = d.includes('top') ? -dy : dy;
                onHeightChange(Math.max(MIN_WIDGET_HEIGHT_PX, startH + diffY));
            }
        };
        const onUp = () => {
            resizeRef.current = null;
            document.body.style.userSelect = '';
            document.body.style.cursor = '';
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
            if (onResizeEnd) onResizeEnd();
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    };

    useEffect(() => { setTitleVal(title); }, [title]);
    useEffect(() => { setSubVal(subtitle || ""); }, [subtitle]);
    useEffect(() => { setExplVal(explanation || ""); }, [explanation]);

    const isSeamless = layout === "Seamless";
    const isPaper = layout === "Paper";

    // Default backgrounds
    const defaultBg = (isSeamless || isPaper) ? "transparent" : "var(--color-surface)";
    let bg = customStyles?.background || defaultBg;
    if (bg === "theme-primary") {
        bg = themeColor;
    }

    // Apply custom typography styles or fallback to defaults
    const headerFontFamily = customStyles?.fontFamily || "inherit";
    const headerFontSize = customStyles?.fontSize || "1rem";
    const headerFontWeight = customStyles?.fontWeight || 700;
    const headerFontStyle = customStyles?.fontStyle || "normal";
    const headerTextDecoration = customStyles?.textDecoration || "none";
    const headerTextAlign = customStyles?.textAlign || "left";
    const headerColor = customStyles?.color || "var(--color-text-primary)";
    const hasVisibleHeader = !hideHeader && Boolean(title || subtitle || isEditingTitle);

    return (
        <div 
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
            style={{
                position: "relative",
                "--widget-span": typeof size === 'number' ? size : size === "narrow" ? 3 : size === "medium" ? 6 : 12,
                gridColumnStart: gridPlacement ? gridPlacement.x + 1 : undefined,
                gridColumnEnd: gridPlacement ? `span ${gridPlacement.w}` : undefined,
                gridRowStart: gridPlacement ? gridPlacement.y + 1 : undefined,
                gridRowEnd: gridPlacement ? `span ${gridPlacement.h}` : undefined,
                display: "flex", flexDirection: "column",
                opacity: isDragging ? 0.35 : 1,
                zIndex: isDragging ? 80 : isSelected ? 55 : 1,
                overflow: "visible",
            } as React.CSSProperties}
            className="dashboard-widget">

            {/* -- Plus button (left edge) -- */}
            <div style={{ position: "absolute", left: -28, top: "50%", transform: "translateY(-50%)", zIndex: 60, opacity: isHovered ? 1 : 0, transition: "opacity 0.2s" }}>
                <button
                    onClick={(e) => { e.stopPropagation(); onAddAbove?.(); }}
                    title="Insert widget above"
                    style={{
                        width: 22, height: 22, borderRadius: "50%",
                        background: "var(--color-surface)",
                        border: "2px solid rgba(124,58,237,0.4)",
                        color: "#7C3AED",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                        fontSize: "16px", fontWeight: 700, lineHeight: 1,
                        boxShadow: "0 2px 8px rgba(124,58,237,0.2)", transition: "all 0.15s",
                        padding: 0,
                    }}
                    onMouseEnter={e => { e.currentTarget.style.background = "#7C3AED"; e.currentTarget.style.color = "#fff"; }}
                    onMouseLeave={e => { e.currentTarget.style.background = "var(--color-surface)"; e.currentTarget.style.color = "#7C3AED"; }}
                >+</button>
            </div>

            {/* Main Widget Card */}
            <div
                ref={cardRef}
                onDragOver={e => { e.preventDefault(); setOver(true); }}
                onDragLeave={() => setOver(false)}
                onClick={onClick}
                style={{
                    background: bg, borderRadius: "14px", flex: 1,
                    border: isSelected
                        ? "2px solid #7C3AED"
                        : isDragTarget
                            ? "2px dashed #7C3AED"
                            : over
                                ? "2px dashed #7C3AED"
                                : (isSeamless || isPaper)
                                    ? "1px solid transparent"
                                    : "1px solid var(--color-border)",
                    boxShadow: isSelected
                        ? "0 0 0 4px rgba(124,58,237,0.15)"
                        : isDragTarget
                            ? "0 0 0 3px rgba(124,58,237,0.12)"
                            : over
                                ? "0 0 0 3px rgba(124,58,237,0.1)"
                                : (isSeamless || isPaper)
                                    ? "none"
                                    : "0 1px 3px rgba(0,0,0,0.06)",
                    transition: "border 0.15s, box-shadow 0.15s",
                    overflow: "visible",
                    cursor: onClick ? "pointer" : "default",
                    display: "flex", flexDirection: "column",
                    height: widgetHeight + "px",
                    position: "relative",
                }}>
                
                {/* Top-center drag handle */}
                {isSelected && (
                    <div style={{
                        position: "absolute", top: 0, left: "50%", transform: "translateX(-50%)",
                        zIndex: 51, display: "flex", alignItems: "center", justifyContent: "center",
                        paddingTop: "4px",
                    }}>
                        <div
                            title="Drag to move"
                            draggable
                            onDragStart={(e) => { e.stopPropagation(); onDragStart(e); }}
                            onDragEnd={() => { if (onDragEnd) onDragEnd(); }}
                            style={{
                                cursor: "grab",
                                background: "rgba(124,58,237,0.18)",
                                backdropFilter: "blur(4px)",
                                borderRadius: "999px",
                                padding: "4px 14px",
                                display: "flex", alignItems: "center", gap: "3px",
                                boxShadow: "0 2px 8px rgba(124,58,237,0.15)",
                                border: "1px solid rgba(124,58,237,0.25)",
                            }}
                        >
                            <svg width="18" height="8" viewBox="0 0 24 10" fill="none">
                                <circle cx="5"  cy="2.5" r="1.8" fill="#7C3AED" opacity="0.7"/>
                                <circle cx="12" cy="2.5" r="1.8" fill="#7C3AED" opacity="0.7"/>
                                <circle cx="19" cy="2.5" r="1.8" fill="#7C3AED" opacity="0.7"/>
                                <circle cx="5"  cy="7.5" r="1.8" fill="#7C3AED" opacity="0.7"/>
                                <circle cx="12" cy="7.5" r="1.8" fill="#7C3AED" opacity="0.7"/>
                                <circle cx="19" cy="7.5" r="1.8" fill="#7C3AED" opacity="0.7"/>
                            </svg>
                        </div>
                    </div>
                )}

                {/* Bottom-right action buttons */}
                {isSelected && (
                    <div style={{
                        position: "absolute", bottom: "10px", right: "12px",
                        display: "flex", gap: "6px", alignItems: "center", zIndex: 50,
                        background: "rgba(255,255,255,0.85)", borderRadius: "10px", padding: "3px 4px",
                        backdropFilter: "blur(6px)",
                        boxShadow: "0 4px 16px rgba(0,0,0,0.10)",
                        border: "1px solid rgba(124,58,237,0.12)",
                    }}>
                        {(title || onEditTitle) && (
                            <button onClick={(e) => { e.stopPropagation(); setIsEditingTitle(true); }} title="Rename"
                                style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", width: "30px", height: "30px", cursor: "pointer", color: "var(--color-text-secondary)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 8px rgba(0,0,0,0.05)", transition: "all 0.15s" }}
                                onMouseEnter={e => { e.currentTarget.style.borderColor = "#7C3AED"; e.currentTarget.style.color = "#7C3AED"; }}
                                onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                            </button>
                        )}
                        {onDelete && (
                            <button onClick={(e) => { e.stopPropagation(); onDelete(); }} title="Delete Widget"
                                style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", width: "30px", height: "30px", cursor: "pointer", color: "var(--color-text-secondary)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 8px rgba(0,0,0,0.05)", transition: "all 0.15s" }}
                                onMouseEnter={e => { e.currentTarget.style.borderColor = "#EF4444"; e.currentTarget.style.color = "#EF4444"; }}
                                onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}>
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                            </button>
                        )}
                        <button onClick={(e) => { e.stopPropagation(); setExpanded(ex => !ex); }} title={expanded ? "Collapse" : "Expand"}
                            style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", width: "30px", height: "30px", cursor: "pointer", color: "var(--color-text-secondary)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 2px 8px rgba(0,0,0,0.05)", transition: "all 0.15s" }}
                            onMouseEnter={e => { e.currentTarget.style.borderColor = "#7C3AED"; e.currentTarget.style.color = "#7C3AED"; }}
                            onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; }}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                                style={{ transform: expanded ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform 0.2s" }}>
                                <polyline points="6 9 12 15 18 9" />
                            </svg>
                        </button>
                    </div>
                )}

                {/* Card header */}
                {hasVisibleHeader && (
                <div style={{ padding: "16px 20px 0", display: "flex", alignItems: "flex-start", justifyContent: "space-between", position: "relative" }}>
                <div style={{ flex: 1, paddingRight: isSelected ? "150px" : "16px" }}>
                    {isEditingTitle ? (
                        <input
                            autoFocus
                            value={titleVal}
                            onChange={(e) => setTitleVal(e.target.value)}
                            onBlur={() => { setIsEditingTitle(false); if (onEditTitle && titleVal.trim()) onEditTitle(titleVal.trim()); }}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") { setIsEditingTitle(false); if (onEditTitle && titleVal.trim()) onEditTitle(titleVal.trim()); }
                                if (e.key === "Escape") { setIsEditingTitle(false); setTitleVal(title); }
                            }}
                            style={{
                                width: "100%", fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)",
                                background: "var(--color-subtle)", border: "1px solid #7C3AED", borderRadius: "6px",
                                padding: "2px 6px", outline: "none", marginBottom: "4px"
                            }}
                        />
                    ) : (
                        <h3 onDoubleClick={() => setIsEditingTitle(true)} title="Double-click to rename" style={{
                            fontSize: headerFontSize, fontWeight: headerFontWeight, fontFamily: headerFontFamily,
                            fontStyle: headerFontStyle, textDecoration: headerTextDecoration, textAlign: headerTextAlign,
                            color: headerColor, margin: 0, cursor: "text"
                        }}>{title}</h3>
                    )}
                    
                    {/* Subtitle */}
                    {(subtitle || onEditSubtitle) && (
                        isEditingSub ? (
                            <input
                                autoFocus
                                value={subVal}
                                onChange={(e) => setSubVal(e.target.value)}
                                onBlur={() => { setIsEditingSub(false); if (onEditSubtitle) onEditSubtitle(subVal.trim()); }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") { setIsEditingSub(false); if (onEditSubtitle) onEditSubtitle(subVal.trim()); }
                                    if (e.key === "Escape") { setIsEditingSub(false); setSubVal(subtitle || ""); }
                                }}
                                style={{
                                    width: "100%", fontSize: "0.74rem", color: "var(--color-text-primary)",
                                    background: "var(--color-subtle)", border: "1px solid #7C3AED", borderRadius: "4px",
                                    padding: "2px 4px", outline: "none", marginTop: "4px"
                                }}
                            />
                        ) : (
                            <p onDoubleClick={() => setIsEditingSub(true)} title="Double-click to edit subtitle"
                                style={{ fontSize: "0.74rem", color: "var(--color-text-muted)", margin: "4px 0 0", cursor: "text", minHeight: "14px" }}>
                                {subtitle}
                            </p>
                        )
                    )}
                </div>
            </div>
            )}

            {/* Chart Container */}
            {expanded && (
                <div style={{
                    padding: isSeamless ? "0" : hasVisibleHeader ? "16px 20px 0" : "4px 14px 0",
                    width: "100%",
                    display: "flex",
                    flex: 1,
                    flexDirection: "column",
                    minHeight: 0,
                    overflow: "auto",
                    position: "relative",
                    zIndex: 1,
                }}
                className="widget-scrollable"
                >
                    <div className="widget-scrollable" style={{ flex: 1, width: "100%", minHeight: 0, position: "relative", zIndex: 1 }}>
                        {children}
                    </div>
                </div>
            )}

            {/* -- Invisible Resizing Edges & Corners -- */}
            {isSelected && (
                <>
                    {/* Edges */}
                    <div onMouseDown={(e) => startResize(e, 'top')} style={{ position: 'absolute', top: -4, left: 12, right: 12, height: 8, cursor: 'ns-resize', zIndex: 55 }} />
                    <div onMouseDown={(e) => startResize(e, 'bottom')} style={{ position: 'absolute', bottom: -4, left: 12, right: 12, height: 8, cursor: 'ns-resize', zIndex: 55 }} />
                    <div onMouseDown={(e) => startResize(e, 'left')} style={{ position: 'absolute', left: -4, top: 12, bottom: 12, width: 8, cursor: 'ew-resize', zIndex: 55 }} />
                    <div onMouseDown={(e) => startResize(e, 'right')} style={{ position: 'absolute', right: -4, top: 12, bottom: 12, width: 8, cursor: 'ew-resize', zIndex: 55 }} />
                    
                    {/* Corners */}
                    <div onMouseDown={(e) => startResize(e, 'top-left')} style={{ position: 'absolute', top: -6, left: -6, width: 14, height: 14, cursor: 'nwse-resize', zIndex: 56 }} />
                    <div onMouseDown={(e) => startResize(e, 'top-right')} style={{ position: 'absolute', top: -6, right: -6, width: 14, height: 14, cursor: 'nesw-resize', zIndex: 56 }} />
                    <div onMouseDown={(e) => startResize(e, 'bottom-left')} style={{ position: 'absolute', bottom: -6, left: -6, width: 14, height: 14, cursor: 'nesw-resize', zIndex: 56 }} />
                    <div onMouseDown={(e) => startResize(e, 'bottom-right')} style={{ position: 'absolute', bottom: -6, right: -6, width: 14, height: 14, cursor: 'nwse-resize', zIndex: 56 }} />
                    
                    {/* Visual handles overlay to show it's currently selected, using pointer-events none so they don't block the invisible precise hitboxes */}
                    <div style={{
                        position: 'absolute', top: '50%', right: -6, transform: 'translateY(-50%)',
                        width: 12, height: 40, zIndex: 54, pointerEvents: "none",
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        borderRadius: 6, background: 'rgba(124,58,237,0.15)',
                        border: '1px solid rgba(124,58,237,0.35)', backdropFilter: 'blur(4px)',
                    }}>
                        <svg width="5" height="18" viewBox="0 0 5 24" fill="none">
                            <line x1="1.5" y1="2" x2="1.5" y2="22" stroke="#7C3AED" strokeWidth="1.5" strokeLinecap="round"/>
                            <line x1="3.5" y1="2" x2="3.5" y2="22" stroke="#7C3AED" strokeWidth="1.5" strokeLinecap="round"/>
                        </svg>
                    </div>
                </>
            )}

            {/* -- Corner resize handle (bottom-right) -- */}
            {isSelected && (
                <div
                    onMouseDown={(e) => startResize(e, 'corner')}
                    style={{
                        position: 'absolute', bottom: -7, right: -7,
                        width: 16, height: 16, cursor: 'se-resize', zIndex: 56,
                        background: '#7C3AED',
                        borderRadius: '50%',
                        boxShadow: '0 2px 8px rgba(124,58,237,0.4)',
                        border: '2px solid #fff',
                    }}
                />
            )}

            </div>
        </div>
    );
}

/* ------------------------------------
   QUICK ACTION BUTTON
------------------------------------ */
function QuickBtn({ icon, label, onClick }: { icon: string; label: string; onClick?: () => void }) {
    return (
        <button onClick={onClick} style={{
            display: "flex", alignItems: "center", gap: "6px", padding: "7px 10px",
            borderRadius: "8px", border: "1px solid var(--color-border)",
            background: "var(--color-subtle)", color: "var(--color-text-secondary)",
            fontSize: "0.78rem", cursor: "pointer", width: "100%", textAlign: "left",
            transition: "all 0.15s",
        }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = "#7C3AED"; e.currentTarget.style.color = "#7C3AED"; e.currentTarget.style.background = "rgba(124,58,237,0.06)"; }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; e.currentTarget.style.background = "var(--color-subtle)"; }}>
            <span style={{ fontSize: "0.9rem" }}>{icon}</span>{label}
        </button>
    );
}

function DashboardCanvasSkeleton() {
    const cardBase: React.CSSProperties = {
        position: "relative",
        overflow: "hidden",
        borderRadius: "18px",
        background: "rgba(255,255,255,0.82)",
        border: "1px solid rgba(148,163,184,0.24)",
        boxShadow: "0 12px 28px rgba(15,23,42,0.07)",
        backdropFilter: "blur(14px)",
        pointerEvents: "none",
    };

    const shimmerLayer: React.CSSProperties = {
        position: "absolute",
        inset: 0,
        background: "linear-gradient(120deg, transparent 0%, rgba(124,58,237,0.05) 34%, rgba(255,255,255,0.45) 50%, rgba(56,189,248,0.08) 66%, transparent 100%)",
        backgroundSize: "220% 100%",
        animation: "shimmer 1.8s linear infinite",
        pointerEvents: "none",
    };

    const skeletonLine = (width: string, height = 12, opacity = 1) => (
        <div style={{
            width,
            height,
            borderRadius: 999,
            opacity,
            background: "linear-gradient(90deg, rgba(124,58,237,0.12), rgba(124,58,237,0.26), rgba(56,189,248,0.18))",
            backgroundSize: "220% 100%",
            animation: "shimmer 1.8s linear infinite",
        }} />
    );

    const panels = [
        {
            key: "hero",
            gridColumn: "1 / -1",
            height: 132,
            render: () => (
                <>
                    {skeletonLine("38%", 20, 0.95)}
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                        {skeletonLine("68%", 12, 0.7)}
                        {skeletonLine("54%", 12, 0.5)}
                    </div>
                    <div style={{ display: "flex", gap: "10px" }}>
                        {skeletonLine("92px", 28, 0.6)}
                        {skeletonLine("118px", 28, 0.45)}
                    </div>
                </>
            ),
        },
        {
            key: "metric-1",
            gridColumn: "span 4",
            height: 176,
            render: () => (
                <>
                    {skeletonLine("34%", 12, 0.7)}
                    {skeletonLine("52%", 30, 0.9)}
                    {skeletonLine("78%", 12, 0.5)}
                </>
            ),
        },
        {
            key: "metric-2",
            gridColumn: "span 4",
            height: 176,
            render: () => (
                <>
                    {skeletonLine("30%", 12, 0.7)}
                    {skeletonLine("46%", 30, 0.9)}
                    {skeletonLine("64%", 12, 0.5)}
                </>
            ),
        },
        {
            key: "metric-3",
            gridColumn: "span 4",
            height: 176,
            render: () => (
                <>
                    {skeletonLine("36%", 12, 0.7)}
                    {skeletonLine("54%", 30, 0.9)}
                    {skeletonLine("70%", 12, 0.5)}
                </>
            ),
        },
        {
            key: "chart",
            gridColumn: "span 8",
            height: 320,
            render: () => (
                <>
                    {skeletonLine("32%", 14, 0.65)}
                    <div style={{ display: "flex", alignItems: "flex-end", gap: "10px", flex: 1, minHeight: 0, paddingTop: "8px" }}>
                        {[30, 52, 68, 44, 78, 58].map((height, index) => (
                            <div
                                key={`chart-bar-${index}`}
                                style={{
                                    flex: 1,
                                    height: `${height}%`,
                                    borderRadius: "12px 12px 6px 6px",
                                    background: "linear-gradient(180deg, rgba(124,58,237,0.26), rgba(56,189,248,0.18))",
                                    backgroundSize: "220% 100%",
                                    animation: "shimmer 1.8s linear infinite",
                                }}
                            />
                        ))}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                        {skeletonLine("20%", 10, 0.42)}
                        {skeletonLine("20%", 10, 0.42)}
                        {skeletonLine("20%", 10, 0.42)}
                    </div>
                </>
            ),
        },
        {
            key: "insights",
            gridColumn: "span 4",
            height: 320,
            render: () => (
                <>
                    {skeletonLine("42%", 14, 0.65)}
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                        {skeletonLine("88%", 12, 0.55)}
                        {skeletonLine("78%", 12, 0.46)}
                        {skeletonLine("84%", 12, 0.46)}
                        {skeletonLine("64%", 12, 0.46)}
                    </div>
                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                        {skeletonLine("92px", 28, 0.55)}
                        {skeletonLine("112px", 28, 0.38)}
                    </div>
                </>
            ),
        },
        {
            key: "table",
            gridColumn: "1 / -1",
            height: 260,
            render: () => (
                <>
                    {skeletonLine("28%", 14, 0.65)}
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px", flex: 1, minHeight: 0 }}>
                        {Array.from({ length: 4 }).map((_, index) => (
                            <div key={`table-row-${index}`} style={{ display: "grid", gridTemplateColumns: "1.2fr 0.7fr 0.6fr 0.7fr", gap: "10px" }}>
                                {skeletonLine("100%", 12, 0.5)}
                                {skeletonLine("100%", 12, 0.4)}
                                {skeletonLine("100%", 12, 0.35)}
                                {skeletonLine("100%", 12, 0.45)}
                            </div>
                        ))}
                    </div>
                </>
            ),
        },
    ];

    return (
        <>
            {panels.map((panel) => (
                <div
                    key={panel.key}
                    style={{
                        ...cardBase,
                        gridColumn: panel.gridColumn,
                        gridRowEnd: `span ${pixelsToRows(panel.height)}`,
                        minHeight: `${panel.height}px`,
                    }}
                >
                    <div style={shimmerLayer} />
                    <div style={{ position: "relative", zIndex: 1, height: "100%", padding: "20px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: "14px" }}>
                        {panel.render()}
                    </div>
                </div>
            ))}
        </>
    );
}

function DatasetPreviewSkeleton() {
    const cardStyle: React.CSSProperties = {
        position: "relative",
        overflow: "hidden",
        borderRadius: "18px",
        background: "rgba(255,255,255,0.88)",
        border: "1px solid rgba(148,163,184,0.24)",
        boxShadow: "0 12px 28px rgba(15,23,42,0.07)",
        backdropFilter: "blur(14px)",
    };

    const shimmer = (width: string, height = 12) => (
        <div style={{
            width,
            height,
            borderRadius: 999,
            background: "linear-gradient(90deg, rgba(124,58,237,0.12), rgba(124,58,237,0.28), rgba(56,189,248,0.16))",
            backgroundSize: "220% 100%",
            animation: "shimmer 1.8s linear infinite",
        }} />
    );

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "12px" }}>
                {Array.from({ length: 4 }).map((_, index) => (
                    <div key={`preview-stat-${index}`} style={cardStyle}>
                        <div style={{ padding: "18px", display: "flex", flexDirection: "column", gap: "12px" }}>
                            {shimmer("36%", 12)}
                            {shimmer(index === 0 ? "52%" : index === 1 ? "42%" : index === 2 ? "60%" : "45%", 26)}
                            {shimmer("68%", 10)}
                        </div>
                        <div style={{ position: "absolute", inset: 0, background: "linear-gradient(120deg, transparent 0%, rgba(255,255,255,0.45) 50%, transparent 100%)", backgroundSize: "220% 100%", animation: "shimmer 1.8s linear infinite" }} />
                    </div>
                ))}
            </div>

            <div style={cardStyle}>
                <div style={{ padding: "18px 18px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    {shimmer("28%", 14)}
                    {shimmer("42%", 12)}
                </div>
                <div style={{ overflow: "auto", padding: "0 18px 18px" }}>
                    <div style={{ minWidth: "960px" }}>
                        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "10px", marginBottom: "12px" }}>
                            {Array.from({ length: 7 }).map((_, index) => <div key={`preview-head-${index}`} style={{ height: "14px", borderRadius: 999, background: "rgba(148,163,184,0.2)", animation: "pulse 1.8s ease-in-out infinite" }} />)}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                            {Array.from({ length: 8 }).map((_, rowIndex) => (
                                <div key={`preview-row-${rowIndex}`} style={{ display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))", gap: "10px" }}>
                                    {Array.from({ length: 7 }).map((_, cellIndex) => (
                                        <div key={`preview-cell-${rowIndex}-${cellIndex}`} style={{ height: "12px", borderRadius: 999, background: cellIndex === 0 ? "rgba(124,58,237,0.14)" : "rgba(148,163,184,0.18)", animation: "pulse 1.8s ease-in-out infinite" }} />
                                    ))}
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function DatasetPreviewPanel({
    preview,
    loading,
    error,
    onRetry,
}: {
    preview: DatasetPreviewState | null;
    loading: boolean;
    error: string | null;
    onRetry?: () => void;
}) {
    const panelStyle: React.CSSProperties = {
        position: "relative",
        overflow: "hidden",
        borderRadius: "18px",
        background: "rgba(255,255,255,0.88)",
        border: "1px solid rgba(148,163,184,0.24)",
        boxShadow: "0 12px 28px rgba(15,23,42,0.07)",
        backdropFilter: "blur(14px)",
    };

    if (loading) {
        return <DatasetPreviewSkeleton />;
    }

    if (error) {
        return (
            <div style={{ ...panelStyle, padding: "24px" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px", maxWidth: "720px" }}>
                    <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Preprocessed dataset unavailable</div>
                    <div style={{ fontSize: "0.92rem", color: "var(--color-text-secondary)", lineHeight: 1.6 }}>{error}</div>
                    {onRetry && (
                        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                            <button onClick={onRetry} style={{ padding: "10px 16px", borderRadius: "10px", border: "1px solid rgba(99,123,242,0.25)", background: "rgba(99,123,242,0.1)", color: "#637BF2", fontWeight: 600, cursor: "pointer" }}>
                                Retry preview
                            </button>
                        </div>
                    )}
                </div>
            </div>
        );
    }

    if (!preview) {
        return (
            <div style={{ ...panelStyle, padding: "24px" }}>
                <div style={{ fontSize: "0.95rem", color: "var(--color-text-secondary)" }}>No dataset preview is available yet.</div>
            </div>
        );
    }

    const totalRowsLabel = preview.rowCount > 0 ? preview.rowCount.toLocaleString() : `${preview.previewRowCount.toLocaleString()} preview rows`;
    const columnNames = preview.columns.map((column) => column.name);
    const visibleRows = preview.rows.slice(0, 30);
    const tableMinWidth = Math.max(columnNames.length * 160, 900);

    return (
        <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "12px" }}>
                {[
                    { label: "Rows", value: totalRowsLabel },
                    { label: "Columns", value: preview.columnCount.toLocaleString() },
                    { label: "Preview rows", value: preview.previewRowCount.toLocaleString() },
                    { label: "Status", value: preview.status || "completed" },
                ].map((item) => (
                    <div key={item.label} style={{ ...panelStyle, padding: "18px" }}>
                        <div style={{ fontSize: "0.72rem", color: "var(--color-text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: "8px", fontWeight: 700 }}>{item.label}</div>
                        <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "var(--color-text-primary)", wordBreak: "break-word" }}>{item.value}</div>
                    </div>
                ))}
            </div>

            <div style={panelStyle}>
                <div style={{ padding: "18px 18px 14px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "14px", flexWrap: "wrap" }}>
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                        <div style={{ fontSize: "1rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Preprocessed Dataset</div>
                        <div style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)" }}>{preview.cleanedFilename || preview.filename}</div>
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--color-text-muted)", textAlign: "right" }}>
                        Showing the first {visibleRows.length.toLocaleString()} rows from the cleaned file.
                    </div>
                </div>

                <div style={{ overflow: "auto", padding: "0 18px 18px" }}>
                    <table style={{ minWidth: `${tableMinWidth}px`, width: "100%", borderCollapse: "separate", borderSpacing: 0 }}>
                        <thead>
                            <tr>
                                {preview.columns.map((column) => (
                                    <th key={column.name} style={{ position: "sticky", top: 0, zIndex: 1, background: "rgba(248,250,252,0.96)", backdropFilter: "blur(8px)", borderBottom: "1px solid rgba(148,163,184,0.2)", padding: "12px 14px", textAlign: "left", fontSize: "0.72rem", fontWeight: 700, color: "var(--color-text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", whiteSpace: "nowrap" }}>
                                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                                            <span>{column.name}</span>
                                            <span style={{ fontWeight: 500, textTransform: "none", letterSpacing: 0, fontSize: "0.66rem", color: "var(--color-text-muted)" }}>{column.dtype}</span>
                                        </div>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {visibleRows.map((row, rowIndex) => (
                                <tr key={`preview-row-${rowIndex}`} style={{ background: rowIndex % 2 === 0 ? "rgba(248,250,252,0.72)" : "rgba(255,255,255,0.92)" }}>
                                    {preview.columns.map((column) => (
                                        <td key={`${rowIndex}-${column.name}`} style={{ borderBottom: "1px solid rgba(148,163,184,0.12)", padding: "12px 14px", fontSize: "0.85rem", color: "var(--color-text-primary)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 280 }}>
                                            {row[column.name] || ""}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}

/* ------------------------------------
   PRESENTATION DRAGGABLE ELEMENT
------------------------------------ */
function PresentationDraggable({
    id, slideIdx, layout, editMode, selected, onSelect, onLayoutChange, children
}: {
    id: string; slideIdx: number;
    layout: { x: number; y: number; w: number; h: number };
    editMode: boolean; selected: boolean;
    onSelect: () => void;
    onLayoutChange: (l: { x: number; y: number; w: number; h: number }) => void;
    children: React.ReactNode;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const dragRef = useRef<{ startX: number; startY: number; startLayout: typeof layout; mode: string } | null>(null);

    const startInteraction = (e: React.MouseEvent, mode: string) => {
        e.stopPropagation();
        if (!editMode) return;
        onSelect();
        const parent = ref.current?.parentElement;
        if (!parent) return;
        const pr = parent.getBoundingClientRect();
        const pw = pr.width;
        const ph = pr.height;
        dragRef.current = { startX: e.clientX, startY: e.clientY, startLayout: { ...layout }, mode };

        const onMove = (ev: MouseEvent) => {
            if (!dragRef.current) return;
            const dx = ((ev.clientX - dragRef.current.startX) / pw) * 100;
            const dy = ((ev.clientY - dragRef.current.startY) / ph) * 100;
            const sl = dragRef.current.startLayout;
            const m = dragRef.current.mode;
            let { x, y, w, h } = sl;

            if (m === 'move') {
                x = Math.max(0, Math.min(100 - w, sl.x + dx));
                y = Math.max(0, Math.min(100 - h, sl.y + dy));
            } else if (m === 'se') {
                w = Math.max(10, Math.min(100 - sl.x, sl.w + dx));
                h = Math.max(10, Math.min(100 - sl.y, sl.h + dy));
            } else if (m === 'sw') {
                const newW = Math.max(10, sl.w - dx);
                x = Math.max(0, sl.x + (sl.w - newW));
                w = newW;
                h = Math.max(10, Math.min(100 - sl.y, sl.h + dy));
            } else if (m === 'ne') {
                const newH = Math.max(10, sl.h - dy);
                y = Math.max(0, sl.y + (sl.h - newH));
                w = Math.max(10, Math.min(100 - sl.x, sl.w + dx));
                h = newH;
            } else if (m === 'nw') {
                const newW = Math.max(10, sl.w - dx);
                const newH = Math.max(10, sl.h - dy);
                x = Math.max(0, sl.x + (sl.w - newW));
                y = Math.max(0, sl.y + (sl.h - newH));
                w = newW; h = newH;
            }
            onLayoutChange({ x, y, w, h });
        };
        const onUp = () => {
            dragRef.current = null;
            document.removeEventListener('mousemove', onMove);
            document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
    };

    const handleStyle: React.CSSProperties = {
        position: 'absolute', width: 12, height: 12,
        background: '#7C3AED', border: '2px solid #fff',
        borderRadius: '50%', zIndex: 10,
    };

    return (
        <div
            ref={ref}
            style={{
                position: 'absolute',
                left: `${layout.x}%`, top: `${layout.y}%`,
                width: `${layout.w}%`, height: `${layout.h}%`,
                cursor: editMode ? 'move' : 'default',
                outline: editMode && selected ? '2px solid #7C3AED' : editMode ? '1px dashed rgba(124,58,237,0.35)' : 'none',
                outlineOffset: '2px',
                borderRadius: '4px',
                boxSizing: 'border-box',
                userSelect: editMode ? 'none' : 'auto',
            }}
            onMouseDown={(e) => startInteraction(e, 'move')}
            onClick={(e) => { if (editMode) { e.stopPropagation(); onSelect(); } }}
        >
            <div style={{ width: '100%', height: '100%', overflow: 'hidden' }}>
                {children}
            </div>

            {/* Resize handles ? only when selected in edit mode */}
            {editMode && selected && (
                <>
                    <div onMouseDown={(e) => startInteraction(e, 'nw')} style={{ ...handleStyle, top: -6, left: -6, cursor: 'nw-resize' }} />
                    <div onMouseDown={(e) => startInteraction(e, 'ne')} style={{ ...handleStyle, top: -6, right: -6, cursor: 'ne-resize' }} />
                    <div onMouseDown={(e) => startInteraction(e, 'sw')} style={{ ...handleStyle, bottom: -6, left: -6, cursor: 'sw-resize' }} />
                    <div onMouseDown={(e) => startInteraction(e, 'se')} style={{ ...handleStyle, bottom: -6, right: -6, cursor: 'se-resize' }} />
                </>
            )}
        </div>
    );
}

/* ------------------------------------
   MAIN PAGE
------------------------------------ */
export default function AnalysisPage() {
    const router = useRouter();
    const isGenericDashboardTitle = useCallback((value: string | null | undefined): boolean => {
        const normalized = String(value || "").trim().toLowerCase();
        return normalized === "dashboard" || normalized === "my dashboard" || normalized === "new dashboard" || normalized === "untitled" || normalized === "untitled dashboard";
    }, []);

    const getTitleFromWidgetConfigs = useCallback((widgets: any[] | null | undefined): string => {
        if (!Array.isArray(widgets)) return "";
        const titleWidget = widgets.find((widget: any) => String(widget?.type || "").toLowerCase() === "title_widget");
        const widgetTitle = typeof titleWidget?.title === "string" ? titleWidget.title.trim() : "";
        return widgetTitle;
    }, []);

    const [isReadOnly, setIsReadOnly] = useState(false);
    const { theme: appTheme, toggle } = useTheme();
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const [titleMenuOpen, setTitleMenuOpen] = useState(false);
    const [projectTitle, setProjectTitle] = useState("Dashboard");
    const [workspaceTab, setWorkspaceTab] = useState<"board" | "data" | "models">("board");
    const [isRenaming, setIsRenaming] = useState(false);
    const [renameValue, setRenameValue] = useState("");
    const [isDashboardBootstrapping, setIsDashboardBootstrapping] = useState(false);

    const handleAskAi = async () => {
        const prompt = aiPrompt.trim();
        if (!prompt) return;

        setIsAiLoading(true);
        try {
            const ok = await requestConfiguredWidget({
                scenario: prompt,
                applyServerSelection: true,
                allowAutoChartType: true,
                showErrorAlert: true,
            });
            if (ok) {
                setAiPrompt("");
            }
        } finally {
            setIsAiLoading(false);
        }
    };





    const [showQuickBlocksGallery, setShowQuickBlocksGallery] = useState(false);

    const [gallerySearch, setGallerySearch] = useState("");
    const [chartTheme, setChartTheme] = useState<ThemeKey>("corporate");

    // Presentation Mode state
    const [presentationMode, setPresentationMode] = useState(false);
    const [currentSlide, setCurrentSlide] = useState(0);
    const [presentationInsightOverrides, setPresentationInsightOverrides] = useState<Record<number, string[]>>({});
    const [presentationEditMode, setPresentationEditMode] = useState(false);
    const [slideElementLayouts, setSlideElementLayouts] = useState<Record<number, Record<string, {x:number,y:number,w:number,h:number}>>>({});
    const [selectedSlideElement, setSelectedSlideElement] = useState<string|null>(null);

    const getSlideElementLayout = useCallback((slideIdx: number, elemId: string, defaultLayout: {x:number,y:number,w:number,h:number}) => {
        return slideElementLayouts[slideIdx]?.[elemId] ?? defaultLayout;
    }, [slideElementLayouts]);

    const setSlideElementLayout = useCallback((slideIdx: number, elemId: string, layout: {x:number,y:number,w:number,h:number}) => {
        setSlideElementLayouts(prev => {
            const next = {
                ...prev,
                [slideIdx]: { ...(prev[slideIdx] || {}), [elemId]: layout }
            };
            // Persist to localStorage for cross-session survival
            try {
                const jobId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("job_id") || "" : "";
                if (jobId) {
                    localStorage.setItem(`slide_layouts_${jobId}`, JSON.stringify(next));
                }
            } catch { /* ignore storage errors */ }
            return next;
        });
    }, []);

    // Restore slideElementLayouts from localStorage on mount
    useEffect(() => {
        if (typeof window === "undefined") return;
        try {
            const jobId = new URLSearchParams(window.location.search).get("job_id") || "";
            if (!jobId) return;
            const stored = localStorage.getItem(`slide_layouts_${jobId}`);
            if (stored) {
                const parsed = JSON.parse(stored);
                if (parsed && typeof parsed === "object") {
                    setSlideElementLayouts(parsed);
                }
            }
        } catch { /* ignore parse errors */ }
    }, []);

    // Export state
    const [isExporting, setIsExporting] = useState(false);
    const [isPptExporting, setIsPptExporting] = useState(false);
    const [showExportDropdown, setShowExportDropdown] = useState(false);
    const [shareCopied, setShareCopied] = useState(false);
    const [isSharing, setIsSharing] = useState(false);

    // Dashboard generation loading state
    const [isGeneratingDashboard, setIsGeneratingDashboard] = useState(false);
    const [hasMounted, setHasMounted] = useState(false);
    const [datasetPreview, setDatasetPreview] = useState<DatasetPreviewState | null>(null);
    const [datasetPreviewLoading, setDatasetPreviewLoading] = useState(false);
    const [datasetPreviewError, setDatasetPreviewError] = useState<string | null>(null);
    const [datasetPreviewJobId, setDatasetPreviewJobId] = useState("");

    // Close export dropdown on outside click
    useEffect(() => {
        if (!showExportDropdown) return;
        const handleClick = () => setShowExportDropdown(false);
        document.addEventListener('click', handleClick);
        return () => document.removeEventListener('click', handleClick);
    }, [showExportDropdown]);

    useEffect(() => {
        if (typeof window === "undefined") return;

        const params = new URLSearchParams(window.location.search);
        const readOnlyMode = params.get("view") === "true";
        const generatingMode = params.get("generating") === "true";
        const openSavedMode = params.get("open_saved") === "true";
        const bootstrappingMode = generatingMode || openSavedMode || Boolean(params.get("share") || params.get("share_id") || params.get("job_id"));

        setIsReadOnly(readOnlyMode);
        setSidebarOpen(!readOnlyMode);
        setIsGeneratingDashboard(generatingMode);
        setIsDashboardBootstrapping(bootstrappingMode);

        if (generatingMode || openSavedMode) {
            // Prevent initial placeholder widgets from flashing before generated widgets load.
            setWidgetConfigs([]);
            setWidgetOrder([]);
            setWidgetHeights({});
            setWidgetLayouts({});
        }

        setHasMounted(true);
    }, []);

    const getCurrentJobId = useCallback(() => {
        if (typeof window === "undefined") return "";
        const urlObj = new URL(window.location.href);
        return (urlObj.searchParams.get("job_id") || "").trim();
    }, []);

    useEffect(() => {
        if (!hasMounted || typeof window === "undefined") return;

        const jobId = getCurrentJobId();
        if (!jobId) {
            setDatasetPreview(null);
            setDatasetPreviewError(null);
            setDatasetPreviewLoading(false);
            setDatasetPreviewJobId("");
            return;
        }

        if (datasetPreviewJobId === jobId && (datasetPreview || datasetPreviewError)) {
            return;
        }

        let cancelled = false;
        const loadDatasetPreview = async () => {
            setDatasetPreviewLoading(true);
            setDatasetPreviewError(null);

            try {
                const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
                const response = await fetch(`${processingApiBase}/jobs/${encodeURIComponent(jobId)}/preview`);
                const payload = await response.json().catch(() => ({} as any));

                if (!response.ok) {
                    const detail = typeof payload?.detail === "string" ? payload.detail : "Failed to load cleaned dataset preview.";
                    throw new Error(detail);
                }

                if (cancelled) return;

                const previewRows = Array.isArray(payload?.rows)
                    ? payload.rows.filter((row: any) => row && typeof row === "object")
                    : [];
                const columns = Array.isArray(payload?.columns)
                    ? payload.columns
                        .filter((column: any) => column && typeof column === "object")
                        .map((column: any) => ({
                            name: String(column.name || column.column || "Column"),
                            dtype: String(column.dtype || column.type || "text"),
                        }))
                    : [];

                setDatasetPreview({
                    jobId: String(payload?.job_id || jobId),
                    filename: String(payload?.filename || ""),
                    cleanedFilename: String(payload?.cleaned_filename || ""),
                    status: String(payload?.status || "completed"),
                    rowCount: Number(payload?.row_count || 0),
                    previewRowCount: Number(payload?.preview_row_count || previewRows.length),
                    columnCount: Number(payload?.column_count || columns.length),
                    columns,
                    rows: previewRows.map((row: any) => {
                        const nextRow: Record<string, string> = {};
                        for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
                            nextRow[String(key)] = value === null || value === undefined ? "" : String(value);
                        }
                        return nextRow;
                    }),
                });
            } catch (err) {
                if (cancelled) return;
                setDatasetPreview(null);
                setDatasetPreviewError(err instanceof Error ? err.message : "Failed to load cleaned dataset preview.");
            } finally {
                if (!cancelled) {
                    setDatasetPreviewLoading(false);
                    setDatasetPreviewJobId(jobId);
                }
            }
        };

        void loadDatasetPreview();

        return () => {
            cancelled = true;
        };
    }, [datasetPreview, datasetPreviewError, datasetPreviewJobId, getCurrentJobId, hasMounted]);

    const normalizeGeneratedWidgets = (widgets: any[]): any[] => {
        const incoming = Array.isArray(widgets) ? widgets.filter(Boolean) : [];
        if (!incoming.length) return incoming;

        // Keep only one overview + insights widget; drop legacy duplicate overview blocks.
        let seenInsights = false;
        let seenOverview = false;
        const deduped = incoming.filter((widget: any) => {
            const widgetType = String(widget?.type || "").toLowerCase();
            if (widgetType === "brand_insights") return false;
            if (widgetType === "overview_text") {
                if (seenOverview) return false;
                seenOverview = true;
                return true;
            }
            if (widgetType !== "insights_table") return true;
            if (seenInsights) return false;
            seenInsights = true;
            return true;
        });

        const withStandardSize = deduped.map((widget: any) => {
            const resolvedSize = resolveInitialWidgetSize(widget);
            const state = {
                ...widget,
                size: resolvedSize,
            };
            return state;
        });

        const getPriority = (widget: any): number => {
            const widgetType = getWidgetTypeName(widget);
            if (widgetType === "title_widget") return 0;
            if (widgetType === "overview_text") return 1;
            if (widgetType === "insights_table") return 2;
            if (isMetricWidgetType(widget)) return 3;
            return 4;
        };

        return withStandardSize
            .map((widget, index) => ({
                widget,
                index,
                priority: getPriority(widget),
            }))
            .sort((a, b) => {
                if (a.priority !== b.priority) return a.priority - b.priority;
                return a.index - b.index;
            })
            .map((entry) => entry.widget);
    };

    // Selection and Block Styling State
    const [selectedBlockId, setSelectedBlockId] = useState<number | null>(null);
    const [blockStyles, setBlockStyles] = useState<Record<number, WidgetStyles>>({
        [-1]: getDefaultWidgetTypography("title_widget")
    });

    // Sidebar resize state

  


    // Widget Configuration Overlay

    // Widget Configuration Overlay

    const [sidebarMode, setSidebarMode] = useState<"chat" | "design">("chat");
    const [activeDesignSection, setActiveDesignSection] = useState<string | null>("Styling");

    // Widget Configuration Overlay
    const [configOverlayOpen, setConfigOverlayOpen] = useState(false);
    const [configOverlayData, setConfigOverlayData] = useState<{type: string, title: string} | null>(null);
    const [configDatasetColumns, setConfigDatasetColumns] = useState<any[]>([]);
    const [configSelectedCols, setConfigSelectedCols] = useState<string[]>([]);
    const [configXAxis, setConfigXAxis] = useState("");
    const [configYAxis, setConfigYAxis] = useState("");
    const [configHueAxis, setConfigHueAxis] = useState("");
    const [configHueAxisMode, setConfigHueAxisMode] = useState<"auto" | "none" | "column">("auto");
    const [configZAxis, setConfigZAxis] = useState("");
    const [configZAxisMode, setConfigZAxisMode] = useState<"auto" | "none" | "column">("auto");
    const [configSearchFilter, setConfigSearchFilter] = useState("");
    const [configFinalWidget, setConfigFinalWidget] = useState<any>(null);
    const [aiPrompt, setAiPrompt] = useState("");
    const [isAiLoading, setIsAiLoading] = useState(false);
    const [configPreviewLoading, setConfigPreviewLoading] = useState(false);
    const [sidebarWidth, setSidebarWidth] = useState(354.77);
    const [isResizing, setIsResizing] = useState(false);

    const normalizeConfigChartType = useCallback((rawType?: string | null) => {
        const type = (rawType || "").toLowerCase();
        const map: Record<string, string> = {
            bar: "bar_chart",
            bar_chart: "bar_chart",
            column: "column_chart",
            column_chart: "column_chart",
            line: "line_chart",
            line_chart: "line_chart",
            area: "area_chart",
            area_chart: "area_chart",
            pie: "pie_chart",
            pie_chart: "pie_chart",
            donut: "donut_chart",
            donut_chart: "donut_chart",
            treemap: "treemap_chart",
            treemap_chart: "treemap_chart",
            map: "map_chart",
            map_chart: "map_chart",
            scatter: "scatter_plot",
            scatter_plot: "scatter_plot",
            waterfall: "waterfall_chart",
            waterfall_chart: "waterfall_chart",
            funnel: "funnel_chart",
            funnel_chart: "funnel_chart",
            gauge: "gauge_chart",
            gauge_chart: "gauge_chart",
            matrix: "matrix_chart",
            matrix_chart: "matrix_chart",
            ribbon: "ribbon_chart",
            ribbon_chart: "ribbon_chart",
            decomposition: "decomposition_tree",
            decomposition_tree: "decomposition_tree",
            data_table: "data_table",
            table: "data_table",
            stat_card: "stat_card",
        };
        return map[type] || "bar_chart";
    }, []);

    const dynamicChartTypeToConfigType = useCallback((dynamicType?: string | null) => {
        const t = (dynamicType || "").toLowerCase();
        if (t === "column") return "column_chart";
        if (t === "line") return "line_chart";
        if (t === "area") return "area_chart";
        if (t === "pie") return "pie_chart";
        if (t === "donut") return "donut_chart";
        if (t === "treemap") return "treemap_chart";
        if (t === "map") return "map_chart";
        if (t === "scatter") return "scatter_plot";
        if (t === "waterfall") return "waterfall_chart";
        if (t === "funnel") return "funnel_chart";
        if (t === "gauge") return "gauge_chart";
        if (t === "matrix") return "matrix_chart";
        if (t === "ribbon") return "ribbon_chart";
        if (t === "decomposition") return "decomposition_tree";
        return "bar_chart";
    }, []);

    const getConfigColumnKind = useCallback((col: any): "numeric" | "datetime" | "categorical" => {
        const type = String(col?.type || "").toLowerCase();
        const name = String(col?.name || "").toLowerCase();
        if (col?.is_numeric || type.includes("int") || type.includes("float") || type.includes("double")) {
            return "numeric";
        }
        if (type.includes("date") || type.includes("time") || name.includes("date") || name.includes("time") || name.includes("month") || name.includes("year")) {
            return "datetime";
        }
        return "categorical";
    }, []);

    const resolveChartAxisSelection = useCallback((
        chartTypeRaw: string | undefined | null,
        selectedCols: string[],
        preferred?: {
            xAxis?: string | null;
            yAxis?: string | null;
            hueAxis?: string | null;
            zAxis?: string | null;
            hueMode?: "auto" | "none" | "column";
            zMode?: "auto" | "none" | "column";
        }
    ) => {
        const normalizedType = normalizeConfigChartType(chartTypeRaw);
        const allColumns = configDatasetColumns.map((col: any) => col.name);
        const numericColumns = configDatasetColumns
            .filter((col: any) => getConfigColumnKind(col) === "numeric")
            .map((col: any) => col.name);
        const datetimeColumns = configDatasetColumns
            .filter((col: any) => getConfigColumnKind(col) === "datetime")
            .map((col: any) => col.name);
        const categoricalColumns = configDatasetColumns
            .filter((col: any) => getConfigColumnKind(col) === "categorical")
            .map((col: any) => col.name);

        const selectedSet = new Set(selectedCols.filter((col) => allColumns.includes(col)));
        const selectedNumeric = numericColumns.filter((col) => selectedSet.has(col));
        const selectedDatetime = datetimeColumns.filter((col) => selectedSet.has(col));
        const selectedCategorical = categoricalColumns.filter((col) => selectedSet.has(col));
        const selectedAny = allColumns.filter((col) => selectedSet.has(col));

        const preferredX = preferred?.xAxis || "";
        const preferredY = preferred?.yAxis || "";
        const preferredHue = preferred?.hueAxis || "";
        const preferredZ = preferred?.zAxis || "";
        const hueMode = preferred?.hueMode || "auto";
        const zMode = preferred?.zMode || "auto";

        const unique = (values: string[]) => Array.from(new Set(values.filter(Boolean)));
        const pickColumn = (pool: string[], preferredValue: string, exclude: string[] = []) => {
            const excluded = new Set(exclude.filter(Boolean));
            if (preferredValue && pool.includes(preferredValue) && !excluded.has(preferredValue)) return preferredValue;
            return pool.find((value) => !excluded.has(value)) || "";
        };

        const numericPool = unique([...selectedNumeric, ...numericColumns]);
        const categoricalPool = unique([...selectedCategorical, ...categoricalColumns]);
        const datetimePool = unique([...selectedDatetime, ...datetimeColumns]);
        const nonNumericPool = unique([...categoricalPool, ...datetimePool]);
        const allPool = unique([...selectedAny, ...allColumns]);
        const lineDimensionPool = unique([...datetimePool, ...categoricalPool, ...allPool]);
        const defaultDimensionPool = unique([...categoricalPool, ...datetimePool, ...allPool]);

        let xAxis = "";
        let yAxis = "";

        if (normalizedType === "scatter_plot") {
            xAxis = pickColumn(numericPool, preferredX);
            yAxis = pickColumn(numericPool, preferredY, [xAxis]);
        } else if (normalizedType === "stat_card" || normalizedType === "gauge_chart") {
            yAxis = pickColumn(numericPool, preferredY);
            xAxis = pickColumn(allPool, preferredX, [yAxis]);
        } else if (normalizedType === "data_table") {
            xAxis = pickColumn(allPool, preferredX);
            yAxis = pickColumn(unique([...numericPool, ...allPool]), preferredY, [xAxis]);
        } else if (normalizedType === "matrix_chart" || normalizedType === "decomposition_tree") {
            xAxis = pickColumn(defaultDimensionPool, preferredX);
            yAxis = pickColumn(numericPool, preferredY, [xAxis]);
            if (!xAxis) xAxis = pickColumn(allPool, preferredX, [yAxis]);
        } else {
            const preferredDimensionPool = normalizedType === "line_chart" || normalizedType === "area_chart" || normalizedType === "ribbon_chart"
                ? lineDimensionPool
                : defaultDimensionPool;
            xAxis = pickColumn(preferredDimensionPool, preferredX);
            yAxis = pickColumn(numericPool, preferredY, [xAxis]);
            if (!xAxis) xAxis = pickColumn(allPool, preferredX, [yAxis]);
        }

        let hueAxis = "";
        if (hueMode === "none") {
            hueAxis = "";
        } else if (hueMode === "column") {
            hueAxis = pickColumn(nonNumericPool, preferredHue, [xAxis, yAxis]);
        } else {
            hueAxis = pickColumn(nonNumericPool, preferredHue, [xAxis, yAxis]);
        }

        let zAxis = "";
        if (zMode === "none") {
            zAxis = "";
        } else if (zMode === "column") {
            zAxis = pickColumn(numericPool, preferredZ, [xAxis, yAxis]);
        } else if (normalizedType === "scatter_plot") {
            zAxis = pickColumn(numericPool, preferredZ, [xAxis, yAxis]);
        }

        const state = { xAxis, yAxis, hueAxis, zAxis };
        return state;
    }, [configDatasetColumns, getConfigColumnKind, normalizeConfigChartType]);

    const evaluateConfigSelection = useCallback((chartTypeRaw: string | undefined | null, selectedCols: string[]) => {
        const normalizedType = normalizeConfigChartType(chartTypeRaw);
        const resolvedAxes = resolveChartAxisSelection(chartTypeRaw, selectedCols, {
            xAxis: configXAxis,
            yAxis: configYAxis,
            hueAxis: configHueAxis,
            zAxis: configZAxis,
            hueMode: configHueAxisMode,
            zMode: configZAxisMode,
        });

        const impliedColumns = [
            ...new Set([
                ...selectedCols,
                resolvedAxes.xAxis,
                resolvedAxes.yAxis,
                resolvedAxes.hueAxis,
                resolvedAxes.zAxis,
            ].filter(Boolean)),
        ];

        const selectedMeta = configDatasetColumns.filter(col => impliedColumns.includes(col.name));
        const numericCount = selectedMeta.filter(col => getConfigColumnKind(col) === "numeric").length;
        const selectedCount = selectedMeta.length;

        const analysisType = selectedCount <= 1 ? "Univariate" : selectedCount === 2 ? "Bivariate" : "Multivariate";

        let isValid = false;
        let message = "Select columns to configure mapping.";

        if (normalizedType === "scatter_plot") {
            isValid = Boolean(resolvedAxes.xAxis && resolvedAxes.yAxis && resolvedAxes.xAxis !== resolvedAxes.yAxis);
            message = isValid
                ? `${analysisType} mapping ready for scatter preview. X: ${resolvedAxes.xAxis}, Y: ${resolvedAxes.yAxis}${resolvedAxes.hueAxis ? `, Hue: ${resolvedAxes.hueAxis}` : ""}${resolvedAxes.zAxis ? `, Z: ${resolvedAxes.zAxis}` : ""}.`
                : "Scatter Plot requires numeric X-axis and Y-axis selections.";
            const state = {
                isValid,
                message,
                analysisType,
                numericCount,
                selectedCount,
            };
        }

        if (normalizedType === "data_table") {
            isValid = selectedCount >= 1 || Boolean(resolvedAxes.xAxis || resolvedAxes.yAxis);
            message = isValid
                ? `${analysisType} table mapping ready.${resolvedAxes.xAxis ? ` X: ${resolvedAxes.xAxis}.` : ""}${resolvedAxes.yAxis ? ` Y: ${resolvedAxes.yAxis}.` : ""}`
                : "Select at least 1 column.";
            const state = { isValid, message, analysisType, numericCount, selectedCount };
            return state;
        }

        if (normalizedType === "stat_card" || normalizedType === "gauge_chart") {
            isValid = Boolean(resolvedAxes.yAxis);
            message = isValid
                ? `${analysisType} mapping ready. Metric: ${resolvedAxes.yAxis}.`
                : "Select at least 1 numeric metric for this chart.";
            const state = { isValid, message, analysisType, numericCount, selectedCount };
            return state;
        }

        if (normalizedType === "matrix_chart" || normalizedType === "decomposition_tree") {
            isValid = Boolean(resolvedAxes.xAxis && resolvedAxes.yAxis);
            message = isValid
                ? `${analysisType} mapping ready. X: ${resolvedAxes.xAxis}, Y: ${resolvedAxes.yAxis}${resolvedAxes.hueAxis ? `, Hue: ${resolvedAxes.hueAxis}` : ""}.`
                : "These visuals need both X (dimension) and Y (numeric metric).";
            const state = { isValid, message, analysisType, numericCount, selectedCount };
            return state;
        }

        if (selectedCount === 0 && !resolvedAxes.xAxis && !resolvedAxes.yAxis) {
            const state = { isValid, message, analysisType, numericCount, selectedCount };
            return state;
        }

        isValid = Boolean(resolvedAxes.yAxis);
        message = isValid
            ? `${analysisType} mapping ready. X: ${resolvedAxes.xAxis || "auto"}, Y: ${resolvedAxes.yAxis}${resolvedAxes.hueAxis ? `, Hue: ${resolvedAxes.hueAxis}` : ""}${resolvedAxes.zAxis ? `, Z: ${resolvedAxes.zAxis}` : ""}.`
            : "Select a numeric Y axis to configure this chart.";
        const state = { isValid, message, analysisType, numericCount, selectedCount };
            return state;
    }, [configDatasetColumns, configHueAxis, configHueAxisMode, configXAxis, configYAxis, configZAxis, configZAxisMode, getConfigColumnKind, normalizeConfigChartType, resolveChartAxisSelection]);

    const pickDefaultColumnsForChart = useCallback((columns: any[], chartTypeRaw?: string | null) => {
        const normalizedType = normalizeConfigChartType(chartTypeRaw);
        const numeric = columns.filter(col => getConfigColumnKind(col) === "numeric").map(col => col.name);
        const datetime = columns.filter(col => getConfigColumnKind(col) === "datetime").map(col => col.name);
        const categorical = columns.filter(col => getConfigColumnKind(col) === "categorical").map(col => col.name);

        if (normalizedType === "scatter_plot") {
            const defaults = numeric.slice(0, 2);
            const optionalHue = categorical[0] || datetime[0];
            if (optionalHue && !defaults.includes(optionalHue)) {
                defaults.push(optionalHue);
            }
            return defaults;
        }
        if (normalizedType === "stat_card" || normalizedType === "gauge_chart") {
            return numeric.slice(0, 1);
        }
        if (normalizedType === "matrix_chart" || normalizedType === "decomposition_tree") {
            const xCol = categorical[0] || datetime[0] || columns[0]?.name;
            const metric = numeric[0];
            const hue = categorical.find((col) => col !== xCol) || datetime.find((col) => col !== xCol);
            return [xCol, metric, hue].filter(Boolean) as string[];
        }
        if (normalizedType === "data_table") {
            return columns.slice(0, 3).map(col => col.name);
        }

        const dim = categorical[0] || datetime[0];
        const metric = numeric[0];
        if (dim && metric && dim !== metric) return [dim, metric];
        if (metric) return [metric];
        if (dim) return [dim];
        return columns.slice(0, 1).map(col => col.name);
    }, [getConfigColumnKind, normalizeConfigChartType]);

    useEffect(() => {
        if (!configOverlayOpen || !configOverlayData) return;

        const resolvedAxes = resolveChartAxisSelection(configOverlayData.type, configSelectedCols, {
            xAxis: configXAxis,
            yAxis: configYAxis,
            hueAxis: configHueAxis,
            zAxis: configZAxis,
            hueMode: configHueAxisMode,
            zMode: configZAxisMode,
        });

        if (resolvedAxes.xAxis !== configXAxis) setConfigXAxis(resolvedAxes.xAxis);
        if (resolvedAxes.yAxis !== configYAxis) setConfigYAxis(resolvedAxes.yAxis);
        if (resolvedAxes.hueAxis !== configHueAxis) setConfigHueAxis(resolvedAxes.hueAxis);
        if (resolvedAxes.zAxis !== configZAxis) setConfigZAxis(resolvedAxes.zAxis);
    }, [
        configHueAxis,
        configHueAxisMode,
        configOverlayData,
        configOverlayOpen,
        configSelectedCols,
        configXAxis,
        configYAxis,
        configZAxis,
        configZAxisMode,
        resolveChartAxisSelection,
    ]);

    const requestConfiguredWidget = useCallback(async ({
        scenario = "",
        applyServerSelection = false,
        allowAutoChartType = false,
        showErrorAlert = false,
    }: {
        scenario?: string;
        applyServerSelection?: boolean;
        allowAutoChartType?: boolean;
        showErrorAlert?: boolean;
    } = {}) => {
        if (!configOverlayData) return false;

        const mapping = evaluateConfigSelection(configOverlayData.type, configSelectedCols);
        if (!scenario.trim() && !mapping.isValid) {
            setConfigFinalWidget(null);
            return false;
        }

        setConfigPreviewLoading(true);
        try {
            const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
            const activeJobId = getCurrentJobId();
            if (!activeJobId) {
                if (showErrorAlert) {
                    alert("No active dataset job found. Please upload a dataset and generate the dashboard first.");
                }
                return false;
            }

            const normalizedType = normalizeConfigChartType(configOverlayData.type);
            const resolvedAxes = resolveChartAxisSelection(configOverlayData.type, configSelectedCols, {
                xAxis: configXAxis,
                yAxis: configYAxis,
                hueAxis: configHueAxis,
                zAxis: configZAxis,
                hueMode: configHueAxisMode,
                zMode: configZAxisMode,
            });

            const selectedColumnsForRequest = [
                ...new Set([
                    ...configSelectedCols,
                    resolvedAxes?.xAxis || "",
                    resolvedAxes?.yAxis || "",
                    resolvedAxes?.hueAxis || "",
                    resolvedAxes?.zAxis || "",
                ].filter(Boolean)),
            ];

            const requestBody: any = {
                job_id: activeJobId,
                widget_description: scenario,
                chart_type: allowAutoChartType ? null : normalizedType,
                selected_columns: selectedColumnsForRequest,
            };

            requestBody.x_axis = resolvedAxes.xAxis || undefined;
            requestBody.y_axis = resolvedAxes.yAxis || undefined;
            requestBody.hue_axis = configHueAxisMode === "none"
                ? "__none__"
                : configHueAxisMode === "auto"
                    ? "__auto__"
                    : (resolvedAxes.hueAxis || undefined);
            requestBody.z_axis = configZAxisMode === "none"
                ? "__none__"
                : configZAxisMode === "auto"
                    ? "__auto__"
                    : (resolvedAxes.zAxis || undefined);

            const response = await fetch(`${processingApiBase}/generate_widget`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(requestBody),
            });
            const data = await response.json();

            if (data?.error) {
                if (showErrorAlert) alert(`Failed to generate widget: ${data.error}`);
                return false;
            }

            if (!data?.widget?.payload) {
                return false;
            }

            setConfigFinalWidget(data.widget);

            const payload = data?.widget?.payload || {};
            const responseX = typeof payload?.xKey === "string"
                ? payload.xKey
                : (typeof payload?.rowKey === "string" ? payload.rowKey : "");
            const responseY = typeof payload?.yKey === "string"
                ? payload.yKey
                : (typeof payload?.valueKey === "string"
                    ? payload.valueKey
                    : (typeof payload?.dataKey === "string" ? payload.dataKey : ""));
            const responseHue = typeof payload?.hueKey === "string" ? payload.hueKey : "";
            const responseZ = typeof payload?.zKey === "string" ? payload.zKey : "";

            if (responseX) setConfigXAxis(responseX);
            if (responseY) setConfigYAxis(responseY);

            if (configHueAxisMode === "column") {
                setConfigHueAxis(responseHue || resolvedAxes.hueAxis || "");
            } else if (configHueAxisMode === "auto") {
                setConfigHueAxis(responseHue || resolvedAxes.hueAxis || "");
            } else {
                setConfigHueAxis("");
            }

            if (configZAxisMode === "column") {
                setConfigZAxis(responseZ || resolvedAxes.zAxis || "");
            } else if (configZAxisMode === "auto") {
                setConfigZAxis(responseZ || resolvedAxes.zAxis || "");
            } else {
                setConfigZAxis("");
            }

            if (applyServerSelection && Array.isArray(data.selected_columns) && data.selected_columns.length > 0) {
                const nextCols = data.selected_columns.filter((col: string) => configDatasetColumns.some((d: any) => d.name === col));
                if (nextCols.length > 0) {
                    setConfigSelectedCols(nextCols);
                }
            }

            if (applyServerSelection) {
                const nextType = typeof data.chart_type === "string"
                    ? normalizeConfigChartType(data.chart_type)
                    : dynamicChartTypeToConfigType(data.widget?.payload?.chartType);

                setConfigOverlayData(prev => prev
                    ? { ...prev, type: nextType, title: data.widget?.title || prev.title }
                    : { type: nextType, title: data.widget?.title || "Custom Widget" }
                );
            }

            return true;
        } catch (error) {
            console.error("Widget generation failed:", error);
            if (showErrorAlert) alert("Failed to reach widget generation API.");
            return false;
        } finally {
            setConfigPreviewLoading(false);
        }
    }, [
        configHueAxisMode,
        configHueAxis,
        configDatasetColumns,
        configOverlayData,
        configSelectedCols,
        configXAxis,
        configYAxis,
        configZAxisMode,
        configZAxis,
        dynamicChartTypeToConfigType,
        evaluateConfigSelection,
        getCurrentJobId,
        normalizeConfigChartType,
        resolveChartAxisSelection,
    ]);

    useEffect(() => {
        if (!configOverlayOpen || !configOverlayData || isAiLoading) return;

        const mapping = evaluateConfigSelection(configOverlayData.type, configSelectedCols);
        if (!mapping.isValid) {
            setConfigFinalWidget(null);
            return;
        }

        const timer = window.setTimeout(() => {
            requestConfiguredWidget({
                scenario: "",
                applyServerSelection: false,
                allowAutoChartType: false,
                showErrorAlert: false,
            });
        }, 300);

        return () => window.clearTimeout(timer);
    }, [configOverlayOpen, configOverlayData, configSelectedCols, evaluateConfigSelection, isAiLoading, requestConfiguredWidget]);
    
    // Advanced Color Picker state
    const [showAdvancedColorPicker, setShowAdvancedColorPicker] = useState(false);
    const [tempAdvancedColor, setTempAdvancedColor] = useState("#FA41FA");

    useEffect(() => {
        const handleMouseMove = (e: MouseEvent) => {
            if (!isResizing) return;
            let newWidth = e.clientX;
            if (newWidth < 220) newWidth = 220;
            if (newWidth > 600) newWidth = 600;
            setSidebarWidth(newWidth);
        };
        const handleMouseUp = () => {
            if (isResizing) {
                setIsResizing(false);
                document.body.style.cursor = "default";
            }
        };
        if (isResizing) {
            document.addEventListener("mousemove", handleMouseMove);
            document.addEventListener("mouseup", handleMouseUp);
        }
        return () => {
            document.removeEventListener("mousemove", handleMouseMove);
            document.removeEventListener("mouseup", handleMouseUp);
        };
    }, [isResizing]);

    // Handle loading saved dashboards
    useEffect(() => {
        if (!hasMounted || typeof window === "undefined") return;

        const params = new URLSearchParams(window.location.search);
        const openSavedMode = params.get("open_saved") === "true";
        const shareId = params.get("share") || params.get("share_id") || "";
        
        if (!openSavedMode || !shareId.trim()) return;

        let cancelled = false;
        const loadSavedDashboard = async () => {
            try {
                const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
                const response = await fetch(`${processingApiBase}/shares/${encodeURIComponent(shareId.trim())}`);
                const data = await response.json();

                if (!response.ok || data?.error) {
                    const detail = typeof data?.error === "string" ? data.error : "Failed to load saved dashboard.";
                    throw new Error(detail);
                }

                if (cancelled) return;

                const shareState = data?.state || data;
                if (shareState?.widgetConfigs && Array.isArray(shareState.widgetConfigs) && shareState.widgetConfigs.length > 0) {
                    const normalizedWidgets = normalizeGeneratedWidgets(shareState.widgetConfigs);
                    const savedOrder = Array.isArray(shareState.widgetOrder) ? shareState.widgetOrder : normalizedWidgets.map((w: any) => w.id);
                    const savedHeights = shareState.widgetHeights || buildInitialWidgetHeights(normalizedWidgets);
                    const savedLayouts = shareState.widgetLayouts || buildLayoutFromWidgets(normalizedWidgets, savedOrder, savedHeights);

                    setWidgetConfigs(normalizedWidgets);
                    setWidgetOrder(savedOrder);
                    setWidgetHeights(savedHeights);
                    setWidgetLayouts(savedLayouts);

                    if (shareState.projectTitle) setProjectTitle(shareState.projectTitle);
                    if (shareState.chartTheme) setChartTheme(shareState.chartTheme);
                    if (shareState.stylingBgColor) setStylingBgColor(shareState.stylingBgColor);
                    if (shareState.blockStyles) setBlockStyles(prev => ({ ...prev, ...shareState.blockStyles }));
                    if (shareState.presentationInsightOverrides) setPresentationInsightOverrides(shareState.presentationInsightOverrides);
                } else {
                    throw new Error("Saved dashboard contains no widgets.");
                }
            } catch (err) {
                console.error("Failed to load saved dashboard:", err);
                const message = err instanceof Error ? err.message : "Failed to load saved dashboard.";
                alert(message);
            } finally {
                setIsDashboardBootstrapping(false);
            }
        };

        void loadSavedDashboard();

        return () => {
            cancelled = true;
        };
    }, [hasMounted, normalizeGeneratedWidgets]);

    // Handle loading dashboard from job_id when no explicit mode is set
    useEffect(() => {
        if (!hasMounted || typeof window === "undefined") return;
        if (isGeneratingDashboard || isDashboardBootstrapping) return;

        const params = new URLSearchParams(window.location.search);
        const jobId = (params.get("job_id") || "").trim();
        const hasExplicitMode = params.get("generating") === "true" || params.get("open_saved") === "true" || Boolean(params.get("share") || params.get("share_id"));
        
        // Only auto-load if we have a job_id but no widgets and no explicit mode
        if (!jobId || hasExplicitMode || widgetConfigs.length > 0) return;

        let cancelled = false;
        const loadDashboardFromJob = async () => {
            try {
                const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
                const response = await fetch(`${processingApiBase}/jobs/${encodeURIComponent(jobId)}/dashboard`);
                const data = await response.json();

                if (!response.ok || data?.error) {
                    // Dashboard doesn't exist yet for this job, that's okay
                    return;
                }

                if (cancelled) return;

                if (data?.widgets && Array.isArray(data.widgets) && data.widgets.length > 0) {
                    const normalizedWidgets = normalizeGeneratedWidgets(data.widgets);
                    const normalizedOrder = normalizedWidgets.map((w: any) => w.id);
                    const generatedHeights = buildInitialWidgetHeights(normalizedWidgets);
                    const generatedLayouts = buildLayoutFromWidgets(normalizedWidgets, normalizedOrder, generatedHeights);

                    setWidgetConfigs(normalizedWidgets);
                    setWidgetOrder(normalizedOrder);
                    setWidgetHeights(generatedHeights);
                    setWidgetLayouts(generatedLayouts);

                    if (data.projectTitle) setProjectTitle(data.projectTitle);
                    if (data.chartTheme) setChartTheme(data.chartTheme);
                }
            } catch (err) {
                // Silently fail - dashboard may not exist yet
                console.log("No existing dashboard found for job:", jobId);
            }
        };

        void loadDashboardFromJob();

        return () => {
            cancelled = true;
        };
    }, [hasMounted, isGeneratingDashboard, isDashboardBootstrapping, normalizeGeneratedWidgets]);

    // Handle dashboard generation loading state
    useEffect(() => {
        if (isGeneratingDashboard) {
            const generateDashboard = async () => {
                let urlObj;
                let jobId = "";
                let modelType = "unsupervised";
                let selectedModel = "";
                let selectedModels: string[] = [];
                if (typeof window !== "undefined") {
                    urlObj = new URL(window.location.href);
                    jobId = urlObj.searchParams.get("job_id") || "";
                    modelType = urlObj.searchParams.get("model") || "unsupervised";
                    selectedModel = urlObj.searchParams.get("selected_model") || "";
                    const selectedModelsRaw = urlObj.searchParams.get("selected_models") || "";
                    if (selectedModelsRaw) {
                        try {
                            const parsed = JSON.parse(selectedModelsRaw);
                            if (Array.isArray(parsed)) {
                                selectedModels = parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
                            }
                        } catch {
                            selectedModels = [];
                        }
                    }

                    if (selectedModels.length === 0 && selectedModel) {
                        selectedModels = [selectedModel];
                    }
                }

                if (true) {
                    try {
                        const effectiveJobId = jobId.trim();
                        if (!effectiveJobId) {
                            throw new Error("Missing dataset job id. Please upload your file again from the dashboard page.");
                        }

                        const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
                        const trimmedProjectTitle = String(projectTitle || "").trim();
                        const requestProjectTitle = trimmedProjectTitle && !isGenericDashboardTitle(trimmedProjectTitle)
                            ? trimmedProjectTitle
                            : undefined;
                        const res = await fetch(`${processingApiBase}/generate_dashboard`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                job_id: effectiveJobId,
                                modelType,
                                selectedModel: selectedModels[0] || selectedModel || undefined,
                                selectedModels: selectedModels.length > 0 ? selectedModels : undefined,
                                projectTitle: requestProjectTitle,
                            })
                        });
                        const data = await res.json();
                        if (!res.ok || data?.error) {
                            const detail = (typeof data?.error === "string" && data.error.trim())
                                ? data.error
                                : "Dashboard generation failed for this dataset.";
                            throw new Error(detail);
                        }

                        if (data.widgets && data.widgets.length > 0) {
                            const normalizedWidgets = normalizeGeneratedWidgets(data.widgets);
                            const normalizedOrder = normalizedWidgets.map((w: any) => w.id);
                            const generatedHeights = buildInitialWidgetHeights(normalizedWidgets);
                            const generatedLayouts = buildLayoutFromWidgets(normalizedWidgets, normalizedOrder, generatedHeights);
                            setWidgetConfigs(normalizedWidgets);
                            setWidgetOrder(normalizedOrder);
                            setWidgetHeights(generatedHeights);
                            setWidgetLayouts(generatedLayouts);

                            const generatedStyles = Object.fromEntries(
                                normalizedWidgets.map((w: any) => [w.id, getDefaultWidgetTypography(w.type)])
                            );
                            setBlockStyles(prev => ({
                                ...prev,
                                ...generatedStyles,
                            }));
                            
                            // Immediately colorize the generated title widget
                            const titleWidget = normalizedWidgets.find((w: any) => w.type === "title_widget");
                            if (titleWidget) {
                                if (titleWidget.title) setProjectTitle(titleWidget.title);
                            }
                        } else {
                            throw new Error("Dashboard generation returned no widgets for this dataset.");
                        }
                    } catch (err) {
                        console.error("Dashboard generation failed:", err);
                        const message = err instanceof Error ? err.message : "Dashboard generation failed.";
                        alert(message);
                    }
                }

                setIsGeneratingDashboard(false);
                if (urlObj) {
                    urlObj.searchParams.delete("generating");
                    window.history.replaceState({}, "", urlObj.toString());
                }
            };
            generateDashboard();
        }
    }, [isGeneratingDashboard, isGenericDashboardTitle, projectTitle]);

    // Design menu state
    const [stylingLayout, setStylingLayout] = useState<string>("Blocks");
    const [stylingBgColor, setStylingBgColor] = useState<string>("#F0F4F9");
    const [stylingZoom, setStylingZoom] = useState<string>("Fit");
    const bgColors = [
        "#8B5CF6", "#A78BFA", "#99F6E4", "#2DD4BF", "#C4B5FD",
        "#FCA5A5", "#F87171", "#7DD3FC", "#7C3AED", "#1E1B4B"
    ];

    const STANDARD_COLORS = [
        "transparent", "#FFFFFF", "#E5E7EB", "#9CA3AF", "#4B5563", "#374151", "#9333EA",
        "#EF4444", "#F97316", "#EAB308", "#A3E635", "#65A30D", "#3B82F6", "#1D4ED8",
        "#F87171", "#FDE047", "#BEF264", "#0D9488", "#0F766E", "#7DD3FC", "#6366F1"
    ];

    const THEME_SPECIFIC_COLORS = [
        "#8B5CF6", "#A78BFA", "#99F6E4", "#2DD4BF", "#C4B5FD", "#FCA5A5", "#F87171",
        "#7DD3FC", "#7C3AED", "#1E1B4B", "#F3E8FF", "#0F172A", "#9CA3AF", "#FFFFFF"
    ];

    const [showBgColorPicker, setShowBgColorPicker] = useState(false);
    const bgColorPickerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (bgColorPickerRef.current && !bgColorPickerRef.current.contains(e.target as Node)) {
                setShowBgColorPicker(false);
            }
        };
        if (showBgColorPicker) {
            document.addEventListener("mousedown", handleClickOutside);
        }
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, [showBgColorPicker]);

    const ct = COLOR_THEMES[chartTheme];

    /* Chat */
    type ChatMessage = {
        role: "user" | "ai";
        text: string;
        selectedBlockId?: number | null;
        selectedWidgetTitle?: string | null;
        selectedWidgetType?: string | null;
    };
    const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() => {
        // Check if we have a job_id to determine the initial message
        if (typeof window !== "undefined") {
            const urlParams = new URLSearchParams(window.location.search);
            const hasJobId = Boolean(urlParams.get("job_id"));
            if (!hasJobId) {
                return [{
                    role: "ai",
                    text: "Hello! How can I help you?"
                }];
            }
        }
        return [{ role: "ai", text: "Hi! Ask me anything about this dashboard or tell me how to edit it." }];
    });
    type ChatHistoryEntry = {
        id: string;
        timestamp: string;
        question: string;
        answer: string;
        selectedBlockId: number | null;
        selectedWidgetTitle: string | null;
        selectedWidgetType: string | null;
    };
    const [chatHistory, setChatHistory] = useState<ChatHistoryEntry[]>([]);
    const [showChatHistory, setShowChatHistory] = useState(false);
    const [chatInput, setChatInput] = useState("");
    const [thinking, setThinking] = useState(false);
    const chatEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (typeof window === "undefined") return;
        try {
            const urlObj = new URL(window.location.href);
            const jobId = (urlObj.searchParams.get("job_id") || "").trim() || "no-job";
            const raw = localStorage.getItem(`insight_chat_history_${jobId}`);
            if (!raw) return;

            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return;

            const sanitized = parsed
                .filter((item: any) => item && typeof item === "object")
                .map((item: any) => ({
                    id: String(item.id || ""),
                    timestamp: String(item.timestamp || new Date().toISOString()),
                    question: String(item.question || ""),
                    answer: String(item.answer || ""),
                    selectedBlockId: typeof item.selectedBlockId === "number" ? item.selectedBlockId : null,
                    selectedWidgetTitle: item.selectedWidgetTitle ? String(item.selectedWidgetTitle) : null,
                    selectedWidgetType: item.selectedWidgetType ? String(item.selectedWidgetType) : null,
                }))
                .filter((item: ChatHistoryEntry) => item.question && item.answer)
                .slice(0, 100);

            if (sanitized.length > 0) {
                setChatHistory(sanitized);
            }
        } catch {
            // Ignore malformed local history.
        }
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        try {
            const urlObj = new URL(window.location.href);
            const jobId = (urlObj.searchParams.get("job_id") || "").trim() || "no-job";
            localStorage.setItem(`insight_chat_history_${jobId}`, JSON.stringify(chatHistory.slice(0, 100)));
        } catch {
            // Storage can fail in private modes; keep chat usable without persistence.
        }
    }, [chatHistory]);

    /* Widgets State */
    const INITIAL_WIDGETS: any[] = [];

    const [widgetConfigs, setWidgetConfigs] = useState<any[]>(INITIAL_WIDGETS as any[]);
    const [widgetOrder, setWidgetOrder] = useState(() => INITIAL_WIDGETS.map(w => w.id));
    const INITIAL_WIDGET_HEIGHTS = buildInitialWidgetHeights(INITIAL_WIDGETS);
    const [widgetHeights, setWidgetHeights] = useState<Record<number, number>>(INITIAL_WIDGET_HEIGHTS);
    const [widgetLayouts, setWidgetLayouts] = useState<Record<number, WidgetGridPosition>>(() =>
        buildLayoutFromWidgets(
            INITIAL_WIDGETS as Array<{ id: number; size?: WidgetSizeValue }>,
            INITIAL_WIDGETS.map((widget) => widget.id),
            INITIAL_WIDGET_HEIGHTS
        )
    );
    const [draggingWidgetId, setDraggingWidgetId] = useState<number | null>(null);
    const [dragPreviewLayout, setDragPreviewLayout] = useState<WidgetGridPosition | null>(null);
    const dashboardGridRef = useRef<HTMLDivElement>(null);

    // Ensure every widget gets a default typography profile when created.
    useEffect(() => {
        setBlockStyles(prev => {
            let changed = false;
            const next = { ...prev };
            for (const widget of widgetConfigs as any[]) {
                if (!next[widget.id]) {
                    next[widget.id] = getDefaultWidgetTypography(widget.type);
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [widgetConfigs]);

    const applyNormalizedWidgetLayout = useCallback((
        layoutCandidate: Record<number, WidgetGridPosition>,
        orderCandidate: number[],
        pinnedId?: number | null
    ) => {
        const normalized = normalizeWidgetLayoutMap(layoutCandidate, orderCandidate, pinnedId);
        setWidgetLayouts(normalized.layoutMap);
        setWidgetOrder(normalized.orderedIds);
        setWidgetHeights(buildWidgetHeightsFromLayout(normalized.layoutMap));
    }, []);

    const getDropPositionForPointer = useCallback((
        clientX: number,
        clientY: number,
        widgetId: number
    ): WidgetGridPosition | null => {
        const gridElement = dashboardGridRef.current;
        if (!gridElement) return null;

        const current = widgetLayouts[widgetId];
        if (!current) return null;

        const rect = gridElement.getBoundingClientRect();
        const columnWidth = (rect.width - ((GRID_COLUMN_COUNT - 1) * GRID_GAP_PX)) / GRID_COLUMN_COUNT;
        if (!Number.isFinite(columnWidth) || columnWidth <= 0) return null;

        const colUnit = columnWidth + GRID_GAP_PX;
        const rowUnit = GRID_ROW_HEIGHT_PX + GRID_GAP_PX;

        const relativeX = clientX - rect.left;
        const relativeY = clientY - rect.top;

        const rawX = Math.floor(relativeX / colUnit);
        const rawY = Math.floor(relativeY / rowUnit);

        const state = {
            ...current,
            x: clampNumber(rawX, 0, GRID_COLUMN_COUNT - current.w),
            y: Math.max(0, rawY),
        };
        return state;
    }, [widgetLayouts]);

    const handleWidgetDragStart = useCallback((widgetId: number, event: React.DragEvent<HTMLDivElement>) => {
        const current = widgetLayouts[widgetId];
        setDraggingWidgetId(widgetId);
        if (current) {
            setDragPreviewLayout(current);
        }

        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", String(widgetId));
    }, [widgetLayouts]);

    const handleWidgetDragEnd = useCallback(() => {
        setDraggingWidgetId(null);
        setDragPreviewLayout(null);
    }, []);

    const handleGridDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
        if (draggingWidgetId === null) return;
        event.preventDefault();

        const nextPreview = getDropPositionForPointer(event.clientX, event.clientY, draggingWidgetId);
        if (nextPreview) {
            setDragPreviewLayout(nextPreview);
        }
    }, [draggingWidgetId, getDropPositionForPointer]);

    const handleGridDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
        if (draggingWidgetId === null) return;
        event.preventDefault();

        const dropped = getDropPositionForPointer(event.clientX, event.clientY, draggingWidgetId) || dragPreviewLayout;
        if (!dropped) {
            setDraggingWidgetId(null);
            setDragPreviewLayout(null);
            return;
        }

        applyNormalizedWidgetLayout(
            {
                ...widgetLayouts,
                [draggingWidgetId]: dropped,
            },
            widgetOrder,
            draggingWidgetId
        );

        setDraggingWidgetId(null);
        setDragPreviewLayout(null);
    }, [applyNormalizedWidgetLayout, dragPreviewLayout, draggingWidgetId, getDropPositionForPointer, widgetLayouts, widgetOrder]);

    const handleWidgetHeightChange = useCallback((id: number, nextHeight: number) => {
        const current = widgetLayouts[id];
        if (!current) return;

        const nextRows = pixelsToRows(nextHeight);
        applyNormalizedWidgetLayout(
            {
                ...widgetLayouts,
                [id]: {
                    ...current,
                    h: nextRows,
                },
            },
            widgetOrder,
            id
        );
    }, [applyNormalizedWidgetLayout, widgetLayouts, widgetOrder]);

    const [resizingWidgetId, setResizingWidgetId] = useState<number | null>(null);
    const handleWidgetWidthChange = useCallback((id: number, newSize: number | "narrow" | "medium" | "full") => {
        const current = widgetLayouts[id];
        if (!current) return;

        const nextWidth = sizeToSpan(newSize);
        applyNormalizedWidgetLayout(
            {
                ...widgetLayouts,
                [id]: {
                    ...current,
                    w: nextWidth,
                },
            },
            widgetOrder,
            id
        );

        setWidgetConfigs(prev => prev.map(w => w.id === id ? { ...w, size: nextWidth } : w));
    }, [applyNormalizedWidgetLayout, widgetLayouts, widgetOrder]);

    // Track which widget the generic gallery should be inserted into
    const [insertIntoWidgetId, setInsertIntoWidgetId] = useState<number | null>(null);

    // Track uploaded image URLs per widget
    const [widgetImages, setWidgetImages] = useState<Record<number, string>>({});
    const autosaveTimerRef = useRef<number | null>(null);
    const lastAutosaveSignatureRef = useRef<string>("");

    const encodeShareState = useCallback((state: DashboardShareState): string | null => {
        try {
            const json = JSON.stringify(state);
            const bytes = new TextEncoder().encode(json);
            let binary = "";
            for (const byte of bytes) {
                binary += String.fromCharCode(byte);
            }
            return btoa(binary)
                .replace(/\+/g, "-")
                .replace(/\//g, "_")
                .replace(/=+$/g, "");
        } catch {
            return null;
        }
    }, []);

    const decodeShareState = useCallback((encoded: string): DashboardShareState | null => {
        try {
            const normalized = encoded.replace(/-/g, "+").replace(/_/g, "/");
            const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
            const binary = atob(padded);
            const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
            const json = new TextDecoder().decode(bytes);
            const parsed = JSON.parse(json);
            return parsed && typeof parsed === "object" ? (parsed as DashboardShareState) : null;
        } catch {
            return null;
        }
    }, []);

    const createShareSnapshot = useCallback(async (state: DashboardShareState): Promise<string | null> => {
        try {
            const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
            const controller = new AbortController();
            const timeoutId = window.setTimeout(() => controller.abort(), 6000);
            const response = await fetch(`${processingApiBase}/shares`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ state }),
                signal: controller.signal,
            }).finally(() => {
                window.clearTimeout(timeoutId);
            });
            if (!response.ok) return null;

            const data = await response.json();
            return typeof data?.share_id === "string" && data.share_id ? data.share_id : null;
        } catch {
            return null;
        }
    }, []);

    const loadShareSnapshot = useCallback(async (shareId: string): Promise<DashboardShareState | null> => {
        try {
            const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
            const response = await fetch(`${processingApiBase}/shares/${encodeURIComponent(shareId)}`);
            if (!response.ok) return null;

            const data = await response.json();
            const state = data?.state;
            return state && typeof state === "object" ? (state as DashboardShareState) : null;
        } catch {
            return null;
        }
    }, []);

    const buildDashboardShareState = useCallback((): DashboardShareState => {
        const maxDataUriLength = 200_000;
        const maxTotalDataUriLength = 600_000;
        let totalDataUriLength = 0;

        const shareableImages = Object.fromEntries(
            Object.entries(widgetImages).filter(([, value]) => (
                typeof value === "string" &&
                (
                    value.startsWith("http://") ||
                    value.startsWith("https://") ||
                    (
                        value.startsWith("data:") &&
                        value.length <= maxDataUriLength &&
                        (totalDataUriLength += value.length) <= maxTotalDataUriLength
                    )
                )
            ))
        ) as Record<number, string>;

        return {
            version: 1,
            projectTitle,
            chartTheme,
            stylingBgColor,
            widgetConfigs,
            widgetOrder,
            widgetLayouts,
            blockStyles,
            widgetHeights,
            presentationInsightOverrides,
            widgetImages: shareableImages,
            slideElementLayouts: Object.keys(slideElementLayouts).length > 0 ? slideElementLayouts : undefined,
        };
    }, [
        blockStyles,
        chartTheme,
        presentationInsightOverrides,
        projectTitle,
        stylingBgColor,
        widgetConfigs,
        widgetLayouts,
        widgetHeights,
        widgetImages,
        widgetOrder,
        slideElementLayouts,
    ]);

    const persistDashboardAutosave = useCallback(async (state: DashboardShareState, signature: string) => {
        const jobId = getCurrentJobId();
        if (!jobId) return;

        let modelType = "unsupervised";
        let selectedModel = "";
        let selectedModels: string[] = [];

        if (typeof window !== "undefined") {
            const urlObj = new URL(window.location.href);
            modelType = urlObj.searchParams.get("model") || "unsupervised";
            selectedModel = urlObj.searchParams.get("selected_model") || "";
            const selectedModelsRaw = urlObj.searchParams.get("selected_models") || "";

            if (selectedModelsRaw) {
                try {
                    const parsed = JSON.parse(selectedModelsRaw);
                    if (Array.isArray(parsed)) {
                        selectedModels = parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
                    }
                } catch {
                    selectedModels = [];
                }
            }
        }

        if (selectedModels.length === 0 && selectedModel) {
            selectedModels = [selectedModel];
        }

        const titleFromWidgets = getTitleFromWidgetConfigs(state.widgetConfigs as any[]);
        const stateProjectTitle = String(state.projectTitle || "").trim();
        const fallbackProjectTitle = String(projectTitle || "").trim();
        let effectiveProjectTitle = stateProjectTitle || fallbackProjectTitle;
        if (isGenericDashboardTitle(effectiveProjectTitle)) {
            effectiveProjectTitle = titleFromWidgets || "";
        }

        try {
            const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
            const response = await fetch(`${processingApiBase}/dashboards/autosave`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    job_id: jobId,
                    modelType,
                    selectedModel: selectedModels[0] || selectedModel || undefined,
                    selectedModels: selectedModels.length > 0 ? selectedModels : undefined,
                    projectTitle: effectiveProjectTitle || undefined,
                    state,
                }),
            });

            if (response.ok) {
                lastAutosaveSignatureRef.current = signature;
            }
        } catch {
            // Keep editing responsive even if autosave has transient network issues.
        }
    }, [getCurrentJobId, getTitleFromWidgetConfigs, isGenericDashboardTitle, projectTitle]);

    useEffect(() => {
        if (!hasMounted || isReadOnly || isGeneratingDashboard) return;

        const jobId = getCurrentJobId();
        if (!jobId || !Array.isArray(widgetConfigs) || widgetConfigs.length === 0) return;

        const state = buildDashboardShareState();
        let signature = "";

        try {
            signature = JSON.stringify(state);
        } catch {
            return;
        }

        if (!signature || signature === lastAutosaveSignatureRef.current) return;

        if (autosaveTimerRef.current !== null) {
            window.clearTimeout(autosaveTimerRef.current);
        }

        autosaveTimerRef.current = window.setTimeout(() => {
            autosaveTimerRef.current = null;
            void persistDashboardAutosave(state, signature);
        }, 900);

        return () => {
            if (autosaveTimerRef.current !== null) {
                window.clearTimeout(autosaveTimerRef.current);
                autosaveTimerRef.current = null;
            }
        };
    }, [
        buildDashboardShareState,
        getCurrentJobId,
        hasMounted,
        isGeneratingDashboard,
        isReadOnly,
        persistDashboardAutosave,
        widgetConfigs.length,
    ]);

    const hydrateDashboardFromShareState = useCallback((state: DashboardShareState | null): boolean => {
        if (!state || typeof state !== "object") return false;

        let applied = false;
        let resolvedProjectTitle = typeof state.projectTitle === "string" ? state.projectTitle.trim() : "";

        if (typeof state.chartTheme === "string" && Object.prototype.hasOwnProperty.call(COLOR_THEMES, state.chartTheme)) {
            setChartTheme(state.chartTheme as ThemeKey);
            applied = true;
        }

        if (typeof state.stylingBgColor === "string" && state.stylingBgColor.trim()) {
            setStylingBgColor(state.stylingBgColor);
            applied = true;
        }

        const sharedWidgets = Array.isArray(state.widgetConfigs)
            ? state.widgetConfigs.filter((widget: any) => widget && typeof widget.id === "number")
            : [];

        const titleFromWidgets = getTitleFromWidgetConfigs(sharedWidgets);
        if ((!resolvedProjectTitle || isGenericDashboardTitle(resolvedProjectTitle)) && titleFromWidgets) {
            resolvedProjectTitle = titleFromWidgets;
        }

        if (resolvedProjectTitle) {
            setProjectTitle(resolvedProjectTitle);
            applied = true;
        }

        if (sharedWidgets.length > 0) {
            const ids = sharedWidgets.map((widget: any) => widget.id);
            const incomingOrder = Array.isArray(state.widgetOrder)
                ? state.widgetOrder.filter((id: any) => typeof id === "number" && ids.includes(id))
                : [];
            const missingIds = ids.filter((id: number) => !incomingOrder.includes(id));
            const mergedOrder = [...incomingOrder, ...missingIds];

            const defaultStyles = Object.fromEntries(
                sharedWidgets.map((widget: any) => [widget.id, getDefaultWidgetTypography(String(widget.type || ""))])
            ) as Record<number, WidgetStyles>;

            const incomingStyles = (state.blockStyles && typeof state.blockStyles === "object")
                ? state.blockStyles
                : {};

            const incomingHeights = (state.widgetHeights && typeof state.widgetHeights === "object")
                ? state.widgetHeights
                : buildInitialWidgetHeights(sharedWidgets);

            const parsedIncomingLayouts = (state.widgetLayouts && typeof state.widgetLayouts === "object")
                ? Object.fromEntries(
                    Object.entries(state.widgetLayouts)
                        .map(([rawId, item]) => {
                            const id = Number(rawId);
                            if (!Number.isFinite(id) || !ids.includes(id)) return null;
                            if (!item || typeof item !== "object") return null;

                            const candidate = item as Partial<WidgetGridPosition>;
                            const width = clampNumber(Math.round(Number(candidate.w) || 0), 1, GRID_COLUMN_COUNT);
                            const height = Math.max(1, Math.round(Number(candidate.h) || 0));

                            return [
                                id,
                                {
                                    x: clampNumber(Math.round(Number(candidate.x) || 0), 0, GRID_COLUMN_COUNT - width),
                                    y: Math.max(0, Math.round(Number(candidate.y) || 0)),
                                    w: width,
                                    h: height,
                                },
                            ];
                        })
                        .filter(Boolean) as Array<[number, WidgetGridPosition]>
                )
                : {};

            const layoutSeed = Object.keys(parsedIncomingLayouts).length > 0
                ? (parsedIncomingLayouts as Record<number, WidgetGridPosition>)
                : buildLayoutFromWidgets(sharedWidgets as Array<{ id: number; size?: WidgetSizeValue }>, mergedOrder, incomingHeights as Record<number, number>);

            const normalizedLayoutResult = normalizeWidgetLayoutMap(layoutSeed, mergedOrder);
            const normalizedLayout = normalizedLayoutResult.layoutMap;
            const normalizedOrder = normalizedLayoutResult.orderedIds;
            const normalizedHeights = {
                ...(incomingHeights as Record<number, number>),
                ...buildWidgetHeightsFromLayout(normalizedLayout),
            };

            setWidgetConfigs(sharedWidgets);
            setWidgetOrder(normalizedOrder);
            setWidgetLayouts(normalizedLayout);
            setWidgetHeights(normalizedHeights);
            setBlockStyles((prev) => ({
                ...prev,
                ...defaultStyles,
                ...(incomingStyles as Record<number, WidgetStyles>),
            }));
            applied = true;
        }

        if (state.presentationInsightOverrides && typeof state.presentationInsightOverrides === "object") {
            setPresentationInsightOverrides(state.presentationInsightOverrides);
            applied = true;
        }

        if (state.widgetImages && typeof state.widgetImages === "object") {
            setWidgetImages(state.widgetImages);
            applied = true;
        }

        if (state.slideElementLayouts && typeof state.slideElementLayouts === "object") {
            setSlideElementLayouts(state.slideElementLayouts);
            applied = true;
        }

        return applied;
    }, [getTitleFromWidgetConfigs, isGenericDashboardTitle]);

    useEffect(() => {
        if (typeof window === "undefined") return;

        let cancelled = false;

        const applySharedState = async () => {
            const urlObj = new URL(window.location.href);
            const encoded = urlObj.searchParams.get("share");
            const shareId = urlObj.searchParams.get("share_id");
            const openSaved = urlObj.searchParams.get("open_saved") === "true";
            const jobId = (urlObj.searchParams.get("job_id") || "").trim();

            let state: DashboardShareState | null = null;
            if (encoded) {
                state = decodeShareState(encoded);
            }

            if (!state && shareId) {
                state = await loadShareSnapshot(shareId);
            }

            if (!state && jobId) {
                try {
                    const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
                    const latestRes = await fetch(`${processingApiBase}/dashboards/latest/${encodeURIComponent(jobId)}`);
                    if (latestRes.ok) {
                        const latestPayload = await latestRes.json().catch(() => ({}));
                        const latestState = latestPayload && typeof latestPayload === "object" && "state" in latestPayload
                            ? (latestPayload as { state?: unknown }).state
                            : undefined;
                        if (latestState && typeof latestState === "object") {
                            state = latestState as DashboardShareState;
                        }
                    }
                } catch {
                    // Ignore and fallback below.
                }
            }

            if (cancelled) return;

            const applied = hydrateDashboardFromShareState(state);
            if (applied) {
                setIsGeneratingDashboard(false);
                let changed = false;

                if (urlObj.searchParams.get("generating") === "true") {
                    urlObj.searchParams.delete("generating");
                    changed = true;
                }
                if (urlObj.searchParams.get("open_saved") === "true") {
                    urlObj.searchParams.delete("open_saved");
                    changed = true;
                }

                if (changed) {
                    window.history.replaceState({}, "", urlObj.toString());
                }
                return;
            }

            if (jobId) {
                // No saved dashboard found: regenerate from the dataset instead of leaving the page blank.
                setWidgetConfigs([]);
                setWidgetOrder([]);
                setWidgetHeights({});
                setWidgetLayouts({});
                setIsGeneratingDashboard(true);
                urlObj.searchParams.delete("open_saved");
                urlObj.searchParams.set("generating", "true");
                window.history.replaceState({}, "", urlObj.toString());
            }
        };

        void applySharedState().finally(() => {
            if (!cancelled) {
                setIsDashboardBootstrapping(false);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [decodeShareState, hydrateDashboardFromShareState, loadShareSnapshot]);

    useEffect(() => {
        if (!hasMounted) return;
        if (widgetConfigs.length > 0) {
            setIsDashboardBootstrapping(false);
        }
    }, [hasMounted, widgetConfigs.length]);

    const handleAddAbove = (belowWidgetId: number) => {
        const newId = Math.max(-1, ...widgetConfigs.map(w => w.id)) + 1;
        const newConfig = { id: newId, type: 'new_block_placeholder', title: 'New Block', size: 'medium', explanation: '' };
        const insertIndex = Math.max(0, widgetOrder.indexOf(belowWidgetId));
        const nextOrder = [...widgetOrder];
        nextOrder.splice(insertIndex, 0, newId);

        const belowLayout = widgetLayouts[belowWidgetId];
        const seededWidth = sizeToSpan("medium");
        const seededHeight = pixelsToRows(200);
        const seededPosition = belowLayout
            ? { x: belowLayout.x, y: belowLayout.y }
            : findFirstFitPosition(widgetLayouts, seededWidth, seededHeight, 0);

        setWidgetConfigs(prev => [...prev, newConfig]);
        applyNormalizedWidgetLayout(
            {
                ...widgetLayouts,
                [newId]: {
                    ...seededPosition,
                    w: seededWidth,
                    h: seededHeight,
                },
            },
            nextOrder,
            newId
        );
    };



    const fetchColumns = async () => {
        const fallbackColumns = [
            { name: "Revenue", type: "float64", is_numeric: true },
            { name: "Units Sold", type: "int64", is_numeric: true },
            { name: "Region", type: "object", is_numeric: false },
            { name: "Fiscal Date", type: "object", is_numeric: false },
        ];

        try {
            const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
            const res = await fetch(`${processingApiBase}/dataset/${getCurrentJobId()}/columns`);
            const data = await res.json();
            const cols = Array.isArray(data?.columns) && data.columns.length > 0 ? data.columns : fallbackColumns;
            setConfigDatasetColumns(cols);
            return cols;
        } catch (e) {
            console.error(e);
            setConfigDatasetColumns(fallbackColumns);
            return fallbackColumns;
        }
    };

    const commitConfiguredWidget = () => {
        if (!configFinalWidget?.payload) {
            alert("Configure a valid chart first so it appears in Live Preview.");
            return;
        }

        const prepared = {
            type: "dynamic_chart",
            title: configFinalWidget.title || configOverlayData?.title || "Chart",
            size: "medium",
            explanation: configFinalWidget.explanation || "",
            payload: configFinalWidget.payload,
        };
        const preparedHeight = resolveInitialWidgetHeightPx(prepared);

        if (insertIntoWidgetId !== null) {
            const targetId = insertIntoWidgetId as number;
            setWidgetConfigs(prev => prev.map(w => (w.id === targetId ? { ...w, ...prepared } : w)));

            const currentLayout = widgetLayouts[targetId];
            if (currentLayout) {
                applyNormalizedWidgetLayout(
                    {
                        ...widgetLayouts,
                        [targetId]: {
                            ...currentLayout,
                            h: pixelsToRows(preparedHeight),
                        },
                    },
                    widgetOrder,
                    targetId
                );
            }
            setInsertIntoWidgetId(null);
        } else {
            const newId = Math.max(-1, ...widgetConfigs.map(w => w.id)) + 1;
            const nextOrder = [...widgetOrder, newId];
            const nextWidth = sizeToSpan(prepared.size as WidgetSizeValue);
            const nextRows = pixelsToRows(preparedHeight);
            const nextSlot = findFirstFitPosition(widgetLayouts, nextWidth, nextRows, 0);

            setWidgetConfigs(prev => [...prev, { id: newId, ...prepared }]);
            applyNormalizedWidgetLayout(
                {
                    ...widgetLayouts,
                    [newId]: {
                        ...nextSlot,
                        w: nextWidth,
                        h: nextRows,
                    },
                },
                nextOrder,
                newId
            );
        }

        setConfigOverlayOpen(false);
        setSidebarOpen(true);
        setSidebarMode("chat");
    };

    const handleAddQuickBlock = async (type: string, title: string) => {
        if (["bar_chart", "line_chart", "area_chart", "pie_chart", "donut_chart", "scatter_plot", "decomposition_tree", "data_table", "stat_card"].includes(type) || type.includes("chart")) {
            setConfigOverlayData({ type: normalizeConfigChartType(type), title });
            setConfigSelectedCols([]);
            setConfigXAxis("");
            setConfigYAxis("");
            setConfigHueAxis("");
            setConfigHueAxisMode("auto");
            setConfigZAxis("");
            setConfigZAxisMode("auto");
            setConfigSearchFilter("");
            setConfigFinalWidget(null);
            setConfigOverlayOpen(true);

            const columns = await fetchColumns();
            const defaults = pickDefaultColumnsForChart(columns, type);
            setConfigSelectedCols(defaults);

            setShowQuickBlocksGallery(false);
            return;
        }

        if (insertIntoWidgetId !== null) {
            const targetId = insertIntoWidgetId as number;
            const replacementWidget = { type, title, explanation: "" };
            const replacementHeight = resolveInitialWidgetHeightPx(replacementWidget);
            setWidgetConfigs(prev => prev.map(w => w.id === targetId ? { ...w, type, title, explanation: "" } : w));

            const currentLayout = widgetLayouts[targetId];
            if (currentLayout) {
                applyNormalizedWidgetLayout(
                    {
                        ...widgetLayouts,
                        [targetId]: {
                            ...currentLayout,
                            h: pixelsToRows(replacementHeight),
                        },
                    },
                    widgetOrder,
                    targetId
                );
            }
            setInsertIntoWidgetId(null);
        } else {
            const newId = Math.max(-1, ...widgetConfigs.map(w => w.id)) + 1;    
            let defaultSize = "medium";
            if (type === "data_table" || type === "visual_board") defaultSize = "full";
            const newWidget = { id: newId, type, title, size: defaultSize, explanation: "" };

            setWidgetConfigs(prev => [...prev, newWidget]);

            const nextOrder = [...widgetOrder, newId];
            const nextWidth = sizeToSpan(defaultSize as WidgetSizeValue);
            const nextRows = pixelsToRows(resolveInitialWidgetHeightPx(newWidget));
            const nextSlot = findFirstFitPosition(widgetLayouts, nextWidth, nextRows, 0);

            applyNormalizedWidgetLayout(
                {
                    ...widgetLayouts,
                    [newId]: {
                        ...nextSlot,
                        w: nextWidth,
                        h: nextRows,
                    },
                },
                nextOrder,
                newId
            );
        }
        setShowQuickBlocksGallery(false);
        setSidebarMode("chat");
    };



    const handleDeleteWidget = (id: number) => {
        const nextConfigs = widgetConfigs.filter(w => w.id !== id);
        const nextOrder = widgetOrder.filter(wId => wId !== id);
        const nextLayouts = { ...widgetLayouts };
        delete nextLayouts[id];

        setWidgetConfigs(nextConfigs);
        applyNormalizedWidgetLayout(nextLayouts, nextOrder);

        setWidgetImages(prev => {
            const next = { ...prev };
            delete next[id];
            return next;
        });

        if (selectedBlockId === id) {
            setSelectedBlockId(null);
        }
    };

    const handleEditWidgetTitle = (id: number, newTitle: string) => {
        setWidgetConfigs(prev => prev.map(w => w.id === id ? { ...w, title: newTitle } : w));
    };

    const handleEditWidgetSubtitle = (id: number, newSub: string) => {
        setWidgetConfigs(prev => prev.map(w => w.id === id ? { ...w, subtitle: newSub } : w));
    };

    const handleEditWidgetExplanation = (id: number, newExpl: string) => {
        setWidgetConfigs(prev => prev.map(w => w.id === id ? { ...w, explanation: newExpl } : w));
    };

    const handleBlockClick = (id: number) => {
        setSelectedBlockId(id);
        setSidebarOpen(true);
        // Open chat mode directly so users can ask about the selected widget immediately.
        setSidebarMode("chat");
        setShowChatHistory(false);
    };

    // Helper to update styles for the currently selected block
    const updateSelectedBlockStyle = (styleUpdate: Partial<WidgetStyles>) => {
        if (selectedBlockId === null) return;
        setBlockStyles(prev => ({
            ...prev,
            [selectedBlockId]: {
                ...(prev[selectedBlockId] || {}),
                ...styleUpdate
            }
        }));
    };

    const summarizeWidgetPayload = useCallback((payload: any) => {
        if (!payload || typeof payload !== "object") return undefined;

        const summary: Record<string, any> = {};
        if (typeof payload.chartType === "string") summary.chartType = payload.chartType;
        if (typeof payload.xKey === "string") summary.xKey = payload.xKey;
        if (typeof payload.yKey === "string") summary.yKey = payload.yKey;
        if (typeof payload.nameKey === "string") summary.nameKey = payload.nameKey;
        if (typeof payload.dataKey === "string") summary.dataKey = payload.dataKey;

        if (Array.isArray(payload.data)) {
            summary.dataPoints = payload.data.length;
            summary.sample = payload.data.slice(0, 3).map((row: any) => {
                if (!row || typeof row !== "object") return row;
                return Object.fromEntries(Object.entries(row).slice(0, 6));
            });
        }

        return summary;
    }, []);

    const renderWidgetTypeIcon = useCallback((widgetType?: string | null) => {
        const t = String(widgetType || "").toLowerCase();
        if (t.includes("chart") || t.includes("pie") || t.includes("bar") || t.includes("line") || t.includes("scatter")) {
            return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="4" y1="20" x2="20" y2="20" /><rect x="5" y="10" width="3" height="8" rx="1" /><rect x="10.5" y="6" width="3" height="12" rx="1" /><rect x="16" y="13" width="3" height="5" rx="1" /></svg>;
        }
        if (t.includes("table")) {
            return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="16" rx="2" /><line x1="3" y1="10" x2="21" y2="10" /><line x1="9" y1="4" x2="9" y2="20" /><line x1="15" y1="4" x2="15" y2="20" /></svg>;
        }
        if (t.includes("kpi") || t.includes("card") || t.includes("regional")) {
            return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19h16" /><path d="M7 15l3-3 3 2 4-6" /></svg>;
        }
        return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 7h10M7 12h10M7 17h6" /></svg>;
    }, []);

    const handleSend = async () => {
        if (!chatInput.trim() || thinking) return;

        const q = chatInput.trim();
        const selectedWidgetSnapshot = selectedBlockId !== null
            ? widgetConfigs.find((widget: any) => widget.id === selectedBlockId) || null
            : null;

        const selectedWidgetMeta = {
            selectedBlockId: selectedWidgetSnapshot?.id ?? null,
            selectedWidgetTitle: selectedWidgetSnapshot?.title ? String(selectedWidgetSnapshot.title) : null,
            selectedWidgetType: selectedWidgetSnapshot?.type ? String(selectedWidgetSnapshot.type) : null,
        };

        setChatInput("");
        setSelectedBlockId(null);
        setThinking(true);
        setShowChatHistory(false);
        setChatMessages((prev) => [...prev, { role: "user", text: q, ...selectedWidgetMeta }]);
        setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 30);

        try {
            const processingApiBase = process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://localhost:8000";
            const currentJobId = getCurrentJobId();

            // Check if job_id exists before making API call
            if (!currentJobId) {
                throw new Error("No dataset loaded. Please upload a dataset from the dashboard page first.");
            }

            let modelType = "unsupervised";
            let selectedModel = "";
            let selectedModels: string[] = [];

            if (typeof window !== "undefined") {
                const urlObj = new URL(window.location.href);
                modelType = urlObj.searchParams.get("model") || "unsupervised";
                selectedModel = urlObj.searchParams.get("selected_model") || "";

                const selectedModelsRaw = urlObj.searchParams.get("selected_models") || "";
                if (selectedModelsRaw) {
                    try {
                        const parsed = JSON.parse(selectedModelsRaw);
                        if (Array.isArray(parsed)) {
                            selectedModels = parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
                        }
                    } catch {
                        selectedModels = [];
                    }
                }

                if (selectedModels.length === 0 && selectedModel) {
                    selectedModels = [selectedModel];
                }
            }

            const recentHistoryForApi = [...chatMessages, { role: "user" as const, text: q }]
                .slice(-12)
                .map((message) => ({ role: message.role, text: message.text }));

            const compactWidgetContext = widgetConfigs.slice(0, 40).map((widget: any) => ({
                id: widget.id,
                type: widget.type,
                title: widget.title,
                subtitle: widget.subtitle,
                size: widget.size,
                explanation: typeof widget.explanation === "string" ? widget.explanation.slice(0, 260) : "",
                payloadSummary: summarizeWidgetPayload(widget.payload),
            }));

            const response = await fetch(`${processingApiBase}/dashboard_chat`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    job_id: currentJobId,
                    question: q,
                    modelType,
                    selectedModel: selectedModel || undefined,
                    selectedModels: selectedModels.length > 0 ? selectedModels : undefined,
                    projectTitle,
                    selectedBlockId: selectedWidgetSnapshot?.id ?? undefined,
                    focusedWidget: selectedWidgetSnapshot ? {
                        id: selectedWidgetSnapshot.id,
                        type: selectedWidgetSnapshot.type,
                        title: selectedWidgetSnapshot.title,
                        subtitle: (selectedWidgetSnapshot as any).subtitle,
                        size: selectedWidgetSnapshot.size,
                        explanation: typeof (selectedWidgetSnapshot as any).explanation === "string" ? String((selectedWidgetSnapshot as any).explanation).slice(0, 500) : "",
                        payloadSummary: summarizeWidgetPayload((selectedWidgetSnapshot as any).payload),
                    } : undefined,
                    widgetContext: compactWidgetContext,
                    chatHistory: recentHistoryForApi,
                }),
            });

            const payload = await response.json().catch(() => ({} as any));
            if (!response.ok) {
                const detail = typeof payload?.detail === "string" ? payload.detail : "Chat request failed";
                throw new Error(detail);
            }

            const answer = typeof payload?.answer === "string" && payload.answer.trim()
                ? payload.answer.trim()
                : "No insight was returned by the assistant.";

            const plainAnswer = answer
                .replace(/\*\*/g, "")
                .replace(/__/g, "")
                .replace(/`/g, "")
                .trim();

            setChatMessages((prev) => [...prev, { role: "ai", text: plainAnswer || answer }]);
            setChatHistory((prev) => [{
                id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                timestamp: new Date().toISOString(),
                question: q,
                answer: plainAnswer || answer,
                selectedBlockId: selectedWidgetMeta.selectedBlockId,
                selectedWidgetTitle: selectedWidgetMeta.selectedWidgetTitle,
                selectedWidgetType: selectedWidgetMeta.selectedWidgetType,
            }, ...prev].slice(0, 100));
        } catch (error) {
            const message = error instanceof Error ? error.message : "Unknown error";
            let fallbackAnswer = `I could not fetch insights right now. ${message}`;
            
            // Provide more helpful error messages
            if (message.includes("No dataset loaded") || message.includes("Dataset not found")) {
                fallbackAnswer = "?? No dataset is currently loaded. To use the AI chat, please:\n\n1. Go to the Dashboard page\n2. Upload a CSV or Excel file\n3. Wait for processing to complete\n4. Click 'Generate Dashboard' to return here\n\nOnce your dataset is loaded, I'll be able to answer questions about your data!";
            } else if (message.includes("fetch") || message.includes("network")) {
                fallbackAnswer = "?? Unable to connect to the backend server. Please ensure the backend is running at http://localhost:8000";
            }
            setChatMessages((prev) => [...prev, {
                role: "ai",
                text: fallbackAnswer,
            }]);
            setChatHistory((prev) => [{
                id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                timestamp: new Date().toISOString(),
                question: q,
                answer: fallbackAnswer,
                selectedBlockId: selectedWidgetMeta.selectedBlockId,
                selectedWidgetTitle: selectedWidgetMeta.selectedWidgetTitle,
                selectedWidgetType: selectedWidgetMeta.selectedWidgetType,
            }, ...prev].slice(0, 100));
        } finally {
            setThinking(false);
            setTimeout(() => chatEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
        }
    };

    const WIDGETS = widgetConfigs.map(config => {
        let content;
        const widgetStyle: WidgetStyles = {
            ...getDefaultWidgetTypography(config.type),
            ...(blockStyles[config.id] || {}),
        };
        const bodyTextStyle: React.CSSProperties = {
            ...(widgetStyle.bodyFontFamily ? { fontFamily: widgetStyle.bodyFontFamily } : {}),
            ...(widgetStyle.bodyFontSize ? { fontSize: widgetStyle.bodyFontSize } : {}),
            ...(widgetStyle.bodyFontWeight ? { fontWeight: widgetStyle.bodyFontWeight } : {}),
            ...(widgetStyle.bodyFontStyle ? { fontStyle: widgetStyle.bodyFontStyle } : {}),
            ...(widgetStyle.bodyTextDecoration ? { textDecoration: widgetStyle.bodyTextDecoration } : {}),
            ...(widgetStyle.bodyTextAlign ? { textAlign: widgetStyle.bodyTextAlign } : {}),
            ...(widgetStyle.bodyColor ? { color: widgetStyle.bodyColor } : {}),
            ...(widgetStyle.bodyLineHeight ? { lineHeight: widgetStyle.bodyLineHeight } : {}),
        };
        const contentHeadingStyle: React.CSSProperties = {
            ...(widgetStyle.fontFamily ? { fontFamily: widgetStyle.fontFamily } : {}),
            ...(widgetStyle.fontSize ? { fontSize: widgetStyle.fontSize } : {}),
            ...(widgetStyle.fontWeight ? { fontWeight: widgetStyle.fontWeight } : {}),
            ...(widgetStyle.fontStyle ? { fontStyle: widgetStyle.fontStyle } : {}),
            ...(widgetStyle.textDecoration ? { textDecoration: widgetStyle.textDecoration } : {}),
            ...(widgetStyle.textAlign ? { textAlign: widgetStyle.textAlign } : {}),
            ...(widgetStyle.color ? { color: widgetStyle.color } : {}),
        };
        
        if (config.type === "new_block_placeholder") {
            content = (
                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "20px", padding: "20px" }}>
                    <button
                        onClick={() => setWidgetConfigs(p => p.map(w => w.id === config.id ? { ...w, type: 'text_editor', title: 'Text' } : w))}
                        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", padding: "24px 32px", background: "rgba(124,58,237,0.04)", border: "2px dashed rgba(124,58,237,0.3)", borderRadius: "14px", color: "#7C3AED", cursor: "pointer", transition: "all 0.2s" }}
                        onMouseEnter={e => { e.currentTarget.style.background = "rgba(124,58,237,0.1)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.6)"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "rgba(124,58,237,0.04)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.3)"; }}
                    >
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M4 6h16M4 12h16M4 18h7"/><rect x="14" y="13" width="8" height="8" rx="1"/></svg>
                        <span style={{ fontSize: "0.9rem", fontWeight: 600 }}>Text Block</span>
                    </button>
                    <button
                        onClick={() => setWidgetConfigs(p => p.map(w => w.id === config.id ? { ...w, type: 'image_upload', title: 'Image' } : w))}
                        style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", padding: "24px 32px", background: "rgba(124,58,237,0.04)", border: "2px dashed rgba(124,58,237,0.3)", borderRadius: "14px", color: "#7C3AED", cursor: "pointer", transition: "all 0.2s" }}
                        onMouseEnter={e => { e.currentTarget.style.background = "rgba(124,58,237,0.1)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.6)"; }}
                        onMouseLeave={e => { e.currentTarget.style.background = "rgba(124,58,237,0.04)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.3)"; }}
                    >
                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                        <span style={{ fontSize: "0.9rem", fontWeight: 600 }}>Image Block</span>
                    </button>
                </div>
            );
        } else if (config.type === "text_editor") {
            content = (
                <div style={{ flex: 1, display: "flex", flexDirection: "column", padding: "12px 16px 16px", position: "relative" }}>
                    <div
                        contentEditable
                        suppressContentEditableWarning
                        onBlur={(e) => handleEditWidgetExplanation(config.id, e.currentTarget.innerText)}
                        style={{
                            flex: 1, outline: "none", fontSize: "0.95rem", color: "var(--color-text-primary)",
                            lineHeight: 1.7, minHeight: "60px", cursor: "text", whiteSpace: "pre-wrap",
                            background: "rgba(124,58,237,0.04)", borderRadius: "8px", padding: "10px 12px",
                            ...bodyTextStyle,
                        }}
                    >
                        {config.explanation || <span style={{ color: "var(--color-text-muted)" }}>Type here?</span>}
                    </div>
                    <div style={{ display: "flex", justifyContent: "center", marginTop: "12px" }}>
                        <button
                            onClick={() => { setInsertIntoWidgetId(config.id); setShowQuickBlocksGallery(true); setSidebarOpen(true); setSidebarMode("design"); }}
                            style={{

                                display: "flex", alignItems: "center", gap: "8px", padding: "8px 18px",
                                background: "rgba(124,58,237,0.08)", border: "1px solid rgba(124,58,237,0.2)",
                                borderRadius: "20px", color: "#7C3AED", fontSize: "0.82rem", fontWeight: 600,
                                cursor: "pointer", transition: "all 0.15s",
                            }}
                            onMouseEnter={e => { e.currentTarget.style.background = "rgba(124,58,237,0.16)"; }}
                            onMouseLeave={e => { e.currentTarget.style.background = "rgba(124,58,237,0.08)"; }}
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M4 12h16M4 18h7"/><rect x="14" y="13" width="8" height="8" rx="1"/></svg>
                            Quick style
                        </button>
                    </div>
                </div>
            );
        } else if (config.type === "image_upload") {
            const imgSrc = widgetImages[config.id];
            content = (
                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "16px", position: "relative" }}>
                    <input
                        type="file" accept="image/*" id={`img-input-${config.id}`} style={{ display: "none" }}
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                                const url = URL.createObjectURL(file);
                                setWidgetImages(prev => ({ ...prev, [config.id]: url }));
                            }
                        }}
                    />
                    {imgSrc ? (
                        <img
                            src={imgSrc} alt="Uploaded" onClick={() => document.getElementById(`img-input-${config.id}`)?.click()}
                            style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: "8px", cursor: "pointer", objectFit: "contain" }}
                        />
                    ) : (
                        <button
                            onClick={() => document.getElementById(`img-input-${config.id}`)?.click()}
                            style={{
                                display: "flex", flexDirection: "column", alignItems: "center", gap: "10px",
                                padding: "28px 40px", border: "2px dashed rgba(124,58,237,0.3)", borderRadius: "14px",
                                background: "rgba(124,58,237,0.04)", color: "#7C3AED", cursor: "pointer", transition: "all 0.2s",
                            }}
                            onMouseEnter={e => { e.currentTarget.style.background = "rgba(124,58,237,0.10)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.6)"; }}
                            onMouseLeave={e => { e.currentTarget.style.background = "rgba(124,58,237,0.04)"; e.currentTarget.style.borderColor = "rgba(124,58,237,0.3)"; }}
                        >
                            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                                <rect x="3" y="3" width="18" height="18" rx="3"/>
                                <circle cx="8.5" cy="8.5" r="1.5"/>
                                <polyline points="21 15 16 10 5 21"/>
                            </svg>
                            <span style={{ fontSize: "0.85rem", fontWeight: 600 }}>Browse Image</span>
                            <span style={{ fontSize: "0.72rem", color: "var(--color-text-muted)" }}>Click to choose from your PC</span>
                        </button>
                    )}
                </div>
            );
        } else if (config.type === "overview_text") {

            content = <p 
                contentEditable={!isReadOnly} suppressContentEditableWarning 
                onBlur={(e) => handleEditWidgetExplanation(config.id, e.currentTarget.innerText)}
                style={{ fontSize: "0.85rem", color: "var(--color-text-secondary)", lineHeight: 1.7, margin: 0, padding: "0 20px 20px", outline: "none", cursor: "text", whiteSpace: "pre-wrap", ...bodyTextStyle }}
                dangerouslySetInnerHTML={{ __html: config.explanation || OVERVIEW_TEXT }}
            />;
        } else if (config.type === "brand_insights") {
            const lines = config.explanation ? config.explanation.split('\n') : BRAND_INSIGHTS;
            content = (
                <ul style={{ padding: "0 20px 20px 36px", margin: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
                    {lines.map((ins: string, i: number) => (
                        <li key={i} contentEditable={!isReadOnly} suppressContentEditableWarning 
                            onBlur={(e) => {
                                const newLines = [...lines];
                                newLines[i] = e.currentTarget.innerText;
                                handleEditWidgetExplanation(config.id, newLines.join('\n'));
                            }}
                            style={{ fontSize: "0.82rem", color: "var(--color-text-secondary)", lineHeight: 1.6, outline: "none", ...bodyTextStyle }}
                            dangerouslySetInnerHTML={{ __html: ins }}
                        />
                    ))}
                </ul>
            );
        } else if (config.type === "kpi_card") {
            const k = (config as any).payload;
            const heading = (
                (typeof config.title === "string" && config.title.trim())
                || (typeof k?.label === "string" && k.label.trim())
                || (typeof k?.metric === "string" && k.metric.trim())
                || "KPI"
            ) as string;
            const valueText = String(k?.value ?? "").trim();
            const subtitleText = String(k?.subtitle ?? k?.sub ?? "").trim();
            const iconText = String(k?.icon ?? "").trim();
            content = (
                <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: "10px 12px 12px", gap: "6px" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--color-text-muted)", letterSpacing: "0.02em", textTransform: "uppercase" }}>
                        {heading}
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: subtitleText ? "2px" : "0" }}>
                        <span style={{ fontSize: "1.4rem", fontWeight: 800, color: ct.primary, letterSpacing: "-0.02em" }}>{valueText}</span>
                        {iconText ? <span style={{ fontSize: "0.95rem" }}>{iconText}</span> : null}
                    </div>
                    {subtitleText ? (
                        <div style={{ fontSize: "0.7rem", color: "var(--color-text-muted)", marginTop: "2px" }}>{subtitleText}</div>
                    ) : null}
                </div>
            );
        } else if (config.type === "chart_product_bar") {
            content = <div style={{ paddingBottom: "20px", height: "100%", minHeight: 250 }}><ProductBarChart theme={ct} hideControls={presentationMode} /></div>;
        } else if (config.type === "dynamic_chart") {
            content = <div style={{ height: "100%", minHeight: 250, display: "flex", flexDirection: "column" }}><DynamicChart payload={(config as any).payload} theme={ct} hideControls={presentationMode} fillHeight={presentationMode} /></div>;
        } else if (config.type === "chart_pie") {
            content = <div style={{ height: "100%", minHeight: 250, display: "flex", flexDirection: "column" }}><PieChart hideControls={presentationMode} /></div>;
        } else if (config.type === "chart_category") {
            content = <div style={{ height: "100%", minHeight: 250, display: "flex", flexDirection: "column" }}><CategoryChart theme={ct} hideControls={presentationMode} /></div>;
        } else if (config.type === "chart_price") {
            content = <div style={{ height: "100%", minHeight: 250, display: "flex", flexDirection: "column" }}><PriceChart theme={ct} hideControls={presentationMode} /></div>;
        } else if (config.type === "chart_stacked") {
            content = <div style={{ height: "100%", minHeight: 300, display: "flex", flexDirection: "column" }}><StackedBarChart hideControls={presentationMode} /></div>;
        } else if (config.type === "regional_card") {
            const r = (config as any).payload;
            const heading = (
                (typeof config.title === "string" && config.title.trim())
                || (typeof r?.label === "string" && r.label.trim())
                || (typeof r?.region === "string" && r.region.trim())
                || "Regional KPI"
            ) as string;
            const revenueText = typeof r?.revenue === "number"
                ? `$${(r.revenue / 1000).toFixed(1)}K`
                : String(r?.value ?? "").trim();
            const unitsText = typeof r?.units === "number"
                ? `${r.units.toLocaleString()} units`
                : String(r?.subtitle ?? r?.sub ?? "").trim();
            content = (
                <div style={{ height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: "10px 12px 12px", gap: "6px" }}>
                    <div style={{ fontSize: "0.72rem", fontWeight: 700, color: "var(--color-text-muted)", letterSpacing: "0.02em", textTransform: "uppercase" }}>
                        {heading}
                    </div>
                    <div style={{ fontSize: "1.2rem", fontWeight: 800, color: ct.primary }}>{revenueText}</div>
                    {unitsText ? <div style={{ fontSize: "0.72rem", color: "var(--color-text-muted)", marginTop: "2px" }}>{unitsText}</div> : null}
                </div>
            );
        } else if (config.type === "title_widget") {
            content = (
                <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", width: "100%", background: "transparent", minHeight: "80px" }}>
                    <span
                        contentEditable={!isReadOnly} suppressContentEditableWarning
                        onBlur={(e) => handleEditWidgetTitle(config.id, e.currentTarget.innerText)}
                        style={{ fontSize: "1.8rem", fontWeight: 800, color: "inherit", textAlign: "center", lineHeight: 1.2, outline: "none", ...contentHeadingStyle }}
                        dangerouslySetInnerHTML={{ __html: config.title || '' }}
                    />
                </div>
            );
        } else if (config.type === "table_customer") {
            content = (
                <div style={{ overflowX: "auto", padding: "0 20px 24px" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.82rem" }}>
                        <thead>
                            <tr>{["Segment", "Customers", "Avg Value", "LTV", "Growth"].map(h => (
                                <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontWeight: 700, background: ct.primary, color: "#fff", fontSize: "0.75rem" }}>{h}</th>
                            ))}</tr>
                        </thead>
                        <tbody>
                            {CUSTOMER_SEGMENTS.map((s, i) => (
                                <tr key={s.segment} style={{ background: i % 2 === 0 ? "transparent" : `${ct.primary}05` }}>
                                    <td style={{ padding: "10px 14px", borderBottom: "1px solid var(--color-border)", fontWeight: 600, color: "var(--color-text-primary)" }}>{s.segment}</td>
                                    <td style={{ padding: "10px 14px", borderBottom: "1px solid var(--color-border)", color: "var(--color-text-secondary)" }}>{s.customers.toLocaleString()}</td>
                                    <td style={{ padding: "10px 14px", borderBottom: "1px solid var(--color-border)", fontWeight: 600, color: "var(--color-text-primary)" }}>{s.avgValue}</td>
                                    <td style={{ padding: "10px 14px", borderBottom: "1px solid var(--color-border)", color: "var(--color-text-secondary)" }}>{s.ltv}</td>
                                    <td style={{ padding: "10px 14px", borderBottom: "1px solid var(--color-border)" }}>
                                        <span style={{ color: "#10B981", fontWeight: 700, fontSize: "0.78rem" }}>{s.growth}</span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            );
        } else if (config.type === "visual_board") {
            content = <div style={{ height: "150px", display: "flex", alignItems: "center", justifyContent: "center", border: "1px dashed var(--color-border)", borderRadius: "10px", color: "var(--color-text-muted)" }}>Visual board placeholder</div>;
        } else if (config.type === "insights_table") {
            const lines = config.explanation ? config.explanation.split('\n') : [
                "Alpha and Delta together account for the largest share of revenue, with Alpha the single largest contributor (?840K)", 
                "Gamma and Beta are mid-tier contributors (~415?432K each), while Epsilon contributes significantly less (~152K), indicating a long tail product"
            ];
            content = (
                <div style={{ padding: "16px 20px 20px", display: "flex", flexDirection: "column", gap: "12px" }}>
                    <h3
                        contentEditable={!isReadOnly} suppressContentEditableWarning
                        title="Double-click to edit insight title"
                        onBlur={(e) => handleEditWidgetTitle(config.id, e.currentTarget.innerText)}
                        style={{ margin: 0, fontSize: "2rem", fontWeight: 800, color: "var(--color-text-primary)", lineHeight: 1.1, outline: "none", cursor: "text" }}
                        dangerouslySetInnerHTML={{ __html: "Overall Insights" }}
                    />
                    <ul style={{ padding: "0 0 0 18px", margin: 0, display: "flex", flexDirection: "column", gap: "10px", listStyleType: "disc" }}>
                        {lines.map((ins: string, i: number) => (
                            <li key={i}
                                contentEditable={!isReadOnly}
                                suppressContentEditableWarning
                                title="Double-click to edit insight"
                                onBlur={(e) => {
                                    const newLines = [...lines];
                                    newLines[i] = e.currentTarget.innerText;
                                    handleEditWidgetExplanation(config.id, newLines.join('\n'));
                                }}
                                style={{ fontSize: "1.02rem", color: "var(--color-text-secondary)", lineHeight: 1.45, outline: "none", cursor: "text", ...bodyTextStyle }}
                                dangerouslySetInnerHTML={{ __html: ins }}
                            />
                        ))}
                    </ul>
                </div>
            );
        } else if (config.type === "bar_chart") {
            content = <div style={{ height: "100%", minHeight: 250 }}><GroupedBarChart theme={ct} hideControls={presentationMode} /></div>;
        } else if (config.type === "pie_chart_placeholder") {
            content = <div style={{ height: "200px", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-text-muted)" }}>Pie chart visualization</div>;
        } else if (config.type === "data_table") {
            content = <div style={{ height: "200px", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--color-text-muted)" }}>Data Table preview</div>;
        }

        const incomingSize = (config as any).size || "full";
        const resolvedSize = config.type === "insights_table" && incomingSize === "full" ? "medium" : incomingSize;
        const state = { ...config, content, size: resolvedSize, customStyles: widgetStyle };
        return state;
    });

    const orderedWidgets = widgetOrder.map(i => WIDGETS.find(w => w?.id === i)).filter(Boolean);

    const [containerWidthKey, setContainerWidthKey] = useState<number>(0);
    const mainContentRef = useRef<HTMLElement>(null);

    const notifyShareSuccess = useCallback(() => {
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 2000);
    }, []);

    const copyShareLink = useCallback(async (shareUrl: string) => {
        try {
            await navigator.clipboard.writeText(shareUrl);
            notifyShareSuccess();
        } catch {
            window.prompt("Copy this dashboard link:", shareUrl);
        }
    }, [notifyShareSuccess]);

    const handleShareDashboard = useCallback(async () => {
        if (isSharing || typeof window === "undefined") return;

        let shareUrl = window.location.href;
        setIsSharing(true);
        try {
            const shareState = buildDashboardShareState();

            const shareUrlObj = new URL(window.location.href);
            shareUrlObj.searchParams.set("view", "true");
            shareUrlObj.searchParams.delete("generating");
            shareUrlObj.searchParams.delete("share");
            shareUrlObj.searchParams.delete("share_id");

            // Use backend snapshot first (fast + cross-device reliable), then lightweight URL fallback.
            const shareId = await createShareSnapshot(shareState);
            if (shareId) {
                shareUrlObj.searchParams.set("share_id", shareId);
            } else {
                const lightweightState: DashboardShareState = {
                    ...shareState,
                    widgetImages: Object.fromEntries(
                        Object.entries(shareState.widgetImages || {}).filter(([, value]) =>
                            typeof value === "string" && (value.startsWith("http://") || value.startsWith("https://"))
                        )
                    ) as Record<number, string>,
                };

                const encodedState = encodeShareState(lightweightState);
                if (encodedState) {
                    const candidateUrl = new URL(shareUrlObj.toString());
                    candidateUrl.searchParams.set("share", encodedState);
                    if (candidateUrl.toString().length <= 7600) {
                        shareUrlObj.searchParams.set("share", encodedState);
                    }
                }
            }

            shareUrl = shareUrlObj.toString();

            const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };

            if (!("share" in nav)) {
                await copyShareLink(shareUrl);
                return;
            }

            const baseShareData: ShareData = {
                title: `${shareState.projectTitle || "Insight AI"} dashboard`,
                text: "Insight AI dashboard",
                url: shareUrl,
            };

            await nav.share(baseShareData);
            notifyShareSuccess();
        } catch (error) {
            if ((error as { name?: string })?.name === "AbortError") {
                return;
            }
            await copyShareLink(shareUrl);
        } finally {
            setIsSharing(false);
        }
    }, [buildDashboardShareState, copyShareLink, createShareSnapshot, encodeShareState, isSharing, notifyShareSuccess]);

    // Track width changes for the main container to re-render charts since SVG viewBoxes need state resets for 100% width scaling
    useEffect(() => {
        if (!mainContentRef.current) return;
        const observer = new ResizeObserver((entries) => {
            for (let entry of entries) {
                // Use requestAnimationFrame to debounce and prevent the "ResizeObserver loop limit exceeded" warning
                window.requestAnimationFrame(() => {
                    setContainerWidthKey(entry.contentRect.width);
                });
            }
        });
        observer.observe(mainContentRef.current);
        return () => observer.disconnect();
    }, []);

    const pMetrics = orderedWidgets.filter(w => w?.type === "kpi_card" || w?.type === "regional_card");
    const pWidgets = orderedWidgets.filter(w => w && !["new_block_placeholder", "title_widget", "kpi_card", "regional_card"].includes(w.type));
    const contentSlides = 1 + (pMetrics.length > 0 ? 1 : 0) + pWidgets.length;
    const totalSlides = contentSlides + 1;
    const closingSlideIndex = totalSlides - 1;

    const presentationChartTypes = new Set([
        "dynamic_chart",
        "chart_product_bar",
        "chart_pie",
        "chart_category",
        "chart_price",
        "chart_stacked",
        "bar_chart",
        "line_chart",
        "area_chart",
        "pie_chart",
        "donut_chart",
        "scatter_plot",
    ]);

    const toReadableLabel = (raw: any, fallback: string): string => formatReadableLabel(raw, fallback);

    const formatInsightNumber = (value: number): string => {
        if (!Number.isFinite(value)) return "N/A";
        const abs = Math.abs(value);
        if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
        if (abs >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
        return Number.isInteger(value) ? String(value) : value.toFixed(2);
    };

    const normalizeInsightText = (value: string): string => value.replace(/\s+/g, " ").trim();

    const normalizeInsightLines = (lines: string[]): string[] => (
        lines
            .map(normalizeInsightText)
            .filter(Boolean)
            .slice(0, 8)
    );

    const createInsightItem = (insight: string, recommendation: string): PresentationInsightItem => ({
        insight: normalizeInsightText(insight),
        recommendation: normalizeInsightText(recommendation),
    });

    const deriveRecommendationFromInsight = (insight: string, chartType: string): string => {
        const lower = insight.toLowerCase();
        if (lower.includes("highest") || lower.includes("top ")) {
            return "Protect the leading segment with retention, pricing, or expansion actions.";
        }
        if (lower.includes("lowest") || lower.includes("weakest") || lower.includes("laggard")) {
            return "Test a targeted intervention for the weakest segment and measure lift.";
        }
        if (lower.includes("average")) {
            return "Use the average as a benchmark and flag segments that fall below it.";
        }
        if (lower.includes("contributes about") || lower.includes("share")) {
            return "Reduce concentration risk by growing the next-best segments and diversifying exposure.";
        }
        if (lower.includes("trend") || lower.includes("moving")) {
            return "Turn the trend into a forecast and act early if momentum starts to reverse.";
        }
        if (lower.includes("relationship") || lower.includes("correlation")) {
            return "Use the stronger driver in targeting and watch for outliers that break the pattern.";
        }
        if (chartType.includes("pie") || chartType.includes("donut")) {
            return "Prioritize the largest segment while designing offers to lift smaller segments.";
        }
        if (chartType.includes("line") || chartType.includes("area")) {
            return "Use the direction of movement to decide whether to scale, defend, or intervene.";
        }
        return "Translate this pattern into a concrete pricing, targeting, or retention action.";
    };

    const normalizeInsightItem = (item: any, chartType: string): PresentationInsightItem | null => {
        if (typeof item === "string") {
            const insight = normalizeInsightText(item);
            if (!insight) return null;
            return createInsightItem(insight, deriveRecommendationFromInsight(insight, chartType));
        }

        if (!item || typeof item !== "object") return null;

        const insight = normalizeInsightText(
            String(item.insight ?? item.text ?? item.label ?? item.summary ?? item.value ?? "")
        );
        if (!insight) return null;

        const recommendationSource = normalizeInsightText(
            String(item.recommendation ?? item.action ?? item.nextStep ?? item.next_step ?? item.actionable ?? "")
        );

        return createInsightItem(
            insight,
            recommendationSource || deriveRecommendationFromInsight(insight, chartType),
        );
    };

    const getNumeric = (row: any, key: string): number | null => {
        const num = Number(row?.[key]);
        return Number.isFinite(num) ? num : null;
    };

    const summarizeSeries = (rows: any[], dimensionKey: string, metricKey: string) => {
        const validRows = rows
            .map((row) => {
                const value = getNumeric(row, metricKey);
                const rawLabel = row?.[dimensionKey] ?? row?.name ?? row?.label ?? row?.category ?? "Item";
                const label = String(rawLabel).trim() || "Item";
                if (value === null) return null;
                const state = { label, value };
                return state;
            })
            .filter(Boolean) as Array<{ label: string; value: number }>;

        if (validRows.length === 0) {
            const state = { validRows: [] as Array<{ label: string; value: number }> };
        }

        const sorted = [...validRows].sort((a, b) => b.value - a.value);
        const total = validRows.reduce((sum, item) => sum + item.value, 0);
        const state = {
            validRows,
            top: sorted[0],
            bottom: sorted[sorted.length - 1],
            average: total / validRows.length,
            total,
        };
        return state;
    };

    const computeCorrelation = (pairs: Array<{ x: number; y: number }>): number | null => {
        if (pairs.length < 2) return null;
        const meanX = pairs.reduce((sum, p) => sum + p.x, 0) / pairs.length;
        const meanY = pairs.reduce((sum, p) => sum + p.y, 0) / pairs.length;
        const numerator = pairs.reduce((sum, p) => sum + ((p.x - meanX) * (p.y - meanY)), 0);
        const denomX = Math.sqrt(pairs.reduce((sum, p) => sum + ((p.x - meanX) ** 2), 0));
        const denomY = Math.sqrt(pairs.reduce((sum, p) => sum + ((p.y - meanY) ** 2), 0));
        const denominator = denomX * denomY;
        if (!Number.isFinite(denominator) || denominator === 0) return null;
        return numerator / denominator;
    };

    const staticChartDepictionInsights: Record<string, string[]> = {
        chart_product_bar: [
            "Product-level performance is summarized by comparing each product's contribution to the selected metric.",
            "The ranking makes it easy to identify top contributors and long-tail products.",
        ],
        chart_pie: [
            "The chart shows how the total is distributed across segments through proportional share.",
            "Segment balance versus concentration is visible at a glance.",
        ],
        chart_category: [
            "Category values are compared side by side to highlight relative magnitude.",
            "High and low categories stand out as potential outliers or opportunities.",
        ],
        chart_price: [
            "Period-over-period movement is shown clearly, including positive and negative shifts.",
            "The size and direction of each change reveal volatility across the timeline.",
        ],
        chart_stacked: [
            "Composition over time is visible through segment contributions in each period.",
            "Mix shifts appear when segment shares rise or fall across periods.",
        ],
        bar_chart: [
            "Side-by-side bars compare category performance quickly and clearly.",
            "Leaders and laggards are easy to identify from the bar-height gaps.",
        ],
        line_chart: [
            "Trend direction across the ordered axis highlights sustained growth or decline.",
            "Inflection points indicate where momentum changes.",
        ],
        area_chart: [
            "Filled areas emphasize both trend direction and magnitude.",
            "Peaks in area size reveal periods of elevated activity.",
        ],
        pie_chart: [
            "Each slice represents category share within the total.",
            "Comparing slice sizes shows whether performance is concentrated or balanced.",
        ],
        donut_chart: [
            "The donut view summarizes proportional distribution while preserving segment comparison.",
            "Largest and smallest segments are immediately visible for quick interpretation.",
        ],
        scatter_plot: [
            "Point patterns show how two numeric variables move together.",
            "Clustering and spread reveal relationship strength and possible outliers.",
        ],
    };

    const buildPayloadChartInsights = (widget: any): PresentationInsightItem[] => {
        const payload = widget?.payload;
        const chartType = String(payload?.chartType || widget?.type || "chart").toLowerCase();

        const structuredPayloadInsights = Array.isArray(payload?.insights) ? payload.insights : [];
        const structuredWidgetInsights = Array.isArray(widget?.insights) ? widget.insights : [];
        const structuredInsights = [...structuredPayloadInsights, ...structuredWidgetInsights]
            .map((item) => normalizeInsightItem(item, chartType))
            .filter(Boolean) as PresentationInsightItem[];

        if (structuredInsights.length > 0) {
            return structuredInsights.slice(0, 8);
        }

        if (!payload || !Array.isArray(payload.data) || payload.data.length === 0) {
            return [
                createInsightItem(
                    "The chart needs underlying data before it can produce a meaningful insight summary.",
                    "Verify the selected fields and rerun dashboard generation so the chart can surface business actions.",
                ),
            ];
        }

        const isPieLike = chartType.includes("pie") || chartType.includes("donut");
        const isScatterLike = chartType.includes("scatter");
        const isLineLike = chartType.includes("line") || chartType.includes("area");

        const dimensionKey = String(isPieLike ? (payload.nameKey || payload.xKey || "name") : (payload.xKey || payload.nameKey || "category"));
        const metricKey = String(isPieLike ? (payload.dataKey || payload.yKey || "value") : (payload.yKey || payload.dataKey || "value"));
        const dimensionLabel = toReadableLabel(dimensionKey, "Category");
        const metricLabel = toReadableLabel(metricKey, "Value");
        const chartLabel = toReadableLabel(payload.chartType || widget?.type || "chart", "Chart");

        const items: PresentationInsightItem[] = [
            createInsightItem(
                `${chartLabel} summary: ${metricLabel.toLowerCase()} is compared across ${dimensionLabel.toLowerCase()}.`,
                deriveRecommendationFromInsight(`${chartLabel} summary: ${metricLabel.toLowerCase()} is compared across ${dimensionLabel.toLowerCase()}.`, chartType),
            ),
        ];

        const summary = summarizeSeries(payload.data, dimensionKey, metricKey);
        if (!summary.validRows.length) {
            items.push(createInsightItem(
                `The selected fields are valid, but there are no numeric ${metricLabel.toLowerCase()} values available yet for a statistical summary.`,
                "Check whether the selected measure is numeric and whether the aggregation should be changed.",
            ));
            return items.slice(0, 8);
        }

        if (summary.top) {
            const insight = `Highest ${metricLabel.toLowerCase()}: ${summary.top.label} at ${formatInsightNumber(summary.top.value)}.`;
            items.push(createInsightItem(
                insight,
                deriveRecommendationFromInsight(insight, chartType),
            ));
        }

        if (summary.bottom && summary.top && summary.bottom.label !== summary.top.label) {
            const insight = `Lowest ${metricLabel.toLowerCase()}: ${summary.bottom.label} at ${formatInsightNumber(summary.bottom.value)}.`;
            items.push(createInsightItem(
                insight,
                deriveRecommendationFromInsight(insight, chartType),
            ));
        }

        if (typeof summary.average === "number") {
            const insight = `Average ${metricLabel.toLowerCase()} is ${formatInsightNumber(summary.average)} across ${summary.validRows.length} plotted points.`;
            items.push(createInsightItem(
                insight,
                deriveRecommendationFromInsight(insight, chartType),
            ));
        }

        if (isPieLike && typeof summary.total === "number" && summary.total !== 0 && summary.top) {
            const share = (summary.top.value / summary.total) * 100;
            const insight = `${summary.top.label} contributes about ${share.toFixed(1)}% of total ${metricLabel.toLowerCase()}.`;
            items.push(createInsightItem(
                insight,
                deriveRecommendationFromInsight(insight, chartType),
            ));
        }

        if (isLineLike && summary.validRows.length >= 2) {
            const first = summary.validRows[0];
            const last = summary.validRows[summary.validRows.length - 1];
            const delta = last.value - first.value;
            const trend = Math.abs(delta) < 1e-9 ? "stable" : delta > 0 ? "upward" : "downward";
            const insight = `Overall trend is ${trend}, moving from ${first.label} (${formatInsightNumber(first.value)}) to ${last.label} (${formatInsightNumber(last.value)}).`;
            items.push(createInsightItem(
                insight,
                deriveRecommendationFromInsight(insight, chartType),
            ));
        }

        if (isScatterLike) {
            const xKey = String(payload.xKey || "x");
            const yKey = String(payload.yKey || "y");
            const pairs = payload.data
                .map((row: any) => {
                    const x = Number(row?.[xKey]);
                    const y = Number(row?.[yKey]);
                    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
                    const state = { x, y };
                    return state;
                })
                .filter(Boolean) as Array<{ x: number; y: number }>;

            const corr = computeCorrelation(pairs);
            if (corr !== null) {
                const relation = corr > 0.2 ? "positive" : corr < -0.2 ? "negative" : "weak";
                const insight = `The relationship between ${toReadableLabel(xKey, "X").toLowerCase()} and ${toReadableLabel(yKey, "Y").toLowerCase()} appears ${relation} (r=${corr.toFixed(2)}).`;
                items.push(createInsightItem(
                    insight,
                    deriveRecommendationFromInsight(insight, chartType),
                ));
            }
        }

        return items.slice(0, 8);
    };

    const isPresentationChartWidget = (widget: any): boolean => {
        const type = String(widget?.type || "").toLowerCase();
        const payloadType = String(widget?.payload?.chartType || "").toLowerCase();
        if (presentationChartTypes.has(type)) return true;
        if (type.includes("chart")) return true;
        return Boolean(payloadType);
    };

    const getPresentationInsightItems = (widget: any): PresentationInsightItem[] => {
        const widgetId = Number(widget?.id);
        const chartType = String(widget?.payload?.chartType || widget?.type || "chart").toLowerCase();
        const baseItems = buildPayloadChartInsights(widget);

        if (Number.isFinite(widgetId)) {
            const overridden = presentationInsightOverrides[widgetId];
            if (Array.isArray(overridden) && overridden.length > 0) {
                return overridden
                    .slice(0, 8)
                    .map((line, index) => createInsightItem(
                        line,
                        baseItems[index]?.recommendation || deriveRecommendationFromInsight(line, chartType),
                    ));
            }
        }

        if (baseItems.length > 0) return baseItems;

        const type = String(widget?.type || "").toLowerCase();
        const staticLines = staticChartDepictionInsights[type];
        if (staticLines && staticLines.length > 0) {
            return staticLines.slice(0, 8).map((line) => createInsightItem(
                line,
                deriveRecommendationFromInsight(line, chartType || type),
            ));
        }

        const fallbackTopic = toReadableLabel(widget?.title || "the primary metric relationship", "the primary metric relationship").toLowerCase();
        return [
            createInsightItem(
                `The chart focuses on ${fallbackTopic}.`,
                "Use this slide to decide where to test, invest, or reallocate resources.",
            ),
            createInsightItem(
                "The primary comparison is explained through the chart's axes and encoded values.",
                "Prioritize the segment or trend that changes the business outcome most.",
            ),
        ];
    };

    const handlePresentationInsightEdit = (
        widgetId: number,
        lineIndex: number,
        nextText: string,
        currentItems: PresentationInsightItem[]
    ) => {
        const updatedItems = [...currentItems];
        if (!updatedItems[lineIndex]) return;
        updatedItems[lineIndex] = {
            ...updatedItems[lineIndex],
            insight: nextText,
        };

        const normalized = normalizeInsightLines(updatedItems.map((item) => item.insight));
        if (normalized.length === 0) return;

        setPresentationInsightOverrides((prev) => ({
            ...prev,
            [widgetId]: normalized,
        }));
        handleEditWidgetExplanation(widgetId, normalized.join("\n"));
    };

    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            if (!presentationMode) return;
            if (e.key === "Escape") setPresentationMode(false);
            if (e.key === "ArrowRight") setCurrentSlide(s => Math.min(s + 1, totalSlides - 1));
            if (e.key === "ArrowLeft") setCurrentSlide(s => Math.max(s - 1, 0));
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [presentationMode, totalSlides]);

    const selectedWidget = selectedBlockId !== null
        ? WIDGETS.find((w: any) => w?.id === selectedBlockId)
        : undefined;

    const isBoardWorkspace = workspaceTab === "board";
    const showCanvasSkeleton = isBoardWorkspace && hasMounted && (isGeneratingDashboard || isDashboardBootstrapping) && widgetConfigs.length === 0;


    return (
        <div style={{ height: "100vh", overflow: "hidden", background: "var(--color-bg)", fontFamily: "Inter,sans-serif", display: "flex", flexDirection: "column" }}>

            {/* -- DASHBOARD GENERATION LOADING OVERLAY -- */}
            {(hasMounted && isGeneratingDashboard) && (
                <div style={{
                    position: "fixed", inset: 0, zIndex: 9999,
                    background: "rgba(0,0,0,0.72)", backdropFilter: "blur(8px)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    animation: "fadeIn 0.3s ease",
                }}>
                    <div style={{
                        width: "100%",
                        maxWidth: "580px",
                        margin: "16px",
                        background: "var(--color-glass-solid)",
                        border: "1px solid rgba(0,209,255,0.2)",
                        borderRadius: "20px",
                        boxShadow: "0 40px 120px rgba(0,0,0,0.55), 0 0 0 1px rgba(0,209,255,0.06)",
                        animation: "fadeInUp 0.3s ease",
                    }}>
                        <div style={{ padding: "28px 28px 30px" }}>
                            {/* Step indicator (Dashboard = step 5 active) */}
                            <div style={{ display: "flex", alignItems: "center", gap: "0", marginBottom: "28px" }}>
                                {["Upload", "Analysis", "Configure", "Dashboard"].map((step, i, arr) => (
                                    <div key={step} style={{ display: "flex", alignItems: "center", flex: i < arr.length - 1 ? 1 : "none" }}>
                                        <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                                            <div style={{
                                                width: "24px", height: "24px", borderRadius: "50%",
                                                background: i < 4 ? "#00D1FF" : "rgba(0,209,255,0.15)",
                                                border: i === 4 ? "2px solid #00D1FF" : "none",
                                                display: "flex", alignItems: "center", justifyContent: "center",
                                                fontSize: "0.65rem", fontWeight: 700,
                                                color: i < 4 ? "#000" : "#00D1FF",
                                                boxShadow: i === 4 ? "0 0 12px rgba(0,209,255,0.35)" : "none",
                                            }}>
                                                {i < 4 ? "?" : "5"}
                                            </div>
                                            <span style={{
                                                fontSize: "0.68rem",
                                                fontWeight: i === 4 ? 600 : 400,
                                                color: i === 4 ? "#00D1FF" : "var(--color-text-secondary)",
                                                whiteSpace: "nowrap",
                                            }}>
                                                {step}
                                            </span>
                                        </div>
                                        {i < arr.length - 1 && (
                                            <div style={{
                                                flex: 1,
                                                height: "1px",
                                                margin: "0 6px",
                                                background: "#00D1FF",
                                            }} />
                                        )}
                                    </div>
                                ))}
                            </div>

                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "16px" }}>
                                <div style={{
                                    width: "64px", height: "64px", borderRadius: "50%",
                                    border: "3px solid rgba(0,209,255,0.16)",
                                    borderTop: "3px solid #00D1FF",
                                    animation: "spin 1s linear infinite",
                                    boxShadow: "0 0 24px rgba(0,209,255,0.25)",
                                }} />

                                <div style={{ textAlign: "center" }}>
                                    <div style={{
                                        fontSize: "1.35rem",
                                        fontWeight: 800,
                                        color: "var(--color-text-primary)",
                                        letterSpacing: "-0.02em",
                                        marginBottom: "6px",
                                    }}>
                                        Generating Dashboard
                                    </div>
                                    <p style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)", margin: 0 }}>
                                        Building your dashboard from selected model(s). This screen will close automatically when ready.
                                    </p>
                                </div>

                                <div style={{
                                    width: "100%", height: "4px", borderRadius: "100px",
                                    background: "var(--color-subtle)", overflow: "hidden", marginTop: "6px",
                                }}>
                                    <div style={{
                                        height: "100%",
                                        background: "linear-gradient(90deg, #00D1FF, #8B5CF6, #00D1FF)",
                                        backgroundSize: "200% 100%",
                                        animation: "shimmer 1.5s linear infinite",
                                    }} />
                                </div>

                                <div style={{ display: "flex", flexDirection: "column", gap: "10px", alignItems: "flex-start", width: "100%" }}>
                                    {["Finalizing model insights", "Designing widget layout", "Preparing interactive dashboard"].map((step, i) => (
                                        <div key={i} style={{
                                            display: "flex", alignItems: "center", gap: "10px",
                                            color: "var(--color-text-secondary)", fontSize: "0.82rem",
                                            animation: `fadeInUp 0.45s ease ${i * 0.2}s both`,
                                        }}>
                                            <div style={{
                                                width: "7px", height: "7px", borderRadius: "50%",
                                                background: "#00D1FF", boxShadow: "0 0 10px rgba(0,209,255,0.7)",
                                            }} />
                                            {step}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* -- STICKY HEADER -- */}
            <header style={{
                position: "sticky", top: 0, zIndex: 200,
                background: "var(--color-nav-bg)", backdropFilter: "blur(20px)",
                borderBottom: "1px solid var(--color-border)",
                padding: "0 16px", height: "52px",
                display: "flex", alignItems: "center", gap: "10px", flexShrink: 0,
            }}>
                {/* LEFT: Logo + project title + dropdown menu */}
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0, position: "relative" }}>
                    <img src="/logo.jpg" alt="Insight AI"
                        style={{ width: "28px", height: "28px", borderRadius: "7px", objectFit: "cover", display: "block", flexShrink: 0 }} />

                    {/* Title button ? opens dropdown */}
                    <button onClick={() => { if (!isRenaming && !isReadOnly) setTitleMenuOpen(o => !o); }} style={{
                        display: "flex", alignItems: "center", gap: "5px",
                        background: "none", border: "none", cursor: "pointer", padding: "4px 6px",
                        borderRadius: "6px", transition: "background 0.15s",
                    }}
                        onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                        onMouseLeave={e => e.currentTarget.style.background = "none"}>
                        <span style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--color-text-primary)", whiteSpace: "nowrap" }}>
                            {projectTitle.length > 33 ? projectTitle.substring(0, 33) + "..." : projectTitle}
                        </span>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
                            style={{ color: "var(--color-text-muted)", flexShrink: 0, transform: titleMenuOpen ? "rotate(180deg)" : "none", transition: "transform 0.2s" }}>
                            <polyline points="6 9 12 15 18 9" />
                        </svg>
                    </button>

                    {/* Inline rename input */}
                    {isRenaming && (
                        <form onSubmit={(e) => { e.preventDefault(); if (renameValue.trim()) setProjectTitle(renameValue.trim()); setIsRenaming(false); }}
                            style={{
                                position: "absolute", top: "calc(100% + 8px)", left: 0, zIndex: 310, display: "flex", alignItems: "center", gap: "6px",
                                background: "var(--color-surface)", border: "1px solid rgba(124,58,237,0.4)",
                                borderRadius: "10px", padding: "8px 10px", boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
                                minWidth: "280px",
                            }}>
                            <input
                                autoFocus
                                value={renameValue}
                                onChange={e => setRenameValue(e.target.value)}
                                onKeyDown={e => { if (e.key === "Escape") setIsRenaming(false); }}
                                placeholder={projectTitle}
                                style={{
                                    flex: 1, padding: "6px 10px", borderRadius: "7px",
                                    border: "1px solid var(--color-border)",
                                    background: "var(--color-subtle)",
                                    color: "var(--color-text-primary)",
                                    fontSize: "0.85rem", outline: "none",
                                }}
                                onFocus={e => { e.target.style.borderColor = "#7C3AED"; }}
                                onBlur={e => { e.target.style.borderColor = "var(--color-border)"; }}
                            />
                            <button type="submit" style={{
                                padding: "6px 12px", borderRadius: "7px", border: "none",
                                background: "#7C3AED", color: "#fff",
                                fontSize: "0.82rem", fontWeight: 600, cursor: "pointer",
                            }}>?</button>
                            <button type="button" onClick={() => setIsRenaming(false)} style={{
                                padding: "6px 10px", borderRadius: "7px",
                                border: "1px solid var(--color-border)",
                                background: "transparent", color: "var(--color-text-muted)",
                                fontSize: "0.82rem", cursor: "pointer",
                            }}>?</button>
                        </form>
                    )}

                    {/* -- DROPDOWN MENU -- */}
                    {titleMenuOpen && (
                        <>
                            {/* Backdrop to close on outside click */}
                            <div onClick={() => setTitleMenuOpen(false)}
                                style={{ position: "fixed", inset: 0, zIndex: 290 }} />
                            <div style={{
                                position: "absolute", top: "calc(100% + 10px)", left: 0,
                                zIndex: 300, minWidth: "240px",
                                background: "var(--color-surface)",
                                border: "1px solid var(--color-border)",
                                borderRadius: "14px",
                                boxShadow: "0 8px 32px rgba(0,0,0,0.18)",
                                overflow: "hidden",
                                padding: "6px 0",
                            }}>
                                {/* Home */}
                                <button onClick={() => { setTitleMenuOpen(false); router.push("/dashboard"); }} style={{
                                    display: "flex", alignItems: "center", gap: "10px", width: "100%",
                                    padding: "9px 16px", background: "none", border: "none",
                                    cursor: "pointer", color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                    textAlign: "left", transition: "background 0.12s",
                                }}
                                    onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                                    onMouseLeave={e => e.currentTarget.style.background = "none"}>
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0, opacity: 0.6 }}><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></svg>
                                    Home
                                </button>

                                {/* Create new project */}
                                <button onClick={() => { setTitleMenuOpen(false); router.push("/dashboard"); }} style={{
                                    display: "flex", alignItems: "center", gap: "10px", width: "100%",
                                    padding: "9px 16px", background: "none", border: "none",
                                    cursor: "pointer", color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                    textAlign: "left", transition: "background 0.12s",
                                }}
                                    onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                                    onMouseLeave={e => e.currentTarget.style.background = "none"}>
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0, opacity: 0.6 }}><rect x="2" y="3" width="20" height="14" rx="2" /><line x1="8" y1="21" x2="16" y2="21" /><line x1="12" y1="17" x2="12" y2="21" /></svg>
                                    Create new project
                                </button>

                                {/* Rename project */}
                                <button onClick={() => { setTitleMenuOpen(false); setRenameValue(projectTitle); setIsRenaming(true); }} style={{
                                    display: "flex", alignItems: "center", gap: "10px", width: "100%",
                                    padding: "9px 16px", background: "none", border: "none",
                                    cursor: "pointer", color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                    textAlign: "left", transition: "background 0.12s",
                                }}
                                    onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                                    onMouseLeave={e => e.currentTarget.style.background = "none"}>
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0, opacity: 0.6 }}><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                                    Rename project
                                </button>

                                {/* Divider */}
                                <div style={{ height: "1px", background: "var(--color-border)", margin: "6px 0" }} />

                                {/* Help */}
                                <button onClick={() => setTitleMenuOpen(false)} style={{
                                    display: "flex", alignItems: "center", gap: "10px", width: "100%",
                                    padding: "9px 16px", background: "none", border: "none",
                                    cursor: "pointer", color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                    textAlign: "left", transition: "background 0.12s",
                                }}
                                    onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                                    onMouseLeave={e => e.currentTarget.style.background = "none"}>
                                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ flexShrink: 0, opacity: 0.6 }}><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" /><line x1="12" y1="17" x2="12.01" y2="17" /></svg>
                                    Help
                                </button>
                            </div>
                        </>
                    )}
                </div>

                {/* << collapse toggle */}
                {!isReadOnly && (
                    <button onClick={() => setSidebarOpen(o => !o)} title={sidebarOpen ? "Close sidebar" : "Open sidebar"}
                        style={{
                            display: "flex", alignItems: "center", justifyContent: "center",
                            width: "28px", height: "28px", borderRadius: "7px", flexShrink: 0,
                            border: "1px solid var(--color-border)", background: "var(--color-subtle)",
                            color: "var(--color-text-muted)", cursor: "pointer", transition: "all 0.15s",
                        }}
                        onMouseEnter={e => { e.currentTarget.style.borderColor = ct.primary; e.currentTarget.style.color = ct.primary; }}
                        onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-muted)"; }}>
                        {sidebarOpen
                            ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M11 19l-7-7 7-7M18 19l-7-7 7-7" /></svg>
                            : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M13 5l7 7-7 7M6 5l7 7-7 7" /></svg>}
                    </button>
                )}

                <div style={{ display: "flex", alignItems: "center", gap: "4px", padding: "4px", borderRadius: "10px", background: "var(--color-surface)", border: "1px solid var(--color-border)", boxShadow: "0 1px 2px rgba(0,0,0,0.04)" }}>
                        {[
                            { key: "board", label: "Board", icon: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 4v16" /></svg> },
                            { key: "data", label: "Data", icon: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><ellipse cx="12" cy="5" rx="7" ry="3" /><path d="M5 5v14c0 1.7 3.1 3 7 3s7-1.3 7-3V5" /><path d="M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></svg> },
                            { key: "models", label: "Models", icon: <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5z" /><path d="M2 17l10 5 10-5" /><path d="M2 12l10 5 10-5" /></svg> },
                        ].map((tab) => {
                            const active = workspaceTab === tab.key;
                            return (
                                <button
                                    key={tab.key}
                                    onClick={() => setWorkspaceTab(tab.key as "board" | "data" | "models")}
                                    style={{
                                        display: "flex", alignItems: "center", gap: "6px", padding: "7px 13px",
                                        borderRadius: "8px", border: "none",
                                        background: active ? "rgba(99,123,242,0.14)" : "transparent",
                                        color: active ? "#637BF2" : "var(--color-text-secondary)",
                                        fontSize: "0.8rem", fontWeight: active ? 700 : 600, cursor: "pointer",
                                        transition: "all 0.15s", boxShadow: active ? "inset 0 0 0 1px rgba(99,123,242,0.18)" : "none",
                                    }}
                                    onMouseEnter={e => { if (!active) { e.currentTarget.style.background = "rgba(99,123,242,0.08)"; e.currentTarget.style.color = "#637BF2"; } }}
                                    onMouseLeave={e => { if (!active) { e.currentTarget.style.background = "transparent"; e.currentTarget.style.color = "var(--color-text-secondary)"; } }}
                                >
                                    {tab.icon}
                                    {tab.label}
                                </button>
                            );
                        })}
                    </div>

                {/* Design button container */}
                {!isReadOnly && (
                    <div style={{ position: "relative" }}>
                        <button onClick={() => {
                            setSidebarOpen(true);
                            setSidebarMode(m => m === "design" ? "chat" : "design");
                        }} style={{
                            display: "flex", alignItems: "center", gap: "6px", padding: "5px 13px",
                            borderRadius: "8px", background: sidebarMode === "design" ? "rgba(139,92,246,0.22)" : "rgba(139,92,246,0.10)",
                            border: "1px solid rgba(139,92,246,0.22)", color: "#7C3AED",
                            fontSize: "0.8rem", fontWeight: 600, cursor: "pointer", flexShrink: 0, transition: "all 0.15s",
                        }}
                            onMouseEnter={e => { e.currentTarget.style.background = "rgba(139,92,246,0.22)"; }}
                            onMouseLeave={e => { e.currentTarget.style.background = sidebarMode === "design" ? "rgba(139,92,246,0.22)" : "rgba(139,92,246,0.10)"; }}>
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" /><circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
                                <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" /><circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
                                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
                            </svg>
                            Design
                        </button>
                    </div>
                )}

                {/* SPACER */}
                <div style={{ flex: 1 }} />

                {/* RIGHT: Present ? Share ? Export ? Upgrade ? ??? ? theme */}
                <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
                    {[
                        { label: "Present", icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="3" width="20" height="14" rx="2" /><polyline points="8 21 12 17 16 21" /><line x1="12" y1="17" x2="12" y2="21" /></svg> },
                        { label: "Share", icon: <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" /></svg> },
                    ].map(btn => (
                        <button key={btn.label} disabled={(btn.label === "Share" && isSharing)} onClick={async () => {
                            if (btn.label === "Present") {
                                setPresentationMode(true);
                                setCurrentSlide(0);
                            } else if (btn.label === "Share") {
                                await handleShareDashboard();
                            }
                        }} style={{
                            display: "flex", alignItems: "center", gap: "5px", padding: "5px 11px",
                            borderRadius: "7px", border: "1px solid var(--color-border)",
                            background: (btn.label === "Share" && shareCopied) ? "rgba(16, 185, 129, 0.15)" : "var(--color-subtle)", 
                            color: (btn.label === "Share" && shareCopied) ? "#10B981" : "var(--color-text-secondary)",
                            fontSize: "0.78rem", fontWeight: 500, cursor: ((btn.label === "Export" && isExporting) || (btn.label === "Share" && isSharing)) ? "wait" : "pointer", transition: "all 0.15s",
                            opacity: ((btn.label === "Export" && isExporting) || (btn.label === "Share" && isSharing)) ? 0.7 : 1,
                        }}
                            onMouseEnter={e => { if (!(btn.label === "Export" && isExporting) && !(btn.label === "Share" && (shareCopied || isSharing))) { e.currentTarget.style.borderColor = ct.primary; e.currentTarget.style.color = ct.primary; } }}
                            onMouseLeave={e => { if (!(btn.label === "Export" && isExporting) && !(btn.label === "Share" && (shareCopied || isSharing))) { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; } }}>
                            {btn.label === "Export" && isExporting ? (
                                <>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: "spin 1s linear infinite" }}>
                                        <g opacity="0.3"><circle cx="12" cy="12" r="10" /></g>
                                        <path d="M12 2v4" /><path d="M12 18v4" /><path d="M4.93 4.93l2.83 2.83" /><path d="M16.24 16.24l2.83 2.83" /><path d="M2 12h4" /><path d="M18 12h4" /><path d="M4.93 19.07l2.83-2.83" /><path d="M16.24 7.76l2.83-2.83" />
                                    </svg>
                                    Exporting...
                                </>
                            ) : btn.label === "Share" && isSharing ? (
                                <>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: "spin 1s linear infinite" }}>
                                        <g opacity="0.3"><circle cx="12" cy="12" r="10" /></g>
                                        <path d="M12 2v4" /><path d="M12 18v4" /><path d="M4.93 4.93l2.83 2.83" /><path d="M16.24 16.24l2.83 2.83" /><path d="M2 12h4" /><path d="M18 12h4" /><path d="M4.93 19.07l2.83-2.83" /><path d="M16.24 7.76l2.83-2.83" />
                                    </svg>
                                    Sharing...
                                </>
                            ) : btn.label === "Share" && shareCopied ? (
                                <>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12" /></svg>
                                    Copied!
                                </>
                            ) : (
                                <>{btn.icon}{btn.label}</>
                            )}
                        </button>
                    ))}

                    {/* Export button with dropdown */}
                    <div style={{ position: "relative" }}>
                        <button 
                            disabled={isExporting}
                            onClick={(e) => { e.stopPropagation(); setShowExportDropdown(!showExportDropdown); }}
                            style={{
                                display: "flex", alignItems: "center", gap: "5px", padding: "5px 11px",
                                borderRadius: "7px", border: "1px solid var(--color-border)",
                                background: "var(--color-subtle)",
                                color: "var(--color-text-secondary)",
                                fontSize: "0.78rem", fontWeight: 500, 
                                cursor: isExporting ? "wait" : "pointer", 
                                transition: "all 0.15s",
                                opacity: isExporting ? 0.7 : 1,
                            }}
                            onMouseEnter={e => { if (!isExporting) { e.currentTarget.style.borderColor = ct.primary; e.currentTarget.style.color = ct.primary; } }}
                            onMouseLeave={e => { if (!isExporting) { e.currentTarget.style.borderColor = "var(--color-border)"; e.currentTarget.style.color = "var(--color-text-secondary)"; } }}>
                            {isExporting ? (
                                <>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ animation: "spin 1s linear infinite" }}>
                                        <g opacity="0.3"><circle cx="12" cy="12" r="10" /></g>
                                        <path d="M12 2v4" /><path d="M12 18v4" /><path d="M4.93 4.93l2.83 2.83" /><path d="M16.24 16.24l2.83 2.83" /><path d="M2 12h4" /><path d="M18 12h4" /><path d="M4.93 19.07l2.83-2.83" /><path d="M16.24 7.76l2.83-2.83" />
                                    </svg>
                                    Exporting...
                                </>
                            ) : (
                                <>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                        <polyline points="7 10 12 15 17 10" />
                                        <line x1="12" y1="15" x2="12" y2="3" />
                                    </svg>
                                    Export
                                </>
                            )}
                        </button>
                        {showExportDropdown && !isExporting && (
                            <div style={{
                                position: "absolute", top: "calc(100% + 4px)", right: 0,
                                background: "var(--color-bg)", border: "1px solid var(--color-border)",
                                borderRadius: "8px", boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
                                minWidth: "120px", zIndex: 1000,
                                overflow: "hidden"
                            }}>
                                <button onClick={async () => {
                                    setShowExportDropdown(false);
                                    setIsExporting(true);
                                    await new Promise(r => setTimeout(r, 50));
                                    try {
                                        if (mainContentRef.current) {
                                            const el = mainContentRef.current;
                                            const html2canvas = (await import('html2canvas')).default;
                                            const { jsPDF } = await import('jspdf');
                                            const originalOverflowY = el.style.overflowY;
                                            const originalHeight = el.style.height;
                                            el.style.overflowY = "visible";
                                            el.style.height = "auto";
                                            const canvas = await html2canvas(el, {
                                                scale: 2, useCORS: true, logging: false,
                                                backgroundColor: stylingBgColor || '#ffffff',
                                                height: el.scrollHeight, windowHeight: el.scrollHeight
                                            });
                                            el.style.overflowY = originalOverflowY;
                                            el.style.height = originalHeight;
                                            const imgData = canvas.toDataURL('image/png');
                                            const pdf = new jsPDF({
                                                orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
                                                unit: 'px', format: [canvas.width, canvas.height]
                                            });
                                            pdf.addImage(imgData, 'PNG', 0, 0, canvas.width, canvas.height);
                                            pdf.save(`${projectTitle || 'Dashboard'}.pdf`);
                                        }
                                    } catch (error) {
                                        console.error('Failed to export PDF:', error);
                                    } finally {
                                        setIsExporting(false);
                                    }
                                }} style={{
                                    width: "100%", padding: "10px 14px", border: "none",
                                    background: "transparent", color: "var(--color-text)",
                                    fontSize: "0.82rem", textAlign: "left", cursor: "pointer",
                                    display: "flex", alignItems: "center", gap: "8px"
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                        <polyline points="14 2 14 8 20 8" />
                                    </svg>
                                    Export as PDF
                                </button>
                                <button onClick={async () => {
                                    setShowExportDropdown(false);
                                    setIsExporting(true);
                                    await new Promise(r => setTimeout(r, 50));
                                    try {
                                        const html2canvas = (await import('html2canvas')).default;
                                        if (!(window as any).PptxGenJS) {
                                                await new Promise((resolve, reject) => {
                                                    const script = document.createElement('script');
                                                    script.src = 'https://cdn.jsdelivr.net/npm/pptxgenjs@3.12.0/dist/pptxgen.bundle.js';
                                                    script.onload = resolve;
                                                    script.onerror = reject;
                                                    document.head.appendChild(script);
                                                });
                                            }

                                            if (widgetConfigs.length === 0) {
                                                alert('No slides to export.');
                                                return;
                                            }

                                            const pptTotalSlides = contentSlides + 1;
                                            const pptx = new (window as any).PptxGenJS();
                                            pptx.layout = "LAYOUT_WIDE";

                                            // Show presentation mode with a blocking overlay on top
                                            const blocker = document.createElement('div');
                                            blocker.style.cssText = `position:fixed;inset:0;z-index:99999;background:${stylingBgColor || '#F0F4F9'};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-family:Inter,sans-serif;`;
                                            blocker.innerHTML = `<div style="width:48px;height:48px;border:4px solid #e2e8f0;border-top-color:#7C3AED;border-radius:50%;animation:spin 1s linear infinite"></div><div style="font-size:1rem;font-weight:600;color:#7C3AED">Exporting slides...</div><div id="ppt-progress" style="font-size:0.82rem;color:#94a3b8">Slide 0 of ${pptTotalSlides}</div>`;
                                            document.body.appendChild(blocker);

                                            const wasInPresentationMode = presentationMode;
                                            const prevSlide = currentSlide;

                                            try {
                                                setPresentationMode(true);

                                                for (let slideIdx = 0; slideIdx < pptTotalSlides; slideIdx++) {
                                                    const progressEl = document.getElementById('ppt-progress');
                                                    if (progressEl) progressEl.textContent = `Slide ${slideIdx + 1} of ${pptTotalSlides}`;

                                                    setCurrentSlide(slideIdx);
                                                    // Wait for slide to fully render (charts, fonts, SVGs)
                                                    await new Promise(r => setTimeout(r, 3000));

                                                    const overlayEl = document.querySelector('[data-ppt-overlay="true"]') as HTMLElement;
                                                    if (!overlayEl) continue;

                                                    // Temporarily hide non-content elements (X button, nav dots, edit toggle)
                                                    const hideSelectors = ['[data-ppt-hide="true"]'];
                                                    const hiddenEls: HTMLElement[] = [];
                                                    for (const sel of hideSelectors) {
                                                        overlayEl.querySelectorAll(sel).forEach((el) => {
                                                            const htmlEl = el as HTMLElement;
                                                            hiddenEls.push(htmlEl);
                                                            htmlEl.style.display = 'none';
                                                        });
                                                    }

                                                    // Also hide the close button
                                                    const closeBtn = overlayEl.querySelector('button[style*="absolute"]') as HTMLElement;
                                                    if (closeBtn) {
                                                        hiddenEls.push(closeBtn);
                                                        closeBtn.style.display = 'none';
                                                    }

                                                    const canvas = await html2canvas(overlayEl, {
                                                        scale: 3,
                                                        useCORS: true,
                                                        logging: false,
                                                        backgroundColor: slideIdx === 0 ? ct.primary : (stylingBgColor || '#ffffff'),
                                                        ignoreElements: (el) => el === blocker,
                                                        width: overlayEl.offsetWidth,
                                                        height: overlayEl.offsetHeight,
                                                        windowWidth: overlayEl.offsetWidth,
                                                        windowHeight: overlayEl.offsetHeight,
                                                    });

                                                    // Restore hidden elements
                                                    for (const el of hiddenEls) {
                                                        el.style.display = '';
                                                    }

                                                    const imgData = canvas.toDataURL('image/png');
                                                    const slide = pptx.addSlide();
                                                    slide.addImage({ data: imgData, x: 0, y: 0, w: '100%', h: '100%' });
                                                }

                                                await pptx.writeFile({ fileName: `${projectTitle || 'Dashboard'}.pptx` });
                                            } finally {
                                                document.body.removeChild(blocker);
                                                setPresentationMode(wasInPresentationMode);
                                                setCurrentSlide(wasInPresentationMode ? prevSlide : 0);
                                            }

                                    } catch (error) {
                                        console.error('Failed to export PPT:', error);
                                        alert('Failed to export PowerPoint. Please try again.');
                                    } finally {
                                        setIsExporting(false);
                                    }
                                }} style={{
                                    width: "100%", padding: "10px 14px", border: "none",
                                    background: "transparent", color: "var(--color-text)",
                                    fontSize: "0.82rem", textAlign: "left", cursor: "pointer",
                                    display: "flex", alignItems: "center", gap: "8px"
                                }}
                                onMouseEnter={e => e.currentTarget.style.background = "var(--color-subtle)"}
                                onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <rect x="2" y="3" width="20" height="14" rx="2" />
                                        <line x1="8" y1="21" x2="16" y2="21" />
                                        <line x1="12" y1="17" x2="12" y2="21" />
                                    </svg>
                                    Export as PPT
                                </button>
                            </div>
                        )}
                    </div>

                    {/* Theme toggle */}
                    <button onClick={toggle} className="theme-toggle" title="Toggle app theme">
                        {appTheme === "dark"
                            ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg>
                            : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>}
                    </button>
                </div>
            </header>

            {/* -- BODY (sidebar + main) -- */}
            <div style={{ flex: 1, display: "flex", minHeight: 0 }}>

                {/* -- LEFT AI SIDEBAR -- */}
                <aside style={{
                    width: sidebarOpen ? sidebarWidth : 0, flexShrink: 0,
                    overflow: "hidden",
                    transition: isResizing ? "none" : "width 0.25s ease",
                    borderRight: "1px solid var(--color-border)",
                    background: "var(--color-subtle)",
                    display: "flex", flexDirection: "column",
                    position: "relative",
                }}>
                    <div style={{ width: sidebarOpen ? sidebarWidth : 260, height: "100%", display: "flex", flexDirection: "column", overflowX: "hidden" }}>

                        {/* -- Scrollable section -- */}
                        <div style={{ flex: 1, overflowY: "auto", padding: "16px 12px 8px", display: "flex", flexDirection: "column" }}>
                            {sidebarMode === "chat" ? (
                                <>

                                    {/* Chat messages */}
                                    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", marginBottom: "10px", minHeight: 0 }}>
                                        {showChatHistory ? (
                                            chatHistory.length === 0 ? (
                                                <div style={{ padding: "14px", borderRadius: "10px", border: "1px solid var(--color-border)", background: "var(--color-surface)", fontSize: "0.78rem", color: "var(--color-text-secondary)" }}>
                                                    No chat history yet. Ask a question and it will appear here.
                                                </div>
                                            ) : (
                                                chatHistory.map((entry) => (
                                                    <div key={entry.id} style={{ padding: "10px", borderRadius: "10px", border: "1px solid var(--color-border)", background: "var(--color-surface)", display: "flex", flexDirection: "column", gap: "8px" }}>
                                                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                                                            <span style={{ fontSize: "0.68rem", color: "var(--color-text-muted)" }}>
                                                                {new Date(entry.timestamp).toLocaleString()}
                                                            </span>
                                                            {entry.selectedWidgetTitle && (
                                                                <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "0.68rem", color: "#637BF2", background: "rgba(99,123,242,0.1)", border: "1px solid rgba(99,123,242,0.22)", borderRadius: "999px", padding: "2px 8px" }}>
                                                                    {renderWidgetTypeIcon(entry.selectedWidgetType)}
                                                                    {entry.selectedWidgetTitle}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div style={{ fontSize: "0.76rem", color: ct.primary, fontWeight: 600 }}>Q: {entry.question}</div>
                                                        <div style={{ fontSize: "0.76rem", color: "var(--color-text-primary)", lineHeight: 1.5 }}>A: {entry.answer}</div>
                                                        <div style={{ display: "flex", justifyContent: "flex-end" }}>
                                                            <button
                                                                onClick={() => { setChatInput(entry.question); setShowChatHistory(false); }}
                                                                style={{ background: "none", border: "1px solid var(--color-border)", borderRadius: "6px", padding: "4px 8px", fontSize: "0.68rem", cursor: "pointer", color: "var(--color-text-secondary)" }}
                                                            >
                                                                Use Question
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))
                                            )
                                        ) : (
                                            <>
                                                {chatMessages.map((m, i) => (
                                                    <div key={i} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-end" : "flex-start" }}>
                                                        <div style={{
                                                            maxWidth: "90%", padding: "8px 10px", borderRadius: "10px",
                                                            background: m.role === "user" ? `${ct.primary}15` : "var(--color-surface)",
                                                            border: `1px solid ${m.role === "user" ? `${ct.primary}25` : "var(--color-border)"}`,
                                                            fontSize: "0.76rem", lineHeight: 1.5,
                                                            color: m.role === "user" ? ct.primary : "var(--color-text-primary)",
                                                        }}>
                                                            {m.role === "user" && m.selectedWidgetTitle && (
                                                                <div style={{
                                                                    display: "inline-flex",
                                                                    alignItems: "center",
                                                                    gap: "5px",
                                                                    fontSize: "0.68rem",
                                                                    color: ct.primary,
                                                                    background: `${ct.primary}12`,
                                                                    border: `1px solid ${ct.primary}30`,
                                                                    borderRadius: "999px",
                                                                    padding: "2px 8px",
                                                                    marginBottom: "6px",
                                                                }}>
                                                                    {renderWidgetTypeIcon(m.selectedWidgetType)}
                                                                    {m.selectedWidgetTitle}
                                                                </div>
                                                            )}
                                                            <div>{m.text}</div>
                                                        </div>
                                                    </div>
                                                ))}
                                                {thinking && (
                                                    <div style={{ display: "flex", gap: "3px", padding: "8px 10px", width: "fit-content", borderRadius: "10px", background: "var(--color-surface)", border: "1px solid var(--color-border)" }}>
                                                        {[0, 1, 2].map(i => <span key={i} style={{ width: "5px", height: "5px", borderRadius: "50%", background: ct.primary, display: "inline-block", animation: `pulse-glow 0.9s ${i * 0.2}s ease infinite` }} />)}
                                                    </div>
                                                )}
                                                <div ref={chatEndRef} />
                                            </>
                                        )}
                                    </div>
                                </>
                            ) : showQuickBlocksGallery ? (
                                /* Quick Blocks Gallery View */
                                <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "16px", paddingLeft: "4px" }}>
                                        <button onClick={() => setShowQuickBlocksGallery(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-muted)", display: "flex", alignItems: "center", padding: 0 }}>
                                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="15 18 9 12 15 6" /></svg>
                                        </button>
                                        <h2 style={{ fontSize: "1.05rem", fontWeight: 500, color: "var(--color-text-muted)", margin: 0 }}>Design / <span style={{ fontWeight: 600, color: "var(--color-text-primary)" }}>Quick Blocks</span></h2>
                                    </div>

                                    {/* Search */}
                                    <div style={{ position: "relative", marginBottom: "20px" }}>
                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "var(--color-text-muted)" }}>
                                            <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
                                        </svg>
                                        <input
                                            value={gallerySearch}
                                            onChange={e => setGallerySearch(e.target.value)}
                                            placeholder="Find quick blocks to add to your board"
                                            style={{
                                                width: "100%", padding: "10px 10px 10px 34px", borderRadius: "8px",
                                                border: "1px solid var(--color-border)", background: "var(--color-surface)",
                                                color: "var(--color-text-primary)", fontSize: "0.85rem", outline: "none"
                                            }}
                                        />
                                    </div>

                                    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "24px", paddingRight: "4px" }}>
                                        {/* TEXT CATEGORY */}
                                        {(!gallerySearch || "text title board name".includes(gallerySearch.toLowerCase())) && (
                                            <div>
                                                <h3 style={{ fontSize: "0.85rem", fontWeight: 700, color: "#637BF2", marginBottom: "12px" }}>Text</h3>
                                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                                    {/* White Board Name */}
                                                    <div onClick={() => handleAddQuickBlock("visual_board", "Name Your Visual Board")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "16px 12px", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "8px", transition: "all 0.15s", minHeight: "90px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.85rem", fontWeight: 800, textAlign: "center", color: "var(--color-text-primary)", lineHeight: 1.1 }}>Name Your Visual<br />Board</h4>
                                                        <span style={{ fontSize: "0.6rem", color: "#3B82F6", fontWeight: 600 }}>Jan 2024 - Present</span>
                                                    </div>
                                                    {/* Subtitle Board Name */}
                                                    <div onClick={() => handleAddQuickBlock("visual_board", "Named Visual Board")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "16px 12px", cursor: "pointer", display: "flex", flexDirection: "column", justifyContent: "center", transition: "all 0.15s", minHeight: "90px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <span style={{ fontSize: "0.55rem", color: "#3B82F6", fontWeight: 600 }}>What this board is about</span>
                                                        <h4 style={{ margin: "2px 0 0", fontSize: "0.9rem", fontWeight: 700, color: "var(--color-text-primary)", lineHeight: 1.1 }}>Name Your Visual<br />Board</h4>
                                                    </div>
                                                    {/* Dark Board Name */}
                                                    <div onClick={() => handleAddQuickBlock("visual_board", "Visual Board in Dark")} style={{ background: "#2D2D2D", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "16px 12px", cursor: "pointer", display: "flex", flexDirection: "column", justifyContent: "center", transition: "all 0.15s", minHeight: "90px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <span style={{ fontSize: "0.5rem", color: "#FBBF24", fontWeight: 700, textTransform: "uppercase" }}>Company Name & Date</span>
                                                        <h4 style={{ margin: "4px 0 0", fontSize: "0.85rem", fontWeight: 700, color: "#fff", lineHeight: 1.1 }}>Visual Board in Dark<br />Background</h4>
                                                    </div>
                                                    {/* Blue Board Name */}
                                                    <div onClick={() => handleAddQuickBlock("visual_board", "Visual Board in Blue")} style={{ background: "#3B82F6", border: "1px solid #3B82F6", borderRadius: "8px", padding: "16px 12px", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", transition: "all 0.15s", minHeight: "90px" }} onMouseEnter={e => { e.currentTarget.style.borderColor = "#7C3AED"; e.currentTarget.style.boxShadow = "0 0 0 2px #7C3AED"; }} onMouseLeave={e => { e.currentTarget.style.borderColor = "#3B82F6"; e.currentTarget.style.boxShadow = "none"; }}>
                                                        <span style={{ fontSize: "0.5rem", color: "#FEF08A", fontWeight: 600 }}>Team name and date here</span>
                                                        <h4 style={{ margin: "4px 0 0", fontSize: "0.85rem", fontWeight: 700, color: "#fff", lineHeight: 1.1, textAlign: "center" }}>Visual Board in Blue<br />Background</h4>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* SUMMARY CATEGORY */}
                                        {(!gallerySearch || "summary text paragraph quote".includes(gallerySearch.toLowerCase())) && (
                                            <div>
                                                <h3 style={{ fontSize: "0.85rem", fontWeight: 700, color: "#637BF2", marginBottom: "12px" }}>Summary</h3>
                                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                                    {/* Paragraph Summary */}
                                                    <div onClick={() => handleAddQuickBlock("insights_table", "Summary")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "16px 12px", cursor: "pointer", display: "flex", flexDirection: "column", gap: "8px", transition: "all 0.15s", minHeight: "120px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.75rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Summary</h4>
                                                        <p style={{ margin: 0, fontSize: "0.6rem", color: "var(--color-text-secondary)", lineHeight: 1.4 }}>San Francisco, officially the City and County of San Francisco, is a cultural, commercial, and financial center in the U.S. state of California.</p>
                                                    </div>
                                                    {/* List Summary */}
                                                    <div onClick={() => handleAddQuickBlock("insights_table", "Summary List")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "16px 12px", cursor: "pointer", display: "flex", flexDirection: "column", gap: "8px", transition: "all 0.15s", minHeight: "120px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.75rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Summary</h4>
                                                        <ul style={{ margin: 0, paddingLeft: "12px", fontSize: "0.6rem", color: "var(--color-text-secondary)", lineHeight: 1.4, display: "flex", flexDirection: "column", gap: "2px" }}>
                                                            <li>Line item 01</li>
                                                            <li>Line item 02</li>
                                                            <li>Line item 03</li>
                                                            <li>Line item 04</li>
                                                        </ul>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {/* CHARTS CATEGORY */}
                                        {(!gallerySearch || "chart graph data sales financial overview".includes(gallerySearch.toLowerCase())) && (
                                            <div>
                                                <h3 style={{ fontSize: "0.85rem", fontWeight: 700, color: "#637BF2", marginBottom: "12px" }}>Charts</h3>
                                                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                                    {/* Bar Chart */}
                                                    <div onClick={() => handleAddQuickBlock("bar_chart", "Monthly Sales of Products (Units)")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px", cursor: "pointer", display: "flex", flexDirection: "column", gap: "8px", transition: "all 0.15s", minHeight: "100px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Monthly Sales</h4>
                                                        <div style={{ display: "flex", alignItems: "flex-end", gap: "4px", flex: 1, padding: "0 4px" }}>
                                                            <div style={{ flex: 1, background: "#7C3AED", height: "60%" }}></div>
                                                            <div style={{ flex: 1, background: "#7C3AED", height: "100%" }}></div>
                                                            <div style={{ flex: 1, background: "#7C3AED", height: "40%" }}></div>
                                                            <div style={{ flex: 1, background: "#7C3AED", height: "80%" }}></div>
                                                            <div style={{ flex: 1, background: "#7C3AED", height: "70%" }}></div>
                                                        </div>
                                                    </div>
                                                    {/* Pie Chart */}
                                                    <div onClick={() => handleAddQuickBlock("pie_chart", "Monthly expense distribution")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px", cursor: "pointer", display: "flex", flexDirection: "column", gap: "8px", transition: "all 0.15s", minHeight: "100px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Expense Dist.</h4>
                                                        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1 }}>
                                                            <div style={{ width: "45px", height: "45px", borderRadius: "50%", border: "10px solid #3B82F6", borderTopColor: "#F59E0B", borderRightColor: "#10B981" }}></div>
                                                        </div>
                                                    </div>
                                                    {/* Area Chart */}
                                                    <div onClick={() => handleAddQuickBlock("bar_chart", "Financial Overview")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px", cursor: "pointer", display: "flex", flexDirection: "column", gap: "8px", transition: "all 0.15s", minHeight: "100px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Financial Overview</h4>
                                                        <div style={{ flex: 1, background: "linear-gradient(to top right, rgba(124,58,237,0.2) 0%, transparent 100%)", borderBottom: "2px solid #7C3AED", position: "relative" }}>
                                                            <div style={{ position: "absolute", bottom: 0, left: 0, width: "100%", height: "50%", background: "linear-gradient(to top right, rgba(59,130,246,0.2) 0%, transparent 100%)", borderBottom: "2px solid #3B82F6" }}></div>
                                                        </div>
                                                    </div>
                                                    {/* Horizontal Bar Chart */}
                                                    <div onClick={() => handleAddQuickBlock("bar_chart", "Financial Overview (Horizontal)")} style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "10px", cursor: "pointer", display: "flex", flexDirection: "column", gap: "8px", transition: "all 0.15s", minHeight: "100px" }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                        <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Financial Overview</h4>
                                                        <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                                                            {[80, 70, 60, 90, 50].map((w, i) => (
                                                                <div key={i} style={{ height: "6px", background: "#7C3AED", width: `${w}%`, borderRadius: "3px" }}></div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                /* Design View inside Sidebar */
                                <div>
                                    <h2 style={{ fontSize: "1.05rem", fontWeight: 600, color: "var(--color-text-primary)", marginBottom: "16px", paddingLeft: "4px" }}>Design</h2>
                                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                                        {/* STYLING SECTION */}
                                        <div style={{ display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: "8px", overflow: "visible" }}>
                                            <button onClick={() => setActiveDesignSection(s => s === "Styling" ? null : "Styling")} style={{
                                                display: "flex", alignItems: "center", justifyContent: "space-between",
                                                width: "100%", padding: "10px 14px",
                                                background: activeDesignSection === "Styling" ? "var(--color-surface)" : "var(--color-bg)", border: "none",
                                                borderRadius: activeDesignSection === "Styling" ? "8px 8px 0 0" : "8px",
                                                color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                                cursor: "pointer", transition: "background 0.15s",
                                            }}>
                                                Styling
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ color: "var(--color-text-muted)", transform: activeDesignSection === "Styling" ? "scaleY(-1)" : "none", transition: "transform 0.2s" }}>
                                                    <polyline points="6 9 12 15 18 9" />
                                                </svg>
                                            </button>

                                            {activeDesignSection === "Styling" && (
                                                <div style={{ padding: "4px 14px 14px", display: "flex", flexDirection: "column", gap: "20px" }}>
                                                    {selectedBlockId !== null && (
                                                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                                                            {/* Title Styles Header */}
                                                            <span style={{ fontSize: "0.85rem", color: "#637BF2", fontWeight: 600 }}>Title styles</span>

                                                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                                                                {/* Font Family */}
                                                                <select value={blockStyles[selectedBlockId]?.fontFamily || "inherit"} onChange={(e) => updateSelectedBlockStyle({ fontFamily: e.target.value })} style={{
                                                                    padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border)",
                                                                    background: "var(--color-surface)", color: "var(--color-text-primary)", fontSize: "0.8rem", outline: "none", cursor: "pointer"
                                                                }}>
                                                                    <option value="inherit">Roboto</option>
                                                                    <option value="Inter, sans-serif">Inter</option>
                                                                    <option value="'Times New Roman', serif">Times New Roman</option>
                                                                    <option value="monospace">Monospace</option>
                                                                </select>

                                                                {/* Heading Size */}
                                                                <select value={blockStyles[selectedBlockId]?.fontSize || "1rem"} onChange={(e) => updateSelectedBlockStyle({ fontSize: e.target.value })} style={{
                                                                    padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border)",
                                                                    background: "var(--color-surface)", color: "var(--color-text-primary)", fontSize: "0.8rem", outline: "none", cursor: "pointer"
                                                                }}>
                                                                    <option value="1.5rem">Heading 1</option>
                                                                    <option value="1.25rem">Heading 2</option>
                                                                    <option value="1rem">Heading 3</option>
                                                                    <option value="0.875rem">Heading 4</option>
                                                                    <option value="0.75rem">Heading 5</option>
                                                                </select>
                                                            </div>

                                                            <div style={{ display: "flex", gap: "8px" }}>
                                                                <div style={{ display: "flex", background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "6px", overflow: "hidden" }}>
                                                                    <button onClick={() => updateSelectedBlockStyle({ fontWeight: blockStyles[selectedBlockId]?.fontWeight === "bold" ? "400" : "bold" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.fontWeight === "bold" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", color: blockStyles[selectedBlockId]?.fontWeight === "bold" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", fontWeight: "bold" }}>B</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ fontStyle: blockStyles[selectedBlockId]?.fontStyle === "italic" ? "normal" : "italic" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.fontStyle === "italic" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.fontStyle === "italic" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", fontStyle: "italic" }}>I</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ textDecoration: blockStyles[selectedBlockId]?.textDecoration === "underline" ? "none" : "underline" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.textDecoration === "underline" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.textDecoration === "underline" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", textDecoration: "underline" }}>U</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ textDecoration: blockStyles[selectedBlockId]?.textDecoration === "line-through" ? "none" : "line-through" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.textDecoration === "line-through" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.textDecoration === "line-through" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", textDecoration: "line-through" }}>S</button>
                                                                </div>

                                                                <div style={{ display: "flex", background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "6px", overflow: "hidden" }}>
                                                                    <button onClick={() => updateSelectedBlockStyle({ textAlign: "left" })} style={{ padding: "6px 10px", background: (blockStyles[selectedBlockId]?.textAlign || "left") === "left" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", color: (blockStyles[selectedBlockId]?.textAlign || "left") === "left" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer" }}>=</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ textAlign: "center" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.textAlign === "center" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.textAlign === "center" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer" }}>?</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ textAlign: "right" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.textAlign === "right" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.textAlign === "right" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer" }}>?</button>
                                                                </div>
                                                            </div>

                                                            <div style={{ display: "flex", gap: "8px" }}>
                                                                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 8px", border: "1px solid var(--color-border)", borderRadius: "6px", background: "var(--color-surface)" }}>
                                                                    <span style={{ fontSize: "0.75rem" }}>Font color</span>
                                                                    <div style={{ position: "relative" }}>
                                                                        <input type="color" value={blockStyles[selectedBlockId]?.color || "#000000"} onChange={(e) => updateSelectedBlockStyle({ color: e.target.value })} style={{ width: "20px", height: "20px", padding: 0, border: "none", borderRadius: "50%", overflow: "hidden", cursor: "pointer" }} />
                                                                    </div>
                                                                </div>
                                                                <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 8px", border: "1px solid var(--color-border)", borderRadius: "6px", background: "var(--color-surface)" }}>
                                                                    <span style={{ fontSize: "0.75rem" }}>Background</span>
                                                                    <div style={{ position: "relative" }}>
                                                                        <input type="color" value={blockStyles[selectedBlockId]?.background || "#ffffff"} onChange={(e) => updateSelectedBlockStyle({ background: e.target.value })} style={{ width: "20px", height: "20px", padding: 0, border: "none", borderRadius: "50%", overflow: "hidden", cursor: "pointer" }} />
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            <div style={{ height: "1px", background: "var(--color-border)", margin: "4px 0 2px" }}></div>

                                                            {/* Body Styles Header */}
                                                            <span style={{ fontSize: "0.85rem", color: "#637BF2", fontWeight: 600 }}>Body styles</span>

                                                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                                                                <select value={blockStyles[selectedBlockId]?.bodyFontFamily || "inherit"} onChange={(e) => updateSelectedBlockStyle({ bodyFontFamily: e.target.value })} style={{
                                                                    padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border)",
                                                                    background: "var(--color-surface)", color: "var(--color-text-primary)", fontSize: "0.8rem", outline: "none", cursor: "pointer"
                                                                }}>
                                                                    <option value="inherit">Inherit</option>
                                                                    <option value="Inter, sans-serif">Inter</option>
                                                                    <option value="'Times New Roman', serif">Times New Roman</option>
                                                                    <option value="monospace">Monospace</option>
                                                                </select>

                                                                <select value={blockStyles[selectedBlockId]?.bodyFontSize || "0.95rem"} onChange={(e) => updateSelectedBlockStyle({ bodyFontSize: e.target.value })} style={{
                                                                    padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border)",
                                                                    background: "var(--color-surface)", color: "var(--color-text-primary)", fontSize: "0.8rem", outline: "none", cursor: "pointer"
                                                                }}>
                                                                    <option value="1.2rem">Body XL</option>
                                                                    <option value="1.05rem">Body L</option>
                                                                    <option value="0.95rem">Body M</option>
                                                                    <option value="0.85rem">Body S</option>
                                                                    <option value="0.75rem">Caption</option>
                                                                </select>
                                                            </div>

                                                            <div style={{ display: "flex", gap: "8px" }}>
                                                                <div style={{ display: "flex", background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "6px", overflow: "hidden" }}>
                                                                    <button onClick={() => updateSelectedBlockStyle({ bodyFontWeight: blockStyles[selectedBlockId]?.bodyFontWeight === "bold" ? "400" : "bold" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.bodyFontWeight === "bold" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", color: blockStyles[selectedBlockId]?.bodyFontWeight === "bold" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", fontWeight: "bold" }}>B</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ bodyFontStyle: blockStyles[selectedBlockId]?.bodyFontStyle === "italic" ? "normal" : "italic" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.bodyFontStyle === "italic" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.bodyFontStyle === "italic" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", fontStyle: "italic" }}>I</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ bodyTextDecoration: blockStyles[selectedBlockId]?.bodyTextDecoration === "underline" ? "none" : "underline" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.bodyTextDecoration === "underline" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.bodyTextDecoration === "underline" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer", textDecoration: "underline" }}>U</button>
                                                                </div>

                                                                <div style={{ display: "flex", background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "6px", overflow: "hidden" }}>
                                                                    <button onClick={() => updateSelectedBlockStyle({ bodyTextAlign: "left" })} style={{ padding: "6px 10px", background: (blockStyles[selectedBlockId]?.bodyTextAlign || "left") === "left" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", color: (blockStyles[selectedBlockId]?.bodyTextAlign || "left") === "left" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer" }}>=</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ bodyTextAlign: "center" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.bodyTextAlign === "center" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.bodyTextAlign === "center" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer" }}>?</button>
                                                                    <button onClick={() => updateSelectedBlockStyle({ bodyTextAlign: "right" })} style={{ padding: "6px 10px", background: blockStyles[selectedBlockId]?.bodyTextAlign === "right" ? "rgba(99,123,242,0.15)" : "transparent", border: "none", borderLeft: "1px solid var(--color-border)", color: blockStyles[selectedBlockId]?.bodyTextAlign === "right" ? "#637BF2" : "var(--color-text-primary)", cursor: "pointer" }}>?</button>
                                                                </div>
                                                            </div>

                                                            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                                                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 8px", border: "1px solid var(--color-border)", borderRadius: "6px", background: "var(--color-surface)" }}>
                                                                    <span style={{ fontSize: "0.75rem" }}>Body color</span>
                                                                    <div style={{ position: "relative" }}>
                                                                        <input type="color" value={blockStyles[selectedBlockId]?.bodyColor || "#111827"} onChange={(e) => updateSelectedBlockStyle({ bodyColor: e.target.value })} style={{ width: "20px", height: "20px", padding: 0, border: "none", borderRadius: "50%", overflow: "hidden", cursor: "pointer" }} />
                                                                    </div>
                                                                </div>
                                                                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 8px", border: "1px solid var(--color-border)", borderRadius: "6px", background: "var(--color-surface)" }}>
                                                                    <span style={{ fontSize: "0.75rem" }}>Line height</span>
                                                                    <select value={blockStyles[selectedBlockId]?.bodyLineHeight || "1.7"} onChange={(e) => updateSelectedBlockStyle({ bodyLineHeight: e.target.value })} style={{
                                                                        padding: "4px 6px", borderRadius: "5px", border: "1px solid var(--color-border)",
                                                                        background: "var(--color-bg)", color: "var(--color-text-primary)", fontSize: "0.75rem", outline: "none", cursor: "pointer"
                                                                    }}>
                                                                        <option value="1.4">Tight</option>
                                                                        <option value="1.6">Normal</option>
                                                                        <option value="1.8">Comfortable</option>
                                                                        <option value="2">Relaxed</option>
                                                                    </select>
                                                                </div>
                                                            </div>
                                                            <div style={{ height: "1px", background: "var(--color-border)", margin: "10px 0 6px" }}></div>
                                                        </div>
                                                    )}

                                                    {/* Layout Cards */}
                                                    <div style={{ display: "flex", gap: "8px" }}>
                                                        {/* Blocks */}
                                                        <div onClick={() => setStylingLayout("Blocks")} style={{ flex: 1, cursor: "pointer", background: stylingLayout === "Blocks" ? "rgba(99,123,242,0.08)" : "var(--color-surface)", border: `1px solid ${stylingLayout === "Blocks" ? "#637BF2" : "transparent"}`, borderRadius: "6px", padding: "8px" }}>
                                                            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                                                                <div style={{ width: "14px", height: "14px", borderRadius: "50%", border: `2px solid ${stylingLayout === "Blocks" ? "#637BF2" : "var(--color-text-muted)"}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                                                    {stylingLayout === "Blocks" && <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#637BF2" }} />}
                                                                </div>
                                                                <span style={{ fontSize: "0.75rem", color: stylingLayout === "Blocks" ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}>Blocks</span>
                                                            </div>
                                                            <div style={{ width: "100%", aspectRatio: "1.2", border: `1px solid ${stylingLayout === "Blocks" ? "#637BF2" : "var(--color-border)"}`, background: "#BFBFBF", padding: "4px", display: "flex", flexDirection: "column", gap: "3px" }}>
                                                                <div style={{ height: "10px", background: "#fff", width: "100%", padding: "1px 3px", fontSize: "4px", fontWeight: "bold", color: "#333", display: "flex", alignItems: "center" }}>Title</div>
                                                                <div style={{ display: "flex", gap: "3px", flex: 1 }}>
                                                                    <div style={{ flex: 1, background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#ddd" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg></div>
                                                                    <div style={{ flex: 1, background: "#fff", display: "flex", alignItems: "flex-end", gap: "1px", padding: "1px" }}>
                                                                        <div style={{ width: "20%", height: "40%", background: "#ddd" }} /><div style={{ width: "20%", height: "80%", background: "#ddd" }} /><div style={{ width: "20%", height: "60%", background: "#ddd" }} /><div style={{ width: "20%", height: "30%", background: "#ddd" }} />
                                                                    </div>
                                                                </div>
                                                                <div style={{ height: "16px", background: "#BFBFBF" }} />
                                                            </div>
                                                        </div>

                                                        {/* Paper */}
                                                        <div onClick={() => setStylingLayout("Paper")} style={{ flex: 1, cursor: "pointer", background: stylingLayout === "Paper" ? "rgba(99,123,242,0.08)" : "var(--color-surface)", border: `1px solid ${stylingLayout === "Paper" ? "#637BF2" : "transparent"}`, borderRadius: "6px", padding: "8px" }}>
                                                            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                                                                <div style={{ width: "14px", height: "14px", borderRadius: "50%", border: `2px solid ${stylingLayout === "Paper" ? "#637BF2" : "var(--color-text-muted)"}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                                                    {stylingLayout === "Paper" && <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#637BF2" }} />}
                                                                </div>
                                                                <span style={{ fontSize: "0.75rem", color: stylingLayout === "Paper" ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}>Paper</span>
                                                            </div>
                                                            <div style={{ width: "100%", aspectRatio: "1.2", border: `1px solid ${stylingLayout === "Paper" ? "#637BF2" : "var(--color-border)"}`, background: "#BFBFBF", padding: "0 6px", display: "flex", flexDirection: "column", alignItems: "center", overflow: "hidden" }}>
                                                                <div style={{ width: "80%", height: "100%", background: "#fff", padding: "4px", display: "flex", flexDirection: "column", gap: "2px" }}>
                                                                    <div style={{ fontSize: "4px", fontWeight: "bold", color: "#333", marginBottom: "2px" }}>Title</div>
                                                                    <div style={{ display: "flex", gap: "2px", height: "16px" }}>
                                                                        <div style={{ flex: 1, background: "#f0f0f0", display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="6" height="6" viewBox="0 0 24 24" fill="none" stroke="#ddd" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg></div>
                                                                        <div style={{ flex: 1, background: "#fff", display: "flex", alignItems: "flex-end", gap: "1px" }}>
                                                                            <div style={{ width: "20%", height: "40%", background: "#ddd" }} /><div style={{ width: "20%", height: "80%", background: "#ddd" }} /><div style={{ width: "20%", height: "60%", background: "#ddd" }} /><div style={{ width: "20%", height: "30%", background: "#ddd" }} />
                                                                        </div>
                                                                    </div>
                                                                    <div style={{ height: "1px", background: "#ddd", marginTop: "2px", width: "100%" }} />
                                                                    <div style={{ height: "1px", background: "#ddd", width: "95%" }} />
                                                                    <div style={{ height: "1px", background: "#ddd", width: "100%" }} />
                                                                    <div style={{ height: "1px", background: "#ddd", width: "80%" }} />
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Seamless */}
                                                        <div onClick={() => setStylingLayout("Seamless")} style={{ flex: 1, cursor: "pointer", background: stylingLayout === "Seamless" ? "rgba(99,123,242,0.08)" : "var(--color-surface)", border: `1px solid ${stylingLayout === "Seamless" ? "#637BF2" : "transparent"}`, borderRadius: "6px", padding: "8px" }}>
                                                            <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
                                                                <div style={{ width: "14px", height: "14px", borderRadius: "50%", border: `2px solid ${stylingLayout === "Seamless" ? "#637BF2" : "var(--color-text-muted)"}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                                                                    {stylingLayout === "Seamless" && <div style={{ width: "6px", height: "6px", borderRadius: "50%", background: "#637BF2" }} />}
                                                                </div>
                                                                <span style={{ fontSize: "0.75rem", color: stylingLayout === "Seamless" ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}>Seamless</span>
                                                            </div>
                                                            <div style={{ width: "100%", aspectRatio: "1.2", border: `1px solid ${stylingLayout === "Seamless" ? "#637BF2" : "var(--color-border)"}`, background: "#fff", padding: "4px", display: "flex", flexDirection: "column", gap: "2px" }}>
                                                                <div style={{ fontSize: "4px", fontWeight: "bold", color: "#333", marginBottom: "2px" }}>Title</div>
                                                                <div style={{ display: "flex", gap: "3px", height: "16px" }}>
                                                                    <div style={{ flex: 1, background: "#f0f0f0", display: "flex", alignItems: "center", justifyContent: "center" }}><svg width="6" height="6" viewBox="0 0 24 24" fill="none" stroke="#ddd" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg></div>
                                                                    <div style={{ flex: 1, background: "#fff", display: "flex", alignItems: "flex-end", gap: "1px" }}>
                                                                        <div style={{ width: "20%", height: "40%", background: "#ddd" }} /><div style={{ width: "20%", height: "80%", background: "#ddd" }} /><div style={{ width: "20%", height: "60%", background: "#ddd" }} /><div style={{ width: "20%", height: "30%", background: "#ddd" }} />
                                                                    </div>
                                                                </div>
                                                                <div style={{ height: "1px", background: "#ddd", marginTop: "2px", width: "100%" }} />
                                                                <div style={{ height: "1px", background: "#ddd", width: "95%" }} />
                                                                <div style={{ height: "1px", background: "#ddd", width: "100%" }} />
                                                                <div style={{ height: "1px", background: "#ddd", width: "80%" }} />
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Background Color */}
                                                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                                        <span style={{ fontSize: "0.75rem", color: "var(--color-text-primary)", whiteSpace: "nowrap" }}>Background color</span>
                                                        <div style={{ display: "flex", alignItems: "center", gap: "5px", flexWrap: "wrap", flex: 1, justifyContent: "flex-end" }}>
                                                            {bgColors.map(c => (
                                                                <button key={c} onClick={() => selectedBlockId !== null ? updateSelectedBlockStyle({ background: c }) : setStylingBgColor(c)} style={{
                                                                    width: "14px", height: "14px", borderRadius: "50%",
                                                                    background: c, border: "none", cursor: "pointer",
                                                                    boxShadow: (selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c ? `0 0 0 2px var(--color-surface), 0 0 0 3px ${c}` : "none",
                                                                    margin: (selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c ? "2px" : "0"
                                                                }} />
                                                            ))}
                                                            <div style={{ position: "relative" }} ref={bgColorPickerRef}>
                                                                <button onClick={() => setShowBgColorPicker(!showBgColorPicker)} style={{ width: "16px", height: "16px", borderRadius: "50%", background: "var(--color-subtle)", border: "1px solid var(--color-border)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", marginLeft: "2px", transition: "all 0.15s", boxShadow: showBgColorPicker ? "0 0 0 2px var(--color-surface), 0 0 0 3px var(--color-border)" : "none" }}>
                                                                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                                                                </button>
                                                                {showBgColorPicker && (
                                                                    <div style={{
                                                                        position: "absolute", top: "24px", right: 0, width: showAdvancedColorPicker ? "260px" : "220px",
                                                                        background: "var(--color-surface)", border: "1px solid var(--color-border)",
                                                                        borderRadius: "10px", padding: "14px", boxShadow: "0 10px 30px rgba(0,0,0,0.15)",
                                                                        zIndex: 100, display: "flex", flexDirection: "column"
                                                                    }}>
                                                                        {showAdvancedColorPicker ? (
                                                                            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                                                                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "4px" }}>
                                                                                    <span style={{ fontSize: "0.95rem", fontWeight: 600, color: "var(--color-text-primary)" }}>More colors</span>
                                                                                    <button onClick={() => setShowAdvancedColorPicker(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--color-text-secondary)", padding: "2px" }}>
                                                                                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                                                                    </button>
                                                                                </div>
                                                                                
                                                                                {/* Color Wheel Mockup + Overlay Input */}
                                                                                <div style={{ width: "200px", height: "200px", borderRadius: "50%", background: "conic-gradient(from 90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)", margin: "0 auto", position: "relative", boxShadow: "inset 0 0 20px rgba(255,255,255,0.5)" }}>
                                                                                     <div style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: "50%", background: "radial-gradient(circle at center, #ffffff 0%, transparent 65%)", pointerEvents: "none" }} />
                                                                                     <input type="color" value={tempAdvancedColor} onChange={e => setTempAdvancedColor(e.target.value)} style={{ opacity: 0, width: "100%", height: "100%", position: "absolute", top: 0, left: 0, cursor: "crosshair" }} title="Click to open system color picker" />
                                                                                     
                                                                                     {/* Fake selector ring */}
                                                                                     <div style={{ position: "absolute", top: "65%", left: "65%", width: "16px", height: "16px", borderRadius: "50%", border: "3px solid white", boxShadow: "0 0 4px rgba(0,0,0,0.3)", pointerEvents: "none" }} />
                                                                                </div>
                                                                                
                                                                                {/* Slider Mockup */}
                                                                                <div style={{ width: "100%", height: "14px", borderRadius: "7px", background: `linear-gradient(to right, #000000, ${tempAdvancedColor})`, position: "relative" }}>
                                                                                     <input type="color" value={tempAdvancedColor} onChange={e => setTempAdvancedColor(e.target.value)} style={{ opacity: 0, width: "100%", height: "100%", position: "absolute", top: 0, left: 0, cursor: "pointer" }} />
                                                                                     <div style={{ position: "absolute", right: "-6px", top: "-3px", width: "20px", height: "20px", borderRadius: "50%", border: "3px solid white", background: tempAdvancedColor, boxShadow: "0 1px 4px rgba(0,0,0,0.3)", pointerEvents: "none" }} />
                                                                                </div>
                                                                                
                                                                                {/* Inputs */}
                                                                                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                                                                                    <div style={{ position: "relative", width: "20px", height: "20px", overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", cursor: "crosshair", color: "var(--color-text-secondary)" }} title="Eyedropper (System Tool)">
                                                                                        <input type="color" value={tempAdvancedColor} onChange={e => setTempAdvancedColor(e.target.value)} style={{ position: "absolute", opacity: 0, cursor: "crosshair", width: "40px", height: "40px", left: "-10px", top: "-10px" }} />
                                                                                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z" /></svg>
                                                                                    </div>
                                                                                    <div style={{ width: "28px", height: "28px", borderRadius: "6px", background: tempAdvancedColor, border: "1px solid var(--color-border)" }} />
                                                                                    <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: 1, justifySelf: "flex-end" }}>
                                                                                        <span style={{ fontSize: "0.85rem", color: "var(--color-text-secondary)", marginLeft: "auto" }}>Hex</span>
                                                                                        <input type="text" value={tempAdvancedColor} onChange={(e) => setTempAdvancedColor(e.target.value)} style={{ width: "80px", padding: "6px 8px", borderRadius: "6px", border: "1px solid var(--color-border)", fontSize: "0.85rem", fontWeight: 500, textTransform: "uppercase", outline: "none", color: "var(--color-text-primary)", background: "var(--color-bg)" }} />
                                                                                    </div>
                                                                                </div>
                                                                                
                                                                                {/* Action Buttons */}
                                                                                <div style={{ display: "flex", gap: "8px", justifySelf: "flex-end", marginTop: "4px" }}>
                                                                                    <button onClick={() => {
                                                                                        if (selectedBlockId !== null) {
                                                                                            updateSelectedBlockStyle({ background: tempAdvancedColor });
                                                                                        } else {
                                                                                            setStylingBgColor(tempAdvancedColor);
                                                                                        }
                                                                                        setShowBgColorPicker(false);
                                                                                        setShowAdvancedColorPicker(false);
                                                                                    }} style={{ background: "#637BF2", color: "white", border: "none", padding: "8px 16px", borderRadius: "6px", fontSize: "0.85rem", fontWeight: 600, cursor: "pointer", transition: "opacity 0.15s" }} onMouseEnter={e => e.currentTarget.style.opacity="0.9"} onMouseLeave={e => e.currentTarget.style.opacity="1"}>Apply</button>
                                                                                    <button onClick={() => setShowAdvancedColorPicker(false)} style={{ background: "transparent", color: "var(--color-text-primary)", border: "1px solid var(--color-border)", padding: "8px 16px", borderRadius: "6px", fontSize: "0.85rem", fontWeight: 600, cursor: "pointer", transition: "background 0.15s" }} onMouseEnter={e => e.currentTarget.style.background="var(--color-bg)"} onMouseLeave={e => e.currentTarget.style.background="transparent"}>Cancel</button>
                                                                                </div>
                                                                            </div>
                                                                        ) : (
                                                                            <>
                                                                                <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "6px" }}>
                                                                                    {STANDARD_COLORS.map((c, idx) => (
                                                                                        <button key={idx} onClick={() => { selectedBlockId !== null ? updateSelectedBlockStyle({ background: c }) : setStylingBgColor(c); setShowBgColorPicker(false); }} title={c} style={{
                                                                                            width: "100%", aspectRatio: "1", borderRadius: "4px",
                                                                                            background: c === "transparent" ? "#fff" : c,
                                                                                            border: c === "transparent" ? "1px solid var(--color-border)" : c === "#FFFFFF" ? "1px dashed #ccc" : "none",
                                                                                            cursor: "pointer", position: "relative",
                                                                                            boxShadow: (selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c ? `0 0 0 2px var(--color-surface), 0 0 0 3px #637BF2` : "none",
                                                                                            overflow: "hidden", padding: 0
                                                                                        }}>
                                                                                            {c === "transparent" && <div style={{ position: "absolute", top: "10px", left: "-6px", width: "30px", height: "1px", background: "#EF4444", transform: "rotate(-45deg)" }} />}
                                                                                            {(selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c && c !== "transparent" && c !== "#FFFFFF" && (
                                                                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={["#E5E7EB", "#FDE047", "#BEF264"].includes(c) ? "#000" : "#fff"} strokeWidth="3" style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)" }}><polyline points="20 6 9 17 4 12" /></svg>
                                                                                            )}
                                                                                            {(selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c && c === "#FFFFFF" && (
                                                                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#000" strokeWidth="3" style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)" }}><polyline points="20 6 9 17 4 12" /></svg>
                                                                                            )}
                                                                                        </button>
                                                                                    ))}
                                                                                </div>
        
                                                                                <p style={{ fontSize: "0.75rem", color: "var(--color-text-secondary)", margin: "14px 0 8px" }}>
                                                                                    Theme colors ({COLOR_THEMES[chartTheme]?.label || "Creative"})
                                                                                </p>
                                                                                <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: "6px" }}>
                                                                                    {THEME_SPECIFIC_COLORS.map((c, idx) => (
                                                                                        <button key={`th-${idx}`} onClick={() => { selectedBlockId !== null ? updateSelectedBlockStyle({ background: c }) : setStylingBgColor(c); setShowBgColorPicker(false); }} title={c} style={{
                                                                                            width: "100%", aspectRatio: "1", borderRadius: "4px", background: c, border: c === "#FFFFFF" ? "1px dashed #ccc" : "none", cursor: "pointer", padding: 0,
                                                                                            boxShadow: (selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c ? `0 0 0 2px var(--color-surface), 0 0 0 3px #637BF2` : "none", position: "relative"
                                                                                        }}>
                                                                                            {(selectedBlockId !== null ? blockStyles[selectedBlockId]?.background : stylingBgColor) === c && (
                                                                                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={c === "#FFFFFF" || ["#E5E7EB", "#FDE047", "#BEF264", "#F3E8FF"].includes(c) ? "#000" : "#fff"} strokeWidth="3" style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)" }}><polyline points="20 6 9 17 4 12" /></svg>
                                                                                            )}
                                                                                        </button>
                                                                                    ))}
                                                                                </div>
        
                                                                                <button onClick={() => {
                                                                                    const currentCol = selectedBlockId !== null ? (blockStyles[selectedBlockId]?.background || "#ffffff") : stylingBgColor;
                                                                                    setTempAdvancedColor(currentCol);
                                                                                    setShowAdvancedColorPicker(true);
                                                                                }} style={{ background: "none", border: "none", color: "#637BF2", fontSize: "0.8rem", fontWeight: 600, display: "flex", alignItems: "center", gap: "6px", marginTop: "16px", cursor: "pointer", padding: 0 }}>
                                                                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
                                                                                    More colors
                                                                                </button>
                                                                            </>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Zoom */}
                                                    <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                                                        <span style={{ fontSize: "0.75rem", color: "var(--color-text-primary)" }}>Zoom</span>
                                                        <div style={{ display: "flex", alignItems: "center", border: "1px solid var(--color-border)", borderRadius: "6px", overflow: "hidden", flex: 1 }}>
                                                            {["50%", "75%", "100%", "125%", "150%", "Fit"].map((z, idx) => (
                                                                <button key={z} onClick={() => setStylingZoom(z)} style={{
                                                                    flex: 1, padding: "8px 0", background: stylingZoom === z ? "rgba(99,123,242,0.08)" : "var(--color-surface)",
                                                                    border: "none", borderRight: idx < 5 ? "1px solid var(--color-border)" : "none",
                                                                    color: stylingZoom === z ? "#637BF2" : "var(--color-text-primary)", fontSize: "0.7rem", fontWeight: stylingZoom === z ? 600 : 500, cursor: "pointer", transition: "all 0.15s"
                                                                }}>{z}</button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* THEMES SECTION */}
                                        <div style={{ display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: "8px", overflow: "hidden" }}>
                                            <button onClick={() => setActiveDesignSection(s => s === "Themes" ? null : "Themes")} style={{
                                                display: "flex", alignItems: "center", justifyContent: "space-between",
                                                width: "100%", padding: "10px 14px",
                                                background: activeDesignSection === "Themes" ? "var(--color-surface)" : "var(--color-bg)", border: "none",
                                                color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                                cursor: "pointer", transition: "background 0.15s",
                                            }}>
                                                Themes
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ color: "var(--color-text-muted)", transform: activeDesignSection === "Themes" ? "scaleY(-1)" : "none", transition: "transform 0.2s" }}>
                                                    <polyline points="6 9 12 15 18 9" />
                                                </svg>
                                            </button>
                                            {activeDesignSection === "Themes" && (
                                                <div style={{ padding: "4px 14px 14px", display: "flex", flexDirection: "column", gap: "12px" }}>
                                                    <span style={{ fontSize: "0.85rem", color: "#637BF2", fontWeight: 600 }}>Standard Themes</span>
                                                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                                        {(Object.entries(COLOR_THEMES) as [ThemeKey, typeof COLOR_THEMES[ThemeKey]][]).map(([key, t]) => {
                                                            const pv = THEME_PREVIEWS[key] || { bg: "#ddd", color: "#333", dots: ["#fff", "#ccc", "#999"] };
                                                            const isActive = chartTheme === key;
                                                            return (
                                                                <div key={key} onClick={() => setChartTheme(key)} style={{
                                                                    padding: "3px", borderRadius: "8px", cursor: "pointer",
                                                                    border: `1px solid ${isActive ? "transparent" : "var(--color-border)"}`,
                                                                    boxShadow: isActive ? "0 0 0 1px #637BF2, 0 0 0 3px rgba(99,123,242,0.15)" : "none",
                                                                    background: "var(--color-surface)", transition: "all 0.15s"
                                                                }}>
                                                                    <div style={{
                                                                        background: pv.bg, borderRadius: "6px", padding: "12px",
                                                                        display: "flex", alignItems: "center", justifyContent: "space-between",
                                                                        position: "relative", minHeight: "38px"
                                                                    }}>
                                                                        {isActive && (
                                                                            <div style={{
                                                                                position: "absolute", top: "-4px", left: "-4px", width: "18px", height: "18px",
                                                                                background: "rgba(255, 255, 255, 0.5)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center",
                                                                            }}>
                                                                                <div style={{ width: "12px", height: "12px", background: "#637BF2", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                                                                    <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="4"><polyline points="20 6 9 17 4 12" /></svg>
                                                                                </div>
                                                                            </div>
                                                                        )}

                                                                        <span style={{ color: pv.color, fontSize: "0.75rem", fontWeight: 700, paddingLeft: isActive ? "14px" : "4px", transition: "padding 0.2s", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                                                            {t.label}
                                                                        </span>

                                                                        <div style={{ display: "flex", alignItems: "center", flexShrink: 0 }}>
                                                                            {pv.dots.map((dColor, i) => (
                                                                                <div key={i} style={{
                                                                                    width: "12px", height: "12px", borderRadius: "50%", background: dColor,
                                                                                    marginLeft: i > 0 ? "-4px" : "0", border: `1.5px solid ${pv.bg}`,
                                                                                }} />
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}
                                        </div>

                                        {/* QUICK BLOCKS SECTION */}
                                        <div style={{ display: "flex", flexDirection: "column", background: "var(--color-surface)", borderRadius: "8px", overflow: "hidden" }}>
                                            <button onClick={() => setActiveDesignSection(s => s === "Quick Blocks" ? null : "Quick Blocks")} style={{
                                                display: "flex", alignItems: "center", justifyContent: "space-between",
                                                width: "100%", padding: "10px 14px",
                                                background: activeDesignSection === "Quick Blocks" ? "var(--color-surface)" : "var(--color-bg)", border: "none",
                                                color: "var(--color-text-primary)", fontSize: "0.85rem", fontWeight: 500,
                                                cursor: "pointer", transition: "background 0.15s",
                                            }}>
                                                Quick Blocks
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ color: "var(--color-text-muted)", transform: activeDesignSection === "Quick Blocks" ? "scaleY(-1)" : "none", transition: "transform 0.2s" }}>
                                                    <polyline points="6 9 12 15 18 9" />
                                                </svg>
                                            </button>
                                            {activeDesignSection === "Quick Blocks" && (
                                                <div style={{ padding: "14px" }}>
                                                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                                                        {/* Block 1 */}
                                                        <div onClick={() => handleAddQuickBlock("visual_board", "Name Your Visual Board")} style={{
                                                            background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "12px",
                                                            cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "6px",
                                                            transition: "all 0.15s", minHeight: "80px"
                                                        }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                            <h4 style={{ margin: 0, fontSize: "0.8rem", fontWeight: 800, textAlign: "center", color: "var(--color-text-primary)", lineHeight: 1.1 }}>Name Your Visual<br />Board</h4>
                                                            <span style={{ fontSize: "0.6rem", color: "#3B82F6", fontWeight: 600 }}>Jan 2024 - Present</span>
                                                        </div>

                                                        {/* Block 2 */}
                                                        <div onClick={() => handleAddQuickBlock("title_block", "Sales, Product, And Customer Insights")} style={{
                                                            background: "#7d8bda", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "12px",
                                                            cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                                                            transition: "all 0.15s", minHeight: "80px"
                                                        }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                            <h4 style={{ margin: 0, fontSize: "0.8rem", fontWeight: 800, textAlign: "center", color: "#fff", lineHeight: 1.1 }}>Sales, Product, And<br/>Customer Insights</h4>
                                                        </div>

                                                        {/* Block 3 - Bar Chart */}
                                                        <div onClick={() => handleAddQuickBlock("bar_chart", "Monthly Sales of Products (Units)")} style={{
                                                            background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "8px",
                                                            cursor: "pointer", display: "flex", flexDirection: "column", gap: "6px",
                                                            transition: "all 0.15s", minHeight: "80px"
                                                        }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                            <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Monthly Sales</h4>
                                                            <div style={{ display: "flex", alignItems: "flex-end", gap: "4px", height: "40px", padding: "0 4px" }}>
                                                                <div style={{ flex: 1, background: "#7C3AED", height: "60%", borderRadius: "2px 2px 0 0" }}></div>
                                                                <div style={{ flex: 1, background: "#7C3AED", height: "100%", borderRadius: "2px 2px 0 0" }}></div>
                                                                <div style={{ flex: 1, background: "#7C3AED", height: "40%", borderRadius: "2px 2px 0 0" }}></div>
                                                                <div style={{ flex: 1, background: "#7C3AED", height: "80%", borderRadius: "2px 2px 0 0" }}></div>
                                                                <div style={{ flex: 1, background: "#7C3AED", height: "70%", borderRadius: "2px 2px 0 0" }}></div>
                                                            </div>
                                                        </div>

                                                        {/* Block 4 - Pie Chart */}
                                                        <div onClick={() => handleAddQuickBlock("pie_chart", "Monthly expense distribution")} style={{
                                                            background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "8px",
                                                            cursor: "pointer", display: "flex", flexDirection: "column", gap: "6px",
                                                            transition: "all 0.15s", minHeight: "80px"
                                                        }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                            <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Expense Dist.</h4>
                                                            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", flex: 1 }}>
                                                                <div style={{ width: "36px", height: "36px", borderRadius: "50%", border: "8px solid #3B82F6", borderTopColor: "#F59E0B", borderRightColor: "#10B981" }}></div>
                                                            </div>
                                                        </div>

                                                        {/* Block 5 - Table */}
                                                        <div onClick={() => handleAddQuickBlock("data_table", "Data Table")} style={{
                                                            background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: "8px", padding: "8px",
                                                            cursor: "pointer", display: "flex", flexDirection: "column", gap: "4px",
                                                            transition: "all 0.15s", minHeight: "80px", gridColumn: "span 2"
                                                        }} onMouseEnter={e => e.currentTarget.style.borderColor = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.borderColor = "var(--color-border)"}>
                                                            <h4 style={{ margin: 0, fontSize: "0.65rem", fontWeight: 700, color: "var(--color-text-primary)" }}>Data Table</h4>
                                                            <div style={{ borderRadius: "4px", overflow: "hidden", border: "1px solid var(--color-border)" }}>
                                                                <div style={{ background: "#3B82F6", height: "12px", width: "100%" }}></div>
                                                                <div style={{ display: "flex", flexDirection: "column" }}>
                                                                    <div style={{ height: "10px", width: "100%", borderBottom: "1px solid var(--color-border)" }}></div>
                                                                    <div style={{ height: "10px", width: "100%", borderBottom: "1px solid var(--color-border)" }}></div>
                                                                    <div style={{ height: "10px", width: "100%" }}></div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* See all button */}
                                                    <div style={{ textAlign: "center", marginTop: "12px", paddingBottom: "12px" }}>
                                                        <button onClick={() => setShowQuickBlocksGallery(true)} style={{
                                                            background: "none", border: "none", cursor: "pointer", color: "var(--color-text-secondary)",
                                                            fontSize: "0.8rem", fontWeight: 500, display: "inline-flex", alignItems: "center", gap: "4px"
                                                        }} onMouseEnter={e => e.currentTarget.style.color = "#7C3AED"} onMouseLeave={e => e.currentTarget.style.color = "var(--color-text-secondary)"}>
                                                            See all <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 18 15 12 9 6" /></svg>
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div> {/* end scrollable section */}

                        {/* -- Fixed AI input at bottom -- */}
                        <div style={{
                            padding: "10px 12px 12px",
                            background: "var(--color-subtle)",
                            flexShrink: 0,
                            borderTop: sidebarMode === "chat" ? "1px solid var(--color-border)" : "none",
                        }}>
                            {sidebarMode === "chat" ? (
                                <div style={{ display: "flex", flexDirection: "column", padding: "12px", borderRadius: "8px", border: "1px solid var(--color-border)", background: "var(--color-surface)", transition: "border-color 0.2s" }}>
                                    {selectedBlockId !== null && (
                                        <div style={{
                                            display: "inline-flex", alignItems: "center", gap: "6px", background: "rgba(99,123,242,0.1)",
                                            color: "#637BF2", padding: "4px 8px", borderRadius: "12px", fontSize: "0.75rem",
                                            fontWeight: 600, border: "1px solid rgba(99,123,242,0.2)", width: "fit-content", marginBottom: "8px"
                                        }}>
                                            {renderWidgetTypeIcon(selectedWidget?.type)}
                                            {selectedWidget?.title || `Widget ${selectedBlockId}`}
                                            <button onClick={() => setSelectedBlockId(null)} style={{ background: "none", border: "none", color: "#637BF2", cursor: "pointer", display: "flex", alignItems: "center", padding: "0 2px" }}>
                                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                            </button>
                                        </div>
                                    )}
                                    <input value={chatInput} onChange={e => setChatInput(e.target.value)}
                                        onKeyDown={e => {
                                            if (e.key === "Enter") {
                                                e.preventDefault();
                                                void handleSend();
                                            }
                                        }}
                                        placeholder={selectedBlockId !== null ? "Ask AI about this widget..." : "Ask AI to edit your dashboard"}
                                        style={{ flex: 1, background: "none", border: "none", outline: "none", fontSize: "0.85rem", color: "var(--color-text-primary)", marginBottom: "16px" }} />

                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "12px" }}>
                                        <div style={{ width: "1px", height: "18px", background: "var(--color-border)" }} />
                                        <button onClick={() => setShowChatHistory((prev) => !prev)} title="History" style={{ background: "none", border: "none", cursor: "pointer", color: "#637BF2", display: "flex", padding: 0 }}>
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                                        </button>
                                        <button title="Voice" style={{ background: "none", border: "none", cursor: "pointer", color: "#637BF2", display: "flex", padding: 0 }}>
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" /></svg>
                                        </button>
                                        <button onClick={() => { void handleSend(); }} title="Send" style={{ background: "none", border: "none", cursor: "pointer", color: "#637BF2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0 }}>
                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <div style={{ display: "flex", flexDirection: "column", padding: "12px", borderRadius: "8px", border: "1px solid var(--color-border)", background: "var(--color-surface)", transition: "border-color 0.2s" }}>
                                    <button onClick={() => setSidebarMode("chat")} style={{
                                        display: "flex", alignItems: "center", gap: "6px", padding: 0,
                                        color: "var(--color-text-muted)", fontSize: "0.75rem", fontWeight: 500,
                                        background: "none", border: "none", cursor: "pointer", marginBottom: "12px"
                                    }}>
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="19" y1="12" x2="5" y2="12" /><polyline points="12 19 5 12 12 5" /></svg>
                                        Back to Chat
                                    </button>

                                    {selectedBlockId !== null && (
                                        <div style={{
                                            display: "inline-flex", alignItems: "center", gap: "6px", background: "rgba(99,123,242,0.1)",
                                            color: "#637BF2", padding: "4px 8px", borderRadius: "12px", fontSize: "0.75rem",
                                            fontWeight: 600, border: "1px solid rgba(99,123,242,0.2)", width: "fit-content", marginBottom: "8px"
                                        }}>
                                            {renderWidgetTypeIcon(selectedWidget?.type)}
                                            {selectedWidget?.title || `Widget ${selectedBlockId}`}
                                            <button onClick={() => setSelectedBlockId(null)} style={{ background: "none", border: "none", color: "#637BF2", cursor: "pointer", display: "flex", alignItems: "center", padding: "0 2px" }}>
                                                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                            </button>
                                        </div>
                                    )}

                                    <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: "12px" }}>
                                        <div style={{ width: "1px", height: "18px", background: "var(--color-border)" }} />
                                        <button onClick={() => { setSidebarMode("chat"); setShowChatHistory(true); }} title="History" style={{ background: "none", border: "none", cursor: "pointer", color: "#637BF2", display: "flex", padding: 0 }}>
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></svg>
                                        </button>
                                        <button title="Voice" style={{ background: "none", border: "none", cursor: "pointer", color: "#637BF2", display: "flex", padding: 0 }}>
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" /><path d="M19 10v2a7 7 0 0 1-14 0v-2" /><line x1="12" y1="19" x2="12" y2="23" /><line x1="8" y1="23" x2="16" y2="23" /></svg>
                                        </button>
                                        <button onClick={() => { void handleSend(); }} title="Send" style={{ background: "none", border: "none", cursor: "pointer", color: "#637BF2", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, padding: 0 }}>
                                            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" /></svg>
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div> {/* end 260 width container */}

                    {/* Resize Handle */}
                    {sidebarOpen && (
                        <div
                            onMouseDown={(e) => {
                                e.preventDefault();
                                setIsResizing(true);
                                document.body.style.cursor = "col-resize";
                            }}
                            style={{
                                position: "absolute", top: 0, right: 0, width: "4px", height: "100%",
                                cursor: "col-resize", zIndex: 10,
                                background: "transparent", transition: "background 0.2s"
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = "rgba(124,58,237,0.3)"}
                            onMouseLeave={(e) => { if (!isResizing) e.currentTarget.style.background = "transparent"; }}
                        />
                    )}
                </aside>

                {/* -- MAIN DASHBOARD CONTENT -- */}
                <main ref={mainContentRef} onClick={(e) => { if (e.target === e.currentTarget) setSelectedBlockId(null); }} style={{ flex: 1, overflowX: "hidden", overflowY: "auto", position: "relative", background: stylingBgColor, transition: "background 0.3s ease", containerType: "inline-size", containerName: "dashboard" }}>
                    {workspaceTab === "board" ? (
                        <div key={containerWidthKey} onClick={(e) => { if (e.target === e.currentTarget) setSelectedBlockId(null); }} style={{
                            transform: `scale(${stylingZoom === "Fit" ? 1 : parseInt(stylingZoom) / 100})`,
                            transformOrigin: "top center",
                            transition: "transform 0.2s ease",
                            minHeight: "100%",
                            padding: stylingZoom !== "Fit" ? "20px 0" : "0"
                        }}>
                            <div onClick={(e) => { if (e.target === e.currentTarget) setSelectedBlockId(null); }} style={{
                                background: stylingLayout === "Paper" ? "var(--color-surface)" : "transparent",
                                borderRadius: stylingLayout === "Paper" ? "12px" : "0",
                                boxShadow: stylingLayout === "Paper" ? "0 4px 24px rgba(0,0,0,0.08)" : "none",
                                padding: stylingLayout === "Paper" ? "32px" : "20px 24px",
                                maxWidth: stylingLayout === "Paper" ? "100%" : "100%",
                                margin: stylingLayout === "Paper" ? "0 auto" : "0",
                                minHeight: "100%",
                                transition: "all 0.3s ease"
                            }}>

                                {/* --- DYNAMIC DASHBOARD GRID --- */}
                                <div
                                    ref={dashboardGridRef}
                                    onClick={(e) => { if (e.target === e.currentTarget) setSelectedBlockId(null); }}
                                    onDragOver={handleGridDragOver}
                                    onDrop={handleGridDrop}
                                    style={{
                                    width: "100%", display: "grid", gridTemplateColumns: `repeat(${GRID_COLUMN_COUNT}, 1fr)`, gap: `${GRID_GAP_PX}px`,
                                    gridAutoRows: `${GRID_ROW_HEIGHT_PX}px`,
                                    gridAutoFlow: "dense",
                                    paddingBottom: "32px",
                                    alignItems: "stretch", position: "relative"
                                }} className="dashboard-grid">

                                    {/* Vertical resize guidelines overlay */}
                                            {resizingWidgetId !== null && (
                                                <div style={{
                                                    position: "absolute", top: 0, bottom: 0, left: 0, right: 0,
                                                    pointerEvents: "none", zIndex: 100,
                                                    display: "grid", gridTemplateColumns: `repeat(${GRID_COLUMN_COUNT}, 1fr)`, gap: `${GRID_GAP_PX}px`
                                                }}>
                                                    {Array.from({ length: GRID_COLUMN_COUNT }).map((_, i) => (
                                                        <div key={i} style={{
                                                            borderRight: "1px dashed rgba(124,58,237,0.25)",
                                                            borderLeft: i === 0 ? "1px dashed rgba(124,58,237,0.25)" : "none",
                                                            background: "rgba(124,58,237,0.015)"
                                                        }} />
                                                    ))}
                                                </div>
                                            )}

                                            {draggingWidgetId !== null && dragPreviewLayout && (
                                                <div
                                                    style={{
                                                        gridColumnStart: dragPreviewLayout.x + 1,
                                                        gridColumnEnd: `span ${dragPreviewLayout.w}`,
                                                        gridRowStart: dragPreviewLayout.y + 1,
                                                        gridRowEnd: `span ${dragPreviewLayout.h}`,
                                                        borderRadius: "14px",
                                                        border: "2px dashed rgba(124,58,237,0.65)",
                                                        background: "rgba(124,58,237,0.08)",
                                                        boxShadow: "inset 0 0 0 1px rgba(124,58,237,0.2)",
                                                        pointerEvents: "none",
                                                        zIndex: 45,
                                                    }}
                                                />
                                            )}

                                            {showCanvasSkeleton ? (
                                                <DashboardCanvasSkeleton />
                                            ) : orderedWidgets.map((w) => w && (
                                                <Widget key={w.id} id={w.id} title={w.title} subtitle={(w as any).subtitle} explanation={w.explanation}
                                            layout={stylingLayout} isSelected={selectedBlockId === w.id}
                                                customStyles={(w as any).customStyles || blockStyles[w.id]} size={(widgetLayouts[w.id]?.w ?? w.size) as any}
                                            themeColor={ct.primary} hideHeader={
                                                w.type === "insights_table" ||
                                                w.type === "new_block_placeholder" ||
                                                w.type === "title_widget" ||
                                                w.type === "kpi_card" ||
                                                w.type === "regional_card" ||
                                                (w.type === "dynamic_chart" && String((w as any)?.payload?.chartType || "").toLowerCase() === "gauge")
                                            }
                                            widgetHeight={widgetHeights[w.id] ?? DEFAULT_WIDGET_HEIGHT_PX}
                                            gridPlacement={widgetLayouts[w.id]}
                                            isDragging={draggingWidgetId === w.id}
                                            isDragTarget={Boolean(
                                                dragPreviewLayout &&
                                                draggingWidgetId !== null &&
                                                draggingWidgetId !== w.id &&
                                                widgetLayouts[w.id] &&
                                                positionsOverlap(dragPreviewLayout, widgetLayouts[w.id])
                                            )}
                                            onHeightChange={(h) => handleWidgetHeightChange(w.id, h)}
                                            onWidthChange={(size) => handleWidgetWidthChange(w.id, size)}
                                            onResizeStart={() => setResizingWidgetId(w.id)}
                                            onResizeEnd={() => setResizingWidgetId(null)}
                                            onAddAbove={() => handleAddAbove(w.id)}
                                            onClick={() => handleBlockClick(w.id)} onDragStart={(event) => handleWidgetDragStart(w.id, event)} onDragEnd={handleWidgetDragEnd}
                                            onDelete={() => handleDeleteWidget(w.id)} onEditTitle={(newT) => handleEditWidgetTitle(w.id, newT)}
                                            onEditSubtitle={(newS) => handleEditWidgetSubtitle(w.id, newS)}
                                            onEditExplanation={(newE) => handleEditWidgetExplanation(w.id, newE)}>
                                            {(w as any).content}
                                        </Widget>
                                    ))}

                                </div>

                            </div>
                        </div>
                    ) : workspaceTab === "models" ? (
                        <ModelTrainingPanel
                            jobId={getCurrentJobId()}
                            apiBase={process.env.NEXT_PUBLIC_PROCESSING_API_URL || "http://127.0.0.1:8000"}
                            accentColor={ct.primary}
                        />
                    ) : (
                        <div style={{ minHeight: "100%", padding: stylingLayout === "Paper" ? "32px" : "20px 24px" }}>
                            <div style={{ maxWidth: "1400px", margin: "0 auto", display: "flex", flexDirection: "column", gap: "18px" }}>
                                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
                                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                                        <div style={{ fontSize: "1.25rem", fontWeight: 800, color: "var(--color-text-primary)" }}>Preprocessed Dataset</div>
                                        <div style={{ fontSize: "0.92rem", color: "var(--color-text-secondary)" }}>Review the cleaned rows before switching back to the dashboard board.</div>
                                    </div>
                                    {datasetPreview?.cleanedFilename && (
                                        <div style={{ padding: "8px 12px", borderRadius: "999px", background: "rgba(99,123,242,0.1)", border: "1px solid rgba(99,123,242,0.18)", color: "#637BF2", fontSize: "0.78rem", fontWeight: 700 }}>
                                            {datasetPreview.cleanedFilename}
                                        </div>
                                    )}
                                </div>

                                <DatasetPreviewPanel
                                    preview={datasetPreview}
                                    loading={datasetPreviewLoading}
                                    error={datasetPreviewError}
                                    onRetry={() => {
                                        setDatasetPreviewJobId("");
                                        setDatasetPreviewError(null);
                                    }}
                                />
                            </div>
                        </div>
                    )}
                </main>

                {/* -- PRESENTATION MODE OVERLAY -- */}
                {presentationMode && (
                    <div style={{
                        position: "fixed", top: 0, left: 0, right: 0, bottom: 0,
                        zIndex: 9999, background: currentSlide === 0 ? ct.primary : (appTheme === "dark" ? "#0f172a" : "#ffffff"),
                        display: "flex", flexDirection: "column",
                        animation: "fadeIn 0.3s ease",
                    }} data-ppt-overlay="true">
                        {/* Exit button */}
                        <button data-ppt-hide="true" onClick={() => setPresentationMode(false)} style={{
                            position: "absolute", top: "24px", right: "32px",
                            background: "rgba(0,0,0,0.1)", border: "none", color: currentSlide === 0 ? "#fff" : "var(--color-text-secondary)",
                            width: "40px", height: "40px", borderRadius: "50%", cursor: "pointer",
                            display: "flex", alignItems: "center", justifyContent: "center", zIndex: 10
                        }}>
                            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                        </button>

                        {/* Slide Content */}
                        <div data-presentation-slide="true" style={{ flex: 1, position: "relative", overflow: "hidden", width: "100%", minHeight: 0 }}
                            onClick={() => { if (presentationEditMode) setSelectedSlideElement(null); }}>

                            {/* Title slide */}
                            {currentSlide === 0 && (() => {
                                const titleDef = { x: 15, y: 30, w: 70, h: 30 };
                                const subtitleDef = { x: 20, y: 63, w: 60, h: 12 };
                                const titleLay = getSlideElementLayout(0, 'title', titleDef);
                                const subtitleLay = getSlideElementLayout(0, 'subtitle', subtitleDef);
                                return (
                                    <>
                                        <PresentationDraggable
                                            id="title" slideIdx={0} layout={titleLay}
                                            editMode={presentationEditMode}
                                            selected={selectedSlideElement === 'slide0-title'}
                                            onSelect={() => setSelectedSlideElement('slide0-title')}
                                            onLayoutChange={(l) => setSlideElementLayout(0, 'title', l)}
                                        >
                                            <div style={{ textAlign: "center", color: "#fff" }}>
                                                <h1 style={{ fontSize: "4rem", fontWeight: 800, margin: 0, letterSpacing: "-0.02em" }}>{projectTitle}</h1>
                                            </div>
                                        </PresentationDraggable>
                                        <PresentationDraggable
                                            id="subtitle" slideIdx={0} layout={subtitleLay}
                                            editMode={presentationEditMode}
                                            selected={selectedSlideElement === 'slide0-subtitle'}
                                            onSelect={() => setSelectedSlideElement('slide0-subtitle')}
                                            onLayoutChange={(l) => setSlideElementLayout(0, 'subtitle', l)}
                                        >
                                            <div style={{ textAlign: "center", color: "rgba(255,255,255,0.8)" }}>
                                                <p style={{ fontSize: "1.2rem", margin: 0 }}>Use Arrow Keys to Navigate</p>
                                            </div>
                                        </PresentationDraggable>
                                    </>
                                );
                            })()}

                            {/* Metrics slide */}
                            {pMetrics.length > 0 && currentSlide === 1 && (() => {
                                const def = { x: 5, y: 10, w: 90, h: 80 };
                                const lay = getSlideElementLayout(1, 'metrics', def);
                                return (
                                    <PresentationDraggable
                                        id="metrics" slideIdx={1} layout={lay}
                                        editMode={presentationEditMode}
                                        selected={selectedSlideElement === 'metrics'}
                                        onSelect={() => setSelectedSlideElement('metrics')}
                                        onLayoutChange={(l) => setSlideElementLayout(1, 'metrics', l)}
                                    >
                                        <div style={{ textAlign: "center", padding: "20px" }}>
                                            <div style={{ fontSize: "1.2rem", fontWeight: 700, color: ct.primary, letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: "30px" }}>Key Metrics</div>
                                            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "20px" }}>
                                                {pMetrics.map(w => (
                                                    <div key={w!.id} style={{ background: "var(--color-surface)", padding: "24px 16px", borderRadius: "16px", border: `2px solid ${ct.primary}20` }}>
                                                        {w!.type === "regional_card" ? (
                                                            <>
                                                                <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--color-text-muted)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "12px" }}>{w!.title}</div>
                                                                <div style={{ fontSize: "2rem", fontWeight: 800, color: ct.primary, marginBottom: "6px" }}>${(((w as any).payload?.revenue || 0) / 1000).toFixed(1)}K</div>
                                                                <div style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)" }}>{((w as any).payload?.units || 0).toLocaleString()} units</div>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <div style={{ fontSize: "0.85rem", fontWeight: 700, color: "var(--color-text-muted)", textTransform: "uppercase", letterSpacing: "0.1em", marginBottom: "12px" }}>{w!.title || (w as any).payload?.label}</div>
                                                                <div style={{ fontSize: "2rem", fontWeight: 800, color: ct.primary, marginBottom: "6px" }}>{(w as any).payload?.value}</div>
                                                                <div style={{ fontSize: "0.9rem", color: "var(--color-text-secondary)" }}>{(w as any).payload?.sub}</div>
                                                            </>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </PresentationDraggable>
                                );
                            })()}

                            {/* Widget slides */}
                            {pWidgets.map((w, idx) => {
                                const slideIdx = (pMetrics.length > 0 ? 1 : 0) + 1 + idx;
                                if (currentSlide !== slideIdx) return null;
                                const isTextBased = ["overview_text", "brand_insights", "text_editor"].includes(w!.type);
                                const isChartSlide = isPresentationChartWidget(w);
                                const insightItems = isChartSlide ? getPresentationInsightItems(w) : [];
                                const showInsights = isChartSlide && insightItems.length > 0;

                                const chartDef = showInsights ? { x: 2, y: 12, w: 62, h: 82 } : { x: 2, y: 12, w: 96, h: 82 };
                                const insightsDef = { x: 66, y: 12, w: 32, h: 82 };
                                const titleDef = { x: 2, y: 2, w: 96, h: 8 };
                                const chartLay = getSlideElementLayout(slideIdx, 'chart', chartDef);
                                const insightsLay = getSlideElementLayout(slideIdx, 'insights', insightsDef);
                                const titleLay = getSlideElementLayout(slideIdx, 'title', titleDef);

                                return (
                                    <div key={w!.id} style={{ position: "absolute", inset: 0 }}>
                                        {/* Slide title */}
                                        <PresentationDraggable
                                            id="title" slideIdx={slideIdx} layout={titleLay}
                                            editMode={presentationEditMode}
                                            selected={selectedSlideElement === `slide${slideIdx}-title`}
                                            onSelect={() => setSelectedSlideElement(`slide${slideIdx}-title`)}
                                            onLayoutChange={(l) => setSlideElementLayout(slideIdx, 'title', l)}
                                        >
                                            <div style={{ fontSize: "1rem", fontWeight: 700, color: ct.primary, letterSpacing: "0.1em", textTransform: "uppercase", padding: "4px 0" }}>
                                                {w!.title}
                                            </div>
                                        </PresentationDraggable>

                                        {/* Chart element */}
                                        <PresentationDraggable
                                            id="chart" slideIdx={slideIdx} layout={chartLay}
                                            editMode={presentationEditMode}
                                            selected={selectedSlideElement === `slide${slideIdx}-chart`}
                                            onSelect={() => setSelectedSlideElement(`slide${slideIdx}-chart`)}
                                            onLayoutChange={(l) => setSlideElementLayout(slideIdx, 'chart', l)}
                                        >
                                            <div style={{ background: "var(--color-surface)", padding: isTextBased ? "24px" : "12px 12px 8px", borderRadius: "14px", border: "1px solid var(--color-border)", height: "100%", display: "flex", flexDirection: "column", overflow: "hidden" }}>
                                                <div style={{ flex: 1, pointerEvents: presentationEditMode ? "none" : "auto", display: "flex", flexDirection: "column", minHeight: 0, overflow: "hidden" }}>
                                                    {(w as any).content}
                                                </div>
                                            </div>
                                        </PresentationDraggable>

                                        {/* Insights element */}
                                        {showInsights && (
                                            <PresentationDraggable
                                                id="insights" slideIdx={slideIdx} layout={insightsLay}
                                                editMode={presentationEditMode}
                                                selected={selectedSlideElement === `slide${slideIdx}-insights`}
                                                onSelect={() => setSelectedSlideElement(`slide${slideIdx}-insights`)}
                                                onLayoutChange={(l) => setSlideElementLayout(slideIdx, 'insights', l)}
                                            >
                                                <div style={{ overflowY: "auto", height: "100%" }}>
                                                    <InsightsBox
                                                        theme={ct}
                                                        insights={insightItems}
                                                        editable={!isReadOnly && !presentationEditMode}
                                                        onEditLine={(lineIndex, nextText) =>
                                                            handlePresentationInsightEdit(w!.id, lineIndex, nextText, insightItems)
                                                        }
                                                    />
                                                </div>
                                            </PresentationDraggable>
                                        )}
                                    </div>
                                );
                            })}

                                                        {/* Closing slide */}
                            {currentSlide === closingSlideIndex && (() => {
                                const leftDef = { x: 2, y: 8, w: 56, h: 82 };
                                const rightDef = { x: 60, y: 8, w: 38, h: 82 };
                                const leftLay = getSlideElementLayout(closingSlideIndex, 'closing-left', leftDef);
                                const rightLay = getSlideElementLayout(closingSlideIndex, 'closing-right', rightDef);
                                return (
                                    <div style={{ position: "absolute", inset: 0 }}>
                                        <PresentationDraggable
                                            id="closing-left" slideIdx={closingSlideIndex} layout={leftLay}
                                            editMode={presentationEditMode}
                                            selected={selectedSlideElement === 'closing-left'}
                                            onSelect={() => setSelectedSlideElement('closing-left')}
                                            onLayoutChange={(l) => setSlideElementLayout(closingSlideIndex, 'closing-left', l)}
                                        >
                                            <div style={{ background: "linear-gradient(135deg, rgba(124,58,237,0.12), rgba(37,99,235,0.08))", borderRadius: "22px", border: "1px solid var(--color-border)", padding: "42px", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", position: "relative", overflow: "hidden" }}>
                                                <div style={{ fontSize: "0.82rem", letterSpacing: "0.18em", textTransform: "uppercase", color: ct.primary, fontWeight: 700, marginBottom: "14px" }}>End of Presentation</div>
                                                <h2 style={{ margin: 0, fontSize: "3.2rem", lineHeight: 1.1, letterSpacing: "-0.02em", color: "var(--color-text-primary)" }}>Any Questions?</h2>
                                                <p style={{ margin: "18px 0 0", fontSize: "1.08rem", lineHeight: 1.7, color: "var(--color-text-secondary)" }}>Thank you for your time. We are ready to discuss the dataset, chart assumptions, and the recommended next actions.</p>
                                                <div style={{ marginTop: "16px", fontSize: "0.95rem", color: ct.primary, fontWeight: 700 }}>Have a nice data day.</div>
                                            </div>
                                        </PresentationDraggable>
                                        <PresentationDraggable
                                            id="closing-right" slideIdx={closingSlideIndex} layout={rightLay}
                                            editMode={presentationEditMode}
                                            selected={selectedSlideElement === 'closing-right'}
                                            onSelect={() => setSelectedSlideElement('closing-right')}
                                            onLayoutChange={(l) => setSlideElementLayout(closingSlideIndex, 'closing-right', l)}
                                        >
                                            <div style={{ background: "var(--color-surface)", borderRadius: "22px", border: "1px solid var(--color-border)", padding: "28px", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", position: "relative", overflow: "hidden" }}>
                                                <div style={{ position: "absolute", inset: 0, background: "linear-gradient(150deg, rgba(124,58,237,0.1), rgba(16,185,129,0.08))", pointerEvents: "none" }} />
                                                <div style={{ position: "relative", zIndex: 2, width: "100%", display: "flex", flexDirection: "column", alignItems: "center", gap: "18px" }}>
                                                    <div style={{ width: "160px", height: "160px", borderRadius: "24px", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 16px 38px rgba(37,99,235,0.18)", border: "1px solid rgba(124,58,237,0.15)" }}>
                                                        <img src="/logo.jpg" alt="Insight AI" style={{ width: "110px", height: "110px", objectFit: "contain", borderRadius: "10px" }} />
                                                    </div>
                                                    <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "var(--color-text-secondary)", fontSize: "0.9rem" }}>
                                                        <span>Data-driven decisions start with clear storytelling.</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </PresentationDraggable>
                                    </div>
                                );
                            })()}
                        </div>

                        {/* Slide navigation indicators */}
                        <div data-ppt-hide="true" style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "12px", padding: "10px 30px 40px", marginTop: "auto", flexShrink: 0 }}>
                            <button onClick={() => { setPresentationEditMode(e => !e); setSelectedSlideElement(null); }} style={{
                                padding: "6px 14px", borderRadius: "8px",
                                border: "1px solid rgba(255,255,255,0.25)",
                                background: presentationEditMode ? "rgba(124,58,237,0.85)" : "rgba(255,255,255,0.12)",
                                color: "#fff",
                                fontSize: "0.75rem", fontWeight: 600, cursor: "pointer",
                                display: "flex", alignItems: "center", gap: "6px",
                                transition: "all 0.15s",
                                backdropFilter: "blur(8px)",
                            }}>
                                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                                {presentationEditMode ? "Done Editing" : "Edit Layout"}
                            </button>
                            {Array.from({ length: totalSlides }).map((_, i) => (
                                <button key={i} onClick={() => setCurrentSlide(i)} style={{
                                    width: i === currentSlide ? "32px" : "12px",
                                    height: "12px", borderRadius: "6px",
                                    background: currentSlide === 0
                                        ? (i === currentSlide ? "#fff" : "rgba(255,255,255,0.4)")
                                        : (i === currentSlide ? ct.primary : "var(--color-border)"),
                                    border: "none", cursor: "pointer", transition: "all 0.3s"
                                }} />
                            ))}
                        </div>
                    </div>
                )}
            </div >

            
            {/* Widget Configuration Overlay */}
            {configOverlayOpen && (
                <div style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.4)", backdropFilter: "blur(4px)" }}>
                    <div style={{ width: "90%", maxWidth: "1000px", minHeight: "640px", maxHeight: "90vh", background: "#FFFFFF", borderRadius: "16px", boxShadow: "0 25px 50px -12px rgba(0,0,0,0.25)", display: "flex", flexDirection: "column", overflow: "hidden" }}>

                        {/* Header */}
                        <div style={{ padding: "24px 32px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", borderBottom: "1px solid #F3F4F6", background: "#F9FAFB" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                                <div style={{ width: "40px", height: "40px", borderRadius: "10px", background: "#E0E7FF", display: "flex", alignItems: "center", justifyContent: "center", color: "#4F46E5" }}>
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20V10M18 20V4M6 20v-4"/></svg>
                                </div>
                                <div>
                                    <h2 style={{ margin: 0, fontSize: "1.125rem", fontWeight: 700, color: "#111827", lineHeight: 1.2 }}>Widget Configuration</h2>
                                    <p style={{ margin: "4px 0 0", fontSize: "0.7rem", color: "#6B7280", textTransform: "uppercase", fontWeight: 600 }}>SOURCE: FINANCIAL DATA 2023_V4</p>
                                </div>
                            </div>
                            <button onClick={() => setConfigOverlayOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "#9CA3AF" }}>
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                            </button>
                        </div>

                        {/* Body Container */}
                        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>

                            {/* Left Sidebar */}
                            <div style={{ width: "320px", padding: "32px", display: "flex", flexDirection: "column", gap: "20px", overflowY: "auto", borderRight: "1px solid #F3F4F6" }}>
                                <div style={{ fontSize: "0.7rem", fontWeight: 700, color: "#6B7280", letterSpacing: "0.05em", textTransform: "uppercase" }}>SELECT DATA DIMENSIONS</div>

                                {/* Search Bar */}
                                <div style={{ position: "relative" }}>     
                                    <div style={{ position: "absolute", left: "12px", top: "50%", transform: "translateY(-50%)", color: "#9CA3AF" }}>      
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg> 
                                    </div>
                                    <input
                                        type="text"
                                        value={configSearchFilter}
                                        onChange={(e) => setConfigSearchFilter(e.target.value)}
                                        placeholder="Filter columns..."
                                        style={{ width: "100%", boxSizing: "border-box", padding: "10px 10px 10px 36px", background: "#F3F4F6", border: "none", borderRadius: "10px", fontSize: "0.85rem", outline: "none", color: "#4B5563" }}
                                    />
                                </div>

                                {/* Columns List */}
                                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                                    {configDatasetColumns
                                        .filter(col => col.name.toLowerCase().includes(configSearchFilter.toLowerCase().trim()))
                                        .map((col, idx) => {
                                        const kind = getConfigColumnKind(col);
                                        const symbol = kind === "categorical" ? "!" : kind === "datetime" ? "calendar" : (col.name?.toLowerCase().includes("cost") || col.name?.toLowerCase().includes("revenue") ? "$" : "#");
                                        const isSelected = configSelectedCols.includes(col.name);

                                        let bg = "transparent";
                                        let border = "1px solid transparent";
                                        let textColor = "#374151";

                                        if (isSelected) {
                                            bg = "#F5F3FF";
                                            border = "1px solid #DDD6FE";
                                            textColor = "#4F46E5";
                                        }

                                        return (
                                            <div key={idx} onClick={() => {
                                                setConfigSelectedCols(prev => {
                                                    if (prev.includes(col.name)) return prev.filter(c => c !== col.name);
                                                    return [...prev, col.name];
                                                });
                                            }} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", background: bg, border: border, borderRadius: "12px", cursor: "pointer", transition: "0.2s" }}>
                                                <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                                    {isSelected ? (
                                                        <div style={{ width: "18px", height: "18px", background: "#4F46E5", borderRadius: "4px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3"><polyline points="20 6 9 17 4 12"></polyline></svg>
                                                        </div>
                                                    ) : (
                                                        <div style={{ width: "18px", height: "18px", border: "2px solid #D1D5DB", borderRadius: "4px" }} />    
                                                    )}
                                                    <div title={col.name} style={{ fontWeight: 500, fontSize: "0.85rem", color: textColor, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                                                        {truncateAxisLabel(col.name, 24)}
                                                    </div>
                                                </div>
                                                <div style={{ fontWeight: 600, fontSize: "0.85rem", color: isSelected ? "#4F46E5" : "#9CA3AF", display: "flex", alignItems: "center" }}>
                                                    {symbol === "!" ? (
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
                                                    ) : symbol === "calendar" ? (
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                                                    ) : symbol === "$" ? (
                                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2" y="6" width="20" height="12" rx="2"></rect><circle cx="12" cy="12" r="2"></circle><path d="M6 12h.01M18 12h.01"></path></svg>
                                                    ) : symbol}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Right Processing & Preview Area */}
                            <div style={{ flex: 1, background: "#F3F4F6", display: "flex", flexDirection: "column" }}> 
                                <div style={{ flex: 1, padding: "32px", display: "flex", flexDirection: "column", overflowY: "auto" }}>
                                    {/* Preview Header */}
                                    <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "24px" }}>
                                        <div>
                                            <h3 style={{ margin: "0 0 4px", fontSize: "1.125rem", fontWeight: 700, color: "#111827" }}>Live Preview</h3>    
                                            
{(() => {
    const mapping = evaluateConfigSelection(configOverlayData?.type || "bar_chart", configSelectedCols);

    return (
        <div style={{ display: "flex", alignItems: "center", gap: "6px", color: mapping.isValid ? "#16A34A" : "#DC2626", fontSize: "0.75rem", fontWeight: 600 }}>
            {mapping.isValid ? <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"></polyline></svg> : <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>}
            {mapping.message}
        </div>
    );
})()}

                                        </div>
                                        <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                                            <select 
                                                value={configOverlayData?.type || "bar_chart"}
                                                onChange={(e) => setConfigOverlayData(prev => prev ? { ...prev, type: normalizeConfigChartType(e.target.value) } : { type: normalizeConfigChartType(e.target.value), title: "Custom Widget" })}
                                                style={{ 
                                                    appearance: "none", 
                                                    background: "#E5E7EB", 
                                                    color: "#374151", 
                                                    padding: "8px 36px 8px 16px", 
                                                    borderRadius: "20px", 
                                                    border: "none", 
                                                    outline: "none", 
                                                    fontWeight: 700, 
                                                    fontSize: "0.75rem", 
                                                    cursor: "pointer",
                                                    textTransform: "uppercase",
                                                    backgroundImage: "url('data:image/svg+xml,%3Csvg xmlns=\"http://www.w3.org/2000/svg\" width=\"12\" height=\"12\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"%23374151\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"%3E%3Cpolyline points=\"6 9 12 15 18 9\"%3E%3C/polyline%3E%3C/svg%3E')",
                                                    backgroundRepeat: "no-repeat",
                                                    backgroundPosition: "right 12px center"
                                                }}
                                            >
                                                <option value="bar_chart">Bar Chart</option>
                                                <option value="column_chart">Column Chart</option>
                                                <option value="line_chart">Line Chart</option>
                                                <option value="area_chart">Area Chart</option>
                                                <option value="pie_chart">Pie Chart</option>
                                                <option value="donut_chart">Donut Chart</option>
                                                <option value="treemap_chart">Treemap</option>
                                                <option value="map_chart">Map</option>
                                                <option value="scatter_plot">Scatter Plot</option>
                                                <option value="waterfall_chart">Waterfall</option>
                                                <option value="funnel_chart">Funnel</option>
                                                <option value="gauge_chart">Gauge</option>
                                                <option value="matrix_chart">Matrix</option>
                                                <option value="ribbon_chart">Ribbon</option>
                                                <option value="decomposition_tree">Decomposition Tree</option>
                                                <option value="data_table">Data Table</option>
                                                <option value="stat_card">Stat Card</option>
                                            </select>
                                        </div>
                                    </div>

                                    {(() => {
                                        const numericOptions = configDatasetColumns
                                            .filter((col) => getConfigColumnKind(col) === "numeric")
                                            .map((col) => col.name);
                                        const nonNumericOptions = configDatasetColumns
                                            .filter((col) => getConfigColumnKind(col) !== "numeric")
                                            .map((col) => col.name);
                                        const allOptions = configDatasetColumns.map((col) => col.name);
                                        const dimensionOptions = [...new Set([...nonNumericOptions, ...allOptions])];
                                        const yAxisOptions = [...new Set([...numericOptions, ...allOptions])];
                                        const zAxisOptions = numericOptions.filter((name) => name !== configXAxis && name !== configYAxis);

                                        const hueSelectorValue = configHueAxisMode === "none"
                                            ? "__none__"
                                            : configHueAxisMode === "auto"
                                                ? "__auto__"
                                                : (configHueAxis || "__pick__");

                                        const zSelectorValue = configZAxisMode === "none"
                                            ? "__none__"
                                            : configZAxisMode === "auto"
                                                ? "__auto__"
                                                : (configZAxis || "__pick__");

                                        const selectorStyle: CSSProperties = {
                                            width: "100%",
                                            borderRadius: "8px",
                                            border: "1px solid #D1D5DB",
                                            background: "#FFFFFF",
                                            color: "#374151",
                                            fontSize: "0.8rem",
                                            fontWeight: 600,
                                            padding: "8px 10px",
                                            outline: "none",
                                        };

                                        return (
                                            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px", marginBottom: "16px" }}>
                                                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                                    <label style={{ fontSize: "0.7rem", fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                                        X Axis
                                                    </label>
                                                    <select
                                                        value={configXAxis}
                                                        onChange={(e) => {
                                                            const next = e.target.value;
                                                            setConfigXAxis(next);
                                                            if (next && next === configYAxis) setConfigYAxis("");
                                                            if (next && next === configZAxis && configZAxisMode === "column") setConfigZAxis("");
                                                        }}
                                                        style={selectorStyle}
                                                    >
                                                        <option value="">Auto</option>
                                                        {dimensionOptions.map((name) => (
                                                            <option key={`x_${name}`} value={name}>{name}</option>
                                                        ))}
                                                    </select>
                                                </div>

                                                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                                    <label style={{ fontSize: "0.7rem", fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                                        Y Axis
                                                    </label>
                                                    <select
                                                        value={configYAxis}
                                                        onChange={(e) => {
                                                            const next = e.target.value;
                                                            setConfigYAxis(next);
                                                            if (next && next === configXAxis) setConfigXAxis("");
                                                            if (next && next === configZAxis && configZAxisMode === "column") setConfigZAxis("");
                                                        }}
                                                        style={selectorStyle}
                                                    >
                                                        <option value="">Auto</option>
                                                        {yAxisOptions.map((name) => (
                                                            <option key={`y_${name}`} value={name}>{name}</option>
                                                        ))}
                                                    </select>
                                                </div>

                                                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                                    <label style={{ fontSize: "0.7rem", fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                                        Hue (Group Color)
                                                    </label>
                                                    <select
                                                        value={hueSelectorValue}
                                                        onChange={(e) => {
                                                            const next = e.target.value;
                                                            if (next === "__none__") {
                                                                setConfigHueAxisMode("none");
                                                                setConfigHueAxis("");
                                                            } else if (next === "__auto__") {
                                                                setConfigHueAxisMode("auto");
                                                                setConfigHueAxis("");
                                                            } else if (next === "__pick__") {
                                                                setConfigHueAxisMode("column");
                                                                setConfigHueAxis("");
                                                            } else {
                                                                setConfigHueAxisMode("column");
                                                                setConfigHueAxis(next);
                                                            }
                                                        }}
                                                        style={selectorStyle}
                                                    >
                                                        <option value="__auto__">Auto</option>
                                                        <option value="__none__">None</option>
                                                        <option value="__pick__" disabled>Select column</option>
                                                        {nonNumericOptions.map((name) => (
                                                            <option key={`h_${name}`} value={name}>{name}</option>
                                                        ))}
                                                    </select>
                                                </div>

                                                <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                                                    <label style={{ fontSize: "0.7rem", fontWeight: 700, color: "#6B7280", textTransform: "uppercase", letterSpacing: "0.05em" }}>
                                                        Z Axis (Bubble Size)
                                                    </label>
                                                    <select
                                                        value={zSelectorValue}
                                                        onChange={(e) => {
                                                            const next = e.target.value;
                                                            if (next === "__none__") {
                                                                setConfigZAxisMode("none");
                                                                setConfigZAxis("");
                                                            } else if (next === "__auto__") {
                                                                setConfigZAxisMode("auto");
                                                                setConfigZAxis("");
                                                            } else if (next === "__pick__") {
                                                                setConfigZAxisMode("column");
                                                                setConfigZAxis("");
                                                            } else {
                                                                setConfigZAxisMode("column");
                                                                setConfigZAxis(next);
                                                            }
                                                        }}
                                                        style={selectorStyle}
                                                    >
                                                        <option value="__auto__">Auto</option>
                                                        <option value="__none__">None</option>
                                                        <option value="__pick__" disabled>Select column</option>
                                                        {zAxisOptions.map((name) => (
                                                            <option key={`z_${name}`} value={name}>{name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            </div>
                                        );
                                    })()}

{/* Chart Skeleton or Generated Chart */}
                                    <div style={{ flex: 1, background: "#FFFFFF", borderRadius: "16px", boxShadow: "0 4px 6px -1px rgba(0,0,0,0.05)", display: "flex", flexDirection: "column", padding: "24px", position: "relative" }}>  
                                        {configFinalWidget && configFinalWidget.payload ? (
                                            <DynamicChart payload={configFinalWidget.payload} theme={ct} />
                                        ) : configPreviewLoading ? (
                                            <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "#6B7280", fontWeight: 600, fontSize: "0.9rem" }}>
                                                Generating live preview...
                                            </div>
                                        ) : (
                                            <>
                                                <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", paddingBottom: "24px" }}>
                                                    <div style={{ height: "1px", background: "#F3F4F6", width: "100%" }} />
                                                    <div style={{ height: "1px", background: "#F3F4F6", width: "100%" }} />
                                                    <div style={{ height: "1px", background: "#F3F4F6", width: "100%" }} />
                                                    <div style={{ height: "1px", background: "#F3F4F6", width: "100%" }} />
                                                </div>
                                                <div style={{ display: "flex", justifyContent: "space-between", padding: "0 24px", color: "#6B7280", fontSize: "0.7rem", fontWeight: 600 }}>
                                                    <span>JAN</span><span>FEB</span><span>MAR</span><span>APR</span><span>MAY</span><span>JUN</span>
                                                </div>
                                            </>
                                        )}
                                    </div>

                                    {/* AI Input Field */}
                                    <div style={{ marginTop: "24px", background: "#FFFFFF", borderRadius: "12px", border: "1px solid #E5E7EB", padding: "8px 8px 8px 16px", display: "flex", alignItems: "center", boxShadow: "0 2px 4px rgba(0,0,0,0.02)" }}>
                                        <div style={{ color: "#6D28D9", display: "flex", flex: "none", marginRight: "12px" }}>
                                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83"/></svg>
                                        </div>
                                        <input type="text" value={aiPrompt} onChange={e => setAiPrompt(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAskAi()} disabled={isAiLoading} placeholder={isAiLoading ? "Thinking..." : "Ask AI to configure..."} style={{ flex: 1, border: "none", outline: "none", fontSize: "0.9rem", color: "#4B5563", background: "transparent", opacity: isAiLoading ? 0.6 : 1 }} />
                                        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                            <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "#9CA3AF" }}>PRESS ENTER</span>
                                            <button onClick={handleAskAi} disabled={isAiLoading} style={{ width: "32px", height: "32px", borderRadius: "8px", background: isAiLoading ? "#9CA3AF" : "#4F46E5", border: "none", display: "flex", alignItems: "center", justifyContent: "center", color: "white", cursor: "pointer" }}>
                                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="5" y1="12" x2="19" y2="12"></line><polyline points="12 5 19 12 12 19"></polyline></svg>
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Bottom Footer Action Bar */}
                        <div style={{ background: "#FFFFFF", padding: "20px 32px", borderTop: "1px solid #E5E7EB", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: "24px", fontSize: "0.75rem", fontWeight: 700, color: "#6B7280" }}>
                                <div style={{ display: "flex", gap: "16px" }}>
                                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}><div style={{ width: "6px", height: "6px", background: "#4F46E5", borderRadius: "50%" }}></div> REVENUE</div>
                                    <div style={{ display: "flex", alignItems: "center", gap: "6px" }}><div style={{ width: "6px", height: "6px", background: "#818CF8", borderRadius: "50%" }}></div> UNITS SOLD</div>
                                </div>
                                <div style={{ color: "#9CA3AF", display: "flex", alignItems: "center", gap: "6px" }}>
                                    <div style={{ width: "1px", height: "12px", background: "#E5E7EB" }}></div>
                                    <span style={{ marginLeft: "4px" }}>Auto-refreshing every 5 mins</span>
                                </div>
                            </div>

                            <div style={{ display: "flex", alignItems: "center", gap: "24px" }}>
                                <button onClick={() => setConfigOverlayOpen(false)} style={{ background: "none", border: "none", fontSize: "0.85rem", fontWeight: 700, color: "#6B7280", cursor: "pointer" }}>Discard</button>
                                <button
                                    onClick={commitConfiguredWidget}
                                    disabled={!configFinalWidget?.payload || configPreviewLoading}
                                    style={{
                                        background: "linear-gradient(90deg, #6366f1 0%, #4f46e5 100%)",
                                        color: "#FFFFFF",
                                        fontSize: "0.85rem",
                                        fontWeight: 600,
                                        border: "none",
                                        borderRadius: "8px",
                                        padding: "12px 24px",
                                        cursor: !configFinalWidget?.payload || configPreviewLoading ? "not-allowed" : "pointer",
                                        opacity: !configFinalWidget?.payload || configPreviewLoading ? 0.65 : 1,
                                        boxShadow: "0 4px 12px rgba(79, 70, 229, 0.3)"
                                    }}
                                >
                                    Confirm & Add to Dashboard
                                </button>
                            </div>
                        </div>

                    </div>
                </div>
            )}

            <style>{`
        .dashboard-grid { transition: all 0.2s ease-out; }
        .dashboard-widget { transition: transform 0.16s ease-out, opacity 0.16s ease-out; }

        /* Loading animations */
        @keyframes fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        @keyframes fadeInUp {
            from { opacity: 0; transform: translateY(20px); }
            to { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulse {
            0%, 100% { transform: scale(1); box-shadow: 0 0 60px rgba(0,209,255,0.5); }
            50% { transform: scale(1.05); box-shadow: 0 0 80px rgba(0,209,255,0.8); }
        }
        @keyframes shimmer {
            0% { background-position: -200% 0; }
            100% { background-position: 200% 0; }
        }
    `}</style>
        </div >
    );
}
