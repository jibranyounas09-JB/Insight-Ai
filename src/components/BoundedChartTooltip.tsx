"use client";

import { useRef, useLayoutEffect, useState, type ReactNode, type CSSProperties } from "react";

/** Rightmost share of points/plot where tooltip flips left of the cursor. */
const TRAILING_POINT_RATIO = 0.25;

/** Common column/field words (longest first) for splitting lowercase compounds like "jobsatisfaction". */
const LABEL_WORDS = [
  "specification",
  "satisfaction",
  "distribution",
  "performance",
  "department",
  "experience",
  "education",
  "employee",
  "customer",
  "inventory",
  "quantity",
  "standard",
  "deviation",
  "minimum",
  "maximum",
  "average",
  "monthly",
  "quarterly",
  "quarter",
  "annual",
  "weekly",
  "hourly",
  "daily",
  "yearly",
  "research",
  "resource",
  "human",
  "marital",
  "product",
  "revenue",
  "category",
  "salary",
  "gender",
  "status",
  "region",
  "return",
  "profit",
  "margin",
  "amount",
  "number",
  "percent",
  "percentage",
  "forecast",
  "budget",
  "target",
  "actual",
  "change",
  "growth",
  "segment",
  "share",
  "ratio",
  "delta",
  "sales",
  "service",
  "support",
  "market",
  "industry",
  "business",
  "corporate",
  "finance",
  "account",
  "balance",
  "credit",
  "debit",
  "payment",
  "invoice",
  "order",
  "units",
  "count",
  "total",
  "value",
  "price",
  "rate",
  "score",
  "level",
  "class",
  "group",
  "month",
  "year",
  "week",
  "date",
  "time",
  "name",
  "type",
  "code",
  "cost",
  "job",
  "age",
  "day",
  "num",
  "max",
  "min",
  "id",
].sort((a, b) => b.length - a.length);

function splitGreedy(lower: string): string[] {
  const words: string[] = [];
  let remaining = lower;

  while (remaining.length > 0) {
    let matched = false;
    for (const word of LABEL_WORDS) {
      if (remaining.startsWith(word)) {
        words.push(word);
        remaining = remaining.slice(word.length);
        matched = true;
        break;
      }
    }
    if (!matched) {
      words.push(remaining);
      break;
    }
  }

  return words;
}

/** Best dictionary split (prefers fewest leftover characters). */
function splitLowercaseCompound(text: string): string {
  if (!text || /\s/.test(text) || /[A-Z]/.test(text.slice(1))) {
    return text;
  }

  const lower = text.toLowerCase();
  const greedy = splitGreedy(lower);
  const greedyTail = greedy[greedy.length - 1] ?? "";
  const greedyCovered = lower.length - greedyTail.length;

  let bestWords = greedy;
  let bestLeftover = greedyTail.length;

  const trySplit = (remaining: string, acc: string[]): void => {
    if (!remaining.length) {
      if (acc.length > 0 && bestLeftover > 0) {
        bestLeftover = 0;
        bestWords = acc;
      }
      return;
    }

    let found = false;
    for (const word of LABEL_WORDS) {
      if (remaining.startsWith(word)) {
        found = true;
        trySplit(remaining.slice(word.length), [...acc, word]);
      }
    }

    if (!found && acc.length > 0) {
      const leftoverLen = remaining.length;
      if (leftoverLen < bestLeftover) {
        bestLeftover = leftoverLen;
        bestWords = [...acc, remaining];
      }
    }
  };

  trySplit(lower, []);

  if (bestLeftover === 0) {
    return bestWords.join(" ");
  }

  if (greedyCovered > lower.length - bestLeftover) {
    return greedy.filter((w, i) => i < greedy.length - 1 || w.length > 2).join(" ");
  }

  return bestWords.join(" ");
}

/** Split joined/coded strings into properly spaced words (jobsatisfaction → Job Satisfaction). */
export function formatReadableLabel(raw: unknown, fallback = ""): string {
  let text = String(raw ?? "").trim();
  if (!text) return fallback;

  text = text
    .replace(/[_-]+/g, " ")
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([A-Za-z])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) return fallback;

  if (!/\s/.test(text)) {
    text = splitLowercaseCompound(text);
  }

  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      if (word.length <= 4 && word === word.toUpperCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(" ");
}

/** @alias formatReadableLabel */
export const formatAxisTitle = formatReadableLabel;

/** Show full label when within limit; otherwise truncate with ellipsis. */
/** Index of hovered category in chart data (-1 if unknown). */
export function resolveTooltipPointIndex(
  label: unknown,
  data: any[] | undefined,
  categoryKey: string | undefined
): number {
  if (!Array.isArray(data) || !data.length || !categoryKey) return -1;
  const target = String(label ?? "");
  return data.findIndex((row) => String(row?.[categoryKey] ?? "") === target);
}

export function formatLegendLabel(value: unknown, maxChars = 8): string {
  const text = formatReadableLabel(value);
  if (!text) return "";
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}...`;
}

type ChartMargin = { top?: number; right?: number; bottom?: number; left?: number };

export function expandChartMargin(
  margin: ChartMargin,
  options?: { xLabel?: boolean; yLabel?: boolean }
): Required<ChartMargin> {
  const xLabel = options?.xLabel ?? true;
  const yLabel = options?.yLabel ?? true;
  return {
    top: margin.top ?? 40,
    right: margin.right ?? 30,
    bottom: (margin.bottom ?? 40) + (xLabel ? 22 : 0),
    left: (margin.left ?? 30) + (yLabel ? 18 : 0),
  };
}

export function buildXAxisLabelProps(title: string) {
  const label = formatReadableLabel(title);
  if (!label) return {};
  return {
    label: {
      value: label,
      position: "insideBottom" as const,
      offset: -2,
      style: {
        fill: "var(--color-text-secondary)",
        fontSize: 12,
        fontWeight: 600,
        letterSpacing: "0.02em",
      },
    },
  };
}

export function buildYAxisLabelProps(title: string) {
  const label = formatReadableLabel(title);
  if (!label) return {};
  return {
    label: {
      value: label,
      angle: -90,
      position: "insideLeft" as const,
      offset: 4,
      style: {
        fill: "var(--color-text-secondary)",
        fontSize: 12,
        fontWeight: 600,
        textAnchor: "middle" as const,
      },
    },
  };
}

interface BoundedTooltipProps {
  active?: boolean;
  coordinate?: { x?: number; y?: number };
  viewBox?: { x?: number; y?: number; width?: number; height?: number };
  children: ReactNode;
  /** cartesian = bar/line index-based; polar = pie/donut anchored to slice. */
  mode?: "cartesian" | "polar";
  /** When set, last N points show tooltip on the left of the cursor. */
  activePointIndex?: number;
  dataPointCount?: number;
  /** Force tooltip to the left of the cursor. */
  preferLeft?: boolean;
  gap?: number;
}

function resolvePlotBounds(
  viewBox: BoundedTooltipProps["viewBox"],
  anchorEl: HTMLDivElement | null
): { left: number; right: number; top: number; bottom: number } | null {
  const vbX = viewBox?.x ?? 0;
  const vbY = viewBox?.y ?? 0;
  const vbWidth = viewBox?.width ?? 0;
  const vbHeight = viewBox?.height ?? 0;

  if (vbWidth > 0 && vbHeight > 0) {
    return {
      left: vbX,
      right: vbX + vbWidth,
      top: vbY,
      bottom: vbY + vbHeight,
    };
  }

  const wrapper = anchorEl?.closest(".recharts-wrapper");
  if (!(wrapper instanceof HTMLElement)) return null;

  const surface = wrapper.querySelector(".recharts-surface");
  if (surface instanceof SVGSVGElement) {
    const width = Number(surface.getAttribute("width")) || surface.getBoundingClientRect().width;
    const height = Number(surface.getAttribute("height")) || surface.getBoundingClientRect().height;
    if (width > 0 && height > 0) {
      return { left: vbX, right: vbX + width, top: vbY, bottom: vbY + height };
    }
  }

  const rect = wrapper.getBoundingClientRect();
  if (rect.width > 0) {
    return { left: 0, right: rect.width, top: 0, bottom: rect.height };
  }

  return null;
}

function shouldShowTooltipOnLeft(
  cx: number,
  bounds: { left: number; right: number } | null,
  activePointIndex?: number,
  dataPointCount?: number,
  preferLeft?: boolean
): boolean {
  if (preferLeft) return true;

  if (
    typeof activePointIndex === "number" &&
    typeof dataPointCount === "number" &&
    dataPointCount > 0
  ) {
    const trailingCount = Math.max(1, Math.ceil(dataPointCount * TRAILING_POINT_RATIO));
    return activePointIndex >= dataPointCount - trailingCount;
  }

  if (!bounds) return false;

  const plotWidth = bounds.right - bounds.left;
  if (plotWidth <= 0) return false;

  const trailingZoneStart = bounds.left + plotWidth * (1 - TRAILING_POINT_RATIO);
  return cx >= trailingZoneStart;
}

function clampTooltipPosition(
  cx: number,
  cy: number,
  tx: number,
  ty: number,
  width: number,
  height: number,
  bounds: { left: number; right: number; top: number; bottom: number },
  gap: number
): { tx: number; ty: number } {
  let nextX = tx;
  let nextY = ty;

  if (cx + nextX + width > bounds.right - gap) {
    nextX = bounds.right - gap - width - cx;
  }
  if (cx + nextX < bounds.left + gap) {
    nextX = bounds.left + gap - cx;
  }
  if (cy + nextY < bounds.top + gap) {
    nextY = bounds.top + gap - cy;
  }
  if (cy + nextY + height > bounds.bottom - gap) {
    nextY = bounds.bottom - gap - height - cy;
  }

  return { tx: nextX, ty: nextY };
}

export function BoundedTooltip({
  active,
  coordinate,
  viewBox,
  children,
  mode = "cartesian",
  activePointIndex,
  dataPointCount,
  preferLeft,
  gap = 12,
}: BoundedTooltipProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [transform, setTransform] = useState("translate(12px, -50%)");

  useLayoutEffect(() => {
    if (!active || !ref.current) {
      setTransform("translate(12px, -50%)");
      return;
    }

    const el = ref.current;
    const width = el.offsetWidth;
    const height = el.offsetHeight;

    const cx = coordinate?.x ?? 0;
    const cy = coordinate?.y ?? 0;
    const bounds = resolvePlotBounds(viewBox, el);

    let tx: number;
    let ty: number;

    if (mode === "polar") {
      tx = -width / 2;
      ty = -height / 2;
    } else {
      const showOnLeft = shouldShowTooltipOnLeft(
        cx,
        bounds,
        activePointIndex,
        dataPointCount,
        preferLeft
      );
      tx = showOnLeft ? -width - gap : gap;
      ty = -height / 2;
    }

    if (bounds) {
      const clamped = clampTooltipPosition(cx, cy, tx, ty, width, height, bounds, gap);
      tx = clamped.tx;
      ty = clamped.ty;
    }

    setTransform(`translate(${tx}px, ${ty}px)`);
  }, [
    active,
    coordinate?.x,
    coordinate?.y,
    viewBox?.x,
    viewBox?.y,
    viewBox?.width,
    viewBox?.height,
    mode,
    activePointIndex,
    dataPointCount,
    preferLeft,
    gap,
  ]);

  if (!active) return null;

  const wrapperStyle: CSSProperties = {
    transform,
    position: "relative",
    pointerEvents: "none",
    zIndex: 99999,
  };

  return (
    <div ref={ref} style={wrapperStyle}>
      {children}
    </div>
  );
}
