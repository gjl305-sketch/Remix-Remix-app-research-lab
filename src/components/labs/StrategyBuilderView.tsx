import React, { useMemo, useState } from 'react';
import { CheckCircle2, AlertTriangle, Play } from 'lucide-react';
import { LabView, SimulationRun } from '../../types/lab';

interface StrategyBuilderViewProps {
  onCreateRun: (run: SimulationRun) => void;
  onNavigate: (view: LabView) => void;
}

export const StrategyBuilderView: React.FC<StrategyBuilderViewProps> = ({
  onCreateRun,
  onNavigate,
}) => {
  const [version, setVersion] = useState('v2.4 · Fib-Retrace-Momentum');
  const [entryTrigger, setEntryTrigger] = useState('Fib 0.618 Pullback + Vol > 1.5×');
  const [exitPolicy, setExitPolicy] = useState('8% Trailing Stop + EOD Flat');
  const [maxHeat, setMaxHeat] = useState(3);
  const [hardStop, setHardStop] = useState(1.6);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const isValid = maxHeat >= 1 && maxHeat <= 10 && hardStop >= 0.4 && hardStop <= 5.0;

  const fibVal = entryTrigger.includes('0.618') ? 0.618 : 0.5;
  const volRatio = entryTrigger.includes('1.5') ? 1.5 : 1.2;
  const trailPct = exitPolicy.includes('10%') ? 10.0 : 8.0;

  const previewStats = useMemo(() => {
    const trades = Math.round(10 + maxHeat * 1.4 + (trailPct === 10 ? 2 : 0));
    const retPct = Number((1.95 + (trailPct === 10 ? 0.62 : 0.35) + (fibVal === 0.618 ? 0.54 : 0.21) - Math.abs(hardStop - 1.6) * 0.25).toFixed(2));
    const ddPct = Number((-0.65 - hardStop * 0.17).toFixed(2));
    return { trades, retPct, ddPct };
  }, [maxHeat, trailPct, fibVal, hardStop]);

  const yamlSpec = `strategy: "${version.includes('v2.4') ? 'fib_retrace_momentum_v2_4' : 'baseline_mean_rev_v2_3'}"
desk_scope: ["alpaca-1", "alpaca-3"]
entry:
  rule: "${entryTrigger}"
  fib_level: ${fibVal}
  min_volume_ratio: ${volRatio}
risk:
  max_concurrent_heat: ${maxHeat}
  hard_stop_pct: ${hardStop.toFixed(1)}
  trailing_stop_pct: ${trailPct.toFixed(1)}
execution:
  mode: "PAPER_SIMULATION_ONLY"
  live_broker_routing: false`;

  const handleRunSandbox = () => {
    if (!isValid) return;
    const netPnl = Math.round(previewStats.retPct * 1000);
    onCreateRun({
      id: `run-sb-${Date.now()}`,
      sessionLabel: 'Fri Dec 18, 2026 (Sandbox)',
      dateIso: '2026-12-18',
      mode: 'Strategy Replay',
      desks: 'D1, D3',
      deskIds: ['desk-1', 'desk-3'],
      netPnl,
      netPct: previewStats.retPct,
      trades: previewStats.trades,
      missed: 0,
      status: 'Completed',
      completenessPct: 100,
      seed: 42,
      costsBps: 1.5,
      capitalPerDesk: 100000,
      lessonExposure: 'off',
      modelRoute: `Trail ${trailPct}% / Fib ${fibVal}`,
      recipient: 'Local Archive Only',
      symbols: 'NVDA, AAPL, SPY, QQQ',
      quickWindow: 'Full RTH (09:30–16:00 ET)',
      notes: `Compiled from Strategy Builder (${version}).`,
    });
    setSavedNotice(`Sandbox run saved (+$${netPnl.toLocaleString()} synthetic).`);
  };

  return (
    <main className="flex-1 p-4 md:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1440px] w-full mx-auto">
      <section className="lg:col-span-6 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-outline pb-3">
          <h2 className="font-headline text-[18px] text-on-surface">Rule Configuration</h2>
          <select
            aria-label="Strategy version"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            className="min-h-[40px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-3"
          >
            <option>v2.4 · Fib-Retrace-Momentum</option>
            <option>v2.3 · Baseline-Mean-Rev</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="sb-entry" className="block text-[11px] font-semibold text-muted mb-1">
              Entry Trigger
            </label>
            <select
              id="sb-entry"
              value={entryTrigger}
              onChange={(e) => setEntryTrigger(e.target.value)}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface text-[13px] px-2.5"
            >
              <option>Fib 0.618 Pullback + Vol &gt; 1.5×</option>
              <option>VWAP Reclaim + RSI &gt; 52</option>
            </select>
          </div>
          <div>
            <label htmlFor="sb-exit" className="block text-[11px] font-semibold text-muted mb-1">
              Exit / Trail Policy
            </label>
            <select
              id="sb-exit"
              value={exitPolicy}
              onChange={(e) => setExitPolicy(e.target.value)}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface text-[13px] px-2.5"
            >
              <option>8% Trailing Stop + EOD Flat</option>
              <option>10% Trailing Stop + EOD Flat</option>
            </select>
          </div>
          <div>
            <label htmlFor="sb-heat" className="block text-[11px] font-semibold text-muted mb-1">
              Max Concurrent Heat (1–10)
            </label>
            <input
              id="sb-heat"
              type="number"
              min={1}
              max={12}
              value={maxHeat}
              onChange={(e) => setMaxHeat(Number(e.target.value))}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[13px] px-3 tabular-nums"
            />
          </div>
          <div>
            <label htmlFor="sb-stop" className="block text-[11px] font-semibold text-muted mb-1">
              Hard Stop (0.4%–5.0%)
            </label>
            <input
              id="sb-stop"
              type="number"
              step={0.1}
              min={0.1}
              max={10}
              value={hardStop}
              onChange={(e) => setHardStop(Number(e.target.value))}
              className="w-full min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[13px] px-3 tabular-nums"
            />
          </div>
        </div>

        <div
          className={`bg-well border rounded-lg p-3 flex items-center gap-2.5 ${
            isValid ? 'border-positive' : 'border-warning'
          }`}
        >
          {isValid ? (
            <CheckCircle2 className="w-5 h-5 text-positive shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-warning shrink-0" aria-hidden="true" />
          )}
          <span className="text-[12px] text-on-surface">
            {isValid
              ? 'Validation Passed: Risk gates & EOD flatten defined. Isolated from live broker execution.'
              : 'Validation Warning: Keep concurrent heat between 1–10 and hard stop between 0.4%–5.0%.'}
          </span>
        </div>

        {savedNotice && (
          <div className="bg-well border border-primary/50 rounded-lg px-3 py-2 flex items-center justify-between text-[12px] text-primary-active">
            <span>{savedNotice}</span>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="underline font-semibold cursor-pointer"
            >
              Open History
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-outline mt-auto">
          <span className="font-mono text-[11px] text-muted">influences_execution: false</span>
          <button
            type="button"
            disabled={!isValid}
            onClick={handleRunSandbox}
            className="min-h-[42px] px-4 rounded bg-primary text-on-primary text-[13px] font-semibold hover:bg-primary-active disabled:opacity-50 inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Play className="w-4 h-4 fill-current" aria-hidden="true" />
            <span>Run Sandbox Simulation</span>
          </button>
        </div>
      </section>

      <section className="lg:col-span-6 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-[16px] text-on-surface">
            Compiled Spec Preview (Read-Only)
          </h2>
          <span className="font-mono text-[11px] text-primary">evidence_class: backtest</span>
        </div>
        <pre className="flex-1 bg-well border border-outline rounded-lg p-4 font-mono text-[12px] leading-relaxed text-on-surface overflow-x-auto">
          {yamlSpec}
        </pre>
        <div className="bg-well border border-outline rounded-lg p-3 flex flex-wrap items-center justify-between gap-2 font-mono text-[12px] tabular-nums">
          <span className="text-muted">Preview on Fri Dec 18 (Synthetic):</span>
          <span className="text-positive">
            {previewStats.trades} trades · +{previewStats.retPct}% · {previewStats.ddPct}% DD
          </span>
        </div>
      </section>
    </main>
  );
};
