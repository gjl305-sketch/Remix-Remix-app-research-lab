import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Box,
  Check,
  FileSpreadsheet,
  FileText,
  Film,
  Layers,
  SlidersHorizontal,
} from 'lucide-react';
import { PORTFOLIO_RISK_DATA } from '../../data/fixtures';
import { BacktestApiError, exportPortfolioRiskAudit } from '../../api/backtestClient';
import {
  summarizeRiskBrief,
  type RiskAlertNotification,
  type RiskMetricKey,
  type RiskOperator,
  type RiskSeverity,
  type RiskThresholdRule,
} from '../../lib/riskAlerts';
import {
  buildRiskHoverMetrics,
  clientXToSvgX,
  computeTooltipPlacement,
  findNearestUniformIndex,
} from '../../lib/chartCrosshair';
import { RiskThresholdsPanel } from '../risk/RiskThresholdsPanel';
import { RiskTerrain3D } from '../risk/RiskTerrain3D';
import { EditableSvgLayerStudio } from '../risk/EditableSvgLayerStudio';
import { RiskVideoStudio } from '../risk/RiskVideoStudio';
import { RiskAuditExportDrawer, triggerBlobDownload } from '../risk/RiskAuditExportDrawer';
import { PearsonCorrelationHeatmap } from '../risk/PearsonCorrelationHeatmap';
import { MacroShockStressMatrix } from '../risk/MacroShockStressMatrix';

export type PortfolioRangeKey = '1W' | '1M' | 'YTD';
type StudioTab = 'thresholds' | 'terrain-3d' | 'svg-layers' | 'video';

interface PortfolioRiskViewProps {
  range: PortfolioRangeKey;
  onRangeChange: (next: PortfolioRangeKey) => void;
  riskRules: RiskThresholdRule[];
  portfolioAlerts: RiskAlertNotification[];
  onUpdateRiskRule: (
    id: string,
    patch: Partial<Pick<RiskThresholdRule, 'threshold' | 'enabled' | 'severity' | 'operator' | 'notifyInApp'>>
  ) => Promise<void>;
  onCreateRiskRule: (payload: {
    name: string;
    metric: RiskMetricKey;
    operator: RiskOperator;
    threshold: number;
    severity: RiskSeverity;
  }) => Promise<void>;
  onDeleteRiskRule: (id: string) => Promise<void>;
  onAcknowledgeAlert: (alertId: string, acknowledged: boolean) => Promise<void>;
  onAcknowledgeAllAlerts: (alertIds: string[]) => Promise<void>;
  onResetRiskDefaults: () => Promise<void>;
}

export const PortfolioRiskView: React.FC<PortfolioRiskViewProps> = ({
  range,
  onRangeChange,
  riskRules,
  portfolioAlerts,
  onUpdateRiskRule,
  onCreateRiskRule,
  onDeleteRiskRule,
  onAcknowledgeAlert,
  onAcknowledgeAllAlerts,
  onResetRiskDefaults,
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('thresholds');
  const [auditDrawerOpen, setAuditDrawerOpen] = useState(false);
  const [quickExporting, setQuickExporting] = useState<'pdf' | 'csv' | null>(null);
  const [quickExportNotice, setQuickExportNotice] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [hoverAnchor, setHoverAnchor] = useState<{
    xPx: number;
    yPx: number;
    w: number;
    h: number;
  } | null>(null);
  const riskChartWrapRef = useRef<HTMLDivElement>(null);
  const equitySvgRef = useRef<SVGSVGElement>(null);
  const data = PORTFOLIO_RISK_DATA[range];

  useEffect(() => {
    setHoveredIdx(null);
    setHoverAnchor(null);
  }, [range]);

  const handleQuickExport = async (format: 'pdf' | 'csv') => {
    setQuickExporting(format);
    setQuickExportNotice(null);
    try {
      const res = await exportPortfolioRiskAudit({
        range,
        format,
        includeCorrelationMatrix: true,
        includeConfiguredRules: true,
        includeAcknowledgedAlerts: true,
      });
      triggerBlobDownload(res.blob, res.filename);
      setQuickExportNotice({
        kind: 'ok',
        text: `Exported ${res.filename} (${res.manifestDigest.slice(0, 18)})`,
      });
    } catch (err) {
      const msg =
        err instanceof BacktestApiError
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Export failed.';
      setQuickExportNotice({ kind: 'err', text: msg });
    } finally {
      setQuickExporting(null);
    }
  };

  const snapshot = useMemo(() => ({ rangeKey: range, ...data }), [range, data]);
  const unackedAlerts = useMemo(
    () => portfolioAlerts.filter((a) => !a.acknowledged),
    [portfolioAlerts]
  );

  const ddRule = useMemo(
    () => riskRules.find((r) => r.metric === 'max_drawdown_pct' && r.enabled),
    [riskRules]
  );
  const corrRule = useMemo(
    () => riskRules.find((r) => r.metric === 'cross_desk_corr' && r.enabled),
    [riskRules]
  );

  const W = 640;
  const xL = 48;
  const xR = 20;

  const baseEq = data.equityPoints[0] || 100;
  const minEq = Math.min(...data.equityPoints) - 0.8;
  const maxEq = Math.max(...data.equityPoints) + 0.8;
  const xOf = (i: number) =>
    xL + (i / Math.max(1, data.equityPoints.length - 1)) * (W - xL - xR);
  const yOfEq = (v: number) => 114 - ((v - minEq) / Math.max(0.01, maxEq - minEq)) * 96;

  const eqPts = data.equityPoints
    .map((v, i) => `${xOf(i).toFixed(1)},${yOfEq(v).toFixed(1)}`)
    .join(' ');

  const eqTicks = useMemo(() => {
    const hiPct = ((Math.max(...data.equityPoints) - baseEq) / baseEq) * 100;
    const midPct = hiPct / 2;
    return [
      { v: Math.max(...data.equityPoints), label: `+${hiPct.toFixed(1)}%` },
      { v: baseEq + (Math.max(...data.equityPoints) - baseEq) / 2, label: `+${midPct.toFixed(1)}%` },
      { v: baseEq, label: '0.0%' },
    ];
  }, [data.equityPoints, baseEq]);

  const minDd = Math.min(-2.5, ...data.ddPoints, ddRule ? ddRule.threshold : -2.0) - 0.4;
  const yOfDd = (v: number) => 10 + (v / minDd) * 48;
  const ddLine = data.ddPoints
    .map((v, i) => `${xOf(i).toFixed(1)},${yOfDd(v).toFixed(1)}`)
    .join(' ');
  const ddArea = `${xOf(0)},10 ${ddLine} ${xOf(data.ddPoints.length - 1)},10`;
  const ddLimitY = ddRule ? yOfDd(ddRule.threshold) : null;

  const corrCeiling = corrRule ? corrRule.threshold : 0.35;

  const handleRiskPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const svgEl = equitySvgRef.current;
    const wrapEl = riskChartWrapRef.current;
    if (!svgEl || !wrapEl) return;
    const svgRect = svgEl.getBoundingClientRect();
    const wrapRect = wrapEl.getBoundingClientRect();
    if (svgRect.width <= 0 || wrapRect.width <= 0) return;

    const svgX = clientXToSvgX(e.clientX, svgRect.left, svgRect.width, W);
    const idx = findNearestUniformIndex(svgX, xL, xR, W, data.equityPoints.length);
    const snappedSvgX = xOf(idx);
    const snappedPxX = (snappedSvgX / W) * svgRect.width + (svgRect.left - wrapRect.left);
    const localY = Math.max(0, Math.min(wrapRect.height, e.clientY - wrapRect.top));

    setHoveredIdx(idx);
    setHoverAnchor({
      xPx: snappedPxX,
      yPx: localY,
      w: wrapRect.width,
      h: wrapRect.height,
    });
  };

  const handleRiskPointerLeave = () => {
    setHoveredIdx(null);
    setHoverAnchor(null);
  };

  const hoveredRiskMetrics = useMemo(() => {
    if (hoveredIdx === null) return null;
    return buildRiskHoverMetrics(
      range,
      hoveredIdx,
      data,
      ddRule ? ddRule.threshold : null
    );
  }, [hoveredIdx, range, data, ddRule]);

  const riskTooltipPos = useMemo(() => {
    if (!hoverAnchor || !hoveredRiskMetrics) return null;
    const estHeight = hoveredRiskMetrics.ddThreshold !== null ? 164 : 140;
    return computeTooltipPlacement(
      hoverAnchor.xPx,
      hoverAnchor.yPx,
      hoverAnchor.w,
      hoverAnchor.h,
      238,
      estHeight,
      20
    );
  }, [hoverAnchor, hoveredRiskMetrics]);

  const riskBriefSummary = useMemo(
    () => summarizeRiskBrief(portfolioAlerts, `Portfolio Risk ${data.label}`),
    [portfolioAlerts, data.label]
  );

  const defaultSvgPrompt = useMemo(
    () =>
      `Clean dark obsidian financial risk architecture diagram for Fib Station Backtest Laboratory (${data.label}) showing 3 desk exposure pillars (alpaca-1, alpaca-2, alpaca-3), Max Drawdown threshold line at ${ddRule?.threshold ?? -2.0}%, Daily VaR ${data.dailyVar}, and Cross-Desk Correlation alert matrix with clearly separated editable vector layers and crisp typography.`,
    [data.label, data.dailyVar, ddRule?.threshold]
  );

  const defaultVideoPrompt = useMemo(
    () =>
      `Sleek studio architectural visualization of a quantitative portfolio risk command room for ${data.label}. Three illuminated glass-and-steel desk exposure towers glow softly as an amber risk threshold plane sweeps across the drawdown limit. Subtle camera dolly, crisp editorial lighting. Context: ${riskBriefSummary.slice(0, 260)}`,
    [data.label, riskBriefSummary]
  );

  return (
    <main className="flex-1 p-4 md:p-5 flex flex-col gap-4 max-w-[1440px] w-full mx-auto">
      {/* Header + Time Range Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-headline text-[18px] text-on-surface">
            Portfolio Risk &amp; Exposure ({data.label})
          </h2>
          <p className="text-[12px] text-muted">
            Aggregated PAPER desk book · Synthetic returns · influences_execution: false
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5" role="group" aria-label="Export portfolio risk audit report">
            <button
              type="button"
              disabled={quickExporting !== null}
              onClick={() => void handleQuickExport('pdf')}
              className="min-h-[36px] px-3 rounded bg-primary text-on-primary text-[12px] font-semibold inline-flex items-center gap-1.5 hover:bg-primary-active disabled:opacity-60 transition-colors cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{quickExporting === 'pdf' ? 'PDF...' : 'Export PDF'}</span>
            </button>
            <button
              type="button"
              disabled={quickExporting !== null}
              onClick={() => void handleQuickExport('csv')}
              className="min-h-[36px] px-3 rounded bg-well border border-outline hover:border-primary text-on-surface text-[12px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
              <span>{quickExporting === 'csv' ? 'CSV...' : 'Export CSV'}</span>
            </button>
            <button
              type="button"
              onClick={() => setAuditDrawerOpen(true)}
              className="min-h-[36px] px-3 rounded bg-surface border border-outline hover:border-primary text-muted hover:text-on-surface text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Audit Options</span>
            </button>
          </div>

          <div
            className="inline-flex bg-well border border-outline rounded p-0.5 gap-0.5"
            role="group"
            aria-label="Time filter"
          >
            {(['1W', '1M', 'YTD'] as PortfolioRangeKey[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={range === k}
                onClick={() => onRangeChange(k)}
                className={`min-h-[36px] px-3.5 rounded font-mono text-[12px] cursor-pointer ${
                  range === k
                    ? 'bg-surface border border-primary text-primary-active'
                    : 'text-muted border border-transparent hover:text-on-surface'
                }`}
              >
                {k}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quick Export Receipt / Error Strip */}
      {quickExportNotice && (
        <div
          role={quickExportNotice.kind === 'err' ? 'alert' : 'status'}
          className={`px-3.5 py-2.5 rounded-lg border text-[12px] flex items-center justify-between gap-2 ${
            quickExportNotice.kind === 'err'
              ? 'bg-well border-negative text-negative'
              : 'bg-well border-positive text-positive'
          }`}
        >
          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] truncate">
            {quickExportNotice.kind === 'ok' && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
            {quickExportNotice.text}
          </span>
          <button
            type="button"
            onClick={() => setQuickExportNotice(null)}
            className="text-[11px] underline text-muted hover:text-on-surface shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Inline Breach Alert Strip */}
      {unackedAlerts.length > 0 && (
        <div
          role="alert"
          className="bg-well border border-warning/70 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold text-on-surface">
                {unackedAlerts.length} active custom risk threshold breach
                {unackedAlerts.length > 1 ? 'es' : ''} in {data.label}
              </div>
              <div className="text-[12px] text-muted truncate">
                {unackedAlerts[0].message}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setStudioTab('thresholds')}
              className="min-h-[34px] px-3 rounded bg-surface border border-outline hover:border-primary text-[12px] font-semibold text-on-surface cursor-pointer"
            >
              Manage Thresholds
            </button>
            <button
              type="button"
              onClick={() => void onAcknowledgeAllAlerts(unackedAlerts.map((a) => a.id))}
              className="min-h-[34px] px-3 rounded bg-primary text-on-primary text-[12px] font-semibold hover:bg-primary-active cursor-pointer"
            >
              Acknowledge All
            </button>
          </div>
        </div>
      )}

      {/* Primary Equity/Drawdown & Cross-Desk Correlation Row */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-7 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-headline text-[16px] text-on-surface">
                Combined 3-Desk Equity &amp; Underwater Drawdown
              </h3>
              <p className="text-[11.5px] text-muted">
                Hover either chart for synchronized timestamp, return &amp; drawdown inspection.
              </p>
            </div>
            <span className="font-mono text-[12px] text-positive tabular-nums">
              Net +${data.netUsd.toLocaleString()} · Max DD {data.maxDdPct}%
            </span>
          </div>
          <div
            ref={riskChartWrapRef}
            data-testid="risk-chart-container"
            onPointerMove={handleRiskPointerMove}
            onPointerDown={handleRiskPointerMove}
            onPointerLeave={handleRiskPointerLeave}
            className="relative bg-well border border-outline rounded-lg p-3 flex-1 flex flex-col justify-between gap-2 cursor-crosshair select-none touch-none"
          >
            <svg
              ref={equitySvgRef}
              viewBox={`0 0 ${W} 138`}
              className="w-full h-[185px]"
              role="img"
              aria-label="Combined portfolio equity curve"
            >
              {/* Equity Y-axis gridlines & labels */}
              {eqTicks.map((tick) => {
                const ty = yOfEq(tick.v);
                const activeEqY =
                  hoveredIdx !== null ? yOfEq(data.equityPoints[hoveredIdx]) : null;
                const hiddenByTag =
                  activeEqY !== null && Math.abs(ty - activeEqY) < 16;
                return (
                  <g key={tick.label}>
                    <line
                      x1={xL}
                      y1={ty}
                      x2={W - xR}
                      y2={ty}
                      stroke={tick.v === baseEq ? 'var(--color-chart-axis)' : 'var(--color-chart-grid)'}
                      strokeWidth={1}
                    />
                    {!hiddenByTag && (
                      <text
                        x={4}
                        y={ty + 3.5}
                        fill="var(--color-chart-text)"
                        fontFamily="JetBrains Mono"
                        fontSize={9.5}
                      >
                        {tick.label}
                      </text>
                    )}
                  </g>
                );
              })}

              <polyline
                fill="none"
                stroke="var(--color-positive)"
                strokeWidth={2.5}
                points={eqPts}
              />

              {/* Synchronized Crosshair on Equity Chart */}
              {hoveredIdx !== null && hoveredRiskMetrics && (
                <g className="pointer-events-none" data-testid="risk-equity-crosshair">
                  <line
                    x1={xOf(hoveredIdx)}
                    y1={8}
                    x2={xOf(hoveredIdx)}
                    y2={122}
                    stroke="var(--color-on-surface)"
                    strokeOpacity={0.48}
                    strokeWidth={1}
                    strokeDasharray="2,2"
                  />
                  <line
                    x1={xL}
                    y1={yOfEq(data.equityPoints[hoveredIdx])}
                    x2={W - xR}
                    y2={yOfEq(data.equityPoints[hoveredIdx])}
                    stroke="var(--color-positive)"
                    strokeOpacity={0.35}
                    strokeWidth={1}
                    strokeDasharray="2,3"
                  />
                  <circle
                    cx={xOf(hoveredIdx)}
                    cy={yOfEq(data.equityPoints[hoveredIdx])}
                    r={7}
                    fill="var(--color-positive)"
                    fillOpacity={0.2}
                  />
                  <circle
                    cx={xOf(hoveredIdx)}
                    cy={yOfEq(data.equityPoints[hoveredIdx])}
                    r={4}
                    fill="var(--color-positive)"
                    stroke="var(--color-canvas)"
                    strokeWidth={1.5}
                  />
                  {/* Active Y-axis tag */}
                  <rect
                    x={2}
                    y={Math.max(6, Math.min(104, yOfEq(data.equityPoints[hoveredIdx]) - 8.5))}
                    width={42}
                    height={17}
                    rx={3}
                    fill="var(--color-surface)"
                    stroke="var(--color-positive)"
                    strokeWidth={1}
                  />
                  <text
                    x={23}
                    y={Math.max(6, Math.min(104, yOfEq(data.equityPoints[hoveredIdx]) - 8.5)) + 11.5}
                    textAnchor="middle"
                    fill="var(--color-positive)"
                    fontFamily="JetBrains Mono"
                    fontSize={9}
                    fontWeight={600}
                  >
                    {hoveredRiskMetrics.cumulativeReturnPct >= 0 ? '+' : ''}
                    {hoveredRiskMetrics.cumulativeReturnPct.toFixed(1)}%
                  </text>
                </g>
              )}

              {data.labels.map((lbl, i) => {
                const isActive = hoveredIdx === i;
                return (
                  <text
                    key={lbl}
                    x={xOf(i)}
                    y={132}
                    textAnchor={
                      i === 0 ? 'start' : i === data.labels.length - 1 ? 'end' : 'middle'
                    }
                    fill={isActive ? 'var(--color-primary-active)' : 'var(--color-chart-text)'}
                    fontFamily="JetBrains Mono"
                    fontSize={9.5}
                    fontWeight={isActive ? 600 : 400}
                  >
                    {lbl}
                  </text>
                );
              })}
            </svg>

            <svg
              viewBox={`0 0 ${W} 72`}
              className="w-full h-[96px] border-t border-outline pt-1"
              role="img"
              aria-label="Underwater drawdown chart with custom threshold line"
            >
              {/* Drawdown baseline & lower bound labels */}
              <line
                x1={xL}
                y1={10}
                x2={W - xR}
                y2={10}
                stroke="var(--color-chart-axis)"
                strokeWidth={1}
              />
              {(hoveredIdx === null || Math.abs(yOfDd(data.ddPoints[hoveredIdx]) - 10) >= 15) && (
                <text
                  x={4}
                  y={13.5}
                  fill="var(--color-chart-text)"
                  fontFamily="JetBrains Mono"
                  fontSize={9}
                >
                  0.0%
                </text>
              )}
              <line
                x1={xL}
                y1={58}
                x2={W - xR}
                y2={58}
                stroke="var(--color-chart-grid)"
                strokeWidth={1}
              />
              {(hoveredIdx === null || Math.abs(yOfDd(data.ddPoints[hoveredIdx]) - 58) >= 15) && (
                <text
                  x={4}
                  y={61.5}
                  fill="var(--color-chart-text)"
                  fontFamily="JetBrains Mono"
                  fontSize={9}
                >
                  {minDd.toFixed(1)}%
                </text>
              )}

              <polygon fill="var(--color-negative)" fillOpacity={0.3} points={ddArea} />
              <polyline
                fill="none"
                stroke="var(--color-negative)"
                strokeWidth={1.6}
                points={ddLine}
              />
              {ddLimitY !== null && ddRule && (
                <>
                  <line
                    x1={xL}
                    y1={ddLimitY}
                    x2={W - xR}
                    y2={ddLimitY}
                    stroke="var(--color-warning)"
                    strokeWidth={1.3}
                    strokeDasharray="5 4"
                  />
                  <text
                    x={W - xR}
                    y={Math.max(16, ddLimitY - 3)}
                    textAnchor="end"
                    fill="var(--color-warning)"
                    fontFamily="JetBrains Mono"
                    fontSize={9}
                  >
                    Alert Limit {ddRule.threshold.toFixed(2)}%
                  </text>
                </>
              )}

              {/* Synchronized Crosshair on Underwater Drawdown Chart */}
              {hoveredIdx !== null && hoveredRiskMetrics && (
                <g className="pointer-events-none" data-testid="risk-drawdown-crosshair">
                  <line
                    x1={xOf(hoveredIdx)}
                    y1={2}
                    x2={xOf(hoveredIdx)}
                    y2={68}
                    stroke="var(--color-on-surface)"
                    strokeOpacity={0.48}
                    strokeWidth={1}
                    strokeDasharray="2,2"
                  />
                  <line
                    x1={xL}
                    y1={yOfDd(data.ddPoints[hoveredIdx])}
                    x2={W - xR}
                    y2={yOfDd(data.ddPoints[hoveredIdx])}
                    stroke={hoveredRiskMetrics.isBreach ? 'var(--color-warning)' : 'var(--color-negative)'}
                    strokeOpacity={0.4}
                    strokeWidth={1}
                    strokeDasharray="2,3"
                  />
                  <circle
                    cx={xOf(hoveredIdx)}
                    cy={yOfDd(data.ddPoints[hoveredIdx])}
                    r={6.5}
                    fill={hoveredRiskMetrics.isBreach ? 'var(--color-warning)' : 'var(--color-negative)'}
                    fillOpacity={0.22}
                  />
                  <circle
                    cx={xOf(hoveredIdx)}
                    cy={yOfDd(data.ddPoints[hoveredIdx])}
                    r={3.8}
                    fill={hoveredRiskMetrics.isBreach ? 'var(--color-warning)' : 'var(--color-negative)'}
                    stroke="var(--color-canvas)"
                    strokeWidth={1.5}
                  />
                  {/* Active Y-axis drawdown readout tag */}
                  <rect
                    x={2}
                    y={Math.max(4, Math.min(52, yOfDd(data.ddPoints[hoveredIdx]) - 8))}
                    width={42}
                    height={16}
                    rx={3}
                    fill="var(--color-surface)"
                    stroke={hoveredRiskMetrics.isBreach ? 'var(--color-warning)' : 'var(--color-negative)'}
                    strokeWidth={1}
                  />
                  <text
                    x={23}
                    y={Math.max(4, Math.min(52, yOfDd(data.ddPoints[hoveredIdx]) - 8)) + 11}
                    textAnchor="middle"
                    fill={hoveredRiskMetrics.isBreach ? 'var(--color-warning)' : 'var(--color-negative)'}
                    fontFamily="JetBrains Mono"
                    fontSize={8.5}
                    fontWeight={600}
                  >
                    {hoveredRiskMetrics.drawdownPct.toFixed(1)}%
                  </text>
                </g>
              )}
            </svg>

            {/* Synchronized Floating Tooltip */}
            {hoveredRiskMetrics && riskTooltipPos && (
              <div
                role="status"
                aria-live="polite"
                data-testid="risk-crosshair-tooltip"
                className="pointer-events-none absolute z-20 w-[238px] bg-surface/95 backdrop-blur-sm border border-outline-strong rounded-lg shadow-xl px-3 py-2.5 text-[11px] flex flex-col gap-1.5"
                style={{
                  left: `${riskTooltipPos.leftPx}px`,
                  top: `${riskTooltipPos.topPx}px`,
                }}
              >
                <div className="flex items-center justify-between gap-2 border-b border-outline pb-1.5">
                  <span className="font-mono text-[10.5px] font-semibold text-on-surface tabular-nums truncate">
                    {hoveredRiskMetrics.exactTimestamp}
                  </span>
                  <span className="font-mono text-[10px] text-primary tabular-nums shrink-0">
                    {range}
                  </span>
                </div>

                <div className="flex flex-col gap-1 font-mono tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">Equity Index</span>
                    <span className="text-on-surface font-medium">
                      {hoveredRiskMetrics.equityIndex.toFixed(2)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">Cum. Return</span>
                    <span
                      className={
                        hoveredRiskMetrics.cumulativeReturnPct >= 0
                          ? 'text-positive'
                          : 'text-negative'
                      }
                    >
                      {hoveredRiskMetrics.cumulativeReturnPct >= 0 ? '+' : ''}
                      {hoveredRiskMetrics.cumulativeReturnPct.toFixed(2)}% (
                      {hoveredRiskMetrics.cumulativeUsd >= 0 ? '+' : '-'}$
                      {Math.abs(hoveredRiskMetrics.cumulativeUsd).toLocaleString()})
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted">Period Delta</span>
                    <span
                      className={
                        hoveredRiskMetrics.periodDeltaPct > 0
                          ? 'text-positive'
                          : hoveredRiskMetrics.periodDeltaPct < 0
                            ? 'text-negative'
                            : 'text-muted'
                      }
                    >
                      {hoveredRiskMetrics.periodDeltaPct > 0 ? '+' : ''}
                      {hoveredRiskMetrics.periodDeltaPct.toFixed(2)}%
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-outline/60">
                    <span className="text-muted">Underwater DD</span>
                    <span
                      className={
                        hoveredRiskMetrics.drawdownPct < 0 ? 'text-negative' : 'text-positive'
                      }
                    >
                      {hoveredRiskMetrics.drawdownPct.toFixed(2)}%
                    </span>
                  </div>

                  {hoveredRiskMetrics.ddThreshold !== null && hoveredRiskMetrics.limitGapPct !== null && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted">
                        Limit ({hoveredRiskMetrics.ddThreshold.toFixed(1)}%)
                      </span>
                      <span
                        className={
                          hoveredRiskMetrics.isBreach
                            ? 'text-warning font-semibold'
                            : 'text-positive'
                        }
                      >
                        {hoveredRiskMetrics.isBreach
                          ? `BREACH (${hoveredRiskMetrics.limitGapPct.toFixed(2)}%)`
                          : `OK (+${hoveredRiskMetrics.limitGapPct.toFixed(2)}%)`}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </article>

        <PearsonCorrelationHeatmap
          range={range}
          corrCeiling={corrCeiling}
          grossExp={data.grossExp}
          netBeta={data.netBeta}
          dailyVar={data.dailyVar}
        />
      </section>

      {/* Macro Shock Stress Test Matrix (Interest Rates x Volatility Spikes) */}
      <MacroShockStressMatrix
        range={range}
        ddLimitPct={ddRule ? ddRule.threshold : -2.0}
      />

      {/* Modular Risk Studio Tabs */}
      <div
        role="tablist"
        aria-label="Portfolio risk tools"
        className="flex flex-wrap items-center gap-1.5 border-b border-outline pb-2"
      >
        {[
          { id: 'thresholds' as StudioTab, label: 'Thresholds & Triage', icon: Bell, badge: unackedAlerts.length },
          { id: 'terrain-3d' as StudioTab, label: '3D Risk Terrain', icon: Box },
          { id: 'svg-layers' as StudioTab, label: 'Editable SVG Layers', icon: Layers },
          { id: 'video' as StudioTab, label: 'Video Briefings', icon: Film },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = studioTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setStudioTab(tab.id)}
              className={`min-h-[38px] px-3.5 rounded-lg text-[12px] font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
                active
                  ? 'bg-well border-primary text-primary-active'
                  : 'bg-surface border-outline text-muted hover:text-on-surface'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className="font-mono text-[10px] px-1.5 py-0.2 rounded bg-surface-alt border border-warning/60 text-warning tabular-nums">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Studio Panel */}
      {studioTab === 'thresholds' && (
        <RiskThresholdsPanel
          scope="portfolio"
          contextTitle={`Portfolio Risk · ${data.label}`}
          rules={riskRules}
          alerts={portfolioAlerts}
          onUpdateRule={onUpdateRiskRule}
          onCreateRule={onCreateRiskRule}
          onDeleteRule={onDeleteRiskRule}
          onAcknowledgeAlert={onAcknowledgeAlert}
          onAcknowledgeAll={onAcknowledgeAllAlerts}
          onResetDefaults={onResetRiskDefaults}
        />
      )}

      {studioTab === 'terrain-3d' && (
        <RiskTerrain3D snapshot={snapshot} rules={riskRules} alerts={portfolioAlerts} />
      )}

      {studioTab === 'svg-layers' && (
        <EditableSvgLayerStudio defaultPrompt={defaultSvgPrompt} />
      )}

      {studioTab === 'video' && (
        <RiskVideoStudio defaultPrompt={defaultVideoPrompt} />
      )}

      <RiskAuditExportDrawer
        open={auditDrawerOpen}
        onClose={() => setAuditDrawerOpen(false)}
        snapshot={snapshot}
        rules={riskRules}
        alerts={portfolioAlerts}
      />
    </main>
  );
};
