import re

file_path = "E:/FYP Final/fypinsightai/src/app/analysis/page.tsx"
with open(file_path, "r", encoding="utf-8") as f:
    content = f.read()

# 1. Update ChartTypeToggle
content = content.replace(
    "function ChartTypeToggle({ currentType, types, onChange }: { currentType: string, types: string[], onChange: (type: string) => void }) {",
    "function ChartTypeToggle({ currentType, types, onChange, hideControls }: { currentType: string, types: string[], onChange: (type: string) => void, hideControls?: boolean }) {\n    if (hideControls) return null;"
)

# 2. Update DynamicChart
content = content.replace(
    "function DynamicChart({ payload, theme }: { payload: any, theme: any }) {",
    "function DynamicChart({ payload, theme, hideControls }: { payload: any, theme: any, hideControls?: boolean }) {"
)
content = content.replace(
    "<ChartTypeToggle currentType={currentType} types={types} onChange={(t) => setCurrentType(t)} />",
    "<ChartTypeToggle currentType={currentType} types={types} onChange={(t) => setCurrentType(t)} hideControls={hideControls} />"
)

# 3. Update GroupedBarChart
content = content.replace(
    "function GroupedBarChart({ theme }: { theme: any }) {",
    "function GroupedBarChart({ theme, hideControls }: { theme: any, hideControls?: boolean }) {"
)
content = content.replace(
    "<ChartTypeToggle currentType={chartType} types={[\"bar\", \"line\", \"area\"]} onChange={(t) => setChartType(t as any)} />",
    "<ChartTypeToggle currentType={chartType} types={[\"bar\", \"line\", \"area\"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />"
)

# 4. Update PieChart
content = content.replace(
    "function PieChart() {",
    "function PieChart({ hideControls }: { hideControls?: boolean } = {}) {"
)
content = content.replace(
    "<ChartTypeToggle currentType={chartType} types={[\"donut\", \"pie\"]} onChange={(t) => setChartType(t as any)} />",
    "<ChartTypeToggle currentType={chartType} types={[\"donut\", \"pie\"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />"
)

# 5. Update ProductBarChart
content = content.replace(
    "function ProductBarChart({ theme }: { theme: any }) {",
    "function ProductBarChart({ theme, hideControls }: { theme: any, hideControls?: boolean }) {"
)
content = content.replace(
    "<ChartTypeToggle currentType={chartType} types={[\"horizontal bar\", \"line\", \"area\"]} onChange={(t) => setChartType(t as any)} />",
    "<ChartTypeToggle currentType={chartType} types={[\"horizontal bar\", \"line\", \"area\"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />"
)

# 6. Update PriceChart
content = content.replace(
    "function PriceChart({ theme }: { theme: any }) {",
    "function PriceChart({ theme, hideControls }: { theme: any, hideControls?: boolean }) {"
)

# 7. Update CategoryChart
content = content.replace(
    "function CategoryChart({ theme }: { theme: any }) {",
    "function CategoryChart({ theme, hideControls }: { theme: any, hideControls?: boolean }) {"
)

# 8. Update StackedBarChart
content = content.replace(
    "function StackedBarChart() {",
    "function StackedBarChart({ hideControls }: { hideControls?: boolean } = {}) {"
)
content = content.replace(
    "<ChartTypeToggle currentType={chartType} types={[\"stacked bar\", \"stacked area\"]} onChange={(t) => setChartType(t as any)} />",
    "<ChartTypeToggle currentType={chartType} types={[\"stacked bar\", \"stacked area\"]} onChange={(t) => setChartType(t as any)} hideControls={hideControls} />"
)

# 9. Update InsightsBox styles
content = content.replace(
    """        <div style={{
            background: `${theme.primary}06`,
            border: `1px solid ${theme.primary}18`,
            borderRadius: "10px", padding: "14px 16px",
        }}>
            <div style={{ fontSize: "0.78rem", fontWeight: 700, color: theme.primary, marginBottom: "10px" }}>Key Insights</div>""",
    """        <div style={{
            background: "transparent",
            border: "none",
            borderRadius: "0", padding: "30px 0 0 16px",
        }}>
            <div style={{ fontSize: "0.85rem", fontWeight: 700, color: theme.primary, marginBottom: "16px", textTransform: "uppercase", letterSpacing: "0.05em" }}>Key Insights</div>"""
)

# 10. Update WIDGETS mapping
content = content.replace(
    "<ProductBarChart theme={ct} />",
    "<ProductBarChart theme={ct} hideControls={presentationMode} />"
)
content = content.replace(
    "<DynamicChart payload={(config as any).payload} theme={ct} />",
    "<DynamicChart payload={(config as any).payload} theme={ct} hideControls={presentationMode} />"
)
content = content.replace(
    "<PieChart />",
    "<PieChart hideControls={presentationMode} />"
)
content = content.replace(
    "<CategoryChart theme={ct} />",
    "<CategoryChart theme={ct} hideControls={presentationMode} />"
)
content = content.replace(
    "<PriceChart theme={ct} />",
    "<PriceChart theme={ct} hideControls={presentationMode} />"
)
content = content.replace(
    "<StackedBarChart />",
    "<StackedBarChart hideControls={presentationMode} />"
)
content = content.replace(
    "<GroupedBarChart theme={ct} />",
    "<GroupedBarChart theme={ct} hideControls={presentationMode} />"
)

# 11. Presentation Mode layout (alignItems: start)
content = content.replace(
    """<div style={{ display: "grid", gridTemplateColumns: (isTextBased || !showInsights) ? "1fr" : "1.8fr 1fr", gap: "30px", alignItems: "stretch" }}>""",
    """<div style={{ display: "grid", gridTemplateColumns: (isTextBased || !showInsights) ? "1fr" : "1.8fr 1fr", gap: "30px", alignItems: "start" }}>"""
)

# 12. Pagination dots (flexShrink: 0)
content = content.replace(
    """<div style={{ display: "flex", justifyContent: "center", gap: "12px", padding: "30px", marginTop: "auto" }}>""",
    """<div style={{ display: "flex", justifyContent: "center", gap: "12px", padding: "30px", marginTop: "auto", flexShrink: 0 }}>"""
)

with open(file_path, "w", encoding="utf-8") as f:
    f.write(content)
print("Done!")
