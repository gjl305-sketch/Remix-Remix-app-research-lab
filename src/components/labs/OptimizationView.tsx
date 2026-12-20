import React, { useMemo, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  OPTIMIZATION_FIBS,
  OPTIMIZATION_MATRIX,
  OPTIMIZATION_TRAILS,
  OptCell,
} from '../../data/fixtures';

type MetricKey = 'sharpe' | 'mar' | 'netProfit';

export const OptimizationView: React.FC = () => {
  const [metric, setMetric] = useState<MetricKey>('sharpe');
  const [selectedCell, setSelectedCell] = useState<OptCell>(
    OPTIMIZATION_MATRIX.find((c) => c.trail === '10%' && c.fib === '0.618')!
  );

  const formatMetric = (cell: OptCell) => {
    if (metric === 'sharpe') return cell.sharpe.toFixed(2);
    if (metric === 'mar') return cell.mar.toFixed(2);
    return `$${cell.netProfit.toLocaleString()}`;
  };

  const metricLabel =
    metric === 'sharpe' ? 'Sharpe Ratio' : metric === 'mar' ? 'MAR Ratio' : 'Net Profit ($)';

  const topSets = useMemo(() => {
    return [...OPTIMIZATION_MATRIX]
      .filter((c) => c.n >= 25)
      .sort((a, b) => b[metric] - a[metric])
      .slice(0, 5);
  }, [metric]);

  const cellStyle = (cell: OptCell) => {
    const isSel = cell.trail === selectedCell.trail && cell.fib === selectedCell.fib;
    const isPeak = cell.trail === '10%' && cell.fib === '0.618';
    const val = cell.sharpe;
    if (isSel) return 'bg-surface border-2 border-primary-active text-primary-active';
    if (isPeak) return 'bg-surface border border-primary text-primary-active';
    if (val >= 1.4) return 'bg-surface border border-positive text-positive';
    if (val < 0.7) return 'bg-surface-alt border border-negative/60 text-negative';
    if (cell.n < 25) return 'bg-surface-alt border border-outline text-warning';
    return 'bg-surface-alt border border-outline text-on-surface';
  };

  return (
    <main className="flex-1 p-4 md:p-5 flex flex-col gap-4 max-w-[1440px] w-full mx-auto">
      <div role="alert" className="bg-well border border-warning rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-warning shrink-0" aria-hidden="true" />
          <span className="text-[13px] text-on-surface">
            Robustness Warning: Cells with N &lt; 25 samples are flagged for overfitting risk. No parameter auto-activation.
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted">influences_execution: false</span>
      </div>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-8 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-headline text-[18px] text-on-surface">
                Trail Stop (%) × Fib Retracement Heatmap
              </h2>
              <p className="text-[12px] text-muted">
                Click any cell to inspect sample count, drawdown, and OOS stability.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="opt-metric" className="text-[11px] font-semibold text-muted">
                Metric
              </label>
              <select
                id="opt-metric"
                value={metric}
                onChange={(e) => setMetric(e.target.value as MetricKey)}
                className="min-h-[40px] rounded bg-well border border-outline text-on-surface text-[13px] px-3"
              >
                <option value="sharpe">Sharpe Ratio</option>
                <option value="mar">MAR Ratio</option>
                <option value="netProfit">Net Profit ($)</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto bg-well border border-outline rounded-lg p-3">
            <table className="w-full border-collapse font-mono text-[12px] tabular-nums text-center">
              <thead>
                <tr className="text-muted">
                  <th className="p-2 text-left text-[11px]">Trail \ Fib</th>
                  {OPTIMIZATION_FIBS.map((f) => (
                    <th key={f} className="p-2 text-[11px]">{f}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {OPTIMIZATION_TRAILS.map((trail) => (
                  <tr key={trail}>
                    <th
                      className={`p-2 text-left text-[12px] whitespace-nowrap ${
                        trail === '10%' ? 'text-primary-active' : 'text-muted'
                      }`}
                    >
                      {trail}
                    </th>
                    {OPTIMIZATION_FIBS.map((fib) => {
                      const cell = OPTIMIZATION_MATRIX.find(
                        (c) => c.trail === trail && c.fib === fib
                      )!;
                      return (
                        <td key={fib} className="p-1">
                          <button
                            type="button"
                            onClick={() => setSelectedCell(cell)}
                            className={`w-full min-h-[44px] rounded transition-colors cursor-pointer ${cellStyle(cell)}`}
                          >
                            {formatMetric(cell)}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-well border border-outline rounded-lg p-3 font-mono text-[12px] text-primary-active tabular-nums flex flex-wrap items-center justify-between gap-2">
            <span>
              Selected: {selectedCell.trail} × {selectedCell.fib} · {metricLabel} {formatMetric(selectedCell)} · N={selectedCell.n} · DD {selectedCell.dd}%
            </span>
            <span className={selectedCell.n < 25 ? 'text-warning' : 'text-positive'}>
              {selectedCell.n < 25 ? 'Low N (Overfit Risk)' : selectedCell.note ?? 'Robust Sample'}
            </span>
          </div>
        </article>

        <aside className="lg:col-span-4 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <h2 className="font-headline text-[16px] text-on-surface">Top Ranked Sets (N ≥ 25)</h2>
          <div className="overflow-x-auto bg-well border border-outline rounded-lg">
            <table className="w-full text-left border-collapse font-mono text-[12px] tabular-nums">
              <thead className="bg-surface-alt border-b border-outline text-muted text-[11px]">
                <tr>
                  <th className="px-3 py-2">Params</th>
                  <th className="px-3 py-2 text-right">N</th>
                  <th className="px-3 py-2 text-right">{metric === 'netProfit' ? 'Net' : metric.toUpperCase()}</th>
                  <th className="px-3 py-2 text-right">DD</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {topSets.map((row) => {
                  const isSel = row.trail === selectedCell.trail && row.fib === selectedCell.fib;
                  return (
                    <tr
                      key={`${row.trail}-${row.fib}`}
                      onClick={() => setSelectedCell(row)}
                      className={`cursor-pointer ${isSel ? 'bg-surface' : 'hover:bg-surface-alt/60'}`}
                    >
                      <td className="px-3 py-2.5 text-primary-active">
                        {row.trail.replace(' (Orig)', '')} / {row.fib}
                      </td>
                      <td className="px-3 py-2.5 text-right">{row.n}</td>
                      <td className="px-3 py-2.5 text-right text-positive">{formatMetric(row)}</td>
                      <td className="px-3 py-2.5 text-right text-negative">{row.dd}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[12px] text-muted leading-relaxed">
            Broad 1.54–1.84 plateau around 8–10% trail and 0.500–0.618 Fib suggests low parameter fragility.
          </p>
        </aside>
      </section>
    </main>
  );
};
