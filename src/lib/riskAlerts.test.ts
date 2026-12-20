import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RISK_THRESHOLD_RULES,
  evaluatePortfolioRiskAlerts,
  evaluateSetupRiskAlerts,
  parsePortfolioMetrics,
  summarizeRiskBrief,
  validateThresholdRuleInput,
} from './riskAlerts';
import { PORTFOLIO_RISK_DATA } from '../data/fixtures';

test('parsePortfolioMetrics extracts signed drawdown, VaR magnitude, exposure, beta, and peak off-diagonal correlation', () => {
  const parsed = parsePortfolioMetrics({ rangeKey: '1M', ...PORTFOLIO_RISK_DATA['1M'] });
  assert.equal(parsed.maxDrawdownPct, -2.42);
  assert.equal(parsed.dailyVarUsd, 1120);
  assert.equal(parsed.grossExposurePct, 64.2);
  assert.equal(parsed.netBeta, 0.38);
  assert.equal(parsed.maxCrossDeskCorr, 0.39);
});

test('evaluatePortfolioRiskAlerts flags drawdown and correlation breaches on 1M and sorts critical first', () => {
  const alerts = evaluatePortfolioRiskAlerts(
    DEFAULT_RISK_THRESHOLD_RULES,
    { rangeKey: '1M', ...PORTFOLIO_RISK_DATA['1M'] },
    new Set(['alert:rule-corr-ceiling:1M'])
  );

  assert.equal(alerts.length, 2);
  assert.equal(alerts[0].ruleId, 'rule-dd-limit');
  assert.equal(alerts[0].severity, 'critical');
  assert.equal(alerts[0].acknowledged, false);
  assert.equal(alerts[1].ruleId, 'rule-corr-ceiling');
  assert.equal(alerts[1].acknowledged, true);
});

test('evaluatePortfolioRiskAlerts respects disabled rules and stricter custom thresholds', () => {
  const rules = DEFAULT_RISK_THRESHOLD_RULES.map((r) =>
    r.id === 'rule-dd-limit' ? { ...r, enabled: false } : r
  );
  const alerts = evaluatePortfolioRiskAlerts(rules, {
    rangeKey: '1W',
    ...PORTFOLIO_RISK_DATA['1W'],
  });
  // Only correlation 0.42 > 0.35 triggers on 1W when drawdown rule is disabled
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].ruleId, 'rule-corr-ceiling');
});

test('evaluateSetupRiskAlerts triggers capital, total exposure, slippage, and Desk 3 gap alerts', () => {
  const alerts = evaluateSetupRiskAlerts(DEFAULT_RISK_THRESHOLD_RULES, {
    capitalPerDesk: 30000,
    deskCount: 3,
    includesDesk3: true,
    slippagePerSideBps: 8, // 16 bps round trip > 12 bps threshold
    mode: 'agent-simulation',
    startDate: '2026-12-18',
    endDate: '2026-12-18',
  });

  const ids = alerts.map((a) => a.ruleId);
  assert.ok(ids.includes('rule-setup-cap-desk'));
  assert.ok(ids.includes('rule-setup-total-cap'));
  assert.ok(ids.includes('rule-setup-slippage'));
  assert.ok(ids.includes('rule-setup-desk3-gap'));
  assert.equal(alerts[0].severity, 'critical');
});

test('validateThresholdRuleInput accepts valid custom rule and rejects invalid metric or blank name', () => {
  const okRes = validateThresholdRuleInput({
    name: 'Tight Daily VaR Guard',
    metric: 'daily_var_usd',
    operator: 'gt',
    threshold: 900,
    severity: 'critical',
  });
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.rule.scope, 'portfolio');
    assert.equal(okRes.rule.unit, 'USD');
  }

  const badName = validateThresholdRuleInput({
    name: '   ',
    metric: 'daily_var_usd',
    threshold: 900,
  });
  assert.equal(badName.ok, false);

  const badMetric = validateThresholdRuleInput({
    name: 'Unknown',
    metric: 'not_a_metric',
    threshold: 10,
  });
  assert.equal(badMetric.ok, false);
});

test('summarizeRiskBrief produces concise status for zero and active alerts', () => {
  assert.match(summarizeRiskBrief([], 'Portfolio 1W'), /0 active breaches/);
  const alerts = evaluatePortfolioRiskAlerts(DEFAULT_RISK_THRESHOLD_RULES, {
    rangeKey: 'YTD',
    ...PORTFOLIO_RISK_DATA['YTD'],
  });
  const brief = summarizeRiskBrief(alerts, 'Portfolio YTD');
  assert.match(brief, /Max Drawdown Breach/);
  assert.match(brief, /Daily VaR Ceiling/);
});
