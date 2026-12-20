import React, { useMemo, useState } from 'react';
import {
  buildPearsonCorrelationMatrix,
  type PearsonPairMetrics,
  type PortfolioRangeKey,
} from '../../lib/portfolioStress';

interface PearsonCorrelationHeatmapProps {
  range: PortfolioRangeKey;
  corrCeiling: number;
  grossExp: string;
  netBeta: string;
  dailyVar: string;
}

function getHeatmapCellStyle(r: number, isDiagonal: boolean, breached: boolean): string {
  if (isDiagonal) {
    return 'bg-surface-alt text-muted border-outline';
  }
  if (breached) {
    if (r >= 0.65) {
      return 'bg-negative/25 text-negative border-negative/60 font-semibold';
    }
    return 'bg-warning/20 text-warning border-warning/60 font-semibold';
  }
  if (r >= 0.35) {
    return 'bg-warning/14 text-warning border-warning/40';
  }
  if (r >= 0.15) {
    return 'bg-primary/14 text-on-surface border-primary/30';
  }
  if (r <= -0.25) {
    return 'bg-positive/26 text-positive border-positive/55 font-semibold';
  }
  if (r <= -0.05) {
    return 'bg-positive/16 text-positive border-positive/40';
  }
  return 'bg-surface/60 text-on-surface border-outline';
}

export const PearsonCorrelationHeatmap: React.FC<PearsonCorrelationHeatmapProps> = ({
  range,
  corrCeiling,
  grossExp,
  netBeta,
  dailyVar,
}) => {
  const [includeSpy, setIncludeSpy] = useState(false);
  const [selectedPair, setSelectedPair] = useState<[number, number]>([0, 2]);

  const corrData = useMemo(
    () =>
      buildPearsonCorrelationMatrix({
        range,
        includeSpy,
        corrCeiling,
      }),
    [range, includeSpy, corrCeiling],
  );

  const safeRow = Math.min(selectedPair[0], corrData.streams.length - 1);
  const safeCol = Math.min(selectedPair[1], corrData.streams.length - 1);
  const activePair: PearsonPairMetrics = corrData.pairs[safeRow][safeCol];

  return (
    <article className="lg:col-span-5 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
      {/* Header + Stream Scope Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-headline text-[16px] text-on-surface">
            Pearson Correlation Heatmap
          </h3>
          <p className="text-[11px] text-muted font-mono tabular-nums">
            n = {corrData.sampleCount} P&amp;L periods · Ceiling &gt; {corrCeiling.toFixed(2)}
          </p>
        </div>

        <div
          className="inline-flex bg-well border border-outline rounded-lg p-0.5 text-[11px] font-semibold"
          role="group"
          aria-label="Correlation stream scope"
        >
          <button
            type="button"
            aria-pressed={!includeSpy}
            onClick={() => {
              setIncludeSpy(false);
              setSelectedPair((prev) => [Math.min(prev[0], 2), Math.min(prev[1], 2)]);
            }}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
              !includeSpy
                ? 'bg-surface text-primary-active border border-outline'
                : 'text-muted hover:text-on-surface border border-transparent'
            }`}
          >
            3 Desks
          </button>
          <button
            type="button"
            aria-pressed={includeSpy}
            onClick={() => setIncludeSpy(true)}
            className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
              includeSpy
                ? 'bg-surface text-primary-active border border-outline'
                : 'text-muted hover:text-on-surface border border-transparent'
            }`}
          >
            + SPY
          </button>
        </div>
      </div>

      {/* Heatmap Matrix */}
      <div className="overflow-x-auto bg-well border border-outline rounded-lg p-3 flex flex-col gap-2.5">
        <table
          className="w-full text-center border-separate border-spacing-1 font-mono text-[12px] tabular-nums"
          aria-label="Multi-desk Pearson correlation matrix heatmap"
        >
          <thead>
            <tr className="text-[11px] text-muted">
              <th className="p-1.5 text-left font-body font-semibold">Stream</th>
              {corrData.streams.map((stream) => (
                <th key={stream.id} className={`p-1.5 font-semibold whitespace-nowrap ${stream.colorClass}`}>
                  {stream.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {corrData.streams.map((rowStream, ri) => (
              <tr key={rowStream.id}>
                <th className={`p-1.5 text-left whitespace-nowrap ${rowStream.colorClass}`}>
                  <span className="block text-[12px]">{rowStream.label}</span>
                  <span className="block text-[10px] font-body text-muted font-normal">
                    {rowStream.strategy}
                  </span>
                </th>
                {corrData.pairs[ri].map((pair, ci) => {
                  const isDiag = ri === ci;
                  const isSelected = ri === safeRow && ci === safeCol;
                  const styleClass = getHeatmapCellStyle(pair.r, isDiag, pair.breachedCeiling);

                  return (
                    <td key={`${rowStream.id}-${pair.colId}`} className="p-0">
                      <button
                        type="button"
                        onClick={() => setSelectedPair([ri, ci])}
                        aria-label={`${pair.rowLabel} vs ${pair.colLabel} Pearson r ${pair.r >= 0 ? '+' : ''}${pair.r.toFixed(2)}, R squared ${pair.rSquared.toFixed(2)}${pair.breachedCeiling ? ', exceeds alert ceiling' : ''}`}
                        aria-pressed={isSelected}
                        className={`w-full min-h-[44px] px-2 py-1.5 rounded-md border flex flex-col items-center justify-center cursor-pointer transition-colors ${styleClass} ${
                          isSelected ? 'ring-2 ring-primary-active' : 'hover:border-primary/70'
                        }`}
                      >
                        <span className="text-[12px] leading-tight">
                          {isDiag ? '1.00' : `${pair.r >= 0 ? '+' : ''}${pair.r.toFixed(2)}`}
                        </span>
                        {!isDiag && (
                          <span className="text-[9.5px] opacity-80 leading-tight">
                            {pair.breachedCeiling
                              ? 'ALERT'
                              : pair.r <= -0.05
                                ? 'HEDGE'
                                : `R² ${(pair.rSquared * 100).toFixed(0)}%`}
                          </span>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {/* Diverging Color Scale Bar */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline text-[10px] font-mono text-muted">
          <span className="text-positive">-1.00 Hedge</span>
          <div className="flex-1 h-1.5 rounded-full overflow-hidden flex border border-outline/60" aria-hidden="true">
            <span className="flex-1 bg-positive/55" />
            <span className="flex-1 bg-positive/25" />
            <span className="flex-1 bg-surface-alt" />
            <span className="flex-1 bg-warning/35" />
            <span className="flex-1 bg-negative/55" />
          </div>
          <span className="text-negative">+1.00 Crowded</span>
        </div>
      </div>

      {/* Interactive Pair Inspector */}
      <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-[12px] font-semibold text-on-surface">
            {activePair.rowLabel} × {activePair.colLabel}
          </span>
          <span
            className={`font-mono text-[11px] font-semibold ${
              activePair.breachedCeiling
                ? 'text-warning'
                : activePair.r <= -0.15
                  ? 'text-positive'
                  : 'text-muted'
            }`}
          >
            {activePair.breachedCeiling ? 'Exceeds Ceiling' : activePair.strengthLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted">
          <span>
            r ={' '}
            <strong className="text-on-surface">
              {activePair.r >= 0 ? '+' : ''}
              {activePair.r.toFixed(2)}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            R² = <strong className="text-on-surface">{(activePair.rSquared * 100).toFixed(1)}%</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Cov = <strong className="text-on-surface">{activePair.covariance.toFixed(3)}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Avg Off-Diag <strong className="text-on-surface">{corrData.avgOffDiagonalR >= 0 ? '+' : ''}{corrData.avgOffDiagonalR.toFixed(2)}</strong>
          </span>
        </div>

        <p className="text-[11px] text-muted leading-snug">{activePair.diversificationNote}</p>
      </div>

      {/* Baseline Book Exposure Strip */}
      <div className="grid grid-cols-3 gap-2 font-mono text-[12px] tabular-nums mt-auto">
        <div className="bg-well border border-outline rounded-lg p-2.5">
          <span className="block text-[11px] font-body text-muted">Gross Exp</span>
          <span className="text-[15px] text-on-surface">{grossExp}</span>
        </div>
        <div className="bg-well border border-outline rounded-lg p-2.5">
          <span className="block text-[11px] font-body text-muted">Net Beta</span>
          <span className="text-[15px] text-on-surface">{netBeta}</span>
        </div>
        <div className="bg-well border border-outline rounded-lg p-2.5">
          <span className="block text-[11px] font-body text-muted">Daily VaR</span>
          <span className="text-[15px] text-warning">{dailyVar}</span>
        </div>
      </div>
    </article>
  );
};
