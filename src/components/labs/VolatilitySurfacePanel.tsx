import React, { useMemo, useRef, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { OptionLeg, UnderlyingSymbol } from '../../lib/optionsStrategy';
import {
  buildVolatilitySurfaceAnalysis,
  ivColorRamp,
  projectSurfacePoint,
  VOL_REGIMES,
  type VolRegimeId,
  type VolSurfaceNode,
} from '../../lib/volatilitySurface';

interface VolatilitySurfacePanelProps {
  underlying: UnderlyingSymbol;
  spot: number;
  ivPct: number;
  activeDte: number;
  legs: OptionLeg[];
}

type SkewChartTab = 'smile' | 'term-skew';

interface CameraPreset {
  id: string;
  label: string;
  yawDeg: number;
  pitchDeg: number;
}

const CAMERA_PRESETS: CameraPreset[] = [
  { id: 'iso', label: 'Isometric', yawDeg: -36, pitchDeg: 28 },
  { id: 'smile', label: 'Smile Front', yawDeg: -8, pitchDeg: 18 },
  { id: 'term', label: 'Term Side', yawDeg: -72, pitchDeg: 24 },
];

interface TooltipPayloadEntry {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: {
    strike?: number;
    shiftLabel?: string;
    label?: string;
    butterfly25d?: number;
  };
}

interface VolTooltipProps {
  active?: boolean;
  label?: string;
  payload?: TooltipPayloadEntry[];
  tab: SkewChartTab;
}

const VolChartTooltip: React.FC<VolTooltipProps> = ({ active, label, payload, tab }) => {
  if (!active || !payload || payload.length === 0) return null;
  const rowMeta = payload[0]?.payload;

  return (
    <div className="bg-surface border border-outline-strong rounded-lg p-3 shadow-xl font-mono text-[11px] tabular-nums min-w-[190px]">
      <div className="flex items-center justify-between gap-3 border-b border-outline pb-1.5 mb-2">
        <span className="font-body font-semibold text-[12px] text-on-surface">
          {tab === 'smile' ? `Moneyness ${label}` : label}
        </span>
        {tab === 'smile' && rowMeta?.strike !== undefined && (
          <span className="text-[10px] text-muted">${rowMeta.strike.toFixed(2)}</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {payload.map((entry) => {
          const val = Number(entry.value ?? 0);
          const isPts = entry.dataKey === 'riskReversal25d';
          return (
            <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
              <span className="inline-flex items-center gap-1.5 text-muted">
                <span
                  className="w-2 h-2 rounded-xs inline-block shrink-0"
                  style={{ backgroundColor: entry.color }}
                />
                {entry.name}
              </span>
              <span className="text-on-surface font-semibold">
                {isPts ? `${val >= 0 ? '+' : ''}${val.toFixed(2)} pt` : `${val.toFixed(1)}%`}
              </span>
            </div>
          );
        })}
      </div>
      {tab === 'term-skew' && rowMeta?.butterfly25d !== undefined && (
        <div className="mt-2 pt-1.5 border-t border-outline flex items-center justify-between text-[10px] text-muted">
          <span>25Δ Butterfly Curvature</span>
          <span className="text-primary-active font-semibold">
            {rowMeta.butterfly25d >= 0 ? '+' : ''}
            {rowMeta.butterfly25d.toFixed(2)} pt
          </span>
        </div>
      )}
    </div>
  );
};

export const VolatilitySurfacePanel: React.FC<VolatilitySurfacePanelProps> = ({
  underlying,
  spot,
  ivPct,
  activeDte,
  legs,
}) => {
  const [regime, setRegime] = useState<VolRegimeId>('normal');
  const [chartTab, setChartTab] = useState<SkewChartTab>('smile');
  const [yawDeg, setYawDeg] = useState<number>(-36);
  const [pitchDeg, setPitchDeg] = useState<number>(28);
  const [probedNode, setProbedNode] = useState<VolSurfaceNode | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startYaw: number;
    startPitch: number;
  }>({ active: false, startX: 0, startY: 0, startYaw: -36, startPitch: 28 });

  const surface = useMemo(
    () =>
      buildVolatilitySurfaceAnalysis({
        underlying,
        spot,
        baseAtmIvPct: ivPct,
        activeDte,
        regime,
      }),
    [underlying, spot, ivPct, activeDte, regime],
  );

  // Default probe node: active DTE at ATM (shift = 0%)
  const defaultProbe = useMemo(() => {
    const tIdx = Math.max(0, surface.tenors.indexOf(activeDte));
    const mIdx = Math.floor(surface.moneynessShifts.length / 2);
    return surface.grid[tIdx]?.[mIdx] ?? surface.grid[2][5];
  }, [surface, activeDte]);

  const activeProbe = probedNode
    ? (surface.grid[probedNode.tenorIdx]?.[probedNode.moneynessIdx] ?? defaultProbe)
    : defaultProbe;

  // Map active leg strikes to nearest moneyness shift label for reference markers
  const legMoneynessMarks = useMemo(() => {
    const uniqueShifts = new Set<string>();
    for (const leg of legs) {
      const pctDiff = ((leg.strike - spot) / Math.max(1, spot)) * 100;
      let nearest = surface.moneynessShifts[0];
      let bestDist = Infinity;
      for (const s of surface.moneynessShifts) {
        const d = Math.abs(s - pctDiff);
        if (d < bestDist) {
          bestDist = d;
          nearest = s;
        }
      }
      if (bestDist <= 2.2) {
        uniqueShifts.add(nearest === 0 ? 'ATM' : `${nearest > 0 ? '+' : ''}${nearest}%`);
      }
    }
    return Array.from(uniqueShifts);
  }, [legs, spot, surface.moneynessShifts]);

  // 3D Surface Geometry Projection
  const W = 580;
  const H = 295;
  const centerX = 296;
  const centerY = 160;
  const scale = 156;
  const ivSpan = Math.max(2, surface.maxIvPct - surface.minIvPct);

  const projectedGrid = useMemo(() => {
    const tCount = surface.tenors.length;
    const mCount = surface.moneynessShifts.length;
    return surface.grid.map((row, ti) => {
      const yNorm = tCount > 1 ? -1 + (2 * ti) / (tCount - 1) : 0;
      return row.map((node, mi) => {
        const xNorm = mCount > 1 ? -1 + (2 * mi) / (mCount - 1) : 0;
        const ivNorm = (node.ivPct - surface.minIvPct) / ivSpan;
        const zNorm = -0.55 + ivNorm * 1.25;
        const pt = projectSurfacePoint({
          xNorm,
          yNorm,
          zNorm,
          yawDeg,
          pitchDeg,
          centerX,
          centerY,
          scale,
        });
        return { node, pt, ivNorm, xNorm, yNorm, zNorm };
      });
    });
  }, [surface, ivSpan, yawDeg, pitchDeg]);

  // Build painter's-algorithm sorted quad faces for 3D surface mesh
  const sortedQuads = useMemo(() => {
    const quads: {
      key: string;
      points: string;
      fill: string;
      depth: number;
      isActiveTenor: boolean;
    }[] = [];

    for (let ti = 0; ti < projectedGrid.length - 1; ti++) {
      for (let mi = 0; mi < projectedGrid[ti].length - 1; mi++) {
        const p00 = projectedGrid[ti][mi];
        const p01 = projectedGrid[ti][mi + 1];
        const p11 = projectedGrid[ti + 1][mi + 1];
        const p10 = projectedGrid[ti + 1][mi];

        const avgDepth = (p00.pt.depth + p01.pt.depth + p11.pt.depth + p10.pt.depth) / 4;
        const avgIvNorm = (p00.ivNorm + p01.ivNorm + p11.ivNorm + p10.ivNorm) / 4;
        const isActiveTenor =
          p00.node.dte === activeDte || p10.node.dte === activeDte;

        quads.push({
          key: `q-${ti}-${mi}`,
          points: `${p00.pt.x},${p00.pt.y} ${p01.pt.x},${p01.pt.y} ${p11.pt.x},${p11.pt.y} ${p10.pt.x},${p10.pt.y}`,
          fill: ivColorRamp(avgIvNorm),
          depth: avgDepth,
          isActiveTenor,
        });
      }
    }

    // Painter's algorithm: draw farthest depth first (smaller depth = further back)
    quads.sort((a, b) => a.depth - b.depth);
    return quads;
  }, [projectedGrid, activeDte]);

  // Floor reference frame and axis anchor points
  const floorCorners = useMemo(() => {
    const zFloor = -0.72;
    const fl = projectSurfacePoint({ xNorm: -1, yNorm: -1, zNorm: zFloor, yawDeg, pitchDeg, centerX, centerY, scale });
    const fr = projectSurfacePoint({ xNorm: 1, yNorm: -1, zNorm: zFloor, yawDeg, pitchDeg, centerX, centerY, scale });
    const br = projectSurfacePoint({ xNorm: 1, yNorm: 1, zNorm: zFloor, yawDeg, pitchDeg, centerX, centerY, scale });
    const bl = projectSurfacePoint({ xNorm: -1, yNorm: 1, zNorm: zFloor, yawDeg, pitchDeg, centerX, centerY, scale });
    // Anchor the vertical IV axis to whichever corner sits farthest left in screen space so it is never occluded
    const cornerCandidates = [
      { xNorm: -1, yNorm: -1, pt: fl },
      { xNorm: 1, yNorm: -1, pt: fr },
      { xNorm: 1, yNorm: 1, pt: br },
      { xNorm: -1, yNorm: 1, pt: bl },
    ];
    const leftAnchor = cornerCandidates.reduce((best, cur) => (cur.pt.x < best.pt.x ? cur : best), cornerCandidates[0]);
    const zBase = leftAnchor.pt;
    const zTop = projectSurfacePoint({
      xNorm: leftAnchor.xNorm,
      yNorm: leftAnchor.yNorm,
      zNorm: 0.78,
      yawDeg,
      pitchDeg,
      centerX,
      centerY,
      scale,
    });
    return {
      fl,
      fr,
      br,
      bl,
      zBase,
      zTop,
      xLabel: projectSurfacePoint({ xNorm: 0, yNorm: -1.26, zNorm: zFloor, yawDeg, pitchDeg, centerX, centerY, scale }),
      yLabel: projectSurfacePoint({ xNorm: 1.26, yNorm: 0, zNorm: zFloor, yawDeg, pitchDeg, centerX, centerY, scale }),
    };
  }, [yawDeg, pitchDeg]);

  // Active DTE highlight polyline along the 3D surface
  const activeTenorIdx = Math.max(0, surface.tenors.indexOf(activeDte));
  const activeRibbonPts = projectedGrid[activeTenorIdx]
    ?.map((item) => `${item.pt.x},${item.pt.y}`)
    .join(' ');

  // ATM ridge line across all tenors
  const atmIdx = Math.floor(surface.moneynessShifts.length / 2);
  const atmRidgePts = projectedGrid
    .map((row) => `${row[atmIdx].pt.x},${row[atmIdx].pt.y}`)
    .join(' ');

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startYaw: yawDeg,
      startPitch: pitchDeg,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setYawDeg(Math.max(-82, Math.min(82, Math.round(dragRef.current.startYaw + dx * 0.45))));
    setPitchDeg(Math.max(12, Math.min(60, Math.round(dragRef.current.startPitch + dy * 0.35))));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragRef.current.active) {
      dragRef.current.active = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture already released
      }
    }
  };

  const activeRegimeMeta = VOL_REGIMES.find((r) => r.id === regime) ?? VOL_REGIMES[0];

  return (
    <section className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3.5">
      {/* Header & Vol Regime Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-headline text-[17px] text-on-surface">
            Volatility Smile Surface &amp; Skew Lab
          </h2>
          <p className="text-[12px] text-muted">
            {activeRegimeMeta.description} · Synced to {underlying} ${spot.toFixed(2)} &amp; {activeDte} DTE
          </p>
        </div>

        <div
          className="inline-flex flex-wrap bg-well border border-outline rounded-lg p-0.5 text-[11px] font-semibold"
          role="group"
          aria-label="Volatility surface regime preset"
        >
          {VOL_REGIMES.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={regime === r.id}
              onClick={() => setRegime(r.id)}
              className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                regime === r.id
                  ? 'bg-surface text-primary-active border border-outline'
                  : 'text-muted hover:text-on-surface border border-transparent'
              }`}
            >
              {r.shortLabel}
            </button>
          ))}
        </div>
      </div>

      {/* 4-Column Skew & Term Structure Metrics Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono tabular-nums">
        <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-0.5">
          <span className="text-[11px] font-body font-semibold text-muted">
            ATM Implied Vol ({activeDte}D)
          </span>
          <span className="text-[18px] font-medium text-on-surface">
            {surface.activeAtmIvPct.toFixed(1)}%
          </span>
          <span className="text-[11px] text-muted">
            Surface {surface.minIvPct.toFixed(1)}% – {surface.maxIvPct.toFixed(1)}%
          </span>
        </div>

        <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-0.5">
          <span className="text-[11px] font-body font-semibold text-muted">
            25Δ Risk Reversal (Skew)
          </span>
          <span
            className={`text-[18px] font-medium ${
              surface.riskReversal25d > 3.5
                ? 'text-warning'
                : surface.riskReversal25d >= 0
                  ? 'text-primary-active'
                  : 'text-desk-3'
            }`}
          >
            {surface.riskReversal25d >= 0 ? '+' : ''}
            {surface.riskReversal25d.toFixed(2)} pt
          </span>
          <span className="text-[11px] text-muted">
            Put {surface.put25DeltaIvPct.toFixed(1)}% vs Call {surface.call25DeltaIvPct.toFixed(1)}%
          </span>
        </div>

        <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-0.5">
          <span className="text-[11px] font-body font-semibold text-muted">
            25Δ Butterfly (Smile)
          </span>
          <span className="text-[18px] font-medium text-desk-1">
            {surface.butterfly25d >= 0 ? '+' : ''}
            {surface.butterfly25d.toFixed(2)} pt
          </span>
          <span className="text-[11px] text-muted">Wing convexity vs ATM</span>
        </div>

        <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-0.5">
          <span className="text-[11px] font-body font-semibold text-muted">
            Term Slope (60D – 14D)
          </span>
          <span
            className={`text-[18px] font-medium ${
              surface.termStructureRegime === 'Backwardation'
                ? 'text-negative'
                : surface.termStructureRegime === 'Contango'
                  ? 'text-positive'
                  : 'text-on-surface'
            }`}
          >
            {surface.termSlopePts >= 0 ? '+' : ''}
            {surface.termSlopePts.toFixed(2)} pt
          </span>
          <span className="text-[11px] text-muted">{surface.termStructureRegime} curve</span>
        </div>
      </div>

      {/* Main 12-Col Split: 3D Surface Plot + Recharts Smile & Skew */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left 6 Cols: Interactive 3D Volatility Surface Plot */}
        <article className="lg:col-span-6 bg-well border border-outline rounded-lg p-3.5 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-headline text-[15px] text-on-surface">
                3D Volatility Smile Surface
              </h3>
              <p className="text-[11px] text-muted">
                Drag surface to orbit · Click any node to probe Strike × DTE × IV
              </p>
            </div>

            <div
              className="inline-flex bg-surface border border-outline rounded-md p-0.5 text-[10.5px] font-semibold"
              role="group"
              aria-label="3D surface camera presets"
            >
              {CAMERA_PRESETS.map((cam) => {
                const isActive = yawDeg === cam.yawDeg && pitchDeg === cam.pitchDeg;
                return (
                  <button
                    key={cam.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setYawDeg(cam.yawDeg);
                      setPitchDeg(cam.pitchDeg);
                    }}
                    className={`px-2 py-1 rounded cursor-pointer transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-well text-primary-active border border-outline'
                        : 'text-muted hover:text-on-surface border border-transparent'
                    }`}
                  >
                    {cam.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-surface/55 border border-outline rounded-lg p-2">
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full h-[270px] cursor-grab active:cursor-grabbing select-none touch-none"
              role="img"
              aria-label="Interactive 3D implied volatility smile surface plot"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {/* 3D Base Plane & Vertical Spine */}
              <polygon
                points={`${floorCorners.fl.x},${floorCorners.fl.y} ${floorCorners.fr.x},${floorCorners.fr.y} ${floorCorners.br.x},${floorCorners.br.y} ${floorCorners.bl.x},${floorCorners.bl.y}`}
                fill="var(--color-well)"
                fillOpacity={0.65}
                stroke="var(--color-chart-grid)"
                strokeWidth={1}
              />
              <line
                x1={floorCorners.zBase.x}
                y1={floorCorners.zBase.y}
                x2={floorCorners.zTop.x}
                y2={floorCorners.zTop.y}
                stroke="var(--color-chart-axis)"
                strokeWidth={1.2}
                strokeDasharray="3 3"
              />

              {/* Painter's-Algorithm Depth-Sorted Surface Quads */}
              {sortedQuads.map((q) => (
                <polygon
                  key={q.key}
                  points={q.points}
                  fill={q.fill}
                  fillOpacity={q.isActiveTenor ? 0.92 : 0.78}
                  stroke="rgba(10, 14, 20, 0.55)"
                  strokeWidth={0.85}
                />
              ))}

              {/* ATM Ridge Line across Tenors */}
              <polyline
                fill="none"
                stroke="rgba(255,255,255,0.65)"
                strokeWidth={1.4}
                strokeDasharray="4 3"
                points={atmRidgePts}
              />

              {/* Active DTE Tenor Smile Ribbon */}
              {activeRibbonPts && (
                <polyline
                  fill="none"
                  stroke="var(--color-primary-active)"
                  strokeWidth={2.6}
                  points={activeRibbonPts}
                />
              )}

              {/* Interactive Surface Probe Vertices */}
              {projectedGrid.map((row) =>
                row.map(({ node, pt }) => {
                  const isProbed =
                    activeProbe.tenorIdx === node.tenorIdx &&
                    activeProbe.moneynessIdx === node.moneynessIdx;
                  const isInteractiveNode =
                    node.moneynessIdx % 2 === 0 || isProbed || node.dte === activeDte;
                  if (!isInteractiveNode) return null;
                  return (
                    <circle
                      key={`v-${node.tenorIdx}-${node.moneynessIdx}`}
                      cx={pt.x}
                      cy={pt.y}
                      r={isProbed ? 5.2 : 2.6}
                      fill={isProbed ? 'var(--color-on-surface)' : 'transparent'}
                      stroke={isProbed ? 'var(--color-primary-active)' : 'transparent'}
                      strokeWidth={isProbed ? 2 : 0}
                      className="cursor-pointer"
                      onPointerEnter={() => setProbedNode(node)}
                      onClick={(e) => {
                        e.stopPropagation();
                        setProbedNode(node);
                      }}
                    >
                      <title>{`Strike $${node.strike.toFixed(2)} (${node.shiftPct > 0 ? '+' : ''}${node.shiftPct}%) · ${node.dte} DTE · IV ${node.ivPct.toFixed(1)}%`}</title>
                    </circle>
                  );
                }),
              )}

              {/* Axis Labels (rendered above mesh for unobstructed readability) */}
              <text
                x={Math.max(46, floorCorners.zTop.x - 8)}
                y={Math.max(16, floorCorners.zTop.y + 4)}
                textAnchor="end"
                fill="var(--color-chart-text)"
                fontFamily="JetBrains Mono"
                fontSize={10}
              >
                {surface.maxIvPct.toFixed(0)}% IV
              </text>
              <text
                x={Math.max(36, floorCorners.zBase.x - 8)}
                y={Math.min(H - 18, floorCorners.zBase.y + 4)}
                textAnchor="end"
                fill="var(--color-chart-text)"
                fontFamily="JetBrains Mono"
                fontSize={10}
              >
                {surface.minIvPct.toFixed(0)}%
              </text>
              <text
                x={floorCorners.xLabel.x}
                y={Math.min(H - 8, floorCorners.xLabel.y)}
                textAnchor="middle"
                fill="var(--color-chart-text)"
                fontFamily="JetBrains Mono"
                fontSize={10}
              >
                Moneyness (-15% Put Wing → +15% Call Wing)
              </text>
              <text
                x={Math.min(W - 44, floorCorners.yLabel.x)}
                y={floorCorners.yLabel.y}
                textAnchor="middle"
                fill="var(--color-chart-text)"
                fontFamily="JetBrains Mono"
                fontSize={10}
              >
                Tenor (7–90D)
              </text>
            </svg>
          </div>

          {/* Surface Probe Readout + IV Color Ramp Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-outline rounded-md px-3 py-2 font-mono text-[11px] tabular-nums">
            <span className="text-on-surface">
              <strong className="text-primary-active">{activeProbe.dte} DTE</strong> · $
              {activeProbe.strike.toFixed(2)} ({activeProbe.shiftPct === 0 ? 'ATM' : `${activeProbe.shiftPct > 0 ? '+' : ''}${activeProbe.shiftPct}%`}) ·{' '}
              <strong>IV {activeProbe.ivPct.toFixed(1)}%</strong>
            </span>
            <div className="flex items-center gap-1.5 text-[10px] text-muted">
              <span>{surface.minIvPct.toFixed(0)}%</span>
              <span
                className="w-16 h-2 rounded-full inline-block"
                style={{
                  background:
                    'linear-gradient(90deg, rgb(77,184,168) 0%, rgb(196,168,102) 50%, rgb(224,90,90) 100%)',
                }}
                aria-hidden="true"
              />
              <span>{surface.maxIvPct.toFixed(0)}%</span>
            </div>
          </div>
        </article>

        {/* Right 6 Cols: Recharts Volatility Smile & Skew Chart */}
        <article className="lg:col-span-6 bg-well border border-outline rounded-lg p-3.5 flex flex-col justify-between gap-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-headline text-[15px] text-on-surface">
                {chartTab === 'smile'
                  ? 'Volatility Smile by Expiry Tenor'
                  : '25Δ Skew & Term Structure'}
              </h3>
              <p className="text-[11px] text-muted">
                {chartTab === 'smile'
                  ? 'Multi-tenor IV smirk across moneyness · Active strategy strikes marked'
                  : '25Δ Put vs ATM vs 25Δ Call IV alongside 25Δ Risk Reversal skew'}
              </p>
            </div>

            <div
              className="inline-flex bg-surface border border-outline rounded-md p-0.5 text-[10.5px] font-semibold"
              role="group"
              aria-label="Volatility skew chart view"
            >
              <button
                type="button"
                aria-pressed={chartTab === 'smile'}
                onClick={() => setChartTab('smile')}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors whitespace-nowrap ${
                  chartTab === 'smile'
                    ? 'bg-well text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface border border-transparent'
                }`}
              >
                Vol Smile
              </button>
              <button
                type="button"
                aria-pressed={chartTab === 'term-skew'}
                onClick={() => setChartTab('term-skew')}
                className={`px-2.5 py-1 rounded cursor-pointer transition-colors whitespace-nowrap ${
                  chartTab === 'term-skew'
                    ? 'bg-well text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface border border-transparent'
                }`}
              >
                Skew &amp; Term
              </button>
            </div>
          </div>

          <div className="bg-surface/55 border border-outline rounded-lg p-2.5 min-w-0">
            <div className="w-full h-[265px] min-w-0">
              <ResponsiveContainer width="100%" height={265}>
                {chartTab === 'smile' ? (
                  <LineChart
                    data={surface.smileRows}
                    margin={{ top: 10, right: 16, left: 2, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke="var(--color-chart-grid)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shiftLabel"
                      padding={{ left: 10, right: 10 }}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 10.5, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={['auto', 'auto']}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 10.5, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                      tickLine={false}
                      width={42}
                    />
                    <ReferenceLine
                      x="ATM"
                      stroke="var(--color-muted)"
                      strokeDasharray="4 4"
                    />
                    {legMoneynessMarks
                      .filter((m) => m !== 'ATM')
                      .map((mark) => (
                        <ReferenceLine
                          key={`leg-mark-${mark}`}
                          x={mark}
                          stroke="var(--color-primary)"
                          strokeOpacity={0.45}
                          strokeDasharray="2 3"
                        />
                      ))}
                    <Tooltip content={<VolChartTooltip tab="smile" />} />
                    <Line
                      type="monotone"
                      dataKey="dte14"
                      name="14 DTE"
                      stroke="var(--color-negative)"
                      strokeWidth={activeDte === 14 ? 2.8 : 1.7}
                      dot={activeDte === 14 ? { r: 3.5 } : false}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="dte30"
                      name="30 DTE"
                      stroke="var(--color-primary-active)"
                      strokeWidth={activeDte === 30 ? 2.8 : 1.8}
                      dot={activeDte === 30 ? { r: 3.5 } : false}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="dte45"
                      name="45 DTE"
                      stroke="var(--color-desk-1)"
                      strokeWidth={activeDte === 45 ? 2.8 : 1.7}
                      dot={activeDte === 45 ? { r: 3.5 } : false}
                      activeDot={{ r: 5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="dte60"
                      name="60 DTE"
                      stroke="var(--color-desk-3)"
                      strokeWidth={activeDte === 60 ? 2.8 : 1.7}
                      strokeDasharray="5 3"
                      dot={activeDte === 60 ? { r: 3.5 } : false}
                      activeDot={{ r: 5 }}
                    />
                  </LineChart>
                ) : (
                  <ComposedChart
                    data={surface.tenorSkewSeries}
                    margin={{ top: 10, right: 12, left: 2, bottom: 4 }}
                  >
                    <CartesianGrid
                      stroke="var(--color-chart-grid)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      padding={{ left: 12, right: 12 }}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 10.5, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="iv"
                      domain={['auto', 'auto']}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 10.5, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `${v.toFixed(0)}%`}
                      tickLine={false}
                      width={42}
                    />
                    <YAxis
                      yAxisId="rr"
                      orientation="right"
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 10.5, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(0)}p`}
                      tickLine={false}
                      width={38}
                    />
                    <Tooltip content={<VolChartTooltip tab="term-skew" />} />
                    <Bar
                      yAxisId="rr"
                      dataKey="riskReversal25d"
                      name="25Δ Risk Reversal"
                      fill="var(--color-desk-1)"
                      fillOpacity={0.35}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={24}
                    />
                    <Line
                      yAxisId="iv"
                      type="monotone"
                      dataKey="put25dIv"
                      name="25Δ Put IV"
                      stroke="var(--color-negative)"
                      strokeWidth={2.2}
                      dot={{ r: 3.5 }}
                    />
                    <Line
                      yAxisId="iv"
                      type="monotone"
                      dataKey="atmIv"
                      name="ATM IV"
                      stroke="var(--color-primary-active)"
                      strokeWidth={2.4}
                      dot={{ r: 3.5 }}
                    />
                    <Line
                      yAxisId="iv"
                      type="monotone"
                      dataKey="call25dIv"
                      name="25Δ Call IV"
                      stroke="var(--color-desk-3)"
                      strokeWidth={2}
                      dot={{ r: 3.5 }}
                    />
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Legend Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-outline rounded-md px-3 py-2 font-mono text-[11px]">
            {chartTab === 'smile' ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1 text-negative">
                    <span className="w-2.5 h-0.5 bg-negative inline-block" aria-hidden="true" />
                    14D
                  </span>
                  <span className="inline-flex items-center gap-1 text-primary-active">
                    <span className="w-2.5 h-0.5 bg-primary-active inline-block" aria-hidden="true" />
                    30D
                  </span>
                  <span className="inline-flex items-center gap-1 text-desk-1">
                    <span className="w-2.5 h-0.5 bg-desk-1 inline-block" aria-hidden="true" />
                    45D
                  </span>
                  <span className="inline-flex items-center gap-1 text-desk-3">
                    <span className="w-2.5 h-0.5 border-t border-dashed border-desk-3 inline-block" aria-hidden="true" />
                    60D
                  </span>
                </div>
                <span className="text-[10px] text-muted">
                  Bold curve = active {activeDte} DTE
                </span>
              </>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1 text-negative">
                    <span className="w-2.5 h-0.5 bg-negative inline-block" aria-hidden="true" />
                    25Δ Put
                  </span>
                  <span className="inline-flex items-center gap-1 text-primary-active">
                    <span className="w-2.5 h-0.5 bg-primary-active inline-block" aria-hidden="true" />
                    ATM
                  </span>
                  <span className="inline-flex items-center gap-1 text-desk-3">
                    <span className="w-2.5 h-0.5 bg-desk-3 inline-block" aria-hidden="true" />
                    25Δ Call
                  </span>
                  <span className="inline-flex items-center gap-1 text-desk-1">
                    <span className="w-2 h-2 rounded-xs bg-desk-1/60 inline-block" aria-hidden="true" />
                    25Δ Skew (R)
                  </span>
                </div>
                <span className="text-[10px] text-muted">
                  {surface.termStructureRegime}
                </span>
              </>
            )}
          </div>
        </article>
      </div>
    </section>
  );
};
