import React, { useMemo, useState } from 'react';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  analyzeMultiLegStrategy,
  buildStrategyLegs,
  OptionKind,
  OptionLeg,
  OptionSide,
  STRATEGY_PRESETS,
  StrategyPresetId,
  UNDERLYING_CONFIGS,
  UnderlyingSymbol,
} from '../../lib/optionsStrategy';
import { VolatilitySurfacePanel } from './VolatilitySurfacePanel';

function formatSignedUsd(value: number, decimals = 0): string {
  const abs = Math.abs(value);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (Math.abs(value) < 0.005) return `$${formatted}`;
  return value > 0 ? `+$${formatted}` : `-$${formatted}`;
}

function formatSignedNum(value: number, decimals = 2): string {
  if (Math.abs(value) < Math.pow(10, -(decimals + 1))) {
    return (0).toFixed(decimals);
  }
  return `${value > 0 ? '+' : ''}${value.toFixed(decimals)}`;
}

function getMatrixCellClasses(pnlUsd: number, capitalAtRisk: number): string {
  const ratio = pnlUsd / Math.max(1, capitalAtRisk);
  if (Math.abs(pnlUsd) < 1) {
    return 'text-muted bg-transparent';
  }
  if (pnlUsd > 0) {
    if (ratio >= 0.35) return 'bg-positive/22 text-positive font-semibold';
    if (ratio >= 0.12) return 'bg-positive/12 text-positive';
    return 'bg-positive/6 text-positive';
  }
  if (ratio <= -0.35) return 'bg-negative/22 text-negative font-semibold';
  if (ratio <= -0.12) return 'bg-negative/12 text-negative';
  return 'bg-negative/6 text-negative';
}

export const OptionsResearchView: React.FC = () => {
  const [underlying, setUnderlying] = useState<UnderlyingSymbol>('SPY');
  const [preset, setPreset] = useState<StrategyPresetId>('iron-condor');
  const [legs, setLegs] = useState<OptionLeg[]>(() => buildStrategyLegs('iron-condor', 'SPY'));
  const [isCustomLegs, setIsCustomLegs] = useState(false);
  const [dte, setDte] = useState<number>(30);
  const [ivPct, setIvPct] = useState<number>(UNDERLYING_CONFIGS.SPY.defaultIvPct);
  const [matrixMode, setMatrixMode] = useState<'time' | 'iv'>('time');
  const [matrixDisplay, setMatrixDisplay] = useState<'usd' | 'roi'>('usd');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const cfg = UNDERLYING_CONFIGS[underlying];
  const activePresetMeta =
    STRATEGY_PRESETS.find((p) => p.id === preset) ?? STRATEGY_PRESETS[0];

  const handleUnderlyingChange = (nextUnderlying: UnderlyingSymbol) => {
    setUnderlying(nextUnderlying);
    setIvPct(UNDERLYING_CONFIGS[nextUnderlying].defaultIvPct);
    setLegs(buildStrategyLegs(preset, nextUnderlying));
    setIsCustomLegs(false);
    setHoveredIdx(null);
  };

  const handlePresetChange = (nextPreset: StrategyPresetId) => {
    setPreset(nextPreset);
    setLegs(buildStrategyLegs(nextPreset, underlying));
    setIsCustomLegs(false);
    setHoveredIdx(null);
  };

  const handleResetPreset = () => {
    setLegs(buildStrategyLegs(preset, underlying));
    setIsCustomLegs(false);
  };

  const updateLeg = <K extends keyof OptionLeg>(id: string, field: K, value: OptionLeg[K]) => {
    setLegs((prev) =>
      prev.map((leg) => (leg.id === id ? { ...leg, [field]: value } : leg)),
    );
    setIsCustomLegs(true);
  };

  const handleAddLeg = () => {
    if (legs.length >= 6) return;
    const roundedSpot = Math.round(cfg.spot / cfg.strikeStep) * cfg.strikeStep;
    const nextLeg: OptionLeg = {
      id: `leg-${Date.now()}-${legs.length + 1}`,
      side: 'long',
      kind: 'call',
      strike: roundedSpot + cfg.strikeStep,
      qty: 1,
    };
    setLegs((prev) => [...prev, nextLeg]);
    setIsCustomLegs(true);
  };

  const handleRemoveLeg = (id: string) => {
    if (legs.length <= 1) return;
    setLegs((prev) => prev.filter((l) => l.id !== id));
    setIsCustomLegs(true);
  };

  const analysis = useMemo(
    () =>
      analyzeMultiLegStrategy({
        spot: cfg.spot,
        dte,
        ivPct,
        legs,
      }),
    [cfg.spot, dte, ivPct, legs],
  );

  const activeMatrix =
    matrixMode === 'time' ? analysis.timeDecayMatrix : analysis.ivShockMatrix;

  // SVG Payoff Diagram geometry
  const W = 800;
  const H = 236;
  const xL = 64;
  const xR = 24;
  const yT = 24;
  const yB = 196;

  const minS = analysis.payoffCurve[0]?.spot ?? cfg.spot * 0.88;
  const maxS = analysis.payoffCurve[analysis.payoffCurve.length - 1]?.spot ?? cfg.spot * 1.12;
  const curveValues = analysis.payoffCurve.flatMap((p) => [p.expiryUsd, p.midDteUsd, 0]);
  const rawMinY = Math.min(...curveValues);
  const rawMaxY = Math.max(...curveValues);
  const padY = Math.max(80, (rawMaxY - rawMinY) * 0.14);
  const minY = rawMinY - padY;
  const maxY = rawMaxY + padY;

  const xOf = (s: number) => xL + ((s - minS) / Math.max(0.01, maxS - minS)) * (W - xL - xR);
  const yOf = (usd: number) => yB - ((usd - minY) / Math.max(1, maxY - minY)) * (yB - yT);

  const zeroY = yOf(0);
  const spotX = xOf(cfg.spot);

  const expPolyline = analysis.payoffCurve
    .map((p) => `${xOf(p.spot).toFixed(1)},${yOf(p.expiryUsd).toFixed(1)}`)
    .join(' ');
  const midPolyline = analysis.payoffCurve
    .map((p) => `${xOf(p.spot).toFixed(1)},${yOf(p.midDteUsd).toFixed(1)}`)
    .join(' ');

  // Area polygon under expiry curve clamped to zeroY for profit/loss tinting
  const areaPolygon =
    analysis.payoffCurve.length > 1
      ? `${xOf(minS).toFixed(1)},${zeroY.toFixed(1)} ${expPolyline} ${xOf(maxS).toFixed(1)},${zeroY.toFixed(1)}`
      : '';

  const hoveredPoint =
    hoveredIdx !== null && analysis.payoffCurve[hoveredIdx]
      ? analysis.payoffCurve[hoveredIdx]
      : null;

  const handleSvgPointerMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (analysis.payoffCurve.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * W;
    const clampedX = Math.max(xL, Math.min(W - xR, relX));
    const targetSpot = minS + ((clampedX - xL) / (W - xL - xR)) * (maxS - minS);

    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < analysis.payoffCurve.length; i++) {
      const dist = Math.abs(analysis.payoffCurve[i].spot - targetSpot);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setHoveredIdx(bestIdx);
  };

  const netCreditLabel = analysis.netDebitUsd <= 0 ? 'Net Credit' : 'Net Debit';
  const netCashValue = -analysis.netDebitUsd;

  const greekCards = [
    {
      symbol: 'Δ',
      name: 'Net Delta',
      value: `${formatSignedNum(analysis.netGreeks.delta, 1)} sh`,
      tone:
        Math.abs(analysis.netGreeks.delta) < 10
          ? 'text-primary-active'
          : analysis.netGreeks.delta > 0
            ? 'text-positive'
            : 'text-negative',
      note:
        Math.abs(analysis.netGreeks.delta) < 10
          ? 'Near delta-neutral posture'
          : analysis.netGreeks.delta > 0
            ? 'Net bullish spot sensitivity'
            : 'Net bearish spot sensitivity',
    },
    {
      symbol: 'Γ',
      name: 'Net Gamma',
      value: `${formatSignedNum(analysis.netGreeks.gamma, 2)} sh/$`,
      tone: analysis.netGreeks.gamma >= 0 ? 'text-positive' : 'text-warning',
      note:
        analysis.netGreeks.gamma >= 0
          ? 'Convex acceleration on moves'
          : 'Short convexity near short strikes',
    },
    {
      symbol: 'Θ',
      name: 'Net Theta',
      value: `${formatSignedUsd(analysis.netGreeks.thetaUsd, 2)}/d`,
      tone: analysis.netGreeks.thetaUsd >= 0 ? 'text-positive' : 'text-negative',
      note:
        analysis.netGreeks.thetaUsd >= 0
          ? 'Positive daily time-decay carry'
          : 'Daily premium bleed until move',
    },
    {
      symbol: 'ν',
      name: 'Net Vega',
      value: `${formatSignedUsd(analysis.netGreeks.vegaUsd, 2)}/1%`,
      tone: analysis.netGreeks.vegaUsd >= 0 ? 'text-desk-1' : 'text-desk-2',
      note:
        analysis.netGreeks.vegaUsd >= 0
          ? 'Long volatility (+1pt IV gain)'
          : 'Short volatility (benefits from IV crush)',
    },
    {
      symbol: 'ρ',
      name: 'Net Rho',
      value: `${formatSignedUsd(analysis.netGreeks.rhoUsd, 2)}/1%`,
      tone: 'text-on-surface',
      note: 'Sensitivity per +100 bps risk-free rate',
    },
  ];

  return (
    <main className="flex-1 p-4 md:p-5 flex flex-col gap-4 max-w-[1440px] w-full mx-auto">
      {/* Control Strip */}
      <section className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-[18px] text-on-surface">
              Multi-Leg Options Strategy Lab
            </h2>
            <p className="text-[12px] text-muted">
              Synthetic Black-Scholes analytical pricing · {activePresetMeta.label} ({isCustomLegs ? 'Custom Edited' : activePresetMeta.legCountLabel}) · {activePresetMeta.outlook}
            </p>
          </div>
          <span className="font-mono text-[11px] text-muted bg-well border border-outline rounded px-2.5 py-1">
            influences_execution: false · 100x multiplier
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="opt-under" className="block text-[11px] font-semibold text-muted mb-1">
              Underlying (Synthetic Spot)
            </label>
            <select
              id="opt-under"
              value={underlying}
              onChange={(e) => handleUnderlyingChange(e.target.value as UnderlyingSymbol)}
              className="w-full min-h-[40px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-2.5"
            >
              <option value="SPY">SPY · $592.40</option>
              <option value="NVDA">NVDA · $136.40</option>
            </select>
          </div>

          <div>
            <label htmlFor="opt-preset" className="block text-[11px] font-semibold text-muted mb-1">
              Multi-Leg Strategy Preset
            </label>
            <select
              id="opt-preset"
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as StrategyPresetId)}
              className="w-full min-h-[40px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-2.5"
            >
              {STRATEGY_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.legCountLabel})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="opt-dte" className="block text-[11px] font-semibold text-muted mb-1">
              Expiry Horizon (DTE)
            </label>
            <select
              id="opt-dte"
              value={dte}
              onChange={(e) => setDte(Number(e.target.value))}
              className="w-full min-h-[40px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-2.5"
            >
              <option value={14}>14 DTE (Jan 02)</option>
              <option value={30}>30 DTE (Jan 18)</option>
              <option value={45}>45 DTE (Feb 02)</option>
              <option value={60}>60 DTE (Feb 17)</option>
            </select>
          </div>

          <div>
            <label htmlFor="opt-iv" className="block text-[11px] font-semibold text-muted mb-1">
              Implied Volatility (%)
            </label>
            <input
              id="opt-iv"
              type="number"
              step={0.5}
              min={5}
              max={120}
              value={ivPct}
              onChange={(e) => setIvPct(Math.min(120, Math.max(5, Number(e.target.value) || cfg.defaultIvPct)))}
              className="w-full min-h-[40px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-3 tabular-nums"
            />
          </div>
        </div>
      </section>

      {/* Top Strategy Metrics Strip */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <article className="bg-surface border border-outline rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-muted">{netCreditLabel}</span>
          <span
            className={`font-mono text-[18px] font-medium tabular-nums ${
              netCashValue >= 0 ? 'text-positive' : 'text-on-surface'
            }`}
          >
            {formatSignedUsd(netCashValue, 0)}
          </span>
          <span className="text-[11px] text-muted font-mono tabular-nums">
            {Math.abs(netCashValue / 100).toFixed(2)} / spread
          </span>
        </article>

        <article className="bg-surface border border-outline rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-muted">Max Profit</span>
          <span className="font-mono text-[18px] font-medium text-positive tabular-nums">
            {analysis.unboundedGain ? 'Unbounded' : formatSignedUsd(analysis.maxGainUsd, 0)}
          </span>
          <span className="text-[11px] text-muted">
            {analysis.unboundedGain ? 'Convex upside tail' : 'Defined at expiry'}
          </span>
        </article>

        <article className="bg-surface border border-outline rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-muted">Max Loss</span>
          <span className="font-mono text-[18px] font-medium text-negative tabular-nums">
            {analysis.unboundedLoss ? 'Unbounded' : formatSignedUsd(analysis.maxLossUsd, 0)}
          </span>
          <span className="text-[11px] text-muted font-mono tabular-nums">
            Risk basis ${Math.round(analysis.capitalAtRiskUsd).toLocaleString()}
          </span>
        </article>

        <article className="bg-surface border border-outline rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-muted">
            Breakeven{analysis.breakevens.length > 1 ? 's' : ''}
          </span>
          <span className="font-mono text-[15px] font-medium text-primary-active tabular-nums leading-tight">
            {analysis.breakevens.length > 0
              ? analysis.breakevens.map((be) => `$${be.toFixed(2)}`).join(' · ')
              : 'N/A'}
          </span>
          <span className="text-[11px] text-muted font-mono tabular-nums">
            Spot ${cfg.spot.toFixed(2)}
          </span>
        </article>

        <article className="col-span-2 md:col-span-1 bg-surface border border-outline rounded-xl p-3.5 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-muted">Reward / Risk</span>
          <span className="font-mono text-[18px] font-medium text-on-surface tabular-nums">
            {analysis.riskRewardRatio !== null ? `${analysis.riskRewardRatio.toFixed(2)}×` : 'Convex'}
          </span>
          <span className="text-[11px] text-muted">
            {legs.length} active leg{legs.length > 1 ? 's' : ''}
          </span>
        </article>
      </section>

      {/* Main Chart + Portfolio Greeks Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-8 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[17px] text-on-surface">
                Multi-Leg Expiration &amp; Mid-DTE Payoff Curve
              </h2>
              <p className="text-[12px] text-muted">
                {hoveredPoint ? (
                  <span className="font-mono tabular-nums text-on-surface">
                    Spot ${hoveredPoint.spot.toFixed(2)} · Expiry{' '}
                    <span className={hoveredPoint.expiryUsd >= 0 ? 'text-positive' : 'text-negative'}>
                      {formatSignedUsd(hoveredPoint.expiryUsd, 0)}
                    </span>{' '}
                    · {Math.round(dte / 2)} DTE{' '}
                    <span className={hoveredPoint.midDteUsd >= 0 ? 'text-positive' : 'text-negative'}>
                      {formatSignedUsd(hoveredPoint.midDteUsd, 0)}
                    </span>
                  </span>
                ) : (
                  `Hover curve to inspect exact P&L · Solid = Expiry (0 DTE), Dashed = ${Math.round(dte / 2)} DTE`
                )}
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-semibold">
              <span className="inline-flex items-center gap-1.5 text-positive">
                <span className="w-3 h-0.5 bg-positive inline-block" aria-hidden="true" />
                Expiry
              </span>
              <span className="inline-flex items-center gap-1.5 text-primary-active">
                <span className="w-3 h-0.5 border-t-2 border-dashed border-primary-active inline-block" aria-hidden="true" />
                {Math.round(dte / 2)} DTE
              </span>
            </div>
          </div>

          <div className="bg-well border border-outline rounded-lg p-3 sm:p-4">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-[230px] cursor-crosshair select-none"
              role="img"
              aria-label="Multi-leg options strategy payoff diagram"
              onMouseMove={handleSvgPointerMove}
              onMouseLeave={() => setHoveredIdx(null)}
            >
              <defs>
                <clipPath id="payoff-clip-pos">
                  <rect x={xL} y={yT} width={W - xL - xR} height={Math.max(0, zeroY - yT)} />
                </clipPath>
                <clipPath id="payoff-clip-neg">
                  <rect x={xL} y={zeroY} width={W - xL - xR} height={Math.max(0, yB - zeroY)} />
                </clipPath>
              </defs>

              {/* Horizontal gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                const gy = yT + frac * (yB - yT);
                const val = maxY - frac * (maxY - minY);
                return (
                  <g key={frac}>
                    <line
                      x1={xL}
                      y1={gy}
                      x2={W - xR}
                      y2={gy}
                      stroke="var(--color-chart-grid)"
                      strokeDasharray="3,3"
                      strokeWidth={1}
                    />
                    <text
                      x={xL - 8}
                      y={gy + 3.5}
                      textAnchor="end"
                      fill="var(--color-chart-text)"
                      fontFamily="JetBrains Mono"
                      fontSize={10}
                    >
                      {formatSignedUsd(val, 0)}
                    </text>
                  </g>
                );
              })}

              {/* Shaded profit / loss regions */}
              {areaPolygon && (
                <>
                  <polygon
                    points={areaPolygon}
                    fill="var(--color-positive)"
                    fillOpacity={0.14}
                    clipPath="url(#payoff-clip-pos)"
                  />
                  <polygon
                    points={areaPolygon}
                    fill="var(--color-negative)"
                    fillOpacity={0.14}
                    clipPath="url(#payoff-clip-neg)"
                  />
                </>
              )}

              {/* Zero P&L line */}
              <line
                x1={xL}
                y1={zeroY}
                x2={W - xR}
                y2={zeroY}
                stroke="var(--color-chart-axis)"
                strokeWidth={1.5}
              />

              {/* Current Spot reference line */}
              <line
                x1={spotX}
                y1={yT}
                x2={spotX}
                y2={yB}
                stroke="var(--color-muted)"
                strokeDasharray="4,4"
                strokeWidth={1.2}
              />

              {/* Payoff polylines */}
              <polyline
                fill="none"
                stroke="var(--color-positive)"
                strokeWidth={2.4}
                points={expPolyline}
              />
              <polyline
                fill="none"
                stroke="var(--color-primary-active)"
                strokeWidth={2}
                strokeDasharray="6,4"
                points={midPolyline}
              />

              {/* Breakeven markers */}
              {analysis.breakevens.map((be, i) => {
                const bx = Math.max(xL + 36, Math.min(W - xR - 36, xOf(be)));
                const labelY = i % 2 === 0 ? Math.max(yT + 18, zeroY - 14) : Math.min(yB - 10, zeroY + 22);
                const textStr = `BE $${be.toFixed(1)}`;
                return (
                  <g key={`be-${be}`}>
                    <circle cx={bx} cy={zeroY} r={4.5} fill="var(--color-primary-active)" stroke="var(--color-well)" strokeWidth={1.5} />
                    <rect
                      x={bx - 34}
                      y={labelY - 10}
                      width={68}
                      height={14}
                      rx={3}
                      fill="var(--color-well)"
                      fillOpacity={0.88}
                    />
                    <text
                      x={bx}
                      y={labelY}
                      textAnchor="middle"
                      fill="var(--color-primary-active)"
                      fontFamily="JetBrains Mono"
                      fontSize={10}
                    >
                      {textStr}
                    </text>
                  </g>
                );
              })}

              {/* Hover crosshair */}
              {hoveredPoint && (
                <g>
                  <line
                    x1={xOf(hoveredPoint.spot)}
                    y1={yT}
                    x2={xOf(hoveredPoint.spot)}
                    y2={yB}
                    stroke="var(--color-primary-active)"
                    strokeWidth={1}
                    strokeDasharray="2,2"
                  />
                  <circle
                    cx={xOf(hoveredPoint.spot)}
                    cy={yOf(hoveredPoint.expiryUsd)}
                    r={4.5}
                    fill="var(--color-positive)"
                    stroke="var(--color-well)"
                    strokeWidth={1.5}
                  />
                  <circle
                    cx={xOf(hoveredPoint.spot)}
                    cy={yOf(hoveredPoint.midDteUsd)}
                    r={4}
                    fill="var(--color-primary-active)"
                    stroke="var(--color-well)"
                    strokeWidth={1.5}
                  />
                </g>
              )}

              {/* X-axis spot labels */}
              <text x={xL} y={H - 12} fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10}>
                ${minS.toFixed(1)}
              </text>
              <text x={spotX} y={H - 12} textAnchor="middle" fill="var(--color-on-surface)" fontFamily="JetBrains Mono" fontSize={10}>
                Spot ${cfg.spot.toFixed(2)}
              </text>
              <text x={W - xR} y={H - 12} textAnchor="end" fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10}>
                ${maxS.toFixed(1)}
              </text>
            </svg>
          </div>
        </article>

        {/* Portfolio Greeks Summary Sidebar */}
        <aside className="lg:col-span-4 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[17px] text-on-surface">
                Portfolio Greeks Summary
              </h2>
              <p className="text-[12px] text-muted">
                Aggregated across {legs.length} leg{legs.length > 1 ? 's' : ''} (100 sh/contract)
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {greekCards.map((g) => (
              <div
                key={g.name}
                className="bg-well border border-outline rounded-lg px-3 py-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[12px] font-semibold text-primary-active">
                      {g.symbol}
                    </span>
                    <span className="text-[12px] font-semibold text-on-surface">{g.name}</span>
                  </div>
                  <p className="text-[11px] text-muted truncate">{g.note}</p>
                </div>
                <span className={`font-mono text-[14px] font-medium tabular-nums shrink-0 ${g.tone}`}>
                  {g.value}
                </span>
              </div>
            ))}
          </div>
        </aside>
      </section>

      {/* Interactive Volatility Smile Surface Plot & Skew Visualization */}
      <VolatilitySurfacePanel
        underlying={underlying}
        spot={cfg.spot}
        ivPct={ivPct}
        activeDte={dte}
        legs={legs}
      />

      {/* Multi-Leg Strategy Payoff Matrix Table */}
      <section className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-[17px] text-on-surface">
              Multi-Leg Strategy Payoff Matrix
            </h2>
            <p className="text-[12px] text-muted">
              {matrixMode === 'time'
                ? `Projected portfolio P&L across Spot shocks (-8% to +8%) and Time Decay horizons (${dte} DTE → Expiry)`
                : `Immediate T+0 shock matrix across Spot moves (-8% to +8%) and Implied Volatility shifts (±6 pts around ${ivPct.toFixed(1)}%)`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-well border border-outline p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setMatrixMode('time')}
                className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                  matrixMode === 'time'
                    ? 'bg-surface text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                Time Decay (DTE)
              </button>
              <button
                type="button"
                onClick={() => setMatrixMode('iv')}
                className={`px-3 py-1.5 rounded-md cursor-pointer transition-colors ${
                  matrixMode === 'iv'
                    ? 'bg-surface text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                IV Shock (±6pt)
              </button>
            </div>

            <div className="inline-flex rounded-lg bg-well border border-outline p-0.5 text-[11px] font-mono">
              <button
                type="button"
                onClick={() => setMatrixDisplay('usd')}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  matrixDisplay === 'usd'
                    ? 'bg-surface text-on-surface border border-outline font-semibold'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                $ P&amp;L
              </button>
              <button
                type="button"
                onClick={() => setMatrixDisplay('roi')}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  matrixDisplay === 'roi'
                    ? 'bg-surface text-on-surface border border-outline font-semibold'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                % ROI
              </button>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto bg-well border border-outline rounded-lg">
          <table
            className="w-full text-left border-collapse font-mono text-[12px] tabular-nums"
            aria-label="Multi-leg options strategy payoff matrix"
          >
            <thead className="bg-surface-alt border-b border-outline text-[11px] text-muted">
              <tr>
                <th className="px-3.5 py-2.5 font-body font-semibold whitespace-nowrap">
                  Spot Move
                </th>
                <th className="px-3.5 py-2.5 font-body font-semibold text-right whitespace-nowrap border-r border-outline">
                  Target Spot
                </th>
                {activeMatrix.columns.map((col) => (
                  <th key={col.key} className="px-3.5 py-2.5 text-right whitespace-nowrap">
                    <div className="font-body font-semibold text-on-surface">{col.label}</div>
                    <div className="text-[10px] text-muted font-mono">{col.sublabel}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {activeMatrix.rows.map((row) => (
                <tr
                  key={row.shockLabel}
                  className={row.isAtm ? 'bg-surface/80 ring-1 ring-inset ring-primary/40' : ''}
                >
                  <td
                    className={`px-3.5 py-2 whitespace-nowrap ${
                      row.isAtm ? 'text-primary-active font-semibold' : 'text-on-surface'
                    }`}
                  >
                    {row.shockLabel}
                  </td>
                  <td className="px-3.5 py-2 text-right text-muted whitespace-nowrap border-r border-outline">
                    ${row.spotPrice.toFixed(2)}
                  </td>
                  {row.cells.map((cell, cIdx) => (
                    <td
                      key={`${row.shockLabel}-${activeMatrix.columns[cIdx].key}`}
                      className={`px-3.5 py-2 text-right whitespace-nowrap ${getMatrixCellClasses(
                        cell.pnlUsd,
                        analysis.capitalAtRiskUsd,
                      )}`}
                    >
                      {matrixDisplay === 'usd'
                        ? formatSignedUsd(cell.pnlUsd, 0)
                        : `${cell.roiPct > 0 ? '+' : ''}${cell.roiPct.toFixed(1)}%`}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Multi-Leg Position Builder & Per-Leg Greeks Table */}
      <section className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-headline text-[17px] text-on-surface">
              Strategy Legs &amp; Per-Leg Greeks Breakdown
            </h2>
            <p className="text-[12px] text-muted">
              Customize individual leg side, contract type, strike, and quantity to stress-test multi-leg structures
            </p>
          </div>
          <div className="flex items-center gap-2">
            {isCustomLegs && (
              <button
                type="button"
                onClick={handleResetPreset}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-well border border-outline text-[12px] font-semibold text-muted hover:text-on-surface cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Preset
              </button>
            )}
            <button
              type="button"
              onClick={handleAddLeg}
              disabled={legs.length >= 6}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-on-primary text-[12px] font-semibold disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Leg ({legs.length}/6)
            </button>
          </div>
        </div>

        <div className="overflow-x-auto bg-well border border-outline rounded-lg">
          <table
            className="w-full text-left border-collapse font-mono text-[12px] tabular-nums"
            aria-label="Multi-leg options positions and Greeks summary"
          >
            <thead className="bg-surface-alt border-b border-outline text-[11px] font-body font-semibold text-muted">
              <tr>
                <th className="px-3 py-2.5">Side</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Strike ($)</th>
                <th className="px-3 py-2.5">Qty</th>
                <th className="px-3 py-2.5 text-right">Theo Price</th>
                <th className="px-3 py-2.5 text-right">Entry Cash</th>
                <th className="px-3 py-2.5 text-right">Δ (sh)</th>
                <th className="px-3 py-2.5 text-right">Γ (sh/$)</th>
                <th className="px-3 py-2.5 text-right">Θ ($/d)</th>
                <th className="px-3 py-2.5 text-right">ν ($/1%)</th>
                <th className="px-3 py-2.5 text-right">ρ ($/1%)</th>
                <th className="px-3 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {analysis.legSummaries.map((item, idx) => {
                const leg = item.leg;
                const entryCash = -item.entryCostUsd;
                return (
                  <tr key={leg.id} className="hover:bg-surface-alt/50">
                    <td className="px-3 py-2">
                      <select
                        aria-label={`Leg ${idx + 1} side`}
                        value={leg.side}
                        onChange={(e) => updateLeg(leg.id, 'side', e.target.value as OptionSide)}
                        className={`rounded bg-surface border border-outline px-2 py-1 text-[11px] font-semibold ${
                          leg.side === 'long' ? 'text-positive' : 'text-warning'
                        }`}
                      >
                        <option value="long">LONG</option>
                        <option value="short">SHORT</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        aria-label={`Leg ${idx + 1} option type`}
                        value={leg.kind}
                        onChange={(e) => updateLeg(leg.id, 'kind', e.target.value as OptionKind)}
                        className="rounded bg-surface border border-outline px-2 py-1 text-[11px] text-on-surface"
                      >
                        <option value="call">CALL</option>
                        <option value="put">PUT</option>
                      </select>
                    </td>
                    <td className="px-3 py-2">
                      <input
                        aria-label={`Leg ${idx + 1} strike`}
                        type="number"
                        step={cfg.strikeStep}
                        min={1}
                        value={leg.strike}
                        onChange={(e) =>
                          updateLeg(leg.id, 'strike', Math.max(1, Number(e.target.value) || leg.strike))
                        }
                        className="w-[76px] rounded bg-surface border border-outline px-2 py-1 text-[12px] text-on-surface"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        aria-label={`Leg ${idx + 1} contracts`}
                        type="number"
                        min={1}
                        max={20}
                        value={leg.qty}
                        onChange={(e) =>
                          updateLeg(leg.id, 'qty', Math.min(20, Math.max(1, Math.round(Number(e.target.value) || 1))))
                        }
                        className="w-[54px] rounded bg-surface border border-outline px-2 py-1 text-[12px] text-on-surface"
                      />
                    </td>
                    <td className="px-3 py-2 text-right text-on-surface">
                      ${item.unitPrice.toFixed(2)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right ${
                        entryCash >= 0 ? 'text-positive' : 'text-negative'
                      }`}
                    >
                      {formatSignedUsd(entryCash, 0)}
                    </td>
                    <td className="px-3 py-2 text-right text-on-surface">
                      {formatSignedNum(item.positionDelta, 1)}
                    </td>
                    <td className="px-3 py-2 text-right text-muted">
                      {formatSignedNum(item.positionGamma, 2)}
                    </td>
                    <td
                      className={`px-3 py-2 text-right ${
                        item.positionThetaUsd >= 0 ? 'text-positive' : 'text-negative'
                      }`}
                    >
                      {formatSignedUsd(item.positionThetaUsd, 2)}
                    </td>
                    <td className="px-3 py-2 text-right text-on-surface">
                      {formatSignedUsd(item.positionVegaUsd, 2)}
                    </td>
                    <td className="px-3 py-2 text-right text-muted">
                      {formatSignedUsd(item.positionRhoUsd, 2)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveLeg(leg.id)}
                        disabled={legs.length <= 1}
                        aria-label={`Remove leg ${idx + 1}`}
                        className="p-1 rounded text-muted hover:text-negative disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-surface-alt border-t-2 border-outline-strong font-semibold">
              <tr>
                <td colSpan={5} className="px-3 py-2.5 font-body text-on-surface">
                  Net Multi-Leg Portfolio Total ({legs.length} Leg{legs.length > 1 ? 's' : ''})
                </td>
                <td
                  className={`px-3 py-2.5 text-right ${
                    netCashValue >= 0 ? 'text-positive' : 'text-negative'
                  }`}
                >
                  {formatSignedUsd(netCashValue, 0)}
                </td>
                <td className="px-3 py-2.5 text-right text-primary-active">
                  {formatSignedNum(analysis.netGreeks.delta, 1)}
                </td>
                <td className="px-3 py-2.5 text-right text-on-surface">
                  {formatSignedNum(analysis.netGreeks.gamma, 2)}
                </td>
                <td
                  className={`px-3 py-2.5 text-right ${
                    analysis.netGreeks.thetaUsd >= 0 ? 'text-positive' : 'text-negative'
                  }`}
                >
                  {formatSignedUsd(analysis.netGreeks.thetaUsd, 2)}
                </td>
                <td className="px-3 py-2.5 text-right text-on-surface">
                  {formatSignedUsd(analysis.netGreeks.vegaUsd, 2)}
                </td>
                <td className="px-3 py-2.5 text-right text-muted">
                  {formatSignedUsd(analysis.netGreeks.rhoUsd, 2)}
                </td>
                <td className="px-3 py-2.5 text-right text-[11px] text-muted">NET</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    </main>
  );
};
