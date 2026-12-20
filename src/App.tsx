/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Header } from './components/Header';
import { GridEntryView } from './components/GridEntryView';
import { ReplayView } from './components/ReplayView';
import { SetupView } from './components/SetupView';
import { CompareView } from './components/CompareView';
import { HistoryView } from './components/HistoryView';
import { MonteCarloView } from './components/labs/MonteCarloView';
import { WalkForwardView } from './components/labs/WalkForwardView';
import { OptimizationView } from './components/labs/OptimizationView';
import { ForensicView } from './components/labs/ForensicView';
import { ForecastView } from './components/labs/ForecastView';
import { StrategyBuilderView } from './components/labs/StrategyBuilderView';
import { OptionsResearchView } from './components/labs/OptionsResearchView';
import { PortfolioRiskView, type PortfolioRangeKey } from './components/labs/PortfolioRiskView';
import { ThemeSpecsView } from './components/labs/ThemeSpecsView';
import { INITIAL_SAVED_RUNS, INITIAL_SCHEDULES, PORTFOLIO_RISK_DATA } from './data/fixtures';
import {
  fetchCapabilities,
  fetchDailyRows,
  fetchRiskThresholds,
  fetchRuns,
  fetchSchedules,
  mutateRiskThresholds,
  mutateSchedule,
  toggleServerCapability,
  type ApiDailyRow,
  type ApiRunRecord,
  type ApiScheduleRecord,
  type CapabilitiesResponse,
} from './api/backtestClient';
import {
  DEFAULT_RISK_THRESHOLD_RULES,
  evaluatePortfolioRiskAlerts,
  evaluateSetupRiskAlerts,
  type RiskMetricKey,
  type RiskOperator,
  type RiskSeverity,
  type RiskThresholdRule,
  type SetupRiskInput,
} from './lib/riskAlerts';
import { CapabilityState, LabView, SimulationRun, ThemeVariant } from './types/lab';

const STORAGE_KEYS = {
  theme: 'fib_lab_theme_v1',
  reducedMotion: 'fib_lab_reduced_motion_v1',
  cardSwap: 'fib_lab_card_swap_v1',
};

const VALID_VIEWS: readonly LabView[] = [
  'grid',
  'replay',
  'setup',
  'compare',
  'history',
  'monte-carlo',
  'walk-forward',
  'optimization',
  'forensics',
  'forecast',
  'strategy-builder',
  'options',
  'portfolio-risk',
  'themes',
];

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function parseHashLocation(): { view: LabView; runId: string | null } {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return { view: 'replay', runId: null };
  const [segment, maybeRunId] = raw.split('/');
  const view = VALID_VIEWS.includes(segment as LabView) ? (segment as LabView) : 'replay';
  const safeRunId =
    maybeRunId && /^[a-zA-Z0-9_-]{3,64}$/.test(maybeRunId) ? maybeRunId : null;
  return { view, runId: safeRunId };
}

export default function App() {
  const initialRoute = parseHashLocation();
  const [activeView, setActiveView] = useState<LabView>(initialRoute.view);
  const [theme, setTheme] = useState<ThemeVariant>(() =>
    loadJson<ThemeVariant>(STORAGE_KEYS.theme, 'obsidian')
  );
  const [reducedMotion, setReducedMotion] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.reducedMotion, false)
  );
  const [runs, setRuns] = useState<ApiRunRecord[]>(INITIAL_SAVED_RUNS);
  const [dailyRows, setDailyRows] = useState<ApiDailyRow[]>([]);
  const [schedules, setSchedules] = useState<ApiScheduleRecord[]>(
    INITIAL_SCHEDULES.map((s) => ({
      ...s,
      version: 1,
      timezone: 'America/Chicago',
      dayOfWeek: 0,
      hour: 10,
      minute: 0,
      recurring: true,
      nextOccurrences: [s.nextOccurrence],
      hostStatus: 'sleeping',
    }))
  );
  const [activeRunId, setActiveRunId] = useState<string>(
    initialRoute.runId ?? INITIAL_SAVED_RUNS[0].id
  );
  const [cardSwapped, setCardSwapped] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.cardSwap, false)
  );
  const [capabilities, setCapabilities] = useState<CapabilitiesResponse | null>(null);
  const [capabilityState, setCapabilityState] = useState<CapabilityState>('disabled');
  const [capabilityLoading, setCapabilityLoading] = useState(false);

  // Shared custom risk thresholds & live breach notification state
  const [riskRules, setRiskRules] = useState<RiskThresholdRule[]>(DEFAULT_RISK_THRESHOLD_RULES);
  const [acknowledgedAlertIds, setAcknowledgedAlertIds] = useState<string[]>([]);
  const [portfolioRange, setPortfolioRange] = useState<PortfolioRangeKey>('1M');
  const [setupRiskSnapshot, setSetupRiskSnapshot] = useState<SetupRiskInput>({
    capitalPerDesk: 10000,
    deskCount: 3,
    includesDesk3: true,
    slippagePerSideBps: 5,
    mode: 'agent-simulation',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
  });

  const acknowledgedSet = useMemo(() => new Set(acknowledgedAlertIds), [acknowledgedAlertIds]);

  const portfolioAlerts = useMemo(
    () =>
      evaluatePortfolioRiskAlerts(
        riskRules,
        { rangeKey: portfolioRange, ...PORTFOLIO_RISK_DATA[portfolioRange] },
        acknowledgedSet
      ),
    [riskRules, portfolioRange, acknowledgedSet]
  );

  const setupAlerts = useMemo(
    () => evaluateSetupRiskAlerts(riskRules, setupRiskSnapshot, acknowledgedSet),
    [riskRules, setupRiskSnapshot, acknowledgedSet]
  );

  const allRiskAlerts = useMemo(
    () => [...portfolioAlerts, ...setupAlerts],
    [portfolioAlerts, setupAlerts]
  );

  const refreshCapabilities = useCallback(async () => {
    setCapabilityLoading(true);
    try {
      const caps = await fetchCapabilities();
      setCapabilities(caps);
      setCapabilityState(caps.run_enabled ? 'enabled' : 'disabled');
    } catch {
      setCapabilities(null);
      setCapabilityState('unknown');
    } finally {
      setCapabilityLoading(false);
    }
  }, []);

  const refreshRunsAndData = useCallback(async () => {
    try {
      const [runsRes, dailyRes, schedRes, riskRes] = await Promise.all([
        fetchRuns({ limit: 50, offset: 0 }),
        fetchDailyRows(14),
        fetchSchedules(),
        fetchRiskThresholds(),
      ]);
      if (runsRes.runs.length > 0) {
        setRuns(runsRes.runs);
      }
      setDailyRows(dailyRes.rows);
      setSchedules(schedRes.schedules);
      if (Array.isArray(riskRes.rules)) {
        setRiskRules(riskRes.rules);
        setAcknowledgedAlertIds(riskRes.acknowledged_ids ?? []);
      }
    } catch {
      // Keep current loaded state on transient disconnect; UI surfaces status cleanly
    }
  }, []);

  useEffect(() => {
    void refreshCapabilities();
    void refreshRunsAndData();
  }, [refreshCapabilities, refreshRunsAndData]);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashLocation();
      setActiveView(parsed.view);
      if (parsed.runId) {
        setActiveRunId(parsed.runId);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
    try {
      localStorage.setItem(STORAGE_KEYS.theme, JSON.stringify(theme));
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion || theme === 'ocean');
    try {
      localStorage.setItem(STORAGE_KEYS.reducedMotion, JSON.stringify(reducedMotion));
    } catch {
      // ignore
    }
  }, [reducedMotion, theme]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.cardSwap, JSON.stringify(cardSwapped));
    } catch {
      // ignore
    }
  }, [cardSwapped]);

  const activeRun = runs.find((r) => r.id === activeRunId) ?? runs[0] ?? INITIAL_SAVED_RUNS[0];

  const syncHash = useCallback((view: LabView, runId?: string) => {
    const nextHash =
      view === 'replay' && runId ? `#/replay/${encodeURIComponent(runId)}` : `#/${view}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const handleNavigate = useCallback(
    (view: LabView) => {
      setActiveView(view);
      syncHash(view, view === 'replay' ? activeRunId : undefined);
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [activeRunId, syncHash]
  );

  const handleToggleServerCapability = useCallback(
    async (next: CapabilityState) => {
      try {
        await toggleServerCapability(next);
      } finally {
        await refreshCapabilities();
      }
    },
    [refreshCapabilities]
  );

  const handleCreateRun = useCallback(
    (run: SimulationRun) => {
      setRuns((prev) => {
        if (prev.some((r) => r.id === run.id)) return prev;
        return [run, ...prev];
      });
      setActiveRunId(run.id);
      void refreshRunsAndData();
    },
    [refreshRunsAndData]
  );

  const handleDuplicateRun = useCallback((run: SimulationRun) => {
    const copy: ApiRunRecord = {
      ...run,
      id: `run-draft-${Date.now().toString(36)}`,
      sessionLabel: `${run.sessionLabel} (Draft Clone)`,
    };
    setRuns((prev) => [copy, ...prev]);
  }, []);

  const handleReopenRun = useCallback(
    (run: SimulationRun) => {
      setActiveRunId(run.id);
      setActiveView('replay');
      syncHash('replay', run.id);
    },
    [syncHash]
  );

  const handleToggleSchedule = useCallback(
    async (id: string, enabled: boolean, version: number) => {
      try {
        const res = await mutateSchedule({
          action: enabled ? 'resume' : 'pause',
          id,
          version,
        });
        if (res.schedule) {
          setSchedules((prev) => prev.map((s) => (s.id === id ? res.schedule! : s)));
        }
      } catch {
        await refreshRunsAndData();
      }
    },
    [refreshRunsAndData]
  );

  const handleCreateSchedule = useCallback(
    async (payload: {
      name: string;
      timezone: string;
      dayOfWeek: number;
      hour: number;
      minute: number;
      recurring: boolean;
      missPolicy: 'Skip if missed' | 'Run on wake';
    }) => {
      const res = await mutateSchedule({ action: 'create', ...payload });
      if (res.schedule) {
        setSchedules((prev) => [res.schedule!, ...prev]);
      }
    },
    []
  );

  const handleDeleteSchedule = useCallback(async (id: string, version: number) => {
    await mutateSchedule({ action: 'delete', id, version });
    setSchedules((prev) => prev.filter((s) => s.id !== id));
  }, []);

  // Risk threshold mutations synced to Express server
  const handleUpdateRiskRule = useCallback(
    async (
      id: string,
      patch: Partial<
        Pick<RiskThresholdRule, 'threshold' | 'enabled' | 'severity' | 'operator' | 'notifyInApp'>
      >
    ) => {
      setRiskRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      try {
        const res = await mutateRiskThresholds({ action: 'update_rule', id, ...patch });
        setRiskRules(res.rules);
        setAcknowledgedAlertIds(res.acknowledged_ids);
      } catch {
        // Keep optimistic state if offline
      }
    },
    []
  );

  const handleCreateRiskRule = useCallback(
    async (payload: {
      name: string;
      metric: RiskMetricKey;
      operator: RiskOperator;
      threshold: number;
      severity: RiskSeverity;
    }) => {
      const res = await mutateRiskThresholds({ action: 'create_rule', ...payload });
      setRiskRules(res.rules);
      setAcknowledgedAlertIds(res.acknowledged_ids);
    },
    []
  );

  const handleDeleteRiskRule = useCallback(async (id: string) => {
    setRiskRules((prev) => prev.filter((r) => r.id !== id));
    try {
      const res = await mutateRiskThresholds({ action: 'delete_rule', id });
      setRiskRules(res.rules);
      setAcknowledgedAlertIds(res.acknowledged_ids);
    } catch {
      // ignore
    }
  }, []);

  const handleAcknowledgeAlert = useCallback(async (alertId: string, acknowledged: boolean) => {
    setAcknowledgedAlertIds((prev) =>
      acknowledged
        ? Array.from(new Set([...prev, alertId]))
        : prev.filter((x) => x !== alertId)
    );
    try {
      const res = await mutateRiskThresholds({
        action: 'acknowledge',
        alert_id: alertId,
        acknowledged,
      });
      setAcknowledgedAlertIds(res.acknowledged_ids);
    } catch {
      // ignore
    }
  }, []);

  const handleAcknowledgeAllAlerts = useCallback(async (alertIds: string[]) => {
    setAcknowledgedAlertIds((prev) => Array.from(new Set([...prev, ...alertIds])));
    try {
      const res = await mutateRiskThresholds({ action: 'acknowledge_all', alert_ids: alertIds });
      setAcknowledgedAlertIds(res.acknowledged_ids);
    } catch {
      // ignore
    }
  }, []);

  const handleResetRiskDefaults = useCallback(async () => {
    const res = await mutateRiskThresholds({ action: 'reset_defaults' });
    setRiskRules(res.rules);
    setAcknowledgedAlertIds(res.acknowledged_ids);
  }, []);

  if (activeView === 'grid') {
    return (
      <GridEntryView
        latestRun={runs[0] ?? INITIAL_SAVED_RUNS[0]}
        capabilityState={capabilityState}
        capabilityLoading={capabilityLoading}
        onRetryCapability={refreshCapabilities}
        onSetServerCapability={handleToggleServerCapability}
        onNavigate={handleNavigate}
        theme={theme}
        onThemeChange={setTheme}
        cardSwapped={cardSwapped}
        onToggleCardSwap={() => setCardSwapped((s) => !s)}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-on-canvas">
      <Header
        activeView={activeView}
        onNavigate={handleNavigate}
        theme={theme}
        onThemeChange={setTheme}
        onRunQuick={() => handleNavigate('setup')}
        sessionSummary={`${activeRun.sessionLabel} (ET) · Market Closed`}
        riskAlerts={allRiskAlerts}
        onAcknowledgeAlert={handleAcknowledgeAlert}
        onAcknowledgeAllAlerts={handleAcknowledgeAllAlerts}
      />

      {activeView === 'replay' && (
        <ReplayView
          activeRun={activeRun}
          onNavigate={handleNavigate}
          onOpenReport={() => handleNavigate('history')}
        />
      )}

      {activeView === 'setup' && (
        <SetupView
          capabilities={capabilities}
          capabilityState={capabilityState}
          onRetryCapability={refreshCapabilities}
          onSetServerCapability={handleToggleServerCapability}
          onNavigate={handleNavigate}
          onCreateRun={handleCreateRun}
          onJobPersisted={refreshRunsAndData}
          riskRules={riskRules}
          setupAlerts={setupAlerts}
          onSetupRiskChange={setSetupRiskSnapshot}
          onUpdateRiskRule={handleUpdateRiskRule}
          onCreateRiskRule={handleCreateRiskRule}
          onDeleteRiskRule={handleDeleteRiskRule}
          onAcknowledgeAlert={handleAcknowledgeAlert}
          onAcknowledgeAllAlerts={handleAcknowledgeAllAlerts}
          onResetRiskDefaults={handleResetRiskDefaults}
        />
      )}

      {activeView === 'compare' && <CompareView onNavigate={handleNavigate} />}

      {activeView === 'history' && (
        <HistoryView
          runs={runs}
          dailyRows={dailyRows}
          activeRun={activeRun}
          schedules={schedules}
          onReopenRun={handleReopenRun}
          onDuplicateRun={handleDuplicateRun}
          onToggleSchedule={handleToggleSchedule}
          onCreateSchedule={handleCreateSchedule}
          onDeleteSchedule={handleDeleteSchedule}
          onGoCompare={() => handleNavigate('compare')}
        />
      )}

      {activeView === 'monte-carlo' && <MonteCarloView />}
      {activeView === 'walk-forward' && <WalkForwardView />}
      {activeView === 'optimization' && <OptimizationView />}
      {activeView === 'forensics' && <ForensicView />}
      {activeView === 'forecast' && <ForecastView />}
      {activeView === 'strategy-builder' && (
        <StrategyBuilderView onCreateRun={handleCreateRun} onNavigate={handleNavigate} />
      )}
      {activeView === 'options' && <OptionsResearchView />}
      {activeView === 'portfolio-risk' && (
        <PortfolioRiskView
          range={portfolioRange}
          onRangeChange={setPortfolioRange}
          riskRules={riskRules}
          portfolioAlerts={portfolioAlerts}
          onUpdateRiskRule={handleUpdateRiskRule}
          onCreateRiskRule={handleCreateRiskRule}
          onDeleteRiskRule={handleDeleteRiskRule}
          onAcknowledgeAlert={handleAcknowledgeAlert}
          onAcknowledgeAllAlerts={handleAcknowledgeAllAlerts}
          onResetRiskDefaults={handleResetRiskDefaults}
        />
      )}
      {activeView === 'themes' && (
        <ThemeSpecsView
          theme={theme}
          onThemeChange={setTheme}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={() => setReducedMotion((r) => !r)}
          onNavigate={handleNavigate}
        />
      )}
    </div>
  );
}
