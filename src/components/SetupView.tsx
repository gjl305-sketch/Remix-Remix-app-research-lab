import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Play, RefreshCw, ShieldAlert } from 'lucide-react';
import { DESKS } from '../data/fixtures';
import {
  BacktestApiError,
  cancelSimulationJob,
  fetchJobStatus,
  fetchRunById,
  generateIdempotencyKey,
  postPreflight,
  submitSimulationJob,
  type ApiJobStatus,
  type CapabilitiesResponse,
} from '../api/backtestClient';
import { uiDeskToResearchDesk, type PreflightResponse } from '../lib/backtestEngine';
import type {
  RiskAlertNotification,
  RiskMetricKey,
  RiskOperator,
  RiskSeverity,
  RiskThresholdRule,
  SetupRiskInput,
} from '../lib/riskAlerts';
import { RiskThresholdsPanel } from './risk/RiskThresholdsPanel';
import {
  CapabilityState,
  DeskId,
  ExecutionMonitorState,
  LabView,
  LessonExposure,
  SimulationMode,
  SimulationRun,
} from '../types/lab';

interface SetupViewProps {
  capabilities: CapabilitiesResponse | null;
  capabilityState: CapabilityState;
  onRetryCapability: () => Promise<void>;
  onSetServerCapability: (state: CapabilityState) => Promise<void>;
  onNavigate: (view: LabView) => void;
  onCreateRun: (run: SimulationRun) => void;
  onJobPersisted: () => Promise<void>;
  riskRules: RiskThresholdRule[];
  setupAlerts: RiskAlertNotification[];
  onSetupRiskChange: (snapshot: SetupRiskInput) => void;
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

const MODES: { id: SimulationMode; apiMode: string; title: string; desc: string }[] = [
  {
    id: 'recorded-fills',
    apiMode: 'recorded_fills',
    title: 'Recorded Fills',
    desc: 'Replays canonical broker fills; ignores the custom symbol box.',
  },
  {
    id: 'recorded-session',
    apiMode: 'recorded_session',
    title: 'Recorded Session',
    desc: 'Full market tape + archived original desk decisions.',
  },
  {
    id: 'strategy-replay',
    apiMode: 'strategy_replay',
    title: 'Strategy Replay',
    desc: 'Deterministic rule engine on as-of candidate universe.',
  },
  {
    id: 'agent-simulation',
    apiMode: 'agent_simulation',
    title: 'Agent Simulation',
    desc: 'Bounded inference adapter with Paired Off/On lessons.',
  },
  {
    id: 'walk-forward',
    apiMode: 'walk_forward',
    title: 'Walk-Forward',
    desc: 'Chronological purged IS/OOS fold validation.',
  },
  {
    id: 'monte-carlo',
    apiMode: 'monte_carlo',
    title: 'Monte Carlo',
    desc: 'Seeded aligned day-block bootstrap & stress bands.',
  },
];

const EXEC_STATE_PRESETS: Record<
  ExecutionMonitorState,
  { label: string; title: string; time: string; pct: number; showBar: boolean; showRetry: boolean; desc: string }
> = {
  replaying: {
    label: 'Replaying',
    title: 'Replaying · 64% (250 / 390 min)',
    time: 'Last ET: 13:40:00',
    pct: 64,
    showBar: true,
    showRetry: false,
    desc: 'Processing Desk 1 (alpaca-1), Desk 2 (alpaca-2), Desk 3 (alpaca-3) paired decisions. You can return later without losing progress.',
  },
  queued: {
    label: 'Queued',
    title: 'Queued · Position 1',
    time: 'Est. start: 4s',
    pct: 8,
    showBar: true,
    showRetry: false,
    desc: 'Waiting for isolated PAPER worker slot.',
  },
  unknown: {
    label: 'Unknown Total',
    title: 'Preparing · Measuring tape',
    time: 'Last ET: 09:30:00',
    pct: 0,
    showBar: false,
    showRetry: false,
    desc: 'Unknown total ticks — percentage hidden until index completes.',
  },
  capability: {
    label: 'Unknown Capability',
    title: 'Unknown Capability',
    time: 'Status: Unchecked',
    pct: 0,
    showBar: false,
    showRetry: true,
    desc: 'Run availability could not be checked. Saved runs remain readable.',
  },
  gaps: {
    label: 'Completed w/ Gaps',
    title: 'Completed with Gaps (94.2% Desk 3)',
    time: 'Last ET: 16:00:00',
    pct: 100,
    showBar: true,
    showRetry: false,
    desc: 'Saved to History. Desk 3 (alpaca-3) missing 13:10–13:32 ET; flagged in Compare.',
  },
  failed: {
    label: 'Failed / Recovery',
    title: 'Failed · Inference Route Timeout',
    time: 'Last ET: 11:18:00',
    pct: 28,
    showBar: true,
    showRetry: true,
    desc: 'Explicit Retry available. No global success toast is shown on failure.',
  },
};

export const SetupView: React.FC<SetupViewProps> = ({
  capabilities,
  capabilityState,
  onRetryCapability,
  onSetServerCapability,
  onNavigate,
  onCreateRun,
  onJobPersisted,
  riskRules,
  setupAlerts,
  onSetupRiskChange,
  onUpdateRiskRule,
  onCreateRiskRule,
  onDeleteRiskRule,
  onAcknowledgeAlert,
  onAcknowledgeAllAlerts,
  onResetRiskDefaults,
}) => {
  const [windowPreset, setWindowPreset] = useState<'latest' | 'prev-week' | 'custom'>('latest');
  const [startDate, setStartDate] = useState('2026-12-18');
  const [endDate, setEndDate] = useState('2026-12-18');
  const [selectedDesks, setSelectedDesks] = useState<DeskId[]>(['desk-1', 'desk-2', 'desk-3']);
  const [recipient, setRecipient] = useState('Hermes (Research Desk Agent)');
  const [symbols, setSymbols] = useState('NVDA, AAPL, SPY, QQQ');
  const [mode, setMode] = useState<SimulationMode>('agent-simulation');
  const [capitalBasis, setCapitalBasis] = useState<'equal' | 'historical'>('equal');
  const [capital, setCapital] = useState(10000);
  const [lessonExposure, setLessonExposure] = useState<LessonExposure>('paired');
  const [modelRoute, setModelRoute] = useState('approved_snapshot');
  const [seed, setSeed] = useState(42);
  const [costsBps, setCostsBps] = useState(5);

  const [preflight, setPreflight] = useState<PreflightResponse | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);

  const [execState, setExecState] = useState<ExecutionMonitorState>('replaying');
  const [liveJob, setLiveJob] = useState<ApiJobStatus | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [errorBanner, setErrorBanner] = useState<{ code: string; message: string } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const apiMode = useMemo(
    () => MODES.find((m) => m.id === mode)?.apiMode ?? 'agent_simulation',
    [mode]
  );

  // Build normalized preflight payload
  const preflightPayload = useMemo(
    () => ({
      schema_version: 1,
      mode: apiMode,
      desk_ids: selectedDesks.map(uiDeskToResearchDesk),
      session: {
        start: startDate,
        end: endDate,
        timezone: 'America/New_York',
        phases: ['premarket', 'regular', 'closeout', 'review'],
      },
      capital: {
        basis: capitalBasis,
        amount_usd: capital,
        currency: 'USD',
      },
      universe: 'as_of_packet',
      symbols: mode === 'recorded-fills' ? '' : symbols,
      policy: 'archived',
      model: modelRoute,
      lessons: lessonExposure,
      seed,
      costs: {
        fee_bps_per_side: 0,
        slippage_bps_entry: costsBps,
        slippage_bps_exit: costsBps,
      },
      budget: {
        max_runtime_seconds: capabilities?.limits.max_runtime_seconds ?? 1800,
        max_model_calls: capabilities?.limits.max_model_calls ?? 1200,
        max_paid_usd: capabilities?.limits.max_paid_usd ?? 0,
      },
      trigger: 'manual' as const,
    }),
    [
      apiMode,
      selectedDesks,
      startDate,
      endDate,
      capitalBasis,
      capital,
      mode,
      symbols,
      modelRoute,
      lessonExposure,
      seed,
      costsBps,
      capabilities,
    ]
  );

  // Sync live Setup parameters to shared risk alert evaluator
  useEffect(() => {
    onSetupRiskChange({
      capitalPerDesk: capital,
      deskCount: selectedDesks.length,
      includesDesk3: selectedDesks.includes('desk-3'),
      slippagePerSideBps: costsBps,
      mode,
      startDate,
      endDate,
    });
  }, [capital, selectedDesks, costsBps, mode, startDate, endDate, onSetupRiskChange]);

  // Live debounced POST /api/backtest/preflight
  useEffect(() => {
    let active = true;
    const t = window.setTimeout(async () => {
      setPreflightLoading(true);
      try {
        const res = await postPreflight(preflightPayload);
        if (active) setPreflight(res);
      } catch {
        if (active) setPreflight(null);
      } finally {
        if (active) setPreflightLoading(false);
      }
    }, 150);
    return () => {
      active = false;
      window.clearTimeout(t);
    };
  }, [preflightPayload]);

  // Bounded job polling while liveJob is non-terminal and tab is visible
  useEffect(() => {
    if (!liveJob) return;
    const terminal =
      liveJob.state === 'completed' ||
      liveJob.state === 'completed_with_gaps' ||
      liveJob.state === 'cancelled' ||
      liveJob.state === 'failed';
    if (terminal) return;

    let cancelled = false;
    const poll = window.setInterval(async () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const updated = await fetchJobStatus(liveJob.job_id);
        if (cancelled) return;
        setLiveJob(updated);
        if (updated.state === 'completed' || updated.state === 'completed_with_gaps') {
          if (updated.run_ids[0]) {
            try {
              const savedRun = await fetchRunById(updated.run_ids[0]);
              onCreateRun(savedRun);
              setStatusNotice(
                `Saved ${savedRun.id} to History (${savedRun.netPnl >= 0 ? '+' : '-'}$${Math.abs(
                  savedRun.netPnl
                ).toLocaleString(undefined, { minimumFractionDigits: 2 })} net · ${savedRun.status}).`
              );
            } catch {
              await onJobPersisted();
            }
          }
        }
      } catch {
        // Back off cleanly without throwing
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearInterval(poll);
    };
  }, [liveJob, onCreateRun, onJobPersisted]);

  const applyWindowPreset = (preset: 'latest' | 'prev-week' | 'custom') => {
    setWindowPreset(preset);
    if (preset === 'latest') {
      setStartDate('2026-12-18');
      setEndDate('2026-12-18');
    } else if (preset === 'prev-week') {
      setStartDate('2026-12-14');
      setEndDate('2026-12-18');
    }
  };

  const toggleDesk = (id: DeskId) => {
    setSelectedDesks((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((d) => d !== id)
          : prev
        : [...prev, id].sort()
    );
  };

  // Single guarded submission per click with Idempotency-Key (double-tap safe)
  const handleStartSimulation = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setErrorBanner(null);
    setStatusNotice(null);

    try {
      const freshPre = await postPreflight(preflightPayload);
      setPreflight(freshPre);
      if (!freshPre.eligible) {
        setErrorBanner({
          code: freshPre.code ?? 'invalid_scope',
          message: freshPre.message ?? 'Preflight validation failed.',
        });
        return;
      }

      const idempotencyKey = generateIdempotencyKey('sim');
      const submitted = await submitSimulationJob(
        { ...preflightPayload, manifest_digest: freshPre.manifest_digest },
        idempotencyKey
      );
      const initialStatus = await fetchJobStatus(submitted.job_id);
      setLiveJob(initialStatus);
    } catch (err) {
      if (err instanceof BacktestApiError) {
        setErrorBanner({ code: err.code, message: err.message });
      } else {
        setErrorBanner({
          code: 'unavailable_provider',
          message: 'Could not reach backtest execution service.',
        });
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleCancelLiveJob = async () => {
    if (!liveJob) {
      setExecState('failed');
      return;
    }
    try {
      await cancelSimulationJob(liveJob.job_id);
      const updated = await fetchJobStatus(liveJob.job_id);
      setLiveJob(updated);
    } catch {
      // ignore
    }
  };

  const isLiveRunning =
    liveJob !== null &&
    !['completed', 'completed_with_gaps', 'cancelled', 'failed'].includes(liveJob.state);

  const activePreset = EXEC_STATE_PRESETS[execState];
  const displayPct = liveJob
    ? Math.round((liveJob.progress.completed / Math.max(1, liveJob.progress.total)) * 100)
    : activePreset.pct;
  const displayTitle = liveJob
    ? `${liveJob.state.replace(/_/g, ' ')} · ${liveJob.progress.completed}/${liveJob.progress.total} desk-arms (${liveJob.phase.replace(/_/g, ' ')})`
    : activePreset.title;
  const displayTime = liveJob ? `Updated: ${liveJob.last_event_at.slice(11, 19)}Z` : activePreset.time;
  const displayDesc = liveJob
    ? liveJob.state === 'cancelled'
      ? 'Job cancelled safely at checkpoint. No partial result was published.'
      : liveJob.warnings[0] ??
        'Isolated PAPER worker executing read-only replay. You can return later without losing progress.'
    : activePreset.desc;

  return (
    <main className="flex-1 p-4 md:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1440px] w-full mx-auto">
      {/* Left 7 Columns: Setup Form */}
      <section aria-label="Experiment setup configuration" className="lg:col-span-7 flex flex-col gap-4">
        {/* Live Capability Gate Banner */}
        {capabilityState !== 'enabled' && (
          <div
            role="alert"
            className="bg-well border border-warning rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-on-surface">
                  {capabilityState === 'disabled'
                    ? 'New runs are disabled on this server. You can still review saved runs.'
                    : 'Run availability could not be checked.'}
                </p>
                <p className="text-[12px] text-muted">
                  Server gate is authoritative. Enable the server switch below to test live bounded job execution.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void onSetServerCapability('enabled')}
                className="min-h-[38px] px-3 rounded bg-primary text-on-primary text-[12px] font-semibold hover:bg-primary-active cursor-pointer"
              >
                Enable Server Runs
              </button>
              <button
                type="button"
                onClick={() => void onRetryCapability()}
                className="min-h-[38px] px-3 rounded bg-surface-alt border border-outline text-on-surface text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry status</span>
              </button>
            </div>
          </div>
        )}

        {/* 1. Exchange Calendar & Exact Dates */}
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] text-on-surface">
              1. Exchange Calendar &amp; Window (ET)
            </h2>
            <span className="font-mono text-[12px] text-muted tabular-nums">
              NYSE / NASDAQ · Latest Completed: 2026-12-18 ET
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="window-preset" className="block text-[11px] font-semibold text-muted mb-1">
                Window Preset (Sessions vs Calendar Days)
              </label>
              <select
                id="window-preset"
                value={windowPreset}
                onChange={(e) => applyWindowPreset(e.target.value as 'latest' | 'prev-week' | 'custom')}
                className="w-full min-h-[42px] px-3 rounded bg-well border border-outline text-on-surface text-[13px] focus:border-primary focus:outline-none"
              >
                <option value="latest">Latest Session (1 trading session)</option>
                <option value="prev-week">Prev Completed Week (5 sessions / 5 cal days)</option>
                <option value="custom">Custom Inclusive Range (ET)</option>
              </select>
            </div>
            <div>
              <label htmlFor="start-date" className="block text-[11px] font-semibold text-muted mb-1">
                Start Date (ET)
              </label>
              <input
                id="start-date"
                type="date"
                value={startDate}
                onChange={(e) => {
                  setWindowPreset('custom');
                  setStartDate(e.target.value);
                }}
                className="w-full min-h-[42px] px-3 rounded bg-well border border-outline text-on-surface font-mono text-[13px] focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="end-date" className="block text-[11px] font-semibold text-muted mb-1">
                End Date (ET)
              </label>
              <input
                id="end-date"
                type="date"
                value={endDate}
                onChange={(e) => {
                  setWindowPreset('custom');
                  setEndDate(e.target.value);
                }}
                className="w-full min-h-[42px] px-3 rounded bg-well border border-outline text-on-surface font-mono text-[13px] focus:border-primary focus:outline-none"
              />
            </div>
          </div>
        </article>

        {/* 2. Desks & Report Recipient */}
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] text-on-surface">
              2. Desks &amp; Report Recipient
            </h2>
            <span className="font-mono text-[11px] text-muted">
              Authoritative IDs: alpaca-1, alpaca-2, alpaca-3
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {DESKS.map((desk) => {
              const checked = selectedDesks.includes(desk.id);
              return (
                <label
                  key={desk.id}
                  style={{ borderColor: checked ? desk.colorVar : 'var(--color-outline)' }}
                  className="min-h-[44px] p-2.5 rounded-lg bg-well border flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDesk(desk.id)}
                    className="w-4 h-4 rounded accent-primary"
                  />
                  <span className="text-[12px] text-on-surface truncate">{desk.shortLabel}</span>
                </label>
              );
            })}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="recipient" className="block text-[11px] font-semibold text-muted mb-1">
                Report Recipient (Report-only, never a 4th brokerage account)
              </label>
              <select
                id="recipient"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded bg-well border border-outline text-on-surface text-[13px] focus:border-primary focus:outline-none"
              >
                <option>Hermes (Research Desk Agent)</option>
                <option>FIBO (Report-only Agent)</option>
                <option>Local Archive Only</option>
              </select>
            </div>
            <div>
              <label htmlFor="custom-symbols" className="block text-[11px] font-semibold text-muted mb-1">
                Custom Symbols {mode === 'recorded-fills' ? '(Ignored in Recorded Fills)' : '(Replay Modes)'}
              </label>
              <input
                id="custom-symbols"
                type="text"
                disabled={mode === 'recorded-fills'}
                value={symbols}
                onChange={(e) => setSymbols(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded bg-well border border-outline text-on-surface font-mono text-[13px] focus:border-primary focus:outline-none disabled:opacity-45 disabled:cursor-not-allowed"
              />
            </div>
          </div>
        </article>

        {/* 3. Simulation Mode */}
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-headline text-[16px] text-on-surface">3. Simulation Mode</h2>
            <span className="text-[12px] text-muted">Capability-checked per mode</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {MODES.map((m) => {
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMode(m.id)}
                  className={`text-left p-3 rounded-lg bg-well border transition-colors cursor-pointer ${
                    active ? 'border-primary' : 'border-outline hover:border-outline-strong'
                  }`}
                >
                  <div className={`text-[13px] font-semibold ${active ? 'text-primary-active' : 'text-on-surface'}`}>
                    {m.title} {active ? '(Active)' : ''}
                  </div>
                  <p className="text-[12px] text-muted mt-0.5">{m.desc}</p>
                </button>
              );
            })}
            <div
              aria-disabled="true"
              className="sm:col-span-2 text-left p-3 rounded-lg bg-surface-alt border border-outline opacity-65 flex items-center justify-between gap-2"
            >
              <div>
                <div className="text-[13px] font-semibold text-muted">
                  Options (Disabled — Unavailable)
                </div>
                <p className="text-[12px] text-muted mt-0.5">
                  No verified options chain dataset, contract model, or derivatives authorization is available.
                </p>
              </div>
              <span className="font-mono text-[11px] text-warning shrink-0">mode_unavailable</span>
            </div>
          </div>
        </article>

        {/* 4. Capital / Policy / Model / Seed */}
        <article className="bg-surface border border-outline rounded-xl p-4 grid grid-cols-2 sm:grid-cols-6 gap-3">
          <div className="sm:col-span-2">
            <label htmlFor="setup-cap-basis" className="block text-[11px] font-semibold text-muted mb-1">
              Capital Basis
            </label>
            <select
              id="setup-cap-basis"
              value={capitalBasis}
              onChange={(e) => setCapitalBasis(e.target.value as 'equal' | 'historical')}
              className="w-full min-h-[38px] px-2.5 rounded bg-well border border-outline text-on-surface font-mono text-[12px]"
            >
              <option value="equal">Equal Virtual</option>
              <option value="historical">Historical</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="setup-cap" className="block text-[11px] font-semibold text-muted mb-1">
              Capital / Desk ($)
            </label>
            <input
              id="setup-cap"
              type="number"
              step={1000}
              min={1000}
              value={capital}
              onChange={(e) => setCapital(Number(e.target.value) || 10000)}
              className="w-full min-h-[38px] px-2.5 rounded bg-well border border-outline text-on-surface font-mono text-[12px] tabular-nums"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="setup-lessons" className="block text-[11px] font-semibold text-muted mb-1">
              Lesson Exposure
            </label>
            <select
              id="setup-lessons"
              value={lessonExposure}
              onChange={(e) => setLessonExposure(e.target.value as LessonExposure)}
              className="w-full min-h-[38px] px-2.5 rounded bg-well border border-outline text-primary font-mono text-[12px]"
            >
              <option value="paired">Paired (Off/On)</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <div className="col-span-2 sm:col-span-4">
            <label htmlFor="setup-model" className="block text-[11px] font-semibold text-muted mb-1">
              Model Route
            </label>
            <select
              id="setup-model"
              value={modelRoute}
              onChange={(e) => setModelRoute(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded bg-well border border-outline text-on-surface font-mono text-[12px]"
            >
              <option value="approved_snapshot">approved_snapshot ($0 ceiling)</option>
              <option value="deterministic_drift">deterministic_drift ($0 ceiling)</option>
              <option value="paid-frontier-v1">paid-frontier-v1 (Blocked at $0)</option>
            </select>
          </div>
          <div className="col-span-2 grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="setup-seed" className="block text-[11px] font-semibold text-muted mb-1">
                Seed
              </label>
              <input
                id="setup-seed"
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value) || 42)}
                className="w-full min-h-[38px] px-2 rounded bg-well border border-outline text-on-surface font-mono text-[12px] tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="setup-bps" className="block text-[11px] font-semibold text-muted mb-1">
                Slip bps
              </label>
              <input
                id="setup-bps"
                type="number"
                step={1}
                min={0}
                value={costsBps}
                onChange={(e) => setCostsBps(Math.max(0, Number(e.target.value) || 0))}
                className="w-full min-h-[38px] px-2 rounded bg-well border border-outline text-on-surface font-mono text-[12px] tabular-nums"
              />
            </div>
          </div>
        </article>

        {/* 5. Custom Setup Risk Guardrails & Pre-Run Notifications */}
        <RiskThresholdsPanel
          scope="setup"
          contextTitle={`Setup Run (${selectedDesks.length} desks · $${capital.toLocaleString()}/desk · ${costsBps * 2} bps RT · ${mode})`}
          rules={riskRules}
          alerts={setupAlerts}
          onUpdateRule={onUpdateRiskRule}
          onCreateRule={onCreateRiskRule}
          onDeleteRule={onDeleteRiskRule}
          onAcknowledgeAlert={onAcknowledgeAlert}
          onAcknowledgeAll={onAcknowledgeAllAlerts}
          onResetDefaults={onResetRiskDefaults}
          compact
        />
      </section>

      {/* Right 5 Columns: Preflight & Execution Monitor */}
      <aside aria-label="Preflight check and execution states" className="lg:col-span-5 flex flex-col gap-4">
        {/* Live Preflight Check */}
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-[16px] text-on-surface">Preflight Check</h2>
            <span
              className={`text-[12px] font-semibold ${
                preflightLoading
                  ? 'text-muted'
                  : preflight?.eligible
                    ? 'text-positive'
                    : 'text-negative'
              }`}
            >
              {preflightLoading
                ? 'Checking...'
                : preflight?.eligible
                  ? 'Manifest Verified'
                  : preflight?.code ?? 'Blocked'}
            </span>
          </div>
          <dl className="bg-well border border-outline rounded-lg p-3 grid grid-cols-2 gap-y-1.5 text-[12px]">
            <dt className="text-muted">Sessions / Days</dt>
            <dd className="font-mono text-on-surface text-right tabular-nums">
              {preflight
                ? `${preflight.normalized_request.session.sessions_count} sessions (${preflight.normalized_request.session.calendar_days} cal d)`
                : '—'}
            </dd>
            <dt className="text-muted">Valid Desks</dt>
            <dd className="font-mono text-on-surface text-right">
              {preflight
                ? preflight.per_desk_coverage
                    .map((d) => (d.verified ? d.desk_id : `${d.desk_id} (${d.coverage_pct}%)`))
                    .join(', ')
                : selectedDesks.map(uiDeskToResearchDesk).join(', ')}
            </dd>
            <dt className="text-muted">Est. Cycles / Time</dt>
            <dd className="font-mono text-on-surface text-right tabular-nums">
              {preflight
                ? `${preflight.estimates.estimated_cycles} cyc · ~${preflight.estimates.estimated_duration_seconds}s`
                : '—'}
            </dd>
            <dt className="text-muted">Paid Ceiling</dt>
            <dd className="font-mono text-primary text-right tabular-nums">
              ${(preflight?.hard_ceilings.max_paid_usd ?? 0).toFixed(2)} max
            </dd>
            <dt className="text-muted">Manifest Digest</dt>
            <dd className="font-mono text-muted text-right truncate" title={preflight?.manifest_digest}>
              {preflight?.manifest_digest?.slice(0, 18) ?? 'computing...'}
            </dd>
            <dt className="text-muted">Safety Boundary</dt>
            <dd className="font-mono text-positive text-right">backtest · exec=false</dd>
          </dl>

          {preflight && !preflight.eligible && preflight.message && (
            <div role="alert" className="p-2.5 rounded bg-well border border-negative text-[12px] text-negative">
              {preflight.message}
            </div>
          )}

          {preflight && preflight.warnings.length > 0 && (
            <ul className="flex flex-col gap-1 text-[11px] text-warning bg-well border border-outline rounded-lg p-2.5">
              {preflight.warnings.map((w, idx) => (
                <li key={idx}>• {w}</li>
              ))}
            </ul>
          )}

          {setupAlerts.filter((a) => !a.acknowledged).length > 0 && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-well border border-warning/70 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between gap-2 text-[12px] font-semibold text-warning">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {setupAlerts.filter((a) => !a.acknowledged).length} Setup Risk Threshold Alert
                    {setupAlerts.filter((a) => !a.acknowledged).length > 1 ? 's' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate('portfolio-risk')}
                  className="text-[11px] underline text-primary cursor-pointer"
                >
                  Portfolio Risk
                </button>
              </div>
              <ul className="text-[11px] text-on-surface flex flex-col gap-0.5">
                {setupAlerts
                  .filter((a) => !a.acknowledged)
                  .slice(0, 3)
                  .map((a) => (
                    <li key={a.id} className="truncate">
                      • [{a.severity.toUpperCase()}] {a.ruleName}: {a.formattedCurrent} (limit{' '}
                      {a.formattedThreshold})
                    </li>
                  ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={submitting || isLiveRunning}
              onClick={() => void handleStartSimulation()}
              className="flex-1 min-h-[44px] px-4 rounded bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-primary-active disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              <span>
                {submitting || isLiveRunning ? 'Running simulation...' : 'Run simulation'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[44px] px-4 rounded bg-surface-alt border border-outline-strong text-on-surface text-[13px] font-semibold hover:border-primary transition-colors cursor-pointer"
            >
              Schedule Run
            </button>
          </div>

          {errorBanner && (
            <div
              role="alert"
              className="p-3 rounded bg-well border border-negative text-[12px] text-negative flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <div className="font-mono font-semibold">{errorBanner.code}</div>
                <div>{errorBanner.message}</div>
              </div>
            </div>
          )}

          {statusNotice && !errorBanner && (
            <div className="p-2.5 rounded bg-well border border-positive text-[12px] text-positive flex items-center justify-between gap-2">
              <span>{statusNotice}</span>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="underline font-semibold whitespace-nowrap cursor-pointer"
              >
                View History
              </button>
            </div>
          )}
        </article>

        {/* Execution State Monitor */}
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-[16px] text-on-surface">Execution State Monitor</h2>
            <span className="font-mono text-[11px] text-muted">
              {liveJob ? `Live: ${liveJob.job_id}` : 'State Preview'}
            </span>
          </div>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Inspect execution states">
            {(Object.keys(EXEC_STATE_PRESETS) as ExecutionMonitorState[]).map((key) => {
              const s = EXEC_STATE_PRESETS[key];
              const active = execState === key && !liveJob;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setLiveJob(null);
                    setExecState(key);
                  }}
                  className={`min-h-[34px] px-2.5 rounded bg-well border text-[12px] font-semibold cursor-pointer transition-colors ${
                    active
                      ? 'border-primary text-primary-active'
                      : key === 'capability'
                        ? 'border-outline text-warning hover:border-warning'
                        : key === 'failed'
                          ? 'border-outline text-negative hover:border-negative'
                          : 'border-outline text-muted hover:text-on-surface'
                  }`}
                >
                  {s.label}
                </button>
              );
            })}
          </div>

          <div className="bg-well border border-outline rounded-lg p-3.5 flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-primary-active capitalize">
                {displayTitle}
              </span>
              <span className="font-mono text-[12px] text-on-surface tabular-nums">
                {displayTime}
              </span>
            </div>
            {(activePreset.showBar || liveJob !== null) && (
              <div className="w-full h-2 bg-surface-alt rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    liveJob?.state === 'cancelled' || liveJob?.state === 'failed' || (!liveJob && execState === 'failed')
                      ? 'bg-negative'
                      : liveJob?.state === 'completed_with_gaps' || (!liveJob && execState === 'gaps')
                        ? 'bg-warning'
                        : 'bg-primary'
                  }`}
                  style={{ width: `${displayPct}%` }}
                />
              </div>
            )}
            <p className="text-[12px] text-muted leading-relaxed">{displayDesc}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {(activePreset.showRetry && !liveJob) && (
                <button
                  type="button"
                  onClick={() => void onRetryCapability()}
                  className="min-h-[38px] px-3 rounded bg-surface border border-warning text-warning text-[12px] font-semibold cursor-pointer"
                >
                  Retry status
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="min-h-[38px] px-3 rounded bg-surface border border-outline-strong text-on-surface text-[12px] font-semibold cursor-pointer"
              >
                Return later
              </button>
              <button
                type="button"
                disabled={liveJob !== null && !isLiveRunning}
                onClick={() => void handleCancelLiveJob()}
                className="min-h-[38px] px-3 rounded bg-surface border border-negative text-negative text-[12px] font-semibold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Cancel job
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-outline pt-3">
            <span className="text-[11px] font-semibold text-muted tracking-wide">
              Distinct Recovery Actions
            </span>
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <div className="p-2.5 rounded bg-surface-alt border border-outline">
                <span className="text-negative font-semibold block">Missing Service</span>
                <span className="text-muted">Retry worker / Switch to Saved</span>
              </div>
              <div className="p-2.5 rounded bg-surface-alt border border-outline">
                <span className="text-warning font-semibold block">Expired Session</span>
                <span className="text-muted">Re-authenticate &amp; Resume</span>
              </div>
              <div className="p-2.5 rounded bg-surface-alt border border-outline">
                <span className="text-warning font-semibold block">Disabled / Unknown</span>
                <span className="text-muted">Retry status / Open Saved Runs</span>
              </div>
              <div className="p-2.5 rounded bg-surface-alt border border-outline">
                <span className="text-negative font-semibold block">Insufficient Data</span>
                <span className="text-muted">Adjust window or exclude Desk 3</span>
              </div>
            </div>
          </div>
        </article>
      </aside>
    </main>
  );
};
