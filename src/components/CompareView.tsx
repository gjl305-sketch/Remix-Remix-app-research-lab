import React, { useMemo, useState } from 'react';
import { TRADE_KNOWLEDGE_ITEMS } from '../data/fixtures';
import {
  buildParameterSweepStudy,
  evaluatePairedExperienceStudy,
  runScenarioStressEngine,
  type PairedArmObservation,
  type SweepCell,
} from '../lib/backtestEngine';
import { LabView } from '../types/lab';

interface CompareViewProps {
  onNavigate: (view: LabView) => void;
}

const EXPERIENCE_OBSERVATIONS: PairedArmObservation[] = [
  ...Array.from({ length: 22 }, (_, i) => ({
    pairId: `pair-${i + 1}`,
    deskId: (i % 3 === 0 ? 'alpaca-1' : i % 3 === 1 ? 'alpaca-2' : 'alpaca-3') as 'alpaca-1' | 'alpaca-2' | 'alpaca-3',
    packetId: `pkt-${100 + i}`,
    modelRouteOff: 'approved_snapshot',
    modelRouteOn: 'approved_snapshot',
    decisionTimeEt: `10:${String(10 + (i % 40)).padStart(2, '0')}`,
    actionOff: (i % 4 === 0 ? 'buy' : 'hold') as 'buy' | 'hold',
    actionOn: (i % 4 === 0 && i < 16 ? 'flat' : 'hold') as 'flat' | 'hold',
    outcomeOffUsd: i % 4 === 0 ? -42 : 28,
    outcomeOnUsd: i % 4 === 0 && i < 16 ? 0 : 34,
  })),
  // Explicit exclusion cases so exclusion accounting is transparent
  {
    pairId: 'pair-23-dup',
    deskId: 'alpaca-1',
    packetId: 'pkt-100',
    modelRouteOff: 'approved_snapshot',
    modelRouteOn: 'approved_snapshot',
    decisionTimeEt: '10:10',
    actionOff: 'buy',
    actionOn: 'flat',
    outcomeOffUsd: -42,
    outcomeOnUsd: 0,
  },
  {
    pairId: 'pair-24-route',
    deskId: 'alpaca-2',
    packetId: 'pkt-204',
    modelRouteOff: 'approved_snapshot',
    modelRouteOn: 'deterministic_drift',
    decisionTimeEt: '11:20',
    actionOff: 'buy',
    actionOn: 'buy',
    outcomeOffUsd: 18,
    outcomeOnUsd: 14,
  },
  {
    pairId: 'pair-25-missing',
    deskId: 'alpaca-3',
    packetId: 'pkt-312',
    modelRouteOff: 'approved_snapshot',
    modelRouteOn: 'approved_snapshot',
    decisionTimeEt: '13:18',
    actionOff: 'buy',
    actionOn: 'flat',
    outcomeOffUsd: null,
    outcomeOnUsd: 0,
  },
];

export const CompareView: React.FC<CompareViewProps> = ({ onNavigate }) => {
  const [selectedTradeId, setSelectedTradeId] = useState(TRADE_KNOWLEDGE_ITEMS[0].id);
  const [selectedTrailLabel, setSelectedTrailLabel] = useState<string | null>(null);
  const [studyTab, setStudyTab] = useState<'experience' | 'sweep' | 'risk'>('experience');
  const [showTableAlt, setShowTableAlt] = useState(false);

  // Parameter Sweep state
  const sweepData = useMemo(() => buildParameterSweepStudy(), []);
  const [selectedSweepCell, setSelectedSweepCell] = useState<SweepCell>(sweepData.cells[6]);

  // Scenario Risk interactive stress controls
  const [widerSpreadBps, setWiderSpreadBps] = useState(5);
  const [openingGapPct, setOpeningGapPct] = useState(0.5);
  const [correlatedDeclinePct, setCorrelatedDeclinePct] = useState(1.5);
  const [costStressMultiplier, setCostStressMultiplier] = useState(1.5);
  const [lossThresholdPct, setLossThresholdPct] = useState(-5);
  const [scenarioSeed, setScenarioSeed] = useState(42);

  const experienceSummary = useMemo(
    () => evaluatePairedExperienceStudy(EXPERIENCE_OBSERVATIONS),
    []
  );

  const scenarioResult = useMemo(
    () =>
      runScenarioStressEngine({
        seed: scenarioSeed,
        paths: 1000,
        horizonDays: 20,
        widerSpreadBps,
        openingGapPct,
        correlatedDeclinePct,
        costStressMultiplier,
        lossThresholdPct,
      }),
    [scenarioSeed, widerSpreadBps, openingGapPct, correlatedDeclinePct, costStressMultiplier, lossThresholdPct]
  );

  const trade =
    TRADE_KNOWLEDGE_ITEMS.find((t) => t.id === selectedTradeId) ?? TRADE_KNOWLEDGE_ITEMS[0];

  const chartXs = [20, 140, 260, 380, 520, 680];
  const polylinePoints = trade.chartSeries.map((y, i) => `${chartXs[i]},${y}`).join(' ');

  return (
    <main className="flex-1 p-4 md:p-5 flex flex-col gap-5 max-w-[1440px] w-full mx-auto">
      {/* Trade Knowledge + Replay With One Change */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-7 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[18px] text-on-surface">
                Trade Knowledge · {trade.symbol} ({trade.desk} · {trade.timeEt})
              </h2>
              <p className="text-[12px] text-muted">
                Full lifecycle split between known-at-entry and post-exit outcomes.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex bg-well border border-outline rounded p-0.5 gap-0.5">
                {TRADE_KNOWLEDGE_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedTradeId(item.id);
                      setSelectedTrailLabel(null);
                    }}
                    className={`px-2.5 py-1 rounded font-mono text-[11px] cursor-pointer transition-colors ${
                      item.id === selectedTradeId
                        ? 'bg-surface text-primary-active'
                        : 'text-muted hover:text-on-surface'
                    }`}
                  >
                    {item.symbol}
                  </button>
                ))}
              </div>
              <span className="font-mono text-[12px] text-positive tabular-nums whitespace-nowrap">
                +${trade.realizedUsd.toLocaleString()}.00 Realized
              </span>
            </div>
          </div>

          {/* 5-Stage Lifecycle */}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {[
              { title: '1. Observed', value: trade.observed, accent: 'text-primary' },
              { title: '2. Assessment', value: trade.assessment, accent: 'text-primary' },
              { title: '3. Risk', value: trade.risk, accent: 'text-primary' },
              { title: '4. Fills', value: trade.fills, accent: 'text-primary' },
              { title: '5. Outcome', value: trade.outcome, accent: 'text-muted' },
            ].map((stage, i) => (
              <div key={stage.title} className="bg-well border border-outline rounded-lg p-2.5">
                <span className={`text-[11px] font-semibold block ${stage.accent}`}>
                  {stage.title}
                </span>
                <span
                  className={`text-[12px] mt-1 block ${
                    i === 4 ? 'font-mono text-positive tabular-nums' : 'text-on-surface'
                  }`}
                >
                  {stage.value}
                </span>
              </div>
            ))}
          </div>

          {/* Overlaid Exit Chart */}
          <div className="bg-well border border-outline rounded-lg p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[12px] font-semibold text-muted">
                Original Exit (8% Trail) vs Hypothetical Trailing Stops
              </span>
              <span className="font-mono text-[11px] text-muted tabular-nums">
                {trade.horizons}
              </span>
            </div>
            <svg
              viewBox="0 0 700 120"
              className="w-full h-[120px]"
              role="img"
              aria-label={`${trade.symbol} exit comparison chart`}
            >
              <line x1={20} y1={100} x2={680} y2={100} stroke="var(--color-chart-grid)" strokeWidth={1} />
              <polyline
                fill="none"
                stroke="var(--color-muted)"
                strokeWidth={2}
                points={polylinePoints}
              />
              <circle
                cx={chartXs[trade.origExitIndex]}
                cy={trade.chartSeries[trade.origExitIndex]}
                r={5.5}
                fill="var(--color-desk-1)"
              />
              <text
                x={chartXs[trade.origExitIndex] + 10}
                y={trade.chartSeries[trade.origExitIndex] + 4}
                fill="var(--color-desk-1)"
                fontFamily="JetBrains Mono"
                fontSize={11}
              >
                {trade.origLabel}
              </text>
              {trade.bestExitIndex !== trade.origExitIndex && (
                <>
                  <circle
                    cx={chartXs[trade.bestExitIndex]}
                    cy={trade.chartSeries[trade.bestExitIndex]}
                    r={5.5}
                    fill="var(--color-primary-active)"
                  />
                  <text
                    x={chartXs[trade.bestExitIndex] + 10}
                    y={trade.chartSeries[trade.bestExitIndex] + 4}
                    fill="var(--color-primary-active)"
                    fontFamily="JetBrains Mono"
                    fontSize={11}
                  >
                    {trade.bestLabel}
                  </text>
                </>
              )}
            </svg>
          </div>
        </article>

        {/* Replay With One Change */}
        <aside className="lg:col-span-5 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-[16px] text-on-surface">Replay With One Change</h2>
            <span className="text-[11px] font-semibold text-warning font-mono">Hypothetical</span>
          </div>
          <div className="overflow-x-auto bg-well border border-outline rounded-lg">
            <table className="w-full text-left border-collapse font-mono text-[12px] tabular-nums">
              <thead className="bg-surface-alt border-b border-outline text-muted">
                <tr>
                  <th className="px-3 py-2">Trail Stop</th>
                  <th className="px-3 py-2 text-right">Outcome</th>
                  <th className="px-3 py-2 text-right">MFE / MAE</th>
                  <th className="px-3 py-2 text-right">Capture</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                {trade.variants.map((v) => {
                  const selected = selectedTrailLabel === v.label;
                  return (
                    <tr
                      key={v.label}
                      onClick={() => setSelectedTrailLabel(v.label)}
                      className={`cursor-pointer transition-colors ${
                        selected
                          ? 'bg-surface ring-1 ring-inset ring-primary'
                          : v.isOriginal
                            ? 'bg-surface-alt'
                            : 'hover:bg-surface-alt/60'
                      }`}
                    >
                      <td
                        className={`px-3 py-2.5 ${
                          v.isOriginal
                            ? 'text-desk-1'
                            : v.capturePct >= 84
                              ? 'text-primary-active'
                              : 'text-on-surface'
                        }`}
                      >
                        {v.label}
                      </td>
                      <td className="px-3 py-2.5 text-right text-positive">+${v.outcomeUsd}</td>
                      <td className="px-3 py-2.5 text-right text-muted">
                        {v.mfe} / {v.mae}
                      </td>
                      <td className="px-3 py-2.5 text-right text-on-surface">{v.capturePct}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-[12px] text-muted">
            {selectedTrailLabel
              ? `Selected variant: ${selectedTrailLabel}. Single-variable counterfactual on locked entry, sizing, and price tape.`
              : 'Click any trailing-stop row to compare counterfactual capture efficiency. Original entry & capital stay locked.'}
          </p>
          <div className="mt-auto flex gap-2 pt-2 border-t border-outline">
            <button
              type="button"
              onClick={() => onNavigate('optimization')}
              className="flex-1 min-h-[40px] px-3 rounded bg-surface-alt border border-outline-strong text-[12px] font-semibold text-on-surface hover:border-primary cursor-pointer"
            >
              Open Full Heatmap
            </button>
            <button
              type="button"
              onClick={() => onNavigate('monte-carlo')}
              className="flex-1 min-h-[40px] px-3 rounded bg-surface-alt border border-outline-strong text-[12px] font-semibold text-on-surface hover:border-primary cursor-pointer"
            >
              Monte Carlo Check
            </button>
          </div>
        </aside>
      </section>

      {/* Model Studies & Research Studies */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <article className="lg:col-span-4 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-[16px] text-on-surface">
              Model Studies (Matched N=42)
            </h2>
            <span className="text-[12px] text-muted">No auto-activation</span>
          </div>
          <div className="overflow-x-auto bg-well border border-outline rounded-lg">
            <table className="w-full text-left border-collapse font-mono text-[12px] tabular-nums">
              <thead className="bg-surface-alt border-b border-outline text-muted">
                <tr>
                  <th className="px-3 py-2">Variant</th>
                  <th className="px-3 py-2 text-right">N</th>
                  <th className="px-3 py-2 text-right">RMSE</th>
                  <th className="px-3 py-2 text-right">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline">
                <tr>
                  <td className="px-3 py-2 text-on-surface">Baseline</td>
                  <td className="px-3 py-2 text-right">42</td>
                  <td className="px-3 py-2 text-right">0.48</td>
                  <td className="px-3 py-2 text-right text-positive">+$1,120</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 text-on-surface">Fibonacci Alone</td>
                  <td className="px-3 py-2 text-right">42</td>
                  <td className="px-3 py-2 text-right">0.41</td>
                  <td className="px-3 py-2 text-right text-positive">+$1,890</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 text-on-surface">TimesFM Alone</td>
                  <td className="px-3 py-2 text-right text-warning">N/A</td>
                  <td className="px-3 py-2 text-right text-muted">N/A</td>
                  <td className="px-3 py-2 text-right text-muted">N/A</td>
                </tr>
                <tr className="bg-surface">
                  <td className="px-3 py-2 text-primary-active">Fib + Drift</td>
                  <td className="px-3 py-2 text-right">42</td>
                  <td className="px-3 py-2 text-right">0.34</td>
                  <td className="px-3 py-2 text-right text-positive">+$2,410</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="bg-well border border-outline rounded-lg p-3 text-[12px] text-muted">
            TimesFM offline backend is currently unavailable on this host (shown as N/A). Forward Shadow (Frozen Dec 01, 2026) remains strictly read-only.
          </div>
        </article>

        <article className="lg:col-span-8 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] text-on-surface">Research Studies</h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowTableAlt((v) => !v)}
                className="min-h-[34px] px-2.5 rounded bg-well border border-outline text-[11px] font-semibold text-muted hover:text-on-surface cursor-pointer"
              >
                {showTableAlt ? 'Visual View' : 'Table View'}
              </button>
              <div className="inline-flex bg-well p-1 rounded border border-outline" role="tablist" aria-label="Research study views">
                {[
                  { id: 'experience', label: 'Experience' },
                  { id: 'sweep', label: 'Parameter Sweep' },
                  { id: 'risk', label: 'Scenario Risk' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={studyTab === t.id}
                    onClick={() => setStudyTab(t.id as 'experience' | 'sweep' | 'risk')}
                    className={`min-h-[34px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
                      studyTab === t.id
                        ? 'bg-surface text-primary-active'
                        : 'text-muted hover:text-on-surface'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Study 1: Experience Effect (TensorTrade reward accounting) */}
          {studyTab === 'experience' && (
            <div className="bg-well border border-outline rounded-lg p-3.5 flex flex-col gap-3 font-mono text-[12px] tabular-nums">
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div><span className="block text-muted text-[11px] font-body">Scheduled</span><span className="text-on-surface text-[15px]">{experienceSummary.scheduled}</span></div>
                <div><span className="block text-muted text-[11px] font-body">Eligible</span><span className="text-on-surface text-[15px]">{experienceSummary.eligible}</span></div>
                <div><span className="block text-muted text-[11px] font-body">Valid Pairs</span><span className="text-on-surface text-[15px]">{experienceSummary.validPairs}</span></div>
                <div><span className="block text-muted text-[11px] font-body">Scored Pairs</span><span className="text-on-surface text-[15px]">{experienceSummary.scoredPairs}</span></div>
                <div><span className="block text-muted text-[11px] font-body">Changed</span><span className="text-primary text-[15px]">{experienceSummary.changedDecision}</span></div>
                <div>
                  <span className="block text-muted text-[11px] font-body">Net Delta</span>
                  <span className="text-positive text-[15px]">
                    {experienceSummary.netDeltaUsd === null
                      ? 'N/A'
                      : `${experienceSummary.netDeltaUsd >= 0 ? '+' : '-'}$${Math.abs(experienceSummary.netDeltaUsd)}`}
                  </span>
                </div>
              </div>

              {/* Exclusions Table */}
              <div className="pt-2.5 border-t border-outline flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-muted font-body">
                    Paired Exclusions ({experienceSummary.exclusions.length}) — Removed Together
                  </span>
                  <span className="text-[11px] text-primary-active">
                    Lesson State: {experienceSummary.lessonState}
                  </span>
                </div>
                <div className="overflow-x-auto bg-surface-alt border border-outline rounded">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead className="border-b border-outline text-muted">
                      <tr>
                        <th className="px-2.5 py-1.5">Pair ID</th>
                        <th className="px-2.5 py-1.5">Exclusion Reason</th>
                        <th className="px-2.5 py-1.5 text-right">Accounting Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {experienceSummary.exclusions.map((ex) => (
                        <tr key={ex.pairId}>
                          <td className="px-2.5 py-1.5 text-on-surface">{ex.pairId}</td>
                          <td className="px-2.5 py-1.5 text-warning">{ex.reason}</td>
                          <td className="px-2.5 py-1.5 text-right text-muted">Excluded both Off &amp; On arms</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Study 2: Parameter Sweep Parity (Separate Training vs Held-Out Heatmaps) */}
          {studyTab === 'sweep' && (
            <div className="bg-well border border-outline rounded-lg p-3.5 flex flex-col gap-3">
              {showTableAlt ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono text-[11px] tabular-nums">
                    <thead className="bg-surface-alt border-b border-outline text-muted">
                      <tr>
                        <th className="px-2.5 py-1.5">Stop / Target</th>
                        <th className="px-2.5 py-1.5 text-right">Samples</th>
                        <th className="px-2.5 py-1.5 text-right">Train (IS)</th>
                        <th className="px-2.5 py-1.5 text-right">Held-Out (OOS)</th>
                        <th className="px-2.5 py-1.5 text-right">Ranking</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline">
                      {sweepData.cells.map((c) => (
                        <tr
                          key={`${c.stopPct}-${c.targetPct}`}
                          onClick={() => setSelectedSweepCell(c)}
                          className="cursor-pointer hover:bg-surface-alt"
                        >
                          <td className="px-2.5 py-1.5">{c.stopPct}% / {c.targetPct}%</td>
                          <td className="px-2.5 py-1.5 text-right">{c.sampleCount}</td>
                          <td className="px-2.5 py-1.5 text-right text-positive">
                            {c.trainingReturnPct === null ? 'N/A' : `${c.trainingReturnPct > 0 ? '+' : ''}${c.trainingReturnPct}%`}
                          </td>
                          <td className="px-2.5 py-1.5 text-right">
                            {c.heldOutReturnPct === null ? 'N/A' : `${c.heldOutReturnPct > 0 ? '+' : ''}${c.heldOutReturnPct}%`}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-muted">
                            {c.rankingAllowed ? 'Eligible' : 'Disabled (N<25 or N/A)'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Training (In-Sample) Heatmap */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-muted">
                      Training (In-Sample) · Return %
                    </span>
                    <div className="grid grid-cols-4 gap-1 font-mono text-[11px] tabular-nums">
                      {sweepData.cells.map((cell) => {
                        const isSel =
                          cell.stopPct === selectedSweepCell.stopPct &&
                          cell.targetPct === selectedSweepCell.targetPct;
                        return (
                          <button
                            key={`tr-${cell.stopPct}-${cell.targetPct}`}
                            type="button"
                            onClick={() => setSelectedSweepCell(cell)}
                            className={`p-1.5 rounded border text-center cursor-pointer ${
                              isSel
                                ? 'border-primary bg-surface text-primary-active'
                                : (cell.trainingReturnPct ?? 0) >= 1.5
                                  ? 'border-positive/40 bg-surface-alt text-positive'
                                  : 'border-outline bg-surface-alt text-on-surface'
                            }`}
                          >
                            <div className="text-[9px] text-muted">{cell.stopPct}/{cell.targetPct}</div>
                            <div>{cell.trainingReturnPct === null ? 'N/A' : `+${cell.trainingReturnPct}%`}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Held-Out (Out-of-Sample) Heatmap */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[11px] font-semibold text-muted">
                      Held-Out (Out-of-Sample) · Return %
                    </span>
                    <div className="grid grid-cols-4 gap-1 font-mono text-[11px] tabular-nums">
                      {sweepData.cells.map((cell) => {
                        const isSel =
                          cell.stopPct === selectedSweepCell.stopPct &&
                          cell.targetPct === selectedSweepCell.targetPct;
                        return (
                          <button
                            key={`oos-${cell.stopPct}-${cell.targetPct}`}
                            type="button"
                            onClick={() => setSelectedSweepCell(cell)}
                            className={`p-1.5 rounded border text-center cursor-pointer ${
                              isSel
                                ? 'border-primary bg-surface text-primary-active'
                                : cell.heldOutReturnPct === null || !cell.rankingAllowed
                                  ? 'border-warning/50 bg-surface-alt text-warning'
                                  : cell.heldOutReturnPct >= 1.0
                                    ? 'border-positive/40 bg-surface-alt text-positive'
                                    : 'border-outline bg-surface-alt text-on-surface'
                            }`}
                          >
                            <div className="text-[9px] text-muted">{cell.stopPct}/{cell.targetPct}</div>
                            <div>
                              {cell.heldOutReturnPct === null
                                ? 'N/A'
                                : `${cell.heldOutReturnPct >= 0 ? '+' : ''}${cell.heldOutReturnPct}%`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* Selected Cell Audit Drawer */}
              <div className="bg-surface-alt border border-outline rounded-lg p-3 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
                <div>
                  <span className="block text-muted font-body">Selected Grid Cell</span>
                  <span className="text-on-surface">
                    Stop {selectedSweepCell.stopPct}% · Target {selectedSweepCell.targetPct}%
                  </span>
                </div>
                <div>
                  <span className="block text-muted font-body">Samples &amp; Costs</span>
                  <span className={selectedSweepCell.rankingAllowed ? 'text-on-surface' : 'text-warning'}>
                    N={selectedSweepCell.sampleCount} · {selectedSweepCell.costsBps} bps
                  </span>
                </div>
                <div>
                  <span className="block text-muted font-body">Fill Mismatches</span>
                  <span className="text-positive">{selectedSweepCell.fillMismatchCount} / {selectedSweepCell.fillsMatched}</span>
                </div>
                <div>
                  <span className="block text-muted font-body">Ranking Gate</span>
                  <span className={selectedSweepCell.rankingAllowed ? 'text-positive' : 'text-warning'}>
                    {selectedSweepCell.rankingAllowed ? 'Eligible' : 'Disabled (N<25 or N/A)'}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Study 3: Scenario Risk (TF Quant Finance Stress Controls) */}
          {studyTab === 'risk' && (
            <div className="bg-well border border-outline rounded-lg p-3.5 flex flex-col gap-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-[11px]">
                <label className="flex flex-col gap-1">
                  <span className="text-muted">Spread (+{widerSpreadBps} bps)</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={5}
                    value={widerSpreadBps}
                    onChange={(e) => setWiderSpreadBps(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted">Open Gap (-{openingGapPct}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={4}
                    step={0.5}
                    value={openingGapPct}
                    onChange={(e) => setOpeningGapPct(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted">Corr Shock (-{correlatedDeclinePct}%)</span>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={0.5}
                    value={correlatedDeclinePct}
                    onChange={(e) => setCorrelatedDeclinePct(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted">Cost Mult ({costStressMultiplier}×)</span>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.5}
                    value={costStressMultiplier}
                    onChange={(e) => setCostStressMultiplier(Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-muted">Loss Thresh ({lossThresholdPct}%)</span>
                  <input
                    type="number"
                    max={-1}
                    min={-30}
                    value={lossThresholdPct}
                    onChange={(e) => setLossThresholdPct(Number(e.target.value) || -5)}
                    className="px-2 py-1 rounded bg-surface border border-outline font-mono text-on-surface"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono text-[12px] tabular-nums pt-2 border-t border-outline">
                <div>
                  <span className="block text-muted text-[11px] font-body">P5 Tail</span>
                  <span className={(scenarioResult.p5ReturnPct ?? 0) >= 0 ? 'text-on-surface' : 'text-negative'}>
                    {scenarioResult.p5ReturnPct !== null
                      ? `${scenarioResult.p5ReturnPct >= 0 ? '+' : ''}${scenarioResult.p5ReturnPct}%`
                      : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="block text-muted text-[11px] font-body">P50 Median</span>
                  <span className={(scenarioResult.p50ReturnPct ?? 0) >= 0 ? 'text-positive' : 'text-negative'}>
                    {scenarioResult.p50ReturnPct !== null
                      ? `${scenarioResult.p50ReturnPct >= 0 ? '+' : ''}${scenarioResult.p50ReturnPct}%`
                      : 'N/A'}
                  </span>
                </div>
                <div>
                  <span className="block text-muted text-[11px] font-body">P95 Upper</span>
                  <span className="text-positive">+{scenarioResult.p95ReturnPct ?? 'N/A'}%</span>
                </div>
                <div>
                  <span className="block text-muted text-[11px] font-body">Worst DD (P95)</span>
                  <span className="text-warning">{scenarioResult.worstDrawdownP95Pct ?? 'N/A'}%</span>
                </div>
                <div>
                  <span className="block text-muted text-[11px] font-body">P(Loss ≤ {lossThresholdPct}%)</span>
                  <span className="text-primary-active">{scenarioResult.lossThresholdBreachProbPct ?? 'N/A'}%</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted pt-2 border-t border-outline">
                <span>{scenarioResult.assumptions[0]}</span>
                <button
                  type="button"
                  onClick={() => setScenarioSeed((s) => (s === 42 ? 108 : 42))}
                  className="font-mono text-primary hover:text-primary-active cursor-pointer"
                >
                  Seed: {scenarioSeed} (Swap)
                </button>
              </div>
            </div>
          )}

          <details className="bg-surface-alt border border-outline rounded-lg p-3">
            <summary className="text-[12px] font-semibold text-muted cursor-pointer">
              Details · Computational Timing &amp; Parity Diagnostics
            </summary>
            <p className="font-mono text-[12px] text-muted pt-2 tabular-nums">
              {sweepData.parityMetrics.referenceEngine} vs {sweepData.parityMetrics.benchmarkEngine} · Cold {sweepData.parityMetrics.coldWallMs}ms / Warm {sweepData.parityMetrics.warmWallMs}ms · Peak {sweepData.parityMetrics.peakRssMb}MB · Mismatches: {sweepData.parityMetrics.fillMismatchCount} · Cash Delta: ${sweepData.parityMetrics.cashDeltaUsd.toFixed(2)} · influences_execution: false
            </p>
          </details>
        </article>
      </section>
    </main>
  );
};
