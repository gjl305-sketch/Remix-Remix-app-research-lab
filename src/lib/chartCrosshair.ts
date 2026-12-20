import type { ReplayEvent, TimelinePoint } from '../types/lab';
import { formatMinutesToEt } from '../data/fixtures';

export type RiskRangeKey = '1W' | '1M' | 'YTD';

export interface RiskSeriesInput {
  label: string;
  netUsd: number;
  maxDdPct: number;
  equityPoints: number[];
  ddPoints: number[];
  labels: string[];
}

export interface ReplayCrosshairHit {
  point: TimelinePoint;
  index: number;
  x: number;
  minute: number;
  matchedEvent: ReplayEvent | null;
}

export interface RiskCrosshairMetrics {
  index: number;
  shortLabel: string;
  exactTimestamp: string;
  equityIndex: number;
  cumulativeReturnPct: number;
  cumulativeUsd: number;
  periodDeltaPct: number;
  drawdownPct: number;
  ddThreshold: number | null;
  limitGapPct: number | null;
  isBreach: boolean;
}

export interface TooltipPlacement {
  leftPx: number;
  topPx: number;
  side: 'left' | 'right';
}

export function clamp(value: number, min: number, max: number): number {
  if (min > max) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Convert a viewport clientX coordinate into the corresponding SVG viewBox X coordinate.
 */
export function clientXToSvgX(
  clientX: number,
  rectLeft: number,
  rectWidth: number,
  viewBoxWidth: number
): number {
  if (rectWidth <= 0) return 0;
  const ratio = clamp((clientX - rectLeft) / rectWidth, 0, 1);
  return ratio * viewBoxWidth;
}

/**
 * Find the nearest Replay TimelinePoint for a given SVG X coordinate within the current zoom window.
 */
export function findNearestReplayPoint(
  svgX: number,
  xPadL: number,
  xPadR: number,
  chartW: number,
  winMin: number,
  winMax: number,
  series: TimelinePoint[],
  events: ReplayEvent[] = []
): ReplayCrosshairHit | null {
  if (series.length === 0) return null;
  const plotW = Math.max(1, chartW - xPadL - xPadR);
  const clampedX = clamp(svgX, xPadL, chartW - xPadR);
  const ratio = (clampedX - xPadL) / plotW;
  const targetMinute = winMin + ratio * Math.max(1, winMax - winMin);

  let bestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < series.length; i++) {
    const dist = Math.abs(series[i].minute - targetMinute);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  const point = series[bestIdx];
  const snappedX =
    xPadL + ((point.minute - winMin) / Math.max(1, winMax - winMin)) * plotW;

  // Match an event occurring within ±3 minutes of the snapped point
  let matchedEvent: ReplayEvent | null = null;
  let bestEventDist = 4;
  for (const evt of events) {
    const d = Math.abs(evt.minute - point.minute);
    if (d < bestEventDist) {
      bestEventDist = d;
      matchedEvent = evt;
    }
  }

  return {
    point,
    index: bestIdx,
    x: clamp(snappedX, xPadL, chartW - xPadR),
    minute: point.minute,
    matchedEvent,
  };
}

/**
 * Format an exact session timestamp for the Replay crosshair tooltip.
 */
export function formatExactReplayTimestamp(
  minute: number,
  sessionLabel: string,
  matchedEvent: ReplayEvent | null
): string {
  const shortDate = sessionLabel.replace(/,\s*\d{4}$/, '');
  if (matchedEvent && Math.abs(matchedEvent.minute - minute) <= 3) {
    return `${shortDate} · ${matchedEvent.timeEt}`;
  }
  return `${shortDate} · ${formatMinutesToEt(minute)}:00 ET`;
}

/**
 * Find the nearest discrete point index on a uniform X-axis chart (e.g. Portfolio Risk equity/drawdown).
 */
export function findNearestUniformIndex(
  svgX: number,
  xL: number,
  xR: number,
  chartW: number,
  count: number
): number {
  if (count <= 1) return 0;
  const plotW = Math.max(1, chartW - xL - xR);
  const ratio = clamp((svgX - xL) / plotW, 0, 1);
  return clamp(Math.round(ratio * (count - 1)), 0, count - 1);
}

const RISK_EXACT_TIMESTAMPS: Record<RiskRangeKey, string[]> = {
  '1W': [
    'Mon Dec 14, 2026 · 16:00 ET',
    'Tue Dec 15, 2026 · 16:00 ET',
    'Wed Dec 16, 2026 · 16:00 ET',
    'Thu Dec 17, 2026 · 16:00 ET',
    'Fri Dec 18, 2026 · 11:30 ET',
    'Fri Dec 18, 2026 · 16:00 ET',
  ],
  '1M': [
    'Fri Nov 20, 2026 · 16:00 ET',
    'Tue Nov 24, 2026 · 16:00 ET',
    'Sat Nov 28, 2026 · 16:00 ET',
    'Wed Dec 02, 2026 · 16:00 ET',
    'Sun Dec 06, 2026 · 16:00 ET',
    'Thu Dec 10, 2026 · 16:00 ET',
    'Mon Dec 14, 2026 · 16:00 ET',
    'Fri Dec 18, 2026 · 16:00 ET',
  ],
  YTD: [
    'Jan 30, 2026 · 16:00 ET',
    'Feb 27, 2026 · 16:00 ET',
    'Mar 31, 2026 · 16:00 ET',
    'Apr 30, 2026 · 16:00 ET',
    'May 29, 2026 · 16:00 ET',
    'Jun 30, 2026 · 16:00 ET',
    'Jul 31, 2026 · 16:00 ET',
    'Sep 30, 2026 · 16:00 ET',
    'Nov 30, 2026 · 16:00 ET',
    'Dec 18, 2026 · 16:00 ET',
  ],
};

/**
 * Compute exact timestamp and financial metrics for a hovered index on the Portfolio Risk charts.
 */
export function buildRiskHoverMetrics(
  range: RiskRangeKey,
  index: number,
  data: RiskSeriesInput,
  ddThreshold: number | null
): RiskCrosshairMetrics {
  const safeIdx = clamp(index, 0, Math.max(0, data.equityPoints.length - 1));
  const baseEq = data.equityPoints[0] || 100;
  const equityIndex = data.equityPoints[safeIdx] ?? baseEq;
  const prevEq = safeIdx > 0 ? data.equityPoints[safeIdx - 1] : baseEq;
  const finalEq = data.equityPoints[data.equityPoints.length - 1] ?? baseEq;

  const cumulativeReturnPct = Number((((equityIndex - baseEq) / baseEq) * 100).toFixed(2));
  const finalReturnPct = ((finalEq - baseEq) / baseEq) * 100;
  // Scale USD P&L smoothly so final point matches data.netUsd exactly
  const cumulativeUsd =
    Math.abs(finalReturnPct) > 1e-6
      ? Math.round((cumulativeReturnPct / finalReturnPct) * data.netUsd)
      : 0;

  const periodDeltaPct =
    safeIdx === 0 || prevEq === 0
      ? 0
      : Number((((equityIndex - prevEq) / prevEq) * 100).toFixed(2));

  const drawdownPct = Number((data.ddPoints[safeIdx] ?? 0).toFixed(2));
  const isBreach = ddThreshold !== null ? drawdownPct <= ddThreshold : false;
  // Positive gap = headroom remaining above threshold; negative gap = amount past breach limit
  const limitGapPct =
    ddThreshold !== null ? Number((drawdownPct - ddThreshold).toFixed(2)) : null;

  const shortLabel = data.labels[safeIdx] ?? `T${safeIdx}`;
  const exactTimestamp =
    RISK_EXACT_TIMESTAMPS[range]?.[safeIdx] ?? `${shortLabel} · 16:00 ET`;

  return {
    index: safeIdx,
    shortLabel,
    exactTimestamp,
    equityIndex: Number(equityIndex.toFixed(2)),
    cumulativeReturnPct,
    cumulativeUsd,
    periodDeltaPct,
    drawdownPct,
    ddThreshold,
    limitGapPct,
    isBreach,
  };
}

/**
 * Compute non-clipping floating tooltip coordinates inside a chart container.
 * Automatically flips to the left of the crosshair when approaching the right edge.
 */
export function computeTooltipPlacement(
  anchorX: number,
  anchorY: number,
  containerW: number,
  containerH: number,
  tooltipW: number,
  tooltipH: number,
  offset = 14,
  padding = 8
): TooltipPlacement {
  const fitsRight = anchorX + offset + tooltipW + padding <= containerW;
  const side: 'left' | 'right' = fitsRight ? 'right' : 'left';
  const rawLeft = side === 'right' ? anchorX + offset : anchorX - offset - tooltipW;
  const leftPx = clamp(rawLeft, padding, Math.max(padding, containerW - tooltipW - padding));
  const topPx = clamp(
    anchorY - tooltipH * 0.35,
    padding,
    Math.max(padding, containerH - tooltipH - padding)
  );
  return { leftPx, topPx, side };
}
