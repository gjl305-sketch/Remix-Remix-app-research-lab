import test from 'node:test';
import assert from 'node:assert/strict';
import { PORTFOLIO_RISK_DATA } from '../data/fixtures';
import { DEFAULT_RISK_THRESHOLD_RULES, evaluatePortfolioRiskAlerts } from './riskAlerts';
import {
  buildPortfolioRiskAuditReport,
  formatPortfolioRiskAuditCsv,
  generatePortfolioRiskAuditPdfBytes,
} from './riskAuditReport';

test('buildPortfolioRiskAuditReport creates deterministic manifest digest, redacts auditor notes, and filters acknowledged alerts when requested', () => {
  const snapshot = { rangeKey: '1M' as const, ...PORTFOLIO_RISK_DATA['1M'] };
  const alerts = evaluatePortfolioRiskAlerts(
    DEFAULT_RISK_THRESHOLD_RULES,
    snapshot,
    new Set(['alert:rule-corr-ceiling:1M'])
  );

  const r1 = buildPortfolioRiskAuditReport(snapshot, DEFAULT_RISK_THRESHOLD_RULES, alerts, {
    includeAcknowledgedAlerts: true,
    auditorNote: 'Verified against acct1-alpaca token=sk-secret12345',
    generatedAt: '2026-12-20T02:00:00Z',
  });
  const r2 = buildPortfolioRiskAuditReport(snapshot, DEFAULT_RISK_THRESHOLD_RULES, alerts, {
    includeAcknowledgedAlerts: true,
    generatedAt: '2026-12-20T02:00:00Z',
  });

  assert.equal(r1.manifest_digest, r2.manifest_digest);
  assert.equal(r1.audit_id, r2.audit_id);
  assert.equal(r1.alerts.length, 2);
  assert.ok(!r1.auditor_note.includes('acct1-alpaca'));
  assert.ok(!r1.auditor_note.includes('sk-secret12345'));

  const unackedOnly = buildPortfolioRiskAuditReport(snapshot, DEFAULT_RISK_THRESHOLD_RULES, alerts, {
    includeAcknowledgedAlerts: false,
  });
  assert.equal(unackedOnly.alerts.length, 1);
  assert.equal(unackedOnly.alerts[0].ruleId, 'rule-dd-limit');
});

test('formatPortfolioRiskAuditCsv neutralizes spreadsheet formula injection and includes correlation & rules sections', () => {
  const snapshot = { rangeKey: 'YTD' as const, ...PORTFOLIO_RISK_DATA['YTD'] };
  const alerts = evaluatePortfolioRiskAlerts(DEFAULT_RISK_THRESHOLD_RULES, snapshot);
  const report = buildPortfolioRiskAuditReport(snapshot, DEFAULT_RISK_THRESHOLD_RULES, alerts, {
    auditorNote: '=CMD|calc!A0',
    includeCorrelationMatrix: true,
    includeConfiguredRules: true,
    generatedAt: '2026-12-20T02:00:00Z',
  });

  const csv = formatPortfolioRiskAuditCsv(report);
  assert.match(csv.filename, /^aud-risk-ytd-[a-f0-9]{8}-summary\.csv$/);
  assert.ok(csv.content.includes("'=CMD|calc!A0"));
  assert.ok(csv.content.includes('CORRELATION_MATRIX'));
  assert.ok(csv.content.includes('RULE_ID'));
  assert.ok(csv.content.includes('Max Drawdown Breach'));
});

test('generatePortfolioRiskAuditPdfBytes produces a valid non-empty %PDF binary document', () => {
  const snapshot = { rangeKey: '1M' as const, ...PORTFOLIO_RISK_DATA['1M'] };
  const alerts = evaluatePortfolioRiskAlerts(DEFAULT_RISK_THRESHOLD_RULES, snapshot);
  const report = buildPortfolioRiskAuditReport(snapshot, DEFAULT_RISK_THRESHOLD_RULES, alerts, {
    auditorNote: 'Quarterly synthetic book risk committee review.',
    generatedAt: '2026-12-20T02:00:00Z',
  });

  const pdf = generatePortfolioRiskAuditPdfBytes(report);
  assert.match(pdf.filename, /^aud-risk-1m-[a-f0-9]{8}-report\.pdf$/);
  assert.ok(pdf.bytes.byteLength > 1500);
  const header = new TextDecoder('ascii').decode(pdf.bytes.slice(0, 5));
  assert.equal(header, '%PDF-');
});
