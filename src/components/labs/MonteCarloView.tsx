import React, { useMemo, useState } from 'react';
import { Dices } from 'lucide-react';
import { runMonteCarloEngine } from '../../utils/quant';

export const MonteCarloView: React.FC = () => {
  const [desk, setDesk] = useState<'desk-1' | 'desk-2' | 'combined'>('desk-1');
  const [paths, setPaths] = useState<number>(1000);
  const [seed, setSeed] = useState<number>(42);
  const [horizon, setHorizon] = useState<number>(252);

  const result = useMemo(
    () => runMonteCarloEngine({ desk, paths, seed, horizonSessions: horizon }),
    [desk, paths, seed, horizon]
  );

  // Fan chart geometry
  const W = 820;
  const xL = 56;
  const xR = 26;
  const yT = 26;
  const yB = 244;

  const allVals = [...result.p5, ...result.p95];
  const minVal = Math.min(82000, Math.floor((Math.min(...allVals) - 2000) / 5000) * 5000);
  const maxVal = Math.max(140000, Math.ceil((Math.max(...allVals) + 2000) / 5000) * 5000);

  const xOf = (i: number) => xL + (i / result.steps) * (W - xL - xR);
  const yOf = (v: number) => yB - ((v - minVal) / (maxVal - minVal)) * (yB - yT);

  const toPolyline = (arr: number[]) =>
    arr.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' ');

  const toBand = (upper: number[], lower: number[]) => {
    const top = upper.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
    const bot = [...lower]
      .reverse()
      .map((v, ri) => `${xOf(lower.length - 1 - ri).toFixed(1)},${yOf(v).toFixed(1)}`);
    return [...top, ...bot].join(' ');
  };

  const p95Pct = (((result.p95[result.steps] - 100000) / 100000) * 100).toFixed(1);
  const p5Pct = (((result.p5[result.steps] - 100000) / 100000) * 100).toFixed(1);

  const maxRetBin = Math.max(1, ...result.returnHistogram.map((b) => b.count));
  const maxDdBin = Math.max(1, ...result.ddHistogram.map((b) => b.count));

  const yTicks = [maxVal, Math.round((maxVal + 100000) / 2), 100000, minVal].filter(
    (v, idx, arr) => arr.indexOf(v) === idx
  );

  return (
    <main className="flex-1 p-4 md:p-5 flex flex-col gap-4 max-w-[1440px] w-full mx-auto">
      {/* Seed & Simulation Controls Bar */}
      <section aria-label="Monte Carlo controls" className="bg-surface border border-outline rounded-xl p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 min-w-[260px]">
          <div>
            <label htmlFor="mc-desk" className="block text-[11px] font-semibold text-muted mb-1">
              Source Desk
            </label>
            <select
              id="mc-desk"
              value={desk}
              onChange={(e) => setDesk(e.target.value as 'desk-1' | 'desk-2' | 'combined')}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface text-[13px] px-2.5"
            >
              <option value="desk-1">Desk 1 · alpaca-1 (N=42)</option>
              <option value="desk-2">Desk 2 · alpaca-2 (N=19)</option>
              <option value="combined">Combined 3-Desk Book</option>
            </select>
          </div>
          <div>
            <label htmlFor="mc-paths" className="block text-[11px] font-semibold text-muted mb-1">
              Paths
            </label>
            <select
              id="mc-paths"
              value={paths}
              onChange={(e) => setPaths(Number(e.target.value))}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-2.5"
            >
              <option value={1000}>1,000 Bootstrap</option>
              <option value={5000}>5,000 Permutation</option>
              <option value={10000}>10,000 Block-Boot</option>
            </select>
          </div>
          <div>
            <label htmlFor="mc-seed" className="block text-[11px] font-semibold text-muted mb-1">
              Seed
            </label>
            <input
              id="mc-seed"
              type="number"
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value) || 1)}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-2.5 tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="mc-horizon" className="block text-[11px] font-semibold text-muted mb-1">
              Horizon
            </label>
            <select
              id="mc-horizon"
              value={horizon}
              onChange={(e) => setHorizon(Number(e.target.value))}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-2.5"
            >
              <option value={252}>252 Sessions</option>
              <option value={60}>60 Sessions</option>
            </select>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] text-muted hidden md:inline">
            influences_execution: false
          </span>
          <button
            type="button"
            onClick={() => setSeed((s) => s + 17)}
            className="min-h-[42px] px-4 rounded bg-primary text-on-primary text-[13px] font-semibold hover:bg-primary-active inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Dices className="w-4 h-4" aria-hidden="true" />
            <span>Resample Paths</span>
          </button>
        </div>
      </section>

      {/* Fan Chart + Risk Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-8 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[18px] text-on-surface">
                Simulated Equity Fan &amp; Percentile Bands
              </h2>
              <p className="text-[12px] text-muted">
                {paths.toLocaleString()} synthetic bootstrap paths · Seed {seed} · P5 / P25 / P50 / P75 / P95 envelope
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-[12px] tabular-nums">
              <span className="text-positive">P95: {Number(p95Pct) >= 0 ? '+' : ''}{p95Pct}%</span>
              <span className="text-primary-active">
                P50: {result.medianTerminalPct >= 0 ? '+' : ''}{result.medianTerminalPct}%
              </span>
              <span className="text-negative">P5: {Number(p5Pct) >= 0 ? '+' : ''}{p5Pct}%</span>
            </div>
          </div>
          <div className="bg-well border border-outline rounded-lg p-3 sm:p-4">
            <svg viewBox={`0 0 ${W} 276`} className="w-full h-[240px] sm:h-[268px]" role="img" aria-label="Monte Carlo equity fan chart">
              {yTicks.map((val) => (
                <g key={val}>
                  <line
                    x1={xL}
                    y1={yOf(val)}
                    x2={W - xR}
                    y2={yOf(val)}
                    stroke={val === 100000 ? 'var(--color-chart-axis)' : 'var(--color-chart-grid)'}
                    strokeWidth={1}
                    strokeDasharray={val === 100000 ? '4,4' : undefined}
                  />
                  <text x={4} y={yOf(val) + 4} fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10.5}>
                    ${Math.round(val / 1000)}k
                  </text>
                </g>
              ))}

              {/* P5-P95 Outer Band */}
              <polygon fill="var(--color-primary)" fillOpacity={0.11} points={toBand(result.p95, result.p5)} />
              {/* P25-P75 Inner Band */}
              <polygon fill="var(--color-positive)" fillOpacity={0.14} points={toBand(result.p75, result.p25)} />

              {/* Individual sample paths */}
              {result.samplePaths.map((sp, idx) => (
                <polyline
                  key={idx}
                  fill="none"
                  stroke={sp.isNegative ? 'var(--color-negative)' : 'var(--color-desk-1)'}
                  strokeOpacity={0.22}
                  strokeWidth={1}
                  points={toPolyline(sp.values)}
                />
              ))}

              {/* Percentile lines */}
              <polyline fill="none" stroke="var(--color-positive)" strokeWidth={2} strokeDasharray="6,4" points={toPolyline(result.p95)} />
              <polyline fill="none" stroke="var(--color-primary-active)" strokeWidth={2.5} points={toPolyline(result.p50)} />
              <polyline fill="none" stroke="var(--color-negative)" strokeWidth={2} strokeDasharray="4,4" points={toPolyline(result.p5)} />

              <text x={W - xR - 2} y={yOf(result.p95[result.steps]) - 6} textAnchor="end" fill="var(--color-positive)" fontFamily="JetBrains Mono" fontSize={10.5}>P95</text>
              <text x={W - xR - 2} y={yOf(result.p50[result.steps]) - 6} textAnchor="end" fill="var(--color-primary-active)" fontFamily="JetBrains Mono" fontSize={10.5}>P50</text>
              <text x={W - xR - 2} y={yOf(result.p5[result.steps]) + 13} textAnchor="end" fill="var(--color-negative)" fontFamily="JetBrains Mono" fontSize={10.5}>P5</text>

              <text x={xL} y={266} fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10.5}>Session 0</text>
              <text x={xOf(result.steps / 2)} y={266} textAnchor="middle" fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10.5}>Session {Math.round(horizon / 2)}</text>
              <text x={W - xR} y={266} textAnchor="end" fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10.5}>Session {horizon}</text>
            </svg>
          </div>
        </article>

        {/* Right Risk Summary */}
        <aside className="lg:col-span-4 flex flex-col gap-3">
          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              Probability of Drawdown &gt; 10%
            </span>
            <span className="font-mono text-[22px] font-medium text-negative tabular-nums">
              {result.probDdOver10.toFixed(1)}%
            </span>
            <span className="text-[12px] text-muted">
              {result.ddBreachCount.toLocaleString()} of {result.totalPaths.toLocaleString()} synthetic paths breached -10% peak-to-trough
            </span>
          </article>

          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              Probability of Positive Return
            </span>
            <span className="font-mono text-[22px] font-medium text-positive tabular-nums">
              {result.probPositive.toFixed(1)}%
            </span>
            <span className="text-[12px] text-muted tabular-nums">
              Median terminal equity: ${result.medianTerminalUsd.toLocaleString()} ({result.medianTerminalPct >= 0 ? '+' : ''}{result.medianTerminalPct}%)
            </span>
          </article>

          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              95% Value at Risk ({horizon}d)
            </span>
            <span className="font-mono text-[22px] font-medium text-warning tabular-nums">
              {result.var95Usd >= 0 ? '+' : '-'}${Math.abs(result.var95Usd).toLocaleString()}
            </span>
            <span className="text-[12px] text-muted tabular-nums">
              Expected shortfall (CVaR 95%): {result.cvar95Usd >= 0 ? '+' : '-'}${Math.abs(result.cvar95Usd).toLocaleString()}
            </span>
          </article>

          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              Execution Isolation
            </span>
            <span className="text-[12px] text-on-surface leading-relaxed">
              Real-time seeded client bootstrap engine. Synthetic paths never touch live broker routing.
            </span>
          </article>
        </aside>
      </section>

      {/* Bottom Histograms */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] text-on-surface">Terminal Return Histogram (%)</h2>
            <span className="font-mono text-[12px] text-muted tabular-nums">
              Mean {result.meanTerminalPct >= 0 ? '+' : ''}{result.meanTerminalPct}% · Median {result.medianTerminalPct >= 0 ? '+' : ''}{result.medianTerminalPct}%
            </span>
          </div>
          <div className="bg-well border border-outline rounded-lg p-3">
            <svg viewBox="0 0 440 130" className="w-full h-[130px]" role="img" aria-label="Terminal return distribution histogram">
              {result.returnHistogram.map((bin, i) => {
                const h = Math.max(4, (bin.count / maxRetBin) * 94);
                const x = 14 + i * 38;
                const fill = bin.isNeg
                  ? 'var(--color-negative)'
                  : bin.isMid
                    ? 'var(--color-primary)'
                    : 'var(--color-positive)';
                return (
                  <g key={bin.label}>
                    <rect x={x} y={108 - h} width={30} height={h} fill={fill} fillOpacity={0.82} rx={2} />
                    <text x={x + 15} y={124} textAnchor="middle" fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={8.5}>
                      {bin.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </article>

        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] text-on-surface">Max Drawdown Distribution (%)</h2>
            <span className="font-mono text-[12px] text-muted tabular-nums">
              P50 {result.ddP50Pct}% · P95 {result.ddP95Pct}%
            </span>
          </div>
          <div className="bg-well border border-outline rounded-lg p-3">
            <svg viewBox="0 0 440 130" className="w-full h-[130px]" role="img" aria-label="Max drawdown distribution histogram">
              {result.ddHistogram.map((bin, i) => {
                const h = Math.max(4, (bin.count / maxDdBin) * 94);
                const x = 20 + i * 50;
                const fill = i < 4 ? 'var(--color-negative)' : 'var(--color-primary)';
                return (
                  <g key={bin.label}>
                    <rect x={x} y={108 - h} width={38} height={h} fill={fill} fillOpacity={0.8} rx={2} />
                    <text x={x + 19} y={124} textAnchor="middle" fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={9}>
                      {bin.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </article>
      </section>
    </main>
  );
};
