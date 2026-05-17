/**
 * Format large numbers with K, M, B abbreviations
 * @param value - The numeric value to format
 * @returns Formatted string with abbreviation
 */
export function formatAxisNumber(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  
  const absValue = Math.abs(value);
  
  if (absValue >= 1_000_000_000) {
    return `${(value / 1_000_000_000).toFixed(1)}B`;
  }
  
  if (absValue >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  
  if (absValue > 100) {
    return `${(value / 1_000).toFixed(1)}K`;
  }
  
  return value.toLocaleString();
}
