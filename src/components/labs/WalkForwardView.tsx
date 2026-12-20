import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildWalkForwardComparison,
  WalkForwardFoldComparison,
} from '../../lib/walkForwardMetrics';

type ChartViewMode = 'returns' | 'equity' | 'risk';

interface CustomTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: CustomTooltipPayloadItem[];
  mode: ChartViewMode;
  folds: WalkForwardFoldComparison[];
}

const ComparisonTooltip: React.FC<CustomTooltipProps> = ({
  active,
  label,
  payload,
  mode,
  folds,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const matchedFold = folds.find((f) => f.label === label);

  const formatMetricValue = (item: CustomTooltipPayloadItem): string => {
    const val = Number(item.value ?? 0);
    if (mode === 'returns') {
      if (item.dataKey === 'efficiencyPct') return `${val.toFixed(1)}%`;
      return `${val >= 0 ? '+' : '-'}$${Math.abs(val).toLocaleString()}`;
    }
    if (mode === 'equity') {
      return `$${Math.round(val).toLocaleString()}`;
    }
    if (item.dataKey === 'maxDd') {
      return `${val.toFixed(2)}%`;
    }
    return val.toFixed(2);
  };

  return (
    <div className="bg-surface border border-outline-strong rounded-lg p-3 shadow-xl font-mono text-[11px] tabular-nums min-w-[195px]">
      <div className="flex items-center justify-between gap-3 border-b border-outline pb-1.5 mb-2">
        <span className="font-body font-semibold text-[12px] text-on-surface">{label}</span>
        {matchedFold && (
          <span className="text-[10px] text-muted">{matchedFold.oosWindow}</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        {payload.map((entry) => (
          <div key={String(entry.dataKey)} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-muted">
              <span
                className="w-2 h-2 rounded-xs inline-block shrink-0"
                style={{ backgroundColor: entry.color }}
              />
              {entry.name}
            </span>
            <span className="text-on-surface font-semibold">{formatMetricValue(entry)}</span>
          </div>
        ))}
      </div>
      {matchedFold && (
        <div className="mt-2 pt-1.5 border-t border-outline flex items-center justify-between text-[10px] text-muted">
          <span>{matchedFold.trades} OOS trades</span>
          <span className={matchedFold.status === 'Passed' ? 'text-positive' : 'text-warning'}>
            {matchedFold.status}
          </span>
        </div>
      )}
    </div>
  );
};

export const WalkForwardView: React.FC = () => {
  const summary = useMemo(() => buildWalkForwardComparison(100000), []);
  const [selectedFoldId, setSelectedFoldId] = useState<string>('fold-4');
  const [chartMode, setChartMode] = useState<ChartViewMode>('returns');
  const [showInSample, setShowInSample] = useState(true);
  const [showOos, setShowOos] = useState(true);
  const [showSpy, setShowSpy] = useState(true);

  const activeFold =
    summary.folds.find((f) => f.id === selectedFoldId) ?? summary.folds[summary.folds.length - 1];

  const handleChartClick = (state: { activeLabel?: string | number } | null) => {
    if (!state?.activeLabel) return;
    const found = summary.folds.find((f) => f.label === String(state.activeLabel));
    if (found) setSelectedFoldId(found.id);
  };

  return (
    <main className="flex-1 p-4 md:p-5 flex flex-col gap-4 max-w-[1440px] w-full mx-auto">
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-8 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3 min-w-0">
          {/* Header + Mode Switcher */}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-headline text-[18px] text-on-surface">
                Walk-Forward Performance Comparison
              </h2>
              <p className="text-[12px] text-muted">
                4-fold rolling validation (60d IS train / 20d OOS test) vs. SPY Benchmark · Click any fold to inspect
              </p>
            </div>

            <div className="inline-flex rounded-lg bg-well border border-outline p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setChartMode('returns')}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  chartMode === 'returns'
                    ? 'bg-surface text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                IS vs OOS Returns
              </button>
              <button
                type="button"
                onClick={() => setChartMode('equity')}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  chartMode === 'equity'
                    ? 'bg-surface text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                Cumulative Equity
              </button>
              <button
                type="button"
                onClick={() => setChartMode('risk')}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors ${
                  chartMode === 'risk'
                    ? 'bg-surface text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface'
                }`}
              >
                Sharpe &amp; DD
              </button>
            </div>
          </div>

          {/* Series Visibility Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowInSample((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-opacity ${
                  showInSample
                    ? 'bg-well border-desk-1/60 text-desk-1'
                    : 'bg-well/40 border-outline text-muted opacity-55'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-desk-1 inline-block" aria-hidden="true" />
                In-Sample Optimal
              </button>

              <button
                type="button"
                onClick={() => setShowOos((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-opacity ${
                  showOos
                    ? 'bg-well border-primary/70 text-primary-active'
                    : 'bg-well/40 border-outline text-muted opacity-55'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-primary-active inline-block" aria-hidden="true" />
                Out-of-Sample Strategy
              </button>

              <button
                type="button"
                onClick={() => setShowSpy((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border cursor-pointer font-semibold transition-opacity ${
                  showSpy
                    ? 'bg-well border-desk-3/60 text-desk-3'
                    : 'bg-well/40 border-outline text-muted opacity-55'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-xs bg-desk-3 inline-block" aria-hidden="true" />
                SPY Benchmark
              </button>
            </div>

            <span className="font-mono text-[11px] text-muted">
              {chartMode === 'returns' && 'Bars: Fold P&L ($) · Dashed Line: WFE %'}
              {chartMode === 'equity' && 'Compounded Portfolio Equity ($100k Baseline)'}
              {chartMode === 'risk' && 'Bars: Sharpe Ratio · Line: OOS Max Drawdown (%)'}
            </span>
          </div>

          {/* Interactive Recharts Chart Container */}
          <div className="bg-well border border-outline rounded-lg p-3 sm:p-4 flex flex-col gap-3 min-w-0">
            <div className="w-full h-[275px] min-w-0">
              <ResponsiveContainer width="100%" height={275}>
                {chartMode === 'returns' ? (
                  <ComposedChart
                    data={summary.folds}
                    margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                    onClick={handleChartClick}
                  >
                    <CartesianGrid
                      stroke="var(--color-chart-grid)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="usd"
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `$${(v / 1000).toFixed(1)}k`}
                      tickLine={false}
                      width={52}
                    />
                    <YAxis
                      yAxisId="pct"
                      orientation="right"
                      domain={[50, 100]}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `${v}%`}
                      tickLine={false}
                      width={44}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--color-surface-alt)', fillOpacity: 0.45 }}
                      content={<ComparisonTooltip mode="returns" folds={summary.folds} />}
                    />
                    {showInSample && (
                      <Bar
                        yAxisId="usd"
                        dataKey="isNet"
                        name="In-Sample Net"
                        fill="var(--color-desk-1)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                        className="cursor-pointer"
                      >
                        {summary.folds.map((f) => (
                          <Cell
                            key={f.id}
                            fill="var(--color-desk-1)"
                            fillOpacity={f.id === selectedFoldId ? 0.95 : 0.45}
                          />
                        ))}
                      </Bar>
                    )}
                    {showOos && (
                      <Bar
                        yAxisId="usd"
                        dataKey="oosNet"
                        name="OOS Strategy Net"
                        fill="var(--color-primary-active)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                        className="cursor-pointer"
                      >
                        {summary.folds.map((f) => (
                          <Cell
                            key={f.id}
                            fill="var(--color-primary-active)"
                            fillOpacity={f.id === selectedFoldId ? 1 : 0.55}
                          />
                        ))}
                      </Bar>
                    )}
                    {showSpy && (
                      <Bar
                        yAxisId="usd"
                        dataKey="spyNet"
                        name="SPY Benchmark"
                        fill="var(--color-desk-3)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={32}
                        className="cursor-pointer"
                      >
                        {summary.folds.map((f) => (
                          <Cell
                            key={f.id}
                            fill="var(--color-desk-3)"
                            fillOpacity={f.id === selectedFoldId ? 0.95 : 0.45}
                          />
                        ))}
                      </Bar>
                    )}
                    <Line
                      yAxisId="pct"
                      type="monotone"
                      dataKey="efficiencyPct"
                      name="Walk-Forward Efficiency"
                      stroke="var(--color-positive)"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                      dot={{ r: 4, fill: 'var(--color-positive)', strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                    />
                  </ComposedChart>
                ) : chartMode === 'equity' ? (
                  <ComposedChart
                    data={summary.equitySeries}
                    margin={{ top: 10, right: 28, left: 8, bottom: 4 }}
                    onClick={handleChartClick}
                  >
                    <defs>
                      <linearGradient id="wfOosArea" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--color-primary-active)" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="var(--color-primary-active)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      stroke="var(--color-chart-grid)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      padding={{ left: 16, right: 16 }}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[99000, 113500]}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `$${(v / 1000).toFixed(0)}k`}
                      tickLine={false}
                      width={52}
                    />
                    <ReferenceLine y={100000} stroke="var(--color-chart-axis)" strokeDasharray="3 3" />
                    <Tooltip
                      content={<ComparisonTooltip mode="equity" folds={summary.folds} />}
                    />
                    {showInSample && (
                      <Line
                        type="monotone"
                        dataKey="isEquity"
                        name="In-Sample Optimal"
                        stroke="var(--color-desk-1)"
                        strokeWidth={2}
                        strokeDasharray="5 4"
                        dot={{ r: 4, fill: 'var(--color-desk-1)' }}
                      />
                    )}
                    {showOos && (
                      <Area
                        type="monotone"
                        dataKey="oosEquity"
                        name="OOS Strategy Equity"
                        stroke="var(--color-primary-active)"
                        strokeWidth={2.6}
                        fill="url(#wfOosArea)"
                        dot={{ r: 4.5, fill: 'var(--color-primary-active)' }}
                        activeDot={{ r: 6 }}
                      />
                    )}
                    {showSpy && (
                      <Line
                        type="monotone"
                        dataKey="spyEquity"
                        name="SPY Benchmark"
                        stroke="var(--color-desk-3)"
                        strokeWidth={2}
                        dot={{ r: 3.5, fill: 'var(--color-desk-3)' }}
                      />
                    )}
                  </ComposedChart>
                ) : (
                  <ComposedChart
                    data={summary.folds}
                    margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                    onClick={handleChartClick}
                  >
                    <CartesianGrid
                      stroke="var(--color-chart-grid)"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="sharpe"
                      domain={[0, 2.6]}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => v.toFixed(1)}
                      tickLine={false}
                      width={40}
                    />
                    <YAxis
                      yAxisId="dd"
                      orientation="right"
                      domain={[-4.5, 0]}
                      stroke="var(--color-chart-axis)"
                      tick={{ fill: 'var(--color-chart-text)', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                      tickFormatter={(v: number) => `${v.toFixed(1)}%`}
                      tickLine={false}
                      width={48}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--color-surface-alt)', fillOpacity: 0.45 }}
                      content={<ComparisonTooltip mode="risk" folds={summary.folds} />}
                    />
                    {showInSample && (
                      <Bar
                        yAxisId="sharpe"
                        dataKey="isSharpe"
                        name="In-Sample Sharpe"
                        fill="var(--color-desk-1)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                        className="cursor-pointer"
                      >
                        {summary.folds.map((f) => (
                          <Cell
                            key={f.id}
                            fill="var(--color-desk-1)"
                            fillOpacity={f.id === selectedFoldId ? 0.95 : 0.45}
                          />
                        ))}
                      </Bar>
                    )}
                    {showOos && (
                      <Bar
                        yAxisId="sharpe"
                        dataKey="oosSharpe"
                        name="OOS Strategy Sharpe"
                        fill="var(--color-primary-active)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                        className="cursor-pointer"
                      >
                        {summary.folds.map((f) => (
                          <Cell
                            key={f.id}
                            fill="var(--color-primary-active)"
                            fillOpacity={f.id === selectedFoldId ? 1 : 0.55}
                          />
                        ))}
                      </Bar>
                    )}
                    {showSpy && (
                      <Bar
                        yAxisId="sharpe"
                        dataKey="spySharpe"
                        name="SPY Sharpe"
                        fill="var(--color-desk-3)"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                        className="cursor-pointer"
                      >
                        {summary.folds.map((f) => (
                          <Cell
                            key={f.id}
                            fill="var(--color-desk-3)"
                            fillOpacity={f.id === selectedFoldId ? 0.95 : 0.45}
                          />
                        ))}
                      </Bar>
                    )}
                    <Line
                      yAxisId="dd"
                      type="monotone"
                      dataKey="maxDd"
                      name="OOS Max Drawdown"
                      stroke="var(--color-negative)"
                      strokeWidth={2.2}
                      dot={{ r: 4, fill: 'var(--color-negative)', strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                    />
                  </ComposedChart>
                )}
              </ResponsiveContainer>
            </div>

            {/* Fold Selector Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
              {summary.folds.map((f) => {
                const isSel = f.id === selectedFoldId;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSelectedFoldId(f.id)}
                    className={`px-3 py-2 rounded-lg border text-left cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-surface border-primary text-on-surface'
                        : 'bg-surface-alt border-outline text-muted hover:text-on-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className={isSel ? 'text-primary-active font-semibold' : 'font-semibold'}>
                        {f.label}
                      </span>
                      <span className="text-positive">+${f.oosNet.toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] mt-0.5 text-muted">
                      <span>WFE {f.efficiencyPct.toFixed(1)}%</span>
                      <span>SR {f.oosSharpe.toFixed(2)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </article>

        {/* Right KPI & Active Fold Inspector */}
        <aside className="lg:col-span-4 flex flex-col gap-3">
          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              OOS Sharpe Ratio (95% CI)
            </span>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[22px] font-medium text-primary-active tabular-nums">
                {summary.avgOosSharpe.toFixed(2)}
              </span>
              <span className="font-mono text-[12px] text-muted tabular-nums">[1.28, 1.98]</span>
            </div>
            <span className="text-[12px] text-muted">
              vs. {summary.avgIsSharpe.toFixed(2)} In-Sample · p-value: 0.008
            </span>
          </article>

          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              Walk-Forward Efficiency
            </span>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[22px] font-medium text-positive tabular-nums">
                {summary.aggregateEfficiencyPct.toFixed(1)}%
              </span>
              <span className="font-mono text-[12px] text-positive tabular-nums">
                +${summary.totalAlphaVsSpy.toLocaleString()} vs SPY
              </span>
            </div>
            <span className="text-[12px] text-muted font-mono tabular-nums">
              OOS +${summary.totalOosNet.toLocaleString()} / IS +${summary.totalIsNet.toLocaleString()}
            </span>
          </article>

          <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-primary tracking-wide">
                Selected: {activeFold.label}
              </span>
              <span
                className={`font-mono text-[11px] ${
                  activeFold.status === 'Passed' ? 'text-positive' : 'text-warning'
                }`}
              >
                {activeFold.status}
              </span>
            </div>
            <span className="font-mono text-[11px] text-muted">
              Train {activeFold.inSample} · OOS {activeFold.oosWindow}
            </span>

            <dl className="bg-well border border-outline rounded-lg p-3 grid grid-cols-2 gap-y-1.5 font-mono text-[12px] tabular-nums">
              <dt className="text-muted">OOS Net Return</dt>
              <dd className="text-right text-positive">+${activeFold.oosNet.toLocaleString()}</dd>
              <dt className="text-muted">In-Sample Net</dt>
              <dd className="text-right text-desk-1">+${activeFold.isNet.toLocaleString()}</dd>
              <dt className="text-muted">SPY Benchmark</dt>
              <dd className="text-right text-desk-3">+${activeFold.spyNet.toLocaleString()}</dd>
              <dt className="text-muted">Fold Efficiency</dt>
              <dd className="text-right text-on-surface">{activeFold.efficiencyPct.toFixed(1)}%</dd>
              <dt className="text-muted">OOS Sharpe / DD</dt>
              <dd className="text-right text-on-surface">
                {activeFold.oosSharpe.toFixed(2)} /{' '}
                <span className="text-negative">{activeFold.maxDd.toFixed(2)}%</span>
              </dd>
            </dl>
          </article>
        </aside>
      </section>

      {/* Fold-Level Out-of-Sample Results Table */}
      <section className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-headline text-[16px] text-on-surface">
            Fold-Level Out-of-Sample Results
          </h2>
          <span className="font-mono text-[11px] text-muted">influences_execution: false</span>
        </div>
        <div className="overflow-x-auto bg-well border border-outline rounded-lg">
          <table className="w-full text-left border-collapse font-mono text-[12px] tabular-nums">
            <thead className="bg-surface-alt border-b border-outline text-[11px] font-body font-semibold text-muted">
              <tr>
                <th className="px-3.5 py-2.5">Fold</th>
                <th className="px-3.5 py-2.5">In-Sample Window</th>
                <th className="px-3.5 py-2.5">OOS Test Window</th>
                <th className="px-3.5 py-2.5 text-right">Trades</th>
                <th className="px-3.5 py-2.5 text-right">IS Net</th>
                <th className="px-3.5 py-2.5 text-right">OOS Net</th>
                <th className="px-3.5 py-2.5 text-right">SPY Bench</th>
                <th className="px-3.5 py-2.5 text-right">WFE</th>
                <th className="px-3.5 py-2.5 text-right">Sharpe</th>
                <th className="px-3.5 py-2.5 text-right">Max DD</th>
                <th className="px-3.5 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline">
              {summary.folds.map((f) => {
                const isSel = f.id === selectedFoldId;
                return (
                  <tr
                    key={f.id}
                    onClick={() => setSelectedFoldId(f.id)}
                    className={`cursor-pointer transition-colors ${
                      isSel ? 'bg-surface ring-1 ring-inset ring-primary/40' : 'hover:bg-surface-alt/60'
                    }`}
                  >
                    <td className="px-3.5 py-2.5 text-primary-active font-semibold">{f.label}</td>
                    <td className="px-3.5 py-2.5 text-on-surface whitespace-nowrap">{f.inSample}</td>
                    <td className="px-3.5 py-2.5 text-on-surface whitespace-nowrap">{f.oosWindow}</td>
                    <td className="px-3.5 py-2.5 text-right text-on-surface">{f.trades}</td>
                    <td className="px-3.5 py-2.5 text-right text-desk-1">+${f.isNet.toLocaleString()}</td>
                    <td className="px-3.5 py-2.5 text-right text-positive">+${f.oosNet.toLocaleString()}</td>
                    <td className="px-3.5 py-2.5 text-right text-desk-3">+${f.spyNet.toLocaleString()}</td>
                    <td className="px-3.5 py-2.5 text-right text-on-surface">{f.efficiencyPct.toFixed(1)}%</td>
                    <td className="px-3.5 py-2.5 text-right text-on-surface">{f.oosSharpe.toFixed(2)}</td>
                    <td className="px-3.5 py-2.5 text-right text-negative">{f.maxDd.toFixed(2)}%</td>
                    <td
                      className={`px-3.5 py-2.5 text-right whitespace-nowrap ${
                        f.status === 'Passed' ? 'text-positive' : 'text-warning'
                      }`}
                    >
                      {f.status}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
};
