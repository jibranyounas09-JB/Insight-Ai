"use client";
import { useRef, useEffect, useState, useCallback, type CSSProperties } from "react";
import { formatLegendLabel } from "@/components/BoundedChartTooltip";

interface ScrollableLegendProps {
  payload?: any[];
  layout?: "horizontal" | "vertical";
  verticalAlign?: "top" | "middle" | "bottom";
  align?: "left" | "center" | "right";
  iconType?: "line" | "square" | "rect" | "circle" | "cross" | "diamond" | "star" | "triangle" | "wye";
  wrapperStyle?: React.CSSProperties;
  onMouseEnter?: (data: any, index: number) => void;
  onMouseLeave?: (data: any, index: number) => void;
  onClick?: (data: any, index: number) => void;
  scrollDirection?: "horizontal" | "vertical"; // Direction of scrolling when overcrowded
  maxTextWidth?: number; // Maximum width for legend text before truncation
  maxLabelChars?: number; // Character limit before ellipsis (default 8)
}

export function ScrollableLegend({
  payload = [],
  layout = "vertical",
  verticalAlign = "middle",
  align = "right",
  iconType = "circle",
  wrapperStyle = {},
  onMouseEnter,
  onMouseLeave,
  onClick,
  scrollDirection = "horizontal", // Default to horizontal for backward compatibility
  maxTextWidth = 120, // Default max width for text
  maxLabelChars = 8,
}: ScrollableLegendProps) {
  const renderLabel = (value: unknown) => formatLegendLabel(value, maxLabelChars);
  const legendTextStyle: CSSProperties = {
    minWidth: 0,
    flex: 1,
    whiteSpace: "nowrap",
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [isOvercrowded, setIsOvercrowded] = useState(false);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // Detect overcrowding based on content overflow
  useEffect(() => {
    const checkOverflow = () => {
      if (!contentRef.current || !containerRef.current) return;
      
      // Store current scroll position
      const currentScrollTop = containerRef.current.scrollTop;
      const currentScrollLeft = containerRef.current.scrollLeft;
      
      if (scrollDirection === "vertical" && layout === "vertical") {
        const isOverflowing = contentRef.current.scrollHeight > containerRef.current.clientHeight;
        setIsOvercrowded(isOverflowing);
      } else if (scrollDirection === "horizontal") {
        const isOverflowing = contentRef.current.scrollWidth > containerRef.current.clientWidth;
        setIsOvercrowded(isOverflowing);
      }
      
      // Restore scroll position after state update
      requestAnimationFrame(() => {
        if (containerRef.current) {
          containerRef.current.scrollTop = currentScrollTop;
          containerRef.current.scrollLeft = currentScrollLeft;
        }
      });
    };

    checkOverflow();
    window.addEventListener("resize", checkOverflow);
    
    // Use ResizeObserver for more accurate detection
    const resizeObserver = new ResizeObserver(checkOverflow);
    if (containerRef.current) resizeObserver.observe(containerRef.current);
    if (contentRef.current) resizeObserver.observe(contentRef.current);

    return () => {
      window.removeEventListener("resize", checkOverflow);
      resizeObserver.disconnect();
    };
  }, [payload.length, layout, scrollDirection]);

  // Update scroll button states
  const updateScrollButtons = useCallback(() => {
    if (!containerRef.current || !isOvercrowded) return;
    
    const container = containerRef.current;
    if (scrollDirection === "vertical") {
      setCanScrollLeft(container.scrollTop > 0); // Reuse for "up"
      setCanScrollRight(
        container.scrollTop < container.scrollHeight - container.clientHeight - 1
      ); // Reuse for "down"
    } else {
      setCanScrollLeft(container.scrollLeft > 0);
      setCanScrollRight(
        container.scrollLeft < container.scrollWidth - container.clientWidth - 1
      );
    }
  }, [isOvercrowded, scrollDirection]);

  useEffect(() => {
    updateScrollButtons();
    const container = containerRef.current;
    if (!container) return;

    container.addEventListener("scroll", updateScrollButtons);
    window.addEventListener("resize", updateScrollButtons);

    return () => {
      container.removeEventListener("scroll", updateScrollButtons);
      window.removeEventListener("resize", updateScrollButtons);
    };
  }, [updateScrollButtons]);

  const scroll = (direction: "left" | "right" | "up" | "down") => {
    if (!containerRef.current) return;
    const scrollAmount = 200;
    if (direction === "up" || direction === "down") {
      containerRef.current.scrollBy({
        top: direction === "up" ? -scrollAmount : scrollAmount,
        behavior: "smooth",
      });
    } else {
      containerRef.current.scrollBy({
        left: direction === "left" ? -scrollAmount : scrollAmount,
        behavior: "smooth",
      });
    }
  };

  const renderIcon = (color: string) => {
    const iconSize = 10;
    const iconMap = {
      circle: (
        <span
          style={{
            width: iconSize,
            height: iconSize,
            borderRadius: "50%",
            background: color,
            flexShrink: 0,
          }}
        />
      ),
      square: (
        <span
          style={{
            width: iconSize,
            height: iconSize,
            borderRadius: "2px",
            background: color,
            flexShrink: 0,
          }}
        />
      ),
      rect: (
        <span
          style={{
            width: iconSize + 4,
            height: iconSize - 2,
            borderRadius: "2px",
            background: color,
            flexShrink: 0,
          }}
        />
      ),
      line: (
        <span
          style={{
            width: iconSize + 4,
            height: 2,
            background: color,
            flexShrink: 0,
          }}
        />
      ),
    };
    return iconMap[iconType as keyof typeof iconMap] || iconMap.circle;
  };

  // Render vertical layout (original behavior when not overcrowded)
  if (!isOvercrowded && layout === "vertical") {
    return (
      <div
        ref={containerRef}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          width: "max-content",
          maxWidth: "100%",
          height: "100%",
          overflow: "visible",
          ...wrapperStyle,
        }}
      >
        <div
          ref={contentRef}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          {payload.map((item: any, index: number) => (
            <div
              key={`legend-item-${index}`}
              onMouseEnter={() => onMouseEnter?.(item, index)}
              onMouseLeave={() => onMouseLeave?.(item, index)}
              onClick={() => onClick?.(item, index)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                cursor: onClick ? "pointer" : "default",
                width: "100%",
                minWidth: 0,
                color: "var(--color-text-secondary)",
                fontSize: "12px",
                lineHeight: "16px",
                whiteSpace: "nowrap",
              }}
            >
              {renderIcon(item.color)}
              <span title={String(item.value ?? "")} style={legendTextStyle}>
                {renderLabel(item.value)}
              </span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Render scrollable layout when overcrowded
  if (scrollDirection === "vertical") {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          height: "100%",
          maxHeight: "100%",
          minHeight: 0,
          padding: "2px 0",
          ...wrapperStyle,
        }}
      >
        {/* Up scroll button */}
        <button
          type="button"
          aria-label="Scroll legend up"
          onClick={() => scroll("up")}
          disabled={!canScrollLeft}
          style={{
            width: "100%",
            height: "28px",
            borderRadius: "8px",
            border: "1px solid var(--color-border)",
            background: "var(--color-surface)",
            color: canScrollLeft ? "var(--color-text-secondary)" : "var(--color-text-muted)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            cursor: canScrollLeft ? "pointer" : "not-allowed",
            opacity: canScrollLeft ? 1 : 0.4,
            transition: "all 0.2s",
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="18 15 12 9 6 15" />
          </svg>
        </button>

        {/* Scrollable container */}
        <div
          ref={containerRef}
          style={{
            flex: 1,
            minHeight: 0,
            overflowX: "hidden",
            overflowY: "auto",
            scrollbarWidth: "thin",
            msOverflowStyle: "auto",
          }}
        >
          <div
            ref={contentRef}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              padding: "2px 0",
            }}
          >
            {payload.map((item: any, index: number) => (
              <button
                type="button"
                key={`legend-item-${index}`}
                title={item.value}
                onMouseEnter={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onMouseEnter?.(item, index);
                }}
                onMouseLeave={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onMouseLeave?.(item, index);
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onClick?.(item, index);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  minWidth: 0,
                  border: "none",
                  background: "transparent",
                  padding: "4px 0",
                  cursor: onClick ? "pointer" : "default",
                  color: "var(--color-text-secondary)",
                  fontSize: "12px",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                  textAlign: "left",
                }}
              >
                {renderIcon(item.color)}
                <span title={String(item.value ?? "")} style={legendTextStyle}>
                  {renderLabel(item.value)}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Down scroll button */}
        <button
          type="button"
          aria-label="Scroll legend down"
          onClick={() => scroll("down")}
          disabled={!canScrollRight}
          style={{
            width: "100%",
            height: "28px",
            borderRadius: "8px",
            border: "1px solid var(--color-border)",
            background: "var(--color-surface)",
            color: canScrollRight ? "var(--color-text-secondary)" : "var(--color-text-muted)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            cursor: canScrollRight ? "pointer" : "not-allowed",
            opacity: canScrollRight ? 1 : 0.4,
            transition: "all 0.2s",
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </div>
    );
  }

  // Render horizontal scrollable layout when overcrowded
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        width: "100%",
        minWidth: 0,
        padding: "0 2px",
        ...wrapperStyle,
      }}
    >
      {/* Left scroll button */}
      <button
        type="button"
        aria-label="Scroll legend left"
        onClick={() => scroll("left")}
        disabled={!canScrollLeft}
        style={{
          width: "28px",
          height: "28px",
          borderRadius: "999px",
          border: "1px solid var(--color-border)",
          background: "var(--color-surface)",
          color: canScrollLeft ? "var(--color-text-secondary)" : "var(--color-text-muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          cursor: canScrollLeft ? "pointer" : "not-allowed",
          opacity: canScrollLeft ? 1 : 0.4,
          transition: "all 0.2s",
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
      </button>

      {/* Scrollable container */}
      <div
        ref={containerRef}
        style={{
          flex: 1,
          minWidth: 0,
          overflowX: "auto",
          overflowY: "hidden",
          scrollbarWidth: "thin",
          msOverflowStyle: "auto",
        }}
      >
        <div
          ref={contentRef}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "14px",
            minWidth: "max-content",
            padding: "2px 0",
          }}
        >
          {payload.map((item: any, index: number) => (
            <button
              type="button"
              key={`legend-item-${index}`}
              title={item.value}
              onMouseEnter={() => onMouseEnter?.(item, index)}
              onMouseLeave={() => onMouseLeave?.(item, index)}
              onClick={() => onClick?.(item, index)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                minWidth: 0,
                maxWidth: "150px",
                border: "none",
                background: "transparent",
                padding: 0,
                cursor: onClick ? "pointer" : "default",
                color: "var(--color-text-secondary)",
                fontSize: "12px",
                fontWeight: 600,
                whiteSpace: "nowrap",
              }}
            >
              {renderIcon(item.color)}
              <span title={String(item.value ?? "")} style={legendTextStyle}>
                {renderLabel(item.value)}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Right scroll button */}
      <button
        type="button"
        aria-label="Scroll legend right"
        onClick={() => scroll("right")}
        disabled={!canScrollRight}
        style={{
          width: "28px",
          height: "28px",
          borderRadius: "999px",
          border: "1px solid var(--color-border)",
          background: "var(--color-surface)",
          color: canScrollRight ? "var(--color-text-secondary)" : "var(--color-text-muted)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
          cursor: canScrollRight ? "pointer" : "not-allowed",
          opacity: canScrollRight ? 1 : 0.4,
          transition: "all 0.2s",
        }}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        >
          <polyline points="9 18 15 12 9 6" />
        </svg>
      </button>
    </div>
  );
}
