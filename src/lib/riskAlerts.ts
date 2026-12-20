/**
 * Pure custom risk threshold rules & deterministic breach evaluation engine.
 * Shared between Portfolio Risk Dashboard, Setup View, and Express persistence.
 */

export type RiskRuleScope = 'portfolio' | 'setup';

export type RiskMetricKey =
  | 'max_drawdown_pct'
  | 'daily_var_usd'
  | 'gross_exposure_pct'
  | 'net_beta'
  | 'cross_desk_corr'
  | 'setup_capital_per_desk_usd'
  | 'setup_total_capital_usd'
  | 'setup_slippage_bps'
  | 'setup_desk3_gap_guard';

export type RiskOperator = 'gt' | 'gte' | 'lt' | 'lte';
export type RiskSeverity = 'critical' | 'warning' | 'info';
export type RiskUnit = '%' | 'USD' | 'bps' | 'ratio' | 'flag';

export interface RiskThresholdRule {
  id: string;
  name: string;
  scope: RiskRuleScope;
  metric: RiskMetricKey;
  operator: RiskOperator;
  threshold: number;
  unit: RiskUnit;
  severity: RiskSeverity;
  enabled: boolean;
  notifyInApp: boolean;
  isCustom?: boolean;
  description: string;
}

export interface PortfolioSnapshotInput {
  rangeKey: '1W' | '1M' | 'YTD';
  label: string;
  netUsd: number;
  maxDdPct: number;
  grossExp: string;
  netBeta: string;
  dailyVar: string;
  corr: number[][];
}

export interface ParsedPortfolioMetrics {
  maxDrawdownPct: number; // negative percentage, e.g. -2.42
  dailyVarUsd: number; // positive loss magnitude in USD, e.g. 1120
  grossExposurePct: number; // e.g. 64.2
  netBeta: number; // e.g. 0.38
  maxCrossDeskCorr: number; // highest off-diagonal correlation, e.g. 0.39
}

export interface SetupRiskInput {
  capitalPerDesk: number;
  deskCount: number;
  includesDesk3: boolean;
  slippagePerSideBps: number;
  mode: string;
  startDate: string;
  endDate: string;
}

export interface RiskAlertNotification {
  id: string;
  ruleId: string;
  ruleName: string;
  scope: RiskRuleScope;
  metric: RiskMetricKey;
  severity: RiskSeverity;
  currentValue: number;
  thresholdValue: number;
  unit: RiskUnit;
  formattedCurrent: string;
  formattedThreshold: string;
  deltaSummary: string;
  message: string;
  contextLabel: string;
  acknowledged: boolean;
  triggeredAt: string;
}

export const METRIC_METADATA: Record<
  RiskMetricKey,
  {
    label: string;
    scope: RiskRuleScope;
    unit: RiskUnit;
    defaultOperator: RiskOperator;
    min: number;
    max: number;
    step: number;
  }
> = {
  max_drawdown_pct: {
    label: 'Max Underwater Drawdown',
    scope: 'portfolio',
    unit: '%',
    defaultOperator: 'lt',
    min: -25,
    max: -0.25,
    step: 0.25,
  },
  daily_var_usd: {
    label: 'Daily 95% VaR (Loss Magnitude)',
    scope: 'portfolio',
    unit: 'USD',
    defaultOperator: 'gt',
    min: 200,
    max: 25000,
    step: 100,
  },
  gross_exposure_pct: {
    label: 'Combined Gross Exposure',
    scope: 'portfolio',
    unit: '%',
    defaultOperator: 'gt',
    min: 20,
    max: 200,
    step: 2,
  },
  net_beta: {
    label: 'Portfolio Net Beta (vs SPY)',
    scope: 'portfolio',
    unit: 'ratio',
    defaultOperator: 'gt',
    min: 0.1,
    max: 2.0,
    step: 0.05,
  },
  cross_desk_corr: {
    label: 'Peak Cross-Desk Correlation',
    scope: 'portfolio',
    unit: 'ratio',
    defaultOperator: 'gt',
    min: 0.1,
    max: 0.95,
    step: 0.05,
  },
  setup_capital_per_desk_usd: {
    label: 'Virtual Capital / Desk Ceiling',
    scope: 'setup',
    unit: 'USD',
    defaultOperator: 'gt',
    min: 1000,
    max: 250000,
    step: 1000,
  },
  setup_total_capital_usd: {
    label: 'Total Run Virtual Exposure',
    scope: 'setup',
    unit: 'USD',
    defaultOperator: 'gt',
    min: 5000,
    max: 500000,
    step: 5000,
  },
  setup_slippage_bps: {
    label: 'Round-Trip Slippage Cost',
    scope: 'setup',
    unit: 'bps',
    defaultOperator: 'gt',
    min: 2,
    max: 100,
    step: 2,
  },
  setup_desk3_gap_guard: {
    label: 'Desk 3 Unverified Gap Guard',
    scope: 'setup',
    unit: 'flag',
    defaultOperator: 'gte',
    min: 1,
    max: 1,
    step: 1,
  },
};

export const DEFAULT_RISK_THRESHOLD_RULES: RiskThresholdRule[] = [
  {
    id: 'rule-dd-limit',
    name: 'Max Drawdown Breach',
    scope: 'portfolio',
    metric: 'max_drawdown_pct',
    operator: 'lt',
    threshold: -2.0,
    unit: '%',
    severity: 'critical',
    enabled: true,
    notifyInApp: true,
    description: 'Triggers when synthetic portfolio underwater drawdown drops below limit.',
  },
  {
    id: 'rule-var-limit',
    name: 'Daily VaR Ceiling',
    scope: 'portfolio',
    metric: 'daily_var_usd',
    operator: 'gt',
    threshold: 1200,
    unit: 'USD',
    severity: 'warning',
    enabled: true,
    notifyInApp: true,
    description: 'Alerts when 1-day 95% Value-at-Risk exceeds the dollar risk budget.',
  },
  {
    id: 'rule-gross-exp',
    name: 'Gross Exposure Cap',
    scope: 'portfolio',
    metric: 'gross_exposure_pct',
    operator: 'gt',
    threshold: 70,
    unit: '%',
    severity: 'warning',
    enabled: true,
    notifyInApp: true,
    description: 'Alerts when combined 3-desk gross leverage exceeds portfolio mandate.',
  },
  {
    id: 'rule-net-beta',
    name: 'SPY Net Beta Limit',
    scope: 'portfolio',
    metric: 'net_beta',
    operator: 'gt',
    threshold: 0.45,
    unit: 'ratio',
    severity: 'info',
    enabled: true,
    notifyInApp: true,
    description: 'Monitors directional market beta exposure across active desks.',
  },
  {
    id: 'rule-corr-ceiling',
    name: 'Cross-Desk Correlation Spike',
    scope: 'portfolio',
    metric: 'cross_desk_corr',
    operator: 'gt',
    threshold: 0.35,
    unit: 'ratio',
    severity: 'warning',
    enabled: true,
    notifyInApp: true,
    description: 'Flags overlapping factor risk when any two desks correlate above ceiling.',
  },
  {
    id: 'rule-setup-cap-desk',
    name: 'Setup Capital / Desk Limit',
    scope: 'setup',
    metric: 'setup_capital_per_desk_usd',
    operator: 'gt',
    threshold: 25000,
    unit: 'USD',
    severity: 'critical',
    enabled: true,
    notifyInApp: true,
    description: 'Flags proposed simulations allocating more than the per-desk virtual capital cap.',
  },
  {
    id: 'rule-setup-total-cap',
    name: 'Setup Total Exposure Cap',
    scope: 'setup',
    metric: 'setup_total_capital_usd',
    operator: 'gt',
    threshold: 60000,
    unit: 'USD',
    severity: 'warning',
    enabled: true,
    notifyInApp: true,
    description: 'Alerts when combined multi-desk virtual capital exceeds run guardrail.',
  },
  {
    id: 'rule-setup-slippage',
    name: 'Setup Slippage Friction Cap',
    scope: 'setup',
    metric: 'setup_slippage_bps',
    operator: 'gt',
    threshold: 12,
    unit: 'bps',
    severity: 'warning',
    enabled: true,
    notifyInApp: true,
    description: 'Alerts when round-trip slippage (2 × per-side bps) exceeds realistic execution tolerance.',
  },
  {
    id: 'rule-setup-desk3-gap',
    name: 'Desk 3 Incomplete Coverage Alert',
    scope: 'setup',
    metric: 'setup_desk3_gap_guard',
    operator: 'gte',
    threshold: 1,
    unit: 'flag',
    severity: 'info',
    enabled: true,
    notifyInApp: true,
    description: 'Notifies before execution when Desk 3 (alpaca-3) includes the 13:10–13:32 ET gap.',
  },
];

export function parsePortfolioMetrics(snapshot: PortfolioSnapshotInput): ParsedPortfolioMetrics {
  const grossNumeric = Number(String(snapshot.grossExp).replace(/[^0-9.-]/g, '')) || 0;
  const betaNumeric = Number(String(snapshot.netBeta).replace(/[^0-9.-]/g, '')) || 0;
  const varNumeric = Math.abs(Number(String(snapshot.dailyVar).replace(/[^0-9.-]/g, '')) || 0);

  let maxOffDiag = 0;
  for (let i = 0; i < snapshot.corr.length; i++) {
    for (let j = 0; j < snapshot.corr[i].length; j++) {
      if (i !== j) {
        maxOffDiag = Math.max(maxOffDiag, Math.abs(snapshot.corr[i][j]));
      }
    }
  }

  return {
    maxDrawdownPct: snapshot.maxDdPct,
    dailyVarUsd: varNumeric,
    grossExposurePct: grossNumeric,
    netBeta: betaNumeric,
    maxCrossDeskCorr: Number(maxOffDiag.toFixed(2)),
  };
}

export function compareMetric(value: number, operator: RiskOperator, threshold: number): boolean {
  switch (operator) {
    case 'gt':
      return value > threshold;
    case 'gte':
      return value >= threshold;
    case 'lt':
      return value < threshold;
    case 'lte':
      return value <= threshold;
  }
}

export function formatMetricValue(value: number, unit: RiskUnit): string {
  switch (unit) {
    case '%':
      return `${value.toFixed(2)}%`;
    case 'USD':
      return `$${Math.round(value).toLocaleString('en-US')}`;
    case 'bps':
      return `${Math.round(value)} bps`;
    case 'ratio':
      return value.toFixed(2);
    case 'flag':
      return value >= 1 ? 'Active' : 'Clear';
  }
}

function buildDeltaSummary(value: number, threshold: number, unit: RiskUnit, operator: RiskOperator): string {
  if (unit === 'flag') {
    return 'Desk 3 gap present in scope';
  }
  const diff = Math.abs(value - threshold);
  const direction = operator === 'lt' || operator === 'lte' ? 'below limit by' : 'above limit by';
  return `${direction} ${formatMetricValue(diff, unit)}`;
}

const SEVERITY_ORDER: Record<RiskSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

export function evaluatePortfolioRiskAlerts(
  rules: RiskThresholdRule[],
  snapshot: PortfolioSnapshotInput,
  acknowledgedIds: ReadonlySet<string> = new Set(),
  nowIso = '2026-12-20T01:30:00Z'
): RiskAlertNotification[] {
  const metrics = parsePortfolioMetrics(snapshot);
  const metricValues: Partial<Record<RiskMetricKey, number>> = {
    max_drawdown_pct: metrics.maxDrawdownPct,
    daily_var_usd: metrics.dailyVarUsd,
    gross_exposure_pct: metrics.grossExposurePct,
    net_beta: metrics.netBeta,
    cross_desk_corr: metrics.maxCrossDeskCorr,
  };

  const alerts: RiskAlertNotification[] = [];

  for (const rule of rules) {
    if (!rule.enabled || rule.scope !== 'portfolio') continue;
    const current = metricValues[rule.metric];
    if (current === undefined) continue;

    if (compareMetric(current, rule.operator, rule.threshold)) {
      const id = `alert:${rule.id}:${snapshot.rangeKey}`;
      const formattedCurrent = formatMetricValue(current, rule.unit);
      const formattedThreshold = formatMetricValue(rule.threshold, rule.unit);
      alerts.push({
        id,
        ruleId: rule.id,
        ruleName: rule.name,
        scope: 'portfolio',
        metric: rule.metric,
        severity: rule.severity,
        currentValue: current,
        thresholdValue: rule.threshold,
        unit: rule.unit,
        formattedCurrent,
        formattedThreshold,
        deltaSummary: buildDeltaSummary(current, rule.threshold, rule.unit, rule.operator),
        message: `${rule.name}: ${formattedCurrent} breached threshold ${formattedThreshold} (${snapshot.label}).`,
        contextLabel: `Portfolio · ${snapshot.rangeKey}`,
        acknowledged: acknowledgedIds.has(id),
        triggeredAt: nowIso,
      });
    }
  }

  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

export function evaluateSetupRiskAlerts(
  rules: RiskThresholdRule[],
  setup: SetupRiskInput,
  acknowledgedIds: ReadonlySet<string> = new Set(),
  nowIso = '2026-12-20T01:30:00Z'
): RiskAlertNotification[] {
  const roundTripSlippageBps = Math.max(0, setup.slippagePerSideBps * 2);
  const totalCapitalUsd = Math.max(0, setup.capitalPerDesk * Math.max(1, setup.deskCount));

  const metricValues: Partial<Record<RiskMetricKey, number>> = {
    setup_capital_per_desk_usd: setup.capitalPerDesk,
    setup_total_capital_usd: totalCapitalUsd,
    setup_slippage_bps: roundTripSlippageBps,
    setup_desk3_gap_guard: setup.includesDesk3 ? 1 : 0,
  };

  const alerts: RiskAlertNotification[] = [];

  for (const rule of rules) {
    if (!rule.enabled || rule.scope !== 'setup') continue;
    const current = metricValues[rule.metric];
    if (current === undefined) continue;

    if (compareMetric(current, rule.operator, rule.threshold)) {
      const id = `alert:${rule.id}:setup`;
      const isGapFlag = rule.metric === 'setup_desk3_gap_guard';
      const formattedCurrent = isGapFlag ? 'Gap Detected' : formatMetricValue(current, rule.unit);
      const formattedThreshold = isGapFlag ? '13:10–13:32 ET' : formatMetricValue(rule.threshold, rule.unit);
      const message = isGapFlag
        ? `${rule.name}: Desk 3 (alpaca-3) includes 13:10–13:32 ET unverified fill gap in ${setup.startDate}..${setup.endDate}.`
        : `${rule.name}: Proposed ${formattedCurrent} exceeds guardrail ${formattedThreshold} (${setup.mode}).`;
      alerts.push({
        id,
        ruleId: rule.id,
        ruleName: rule.name,
        scope: 'setup',
        metric: rule.metric,
        severity: rule.severity,
        currentValue: current,
        thresholdValue: rule.threshold,
        unit: rule.unit,
        formattedCurrent,
        formattedThreshold,
        deltaSummary: buildDeltaSummary(current, rule.threshold, rule.unit, rule.operator),
        message,
        contextLabel: `Setup · ${setup.deskCount} desk(s)`,
        acknowledged: acknowledgedIds.has(id),
        triggeredAt: nowIso,
      });
    }
  }

  return alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

export function validateThresholdRuleInput(input: {
  id?: string;
  name?: string;
  metric?: string;
  operator?: string;
  threshold?: number;
  severity?: string;
  enabled?: boolean;
  notifyInApp?: boolean;
  description?: string;
}): { ok: true; rule: RiskThresholdRule } | { ok: false; error: string } {
  const name = String(input.name ?? '').trim();
  if (!name || name.length > 64) {
    return { ok: false, error: 'Rule name must be between 1 and 64 characters.' };
  }

  const metric = String(input.metric ?? '') as RiskMetricKey;
  const meta = METRIC_METADATA[metric];
  if (!meta) {
    return { ok: false, error: `Unsupported risk metric "${metric}".` };
  }

  const operator = (input.operator ?? meta.defaultOperator) as RiskOperator;
  if (!['gt', 'gte', 'lt', 'lte'].includes(operator)) {
    return { ok: false, error: 'Operator must be gt, gte, lt, or lte.' };
  }

  const threshold = Number(input.threshold);
  if (!Number.isFinite(threshold)) {
    return { ok: false, error: 'Threshold must be a finite number.' };
  }
  if (threshold < meta.min - 1000 || threshold > meta.max * 5) {
    return { ok: false, error: `Threshold out of permitted range for ${meta.label}.` };
  }

  const severity = (input.severity ?? 'warning') as RiskSeverity;
  if (!['critical', 'warning', 'info'].includes(severity)) {
    return { ok: false, error: 'Severity must be critical, warning, or info.' };
  }

  const id =
    input.id && /^[a-zA-Z0-9_-]{3,64}$/.test(input.id)
      ? input.id
      : `rule-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    ok: true,
    rule: {
      id,
      name,
      scope: meta.scope,
      metric,
      operator,
      threshold,
      unit: meta.unit,
      severity,
      enabled: input.enabled !== false,
      notifyInApp: input.notifyInApp !== false,
      isCustom: true,
      description:
        String(input.description ?? '').trim().slice(0, 160) ||
        `Custom ${meta.scope} threshold on ${meta.label}.`,
    },
  };
}

export function summarizeRiskBrief(alerts: RiskAlertNotification[], contextTitle: string): string {
  if (alerts.length === 0) {
    return `${contextTitle}: All configured custom risk thresholds are currently within bounds (0 active breaches).`;
  }
  const lines = alerts.map(
    (a) =>
      `[${a.severity.toUpperCase()}] ${a.ruleName}: current ${a.formattedCurrent} vs limit ${a.formattedThreshold} (${a.deltaSummary})`
  );
  return `${contextTitle} — ${alerts.length} active risk threshold breach(es):\n${lines.join('\n')}`;
}
