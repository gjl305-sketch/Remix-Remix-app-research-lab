import React, { useMemo, useState } from 'react';
import {
  buildMacroShockMatrix,
  MACRO_SHOCK_PRESETS,
  type MacroStressCell,
  type PortfolioRangeKey,
  RATE_SHOCKS_BPS,
  type StressDeskScope,
  VOL_SHOCKS_PTS,
} from '../../lib/portfolioStress';

interface MacroShockStressMatrixProps {
  range: PortfolioRangeKey;
  ddLimitPct: number;
}

type CellDisplayMode = 'usd' | 'pct' | 'dd';

function formatSignedUsd(value: number): string {
  const abs = Math.abs(Math.round(value)).toLocaleString('en-US');
  if (Math.abs(value) < 0.5) return '$0';
  return value > 0 ? `+$${abs}` : `-$${abs}`;
}

function formatRateLabel(bps: number): string {
  if (bps === 0) return '0 bps (Base)';
  return `${bps > 0 ? '+' : ''}${bps} bps`;
}

function formatVolLabel(pts: number): string {
  if (pts === 0) return 'Base Vol';
  return `VIX ${pts > 0 ? '+' : ''}${pts}pt`;
}

function getStressCellClasses(severity: MacroStressCell['severity']): string {
  switch (severity) {
    case 'gain':
      return 'bg-positive/16 text-positive border-positive/35';
    case 'neutral':
      return 'bg-surface/65 text-on-surface border-outline';
    case 'elevated':
      return 'bg-warning/12 text-warning border-warning/35';
    case 'severe':
      return 'bg-warning/22 text-warning border-warning/60 font-semibold';
    case 'critical':
      return 'bg-negative/24 text-negative border-negative/60 font-semibold';
  }
}

const SCOPE_OPTIONS: { id: StressDeskScope; label: string }[] = [
  { id: 'combined', label: 'Combined ($300k)' },
  { id: 'desk-1', label: 'alpaca-1' },
  { id: 'desk-2', label: 'alpaca-2' },
  { id: 'desk-3', label: 'alpaca-3' },
];

export const MacroShockStressMatrix: React.FC<MacroShockStressMatrixProps> = ({
  range,
  ddLimitPct,
}) => {
  const [scope, setScope] = useState<StressDeskScope>('combined');
  const [displayMode, setDisplayMode] = useState<CellDisplayMode>('usd');
  // Default selection: Rate Surge (+150 bps / VIX +10pt) -> row 5, col 3
  const [selectedCoords, setSelectedCoords] = useState<[number, number]>([5, 3]);

  const stress = useMemo(
    () =>
      buildMacroShockMatrix({
        range,
        scope,
        ddLimitPct,
      }),
    [range, scope, ddLimitPct],
  );

  const activeCell = stress.rows[selectedCoords[0]][selectedCoords[1]];

  const handleSelectPreset = (rateShockBps: number, volShockPts: number) => {
    const rIdx = RATE_SHOCKS_BPS.indexOf(rateShockBps);
    const cIdx = VOL_SHOCKS_PTS.indexOf(volShockPts);
    if (rIdx >= 0 && cIdx >= 0) {
      setSelectedCoords([rIdx, cIdx]);
    }
  };

  const maxDeskAbsImpact = useMemo(
    () =>
      Math.max(
        500,
        ...activeCell.deskImpacts.map((d) => Math.abs(d.pnlUsd)),
      ),
    [activeCell],
  );

  const renderCellPrimaryValue = (cell: MacroStressCell): string => {
    if (displayMode === 'usd') return formatSignedUsd(cell.pnlUsd);
    if (displayMode === 'pct') {
      if (Math.abs(cell.pnlPct) < 0.005) return '0.00%';
      return `${cell.pnlPct > 0 ? '+' : ''}${cell.pnlPct.toFixed(2)}%`;
    }
    return `${cell.stressedDrawdownPct.toFixed(2)}%`;
  };

  return (
    <section className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3.5">
      {/* Header & Interactive Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-headline text-[17px] text-on-surface">
            Macro Shock Stress Test Matrix
          </h3>
          <p className="text-[12px] text-muted">
            Simultaneous interest rate (bps) &amp; volatility (VIX pts) stress surface · Click any scenario cell to inspect per-desk attribution
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Scope Selector */}
          <div
            className="inline-flex bg-well border border-outline rounded-lg p-0.5 text-[11px] font-semibold"
            role="group"
            aria-label="Macro stress desk scope"
          >
            {SCOPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={scope === opt.id}
                onClick={() => setScope(opt.id)}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  scope === opt.id
                    ? 'bg-surface text-primary-active border border-outline'
                    : 'text-muted hover:text-on-surface border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Display Metric Switcher */}
          <div
            className="inline-flex bg-well border border-outline rounded-lg p-0.5 text-[11px] font-mono"
            role="group"
            aria-label="Macro stress display metric"
          >
            {(
              [
                { id: 'usd', label: '$ Impact' },
                { id: 'pct', label: '% Equity' },
                { id: 'dd', label: 'Stressed DD' },
              ] as { id: CellDisplayMode; label: string }[]
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={displayMode === mode.id}
                onClick={() => setDisplayMode(mode.id)}
                className={`px-2.5 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  displayMode === mode.id
                    ? 'bg-surface text-on-surface border border-outline font-semibold'
                    : 'text-muted hover:text-on-surface border border-transparent'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Named Macro Scenario Quick-Selectors */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Macro shock presets">
          {MACRO_SHOCK_PRESETS.map((preset) => {
            const isActive =
              activeCell.rateShockBps === preset.rateShockBps &&
              activeCell.volShockPts === preset.volShockPts;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleSelectPreset(preset.rateShockBps, preset.volShockPts)}
                className={`px-2.5 py-1.5 rounded-md border text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-well border-primary text-primary-active'
                    : 'bg-well/60 border-outline text-muted hover:text-on-surface hover:border-outline-strong'
                }`}
              >
                {preset.label}{' '}
                <span className="font-mono font-normal opacity-80">
                  ({preset.rateShockBps > 0 ? '+' : ''}{preset.rateShockBps}bp / {preset.volShockPts > 0 ? '+' : ''}{preset.volShockPts}v)
                </span>
              </button>
            );
          })}
        </div>

        <span className="font-mono text-[11px] text-muted tabular-nums">
          DD Limit Breaches:{' '}
          <strong className={stress.breachCellCount > 0 ? 'text-warning' : 'text-positive'}>
            {stress.breachCellCount}/{stress.totalCellCount} scenarios
          </strong>{' '}
          (&lt; {ddLimitPct.toFixed(2)}%)
        </span>
      </div>

      {/* Main Split: 6x5 Stress Matrix Table + Selected Scenario Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 overflow-x-auto bg-well border border-outline rounded-lg p-3">
          <table
            className="w-full text-right border-separate border-spacing-1 font-mono text-[12px] tabular-nums"
            aria-label="Macro shock stress test matrix"
          >
            <thead>
              <tr className="text-[11px] text-muted">
                <th className="px-2.5 py-2 text-left font-body font-semibold whitespace-nowrap">
                  Rate Shock (bps) \ Volatility
                </th>
                {stress.volShocksPts.map((vPt) => (
                  <th
                    key={vPt}
                    className={`px-2.5 py-2 text-center whitespace-nowrap ${
                      vPt === 0 ? 'text-primary-active font-semibold' : 'text-on-surface'
                    }`}
                  >
                    <span className="block">{formatVolLabel(vPt)}</span>
                    <span className="block text-[10px] font-body font-normal text-muted">
                      {vPt === -5
                        ? 'Compression'
                        : vPt === 0
                          ? 'Unchanged'
                          : vPt === 5
                            ? 'Elevated'
                            : vPt === 10
                              ? 'Stress'
                              : 'Crisis'}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stress.rows.map((rowCells, ri) => {
                const rateBps = stress.rateShocksBps[ri];
                const isBaseRow = rateBps === 0;
                return (
                  <tr key={rateBps}>
                    <th
                      className={`px-2.5 py-2 text-left whitespace-nowrap ${
                        isBaseRow ? 'text-primary-active font-semibold' : 'text-on-surface font-medium'
                      }`}
                    >
                      {formatRateLabel(rateBps)}
                    </th>
                    {rowCells.map((cell, ci) => {
                      const isSelected = selectedCoords[0] === ri && selectedCoords[1] === ci;
                      const isBaseCell = rateBps === 0 && cell.volShockPts === 0;
                      return (
                        <td key={`${rateBps}-${cell.volShockPts}`} className="p-0">
                          <button
                            type="button"
                            onClick={() => setSelectedCoords([ri, ci])}
                            aria-label={`Rate ${formatRateLabel(rateBps)}, ${formatVolLabel(cell.volShockPts)}, impact ${formatSignedUsd(cell.pnlUsd)}, stressed drawdown ${cell.stressedDrawdownPct.toFixed(2)}%${cell.breachesDdLimit ? ', breaches drawdown limit' : ''}`}
                            aria-pressed={isSelected}
                            className={`w-full min-h-[44px] px-2 py-1.5 rounded-md border flex flex-col items-end justify-center cursor-pointer transition-colors ${getStressCellClasses(
                              cell.severity,
                            )} ${
                              isSelected
                                ? 'ring-2 ring-primary-active'
                                : isBaseCell
                                  ? 'ring-1 ring-primary/50'
                                  : 'hover:border-primary/70'
                            }`}
                          >
                            <span className="text-[12px] leading-tight whitespace-nowrap">
                              {renderCellPrimaryValue(cell)}
                            </span>
                            <span className="text-[9.5px] opacity-80 leading-tight whitespace-nowrap">
                              {isBaseCell
                                ? 'BASE'
                                : cell.breachesDdLimit
                                  ? 'DD LIMIT'
                                  : `${cell.pnlPct > 0 ? '+' : ''}${cell.pnlPct.toFixed(1)}%`}
                            </span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Selected Scenario Attribution Panel */}
        <aside className="lg:col-span-4 bg-well border border-outline rounded-lg p-3.5 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2 border-b border-outline pb-2.5">
            <div>
              <span className="block text-[11px] font-semibold text-primary">
                Active Stress Scenario
              </span>
              <h4 className="font-mono text-[14px] font-semibold text-on-surface mt-0.5">
                {formatRateLabel(activeCell.rateShockBps)} · {formatVolLabel(activeCell.volShockPts)}
              </h4>
            </div>
            <span
              className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
                activeCell.breachesDdLimit
                  ? 'text-negative'
                  : activeCell.pnlUsd >= 0
                    ? 'text-positive'
                    : 'text-warning'
              }`}
            >
              {activeCell.breachesDdLimit ? 'DD Breach' : activeCell.pnlUsd >= 0 ? 'Resilient' : 'Within Limit'}
            </span>
          </div>

          {/* Scenario KPI Grid */}
          <dl className="grid grid-cols-2 gap-2 font-mono text-[12px] tabular-nums">
            <div className="bg-surface border border-outline rounded-md p-2.5">
              <dt className="text-[10.5px] font-body text-muted">Scoped P&amp;L Shock</dt>
              <dd
                className={`text-[15px] font-semibold mt-0.5 ${
                  activeCell.pnlUsd > 0
                    ? 'text-positive'
                    : activeCell.pnlUsd < 0
                      ? 'text-negative'
                      : 'text-on-surface'
                }`}
              >
                {formatSignedUsd(activeCell.pnlUsd)}
              </dd>
              <span className="text-[10.5px] text-muted">
                {activeCell.pnlPct > 0 ? '+' : ''}
                {activeCell.pnlPct.toFixed(2)}% of ${(stress.scopeCapitalUsd / 1000).toFixed(0)}k
              </span>
            </div>

            <div className="bg-surface border border-outline rounded-md p-2.5">
              <dt className="text-[10.5px] font-body text-muted">Stressed Max DD</dt>
              <dd
                className={`text-[15px] font-semibold mt-0.5 ${
                  activeCell.breachesDdLimit ? 'text-negative' : 'text-warning'
                }`}
              >
                {activeCell.stressedDrawdownPct.toFixed(2)}%
              </dd>
              <span className="text-[10.5px] text-muted">
                Limit {ddLimitPct.toFixed(2)}%
              </span>
            </div>

            <div className="col-span-2 bg-surface border border-outline rounded-md px-3 py-2 flex items-center justify-between">
              <dt className="text-[11px] font-body text-muted">Stressed 1-Day VaR (95%)</dt>
              <dd className="text-[13px] font-semibold text-warning">
                {formatSignedUsd(activeCell.stressedDailyVarUsd)}
              </dd>
            </div>
          </dl>

          {/* Per-Desk P&L Attribution */}
          <div className="flex flex-col gap-2 pt-1 border-t border-outline">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-on-surface">Per-Desk Shock Attribution</span>
              <span className="font-mono text-muted">$100k / desk</span>
            </div>

            {activeCell.deskImpacts.map((d) => {
              const barPct = Math.min(100, Math.round((Math.abs(d.pnlUsd) / maxDeskAbsImpact) * 100));
              const isHighlighted = scope === 'combined' || scope === d.deskId;
              return (
                <div
                  key={d.deskId}
                  className={`flex flex-col gap-1 transition-opacity ${
                    isHighlighted ? 'opacity-100' : 'opacity-45'
                  }`}
                >
                  <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                    <span className="text-on-surface">
                      {d.label}{' '}
                      <span className="font-body text-muted">· {d.strategy}</span>
                    </span>
                    <span className={d.pnlUsd >= 0 ? 'text-positive' : 'text-negative'}>
                      {formatSignedUsd(d.pnlUsd)} ({d.pnlPct > 0 ? '+' : ''}
                      {d.pnlPct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-surface overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        d.pnlUsd >= 0 ? 'bg-positive/75' : 'bg-negative/75'
                      }`}
                      style={{ width: `${Math.max(2, barPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Extreme Tail Summary */}
          <div className="pt-2 border-t border-outline flex items-center justify-between font-mono text-[11px] tabular-nums text-muted">
            <span>
              Worst Tail:{' '}
              <strong className="text-negative">
                {formatSignedUsd(stress.worstCaseCell.pnlUsd)}
              </strong>
            </span>
            <span>
              Best Relief:{' '}
              <strong className="text-positive">
                {formatSignedUsd(stress.bestCaseCell.pnlUsd)}
              </strong>
            </span>
          </div>
        </aside>
      </div>
    </section>
  );
};
