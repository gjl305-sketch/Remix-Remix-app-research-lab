import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BacktestApiError,
  requestRiskDecision,
  type RiskDecisionAnswer,
  type RiskDecisionResponse,
} from '../../api/backtestClient';
import {
  METRIC_METADATA,
  formatMetricValue,
  summarizeRiskBrief,
  type RiskAlertNotification,
  type RiskMetricKey,
  type RiskOperator,
  type RiskRuleScope,
  type RiskSeverity,
  type RiskThresholdRule,
} from '../../lib/riskAlerts';

interface RiskThresholdsPanelProps {
  scope: RiskRuleScope;
  contextTitle: string;
  rules: RiskThresholdRule[];
  alerts: RiskAlertNotification[];
  onUpdateRule: (
    id: string,
    patch: Partial<Pick<RiskThresholdRule, 'threshold' | 'enabled' | 'severity' | 'operator' | 'notifyInApp'>>
  ) => Promise<void>;
  onCreateRule: (payload: {
    name: string;
    metric: RiskMetricKey;
    operator: RiskOperator;
    threshold: number;
    severity: RiskSeverity;
  }) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
  onAcknowledgeAlert: (alertId: string, acknowledged: boolean) => Promise<void>;
  onAcknowledgeAll: (alertIds: string[]) => Promise<void>;
  onResetDefaults: () => Promise<void>;
  compact?: boolean;
}

const SEVERITY_BADGE: Record<RiskSeverity, string> = {
  critical: 'text-negative border-negative/50 bg-well',
  warning: 'text-warning border-warning/50 bg-well',
  info: 'text-primary border-primary/40 bg-well',
};

const OPERATOR_LABELS: Record<RiskOperator, string> = {
  gt: '>',
  gte: '≥',
  lt: '<',
  lte: '≤',
};

function formatDecisionAnswerValue(ans: RiskDecisionAnswer): { primary: string; confidence: string | null } {
  const confRaw =
    typeof ans.confidence === 'number'
      ? ans.confidence
      : typeof ans.probability === 'number'
        ? ans.probability
        : null;
  const confidence = confRaw !== null ? `${Math.round(confRaw * 100)}% conf` : null;

  if (ans.type === 'noul' && typeof ans.noul === 'number') {
    const yesPct = Math.round(ans.noul * 100);
    return {
      primary: ans.noul >= 0.5 ? `Escalate (${yesPct}% P(yes))` : `Routine (${yesPct}% P(yes))`,
      confidence,
    };
  }
  if (typeof ans.choice === 'string') return { primary: ans.choice.replace(/_/g, ' '), confidence };
  if (typeof ans.score === 'number') {
    const rounded = Math.round(ans.score);
    const legend =
      ans.legend && typeof ans.legend === 'object'
        ? (ans.legend as Record<string, string>)[String(rounded)]
        : undefined;
    return {
      primary: legend ? `${ans.score.toFixed(2)}/3 · ${legend.slice(0, 48)}` : `Score ${ans.score.toFixed(2)}/3`,
      confidence,
    };
  }
  if (typeof ans.value === 'boolean') return { primary: ans.value ? 'YES — Escalate' : 'NO — Routine', confidence };
  if (typeof ans.value === 'string') return { primary: ans.value.replace(/_/g, ' '), confidence };
  return { primary: JSON.stringify(ans.value ?? ans), confidence };
}

export const RiskThresholdsPanel: React.FC<RiskThresholdsPanelProps> = ({
  scope,
  contextTitle,
  rules,
  alerts,
  onUpdateRule,
  onCreateRule,
  onDeleteRule,
  onAcknowledgeAlert,
  onAcknowledgeAll,
  onResetDefaults,
  compact = false,
}) => {
  const scopedRules = useMemo(() => rules.filter((r) => r.scope === scope), [rules, scope]);
  const scopedMetrics = useMemo(
    () =>
      (Object.keys(METRIC_METADATA) as RiskMetricKey[]).filter(
        (m) => METRIC_METADATA[m].scope === scope
      ),
    [scope]
  );

  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMetric, setNewMetric] = useState<RiskMetricKey>(scopedMetrics[0]);
  const [newOperator, setNewOperator] = useState<RiskOperator>(
    METRIC_METADATA[scopedMetrics[0]].defaultOperator
  );
  const [newThreshold, setNewThreshold] = useState<string>(
    String(
      scopedMetrics[0] === 'max_drawdown_pct'
        ? -1.5
        : scopedMetrics[0] === 'setup_capital_per_desk_usd'
          ? 20000
          : 1000
    )
  );
  const [newSeverity, setNewSeverity] = useState<RiskSeverity>('warning');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);

  // Gemini Decision 2 triage state
  const [decisionLoading, setDecisionLoading] = useState(false);
  const [decisionResult, setDecisionResult] = useState<RiskDecisionResponse | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const activeUnacked = alerts.filter((a) => !a.acknowledged);

  const handleMetricSelect = (metric: RiskMetricKey) => {
    setNewMetric(metric);
    const meta = METRIC_METADATA[metric];
    setNewOperator(meta.defaultOperator);
    if (metric === 'max_drawdown_pct') setNewThreshold('-1.75');
    else if (metric === 'daily_var_usd') setNewThreshold('1000');
    else if (metric === 'gross_exposure_pct') setNewThreshold('65');
    else if (metric === 'net_beta') setNewThreshold('0.40');
    else if (metric === 'cross_desk_corr') setNewThreshold('0.35');
    else if (metric === 'setup_capital_per_desk_usd') setNewThreshold('20000');
    else if (metric === 'setup_total_capital_usd') setNewThreshold('50000');
    else if (metric === 'setup_slippage_bps') setNewThreshold('10');
    else setNewThreshold('1');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = Number(newThreshold);
    if (!newName.trim()) {
      setFormError('Enter a clear name for this custom threshold rule.');
      return;
    }
    if (!Number.isFinite(parsed)) {
      setFormError('Threshold value must be a valid number.');
      return;
    }
    setSavingRule(true);
    try {
      await onCreateRule({
        name: newName.trim(),
        metric: newMetric,
        operator: newOperator,
        threshold: parsed,
        severity: newSeverity,
      });
      setNewName('');
      setShowAddForm(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save custom rule.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleRunDecisionTriage = async () => {
    setDecisionLoading(true);
    setDecisionError(null);
    try {
      const brief = summarizeRiskBrief(alerts, contextTitle);
      const res = await requestRiskDecision(brief, scope);
      setDecisionResult(res);
    } catch (err) {
      setDecisionResult(null);
      if (err instanceof BacktestApiError) {
        setDecisionError(`${err.code}: ${err.message}`);
      } else {
        setDecisionError(err instanceof Error ? err.message : 'Decision triage request failed.');
      }
    } finally {
      setDecisionLoading(false);
    }
  };

  return (
    <section
      aria-label={`${scope === 'portfolio' ? 'Portfolio' : 'Setup'} custom risk threshold alerts`}
      className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3.5"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Bell className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
          <h3 className="font-headline text-[16px] text-on-surface truncate">
            {scope === 'portfolio'
              ? 'Custom Risk Thresholds & Live Alerts'
              : 'Setup Risk Guardrails & Pre-Run Alerts'}
          </h3>
          <span
            className={`font-mono text-[11px] px-2 py-0.5 rounded border tabular-nums ${
              activeUnacked.length > 0
                ? 'border-negative/60 text-negative bg-well'
                : 'border-positive/50 text-positive bg-well'
            }`}
          >
            {activeUnacked.length} active
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={decisionLoading}
            onClick={() => void handleRunDecisionTriage()}
            className="min-h-[34px] px-3 rounded bg-primary text-on-primary text-[12px] font-semibold inline-flex items-center gap-1.5 hover:bg-primary-active disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{decisionLoading ? 'Scoring...' : 'Triage & Score (Decision 2)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="min-h-[34px] px-2.5 rounded bg-well border border-outline hover:border-primary text-on-surface text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Rule</span>
          </button>

          {!compact && (
            <button
              type="button"
              onClick={() => void onResetDefaults()}
              title="Reset thresholds to defaults"
              className="min-h-[34px] px-2.5 rounded bg-well border border-outline hover:border-outline-strong text-muted hover:text-on-surface text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Gemini Decision 2 Calibrated Triage Output */}
      {decisionError && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-well border border-negative text-[12px] text-negative flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <div className="font-semibold">Gemini Decision 2 Error</div>
            <div className="font-mono text-[11px] mt-0.5 break-words">{decisionError}</div>
          </div>
        </div>
      )}

      {decisionResult && (
        <div className="p-3 rounded-lg bg-well border border-primary/50 flex flex-col gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-semibold text-primary-active inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              Calibrated Risk Triage · {decisionResult.model}
            </span>
            <span className="font-mono text-[11px] text-muted tabular-nums">
              {decisionResult.evaluated_at.slice(11, 19)}Z
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {decisionResult.answers.map((ans, idx) => {
              const id = String(ans.id ?? ans.question_id ?? `q-${idx}`);
              const label =
                id === 'escalate_breach'
                  ? 'Escalation Check (noul)'
                  : id === 'recommended_action'
                    ? 'Mitigation Action (choice)'
                    : id === 'severity_score'
                      ? 'Severity Rubric (score)'
                      : id;
              const formatted = formatDecisionAnswerValue(ans);
              return (
                <div key={id} className="bg-surface border border-outline rounded-md p-2.5">
                  <div className="text-[11px] text-muted">{label}</div>
                  <div className="font-mono text-[13px] font-semibold text-on-surface mt-0.5 capitalize">
                    {formatted.primary}
                  </div>
                  {formatted.confidence && (
                    <div className="font-mono text-[11px] text-primary mt-0.5">
                      {formatted.confidence}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Breach Notifications */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
            Active Breach Notifications ({alerts.length})
          </span>
          {activeUnacked.length > 0 && (
            <button
              type="button"
              onClick={() => void onAcknowledgeAll(activeUnacked.map((a) => a.id))}
              className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Acknowledge all</span>
            </button>
          )}
        </div>

        {alerts.length === 0 ? (
          <div className="p-3 rounded-lg bg-well border border-outline text-[12px] text-positive flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>All enabled {scope} risk thresholds are currently within configured limits.</span>
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {alerts.map((alert) => (
              <li
                key={alert.id}
                role="status"
                className={`p-3 rounded-lg border flex flex-wrap items-start justify-between gap-2.5 transition-opacity ${
                  alert.acknowledged
                    ? 'bg-surface-alt border-outline opacity-65'
                    : alert.severity === 'critical'
                      ? 'bg-well border-negative/60'
                      : alert.severity === 'warning'
                        ? 'bg-well border-warning/60'
                        : 'bg-well border-primary/40'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      alert.severity === 'critical'
                        ? 'text-negative'
                        : alert.severity === 'warning'
                          ? 'text-warning'
                          : 'text-primary'
                    }`}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-on-surface">
                        {alert.ruleName}
                      </span>
                      <span
                        className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border ${
                          SEVERITY_BADGE[alert.severity]
                        }`}
                      >
                        {alert.severity}
                      </span>
                      <span className="font-mono text-[11px] text-muted tabular-nums">
                        {alert.formattedCurrent} vs {alert.formattedThreshold}
                      </span>
                    </div>
                    <p className="text-[12px] text-muted mt-0.5">{alert.message}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void onAcknowledgeAlert(alert.id, !alert.acknowledged)}
                  className="min-h-[32px] px-2.5 rounded bg-surface border border-outline hover:border-primary text-[11px] font-semibold text-on-surface inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {alert.acknowledged ? (
                    <>
                      <Bell className="w-3 h-3" aria-hidden="true" />
                      <span>Re-open</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3 h-3 text-positive" aria-hidden="true" />
                      <span>Acknowledge</span>
                    </>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Add Custom Threshold Rule Form */}
      {showAddForm && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="p-3 rounded-lg bg-well border border-primary/40 flex flex-col gap-2.5"
        >
          <div className="text-[12px] font-semibold text-on-surface">
            Create Custom {scope === 'portfolio' ? 'Portfolio' : 'Setup'} Risk Threshold
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
            <div className="sm:col-span-4">
              <label htmlFor={`rule-name-${scope}`} className="block text-[11px] text-muted mb-1">
                Rule Name
              </label>
              <input
                id={`rule-name-${scope}`}
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Strict Desk Beta Cap"
                className="w-full min-h-[36px] px-2.5 rounded bg-surface border border-outline text-on-surface text-[12px]"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={`rule-metric-${scope}`} className="block text-[11px] text-muted mb-1">
                Metric
              </label>
              <select
                id={`rule-metric-${scope}`}
                value={newMetric}
                onChange={(e) => handleMetricSelect(e.target.value as RiskMetricKey)}
                className="w-full min-h-[36px] px-2 rounded bg-surface border border-outline text-on-surface text-[12px]"
              >
                {scopedMetrics.map((m) => (
                  <option key={m} value={m}>
                    {METRIC_METADATA[m].label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-1">
              <label htmlFor={`rule-op-${scope}`} className="block text-[11px] text-muted mb-1">
                Cond.
              </label>
              <select
                id={`rule-op-${scope}`}
                value={newOperator}
                onChange={(e) => setNewOperator(e.target.value as RiskOperator)}
                className="w-full min-h-[36px] px-1.5 rounded bg-surface border border-outline text-on-surface font-mono text-[12px]"
              >
                <option value="gt">&gt;</option>
                <option value="gte">≥</option>
                <option value="lt">&lt;</option>
                <option value="lte">≤</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`rule-val-${scope}`} className="block text-[11px] text-muted mb-1">
                Threshold ({METRIC_METADATA[newMetric].unit})
              </label>
              <input
                id={`rule-val-${scope}`}
                type="number"
                step={METRIC_METADATA[newMetric].step}
                value={newThreshold}
                onChange={(e) => setNewThreshold(e.target.value)}
                className="w-full min-h-[36px] px-2 rounded bg-surface border border-outline text-on-surface font-mono text-[12px] tabular-nums"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor={`rule-sev-${scope}`} className="block text-[11px] text-muted mb-1">
                Severity
              </label>
              <select
                id={`rule-sev-${scope}`}
                value={newSeverity}
                onChange={(e) => setNewSeverity(e.target.value as RiskSeverity)}
                className="w-full min-h-[36px] px-2 rounded bg-surface border border-outline text-on-surface text-[12px]"
              >
                <option value="critical">Critical</option>
                <option value="warning">Warning</option>
                <option value="info">Info</option>
              </select>
            </div>
          </div>

          {formError && <p className="text-[12px] text-negative">{formError}</p>}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="min-h-[34px] px-3 rounded bg-surface border border-outline text-muted text-[12px] font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingRule}
              className="min-h-[34px] px-3.5 rounded bg-primary text-on-primary text-[12px] font-semibold hover:bg-primary-active disabled:opacity-60 cursor-pointer"
            >
              {savingRule ? 'Saving...' : 'Save Threshold Rule'}
            </button>
          </div>
        </form>
      )}

      {/* Editable Threshold Rules List */}
      <div className="flex flex-col gap-1.5 border-t border-outline pt-3">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
          Configured {scope === 'portfolio' ? 'Portfolio' : 'Setup'} Threshold Rules ({scopedRules.length})
        </div>
        <div className={`grid grid-cols-1 ${compact ? '' : 'md:grid-cols-2'} gap-2`}>
          {scopedRules.map((rule) => {
            const meta = METRIC_METADATA[rule.metric];
            const isBreached = alerts.some((a) => a.ruleId === rule.id);
            return (
              <div
                key={rule.id}
                className={`p-2.5 rounded-lg bg-well border flex items-center justify-between gap-2.5 ${
                  !rule.enabled
                    ? 'border-outline opacity-55'
                    : isBreached
                      ? 'border-warning/70'
                      : 'border-outline'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={rule.enabled ? `Disable ${rule.name}` : `Enable ${rule.name}`}
                      onClick={() => void onUpdateRule(rule.id, { enabled: !rule.enabled })}
                      className={`p-1 rounded border cursor-pointer ${
                        rule.enabled
                          ? 'border-primary/50 text-primary bg-surface'
                          : 'border-outline text-muted bg-surface-alt'
                      }`}
                    >
                      {rule.enabled ? (
                        <Bell className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <BellOff className="w-3 h-3" aria-hidden="true" />
                      )}
                    </button>
                    <span className="text-[12px] font-semibold text-on-surface truncate">
                      {rule.name}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted mt-0.5 truncate">
                    {meta.label} ({OPERATOR_LABELS[rule.operator]}{' '}
                    {formatMetricValue(rule.threshold, rule.unit)})
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {rule.unit !== 'flag' && (
                    <input
                      aria-label={`Threshold value for ${rule.name}`}
                      type="number"
                      step={meta.step}
                      value={rule.threshold}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v)) {
                          void onUpdateRule(rule.id, { threshold: v });
                        }
                      }}
                      className="w-24 min-h-[32px] px-2 rounded bg-surface border border-outline text-on-surface font-mono text-[12px] tabular-nums text-right focus:border-primary focus:outline-none"
                    />
                  )}
                  <select
                    aria-label={`Severity for ${rule.name}`}
                    value={rule.severity}
                    onChange={(e) =>
                      void onUpdateRule(rule.id, { severity: e.target.value as RiskSeverity })
                    }
                    className="min-h-[32px] px-1.5 rounded bg-surface border border-outline text-muted font-mono text-[11px]"
                  >
                    <option value="critical">Crit</option>
                    <option value="warning">Warn</option>
                    <option value="info">Info</option>
                  </select>
                  {rule.isCustom && (
                    <button
                      type="button"
                      aria-label={`Delete ${rule.name}`}
                      onClick={() => void onDeleteRule(rule.id)}
                      className="min-h-[32px] px-1.5 rounded bg-surface border border-outline hover:border-negative text-muted hover:text-negative cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
