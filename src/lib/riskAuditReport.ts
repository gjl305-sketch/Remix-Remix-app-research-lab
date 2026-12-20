/**
 * Pure Portfolio Risk Audit Report builder + CSV & formatted PDF generators.
 * Shared across Express export endpoints, frontend audit preview drawer, and node:test suites.
 */

import { jsPDF } from 'jspdf';
import {
  canonicalJson,
  redactSensitiveText,
  sanitizeCsvCell,
  sha256Hex,
} from './backtestEngine';
import {
  METRIC_METADATA,
  formatMetricValue,
  parsePortfolioMetrics,
  type ParsedPortfolioMetrics,
  type PortfolioSnapshotInput,
  type RiskAlertNotification,
  type RiskOperator,
  type RiskThresholdRule,
} from './riskAlerts';

export interface RiskAuditExportOptions {
  includeCorrelationMatrix?: boolean;
  includeConfiguredRules?: boolean;
  includeAcknowledgedAlerts?: boolean;
  auditorNote?: string;
  generatedAt?: string;
}

export interface PortfolioRiskAuditReport {
  schema_version: 1;
  audit_id: string;
  manifest_digest: string;
  generated_at: string;
  evidence_class: 'backtest';
  influences_execution: false;
  range_key: '1W' | '1M' | 'YTD';
  range_label: string;
  net_usd: number;
  metrics: ParsedPortfolioMetrics;
  corr_desks: readonly [string, string, string];
  corr_matrix: number[][];
  alerts: RiskAlertNotification[];
  rules: RiskThresholdRule[];
  auditor_note: string;
  options: {
    includeCorrelationMatrix: boolean;
    includeConfiguredRules: boolean;
    includeAcknowledgedAlerts: boolean;
  };
}

const OPERATOR_SYMBOLS: Record<RiskOperator, string> = {
  gt: '>',
  gte: '>=',
  lt: '<',
  lte: '<=',
};

export function buildPortfolioRiskAuditReport(
  snapshot: PortfolioSnapshotInput,
  rules: RiskThresholdRule[],
  alerts: RiskAlertNotification[],
  options: RiskAuditExportOptions = {}
): PortfolioRiskAuditReport {
  const includeCorrelationMatrix = options.includeCorrelationMatrix !== false;
  const includeConfiguredRules = options.includeConfiguredRules !== false;
  const includeAcknowledgedAlerts = options.includeAcknowledgedAlerts !== false;
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const safeNote = redactSensitiveText(String(options.auditorNote ?? '').trim()).slice(0, 600);

  const metrics = parsePortfolioMetrics(snapshot);
  const filteredAlerts = includeAcknowledgedAlerts
    ? alerts
    : alerts.filter((a) => !a.acknowledged);
  const portfolioRules = rules.filter((r) => r.scope === 'portfolio');

  const digestSource = canonicalJson({
    range_key: snapshot.rangeKey,
    net_usd: snapshot.netUsd,
    metrics,
    alerts: filteredAlerts.map((a) => ({
      id: a.id,
      severity: a.severity,
      currentValue: a.currentValue,
      thresholdValue: a.thresholdValue,
      acknowledged: a.acknowledged,
    })),
    rules: portfolioRules.map((r) => ({
      id: r.id,
      metric: r.metric,
      operator: r.operator,
      threshold: r.threshold,
      enabled: r.enabled,
    })),
  });
  const hex = sha256Hex(digestSource);
  const manifestDigest = `sha256:${hex.slice(0, 24)}`;
  const auditId = `aud-risk-${snapshot.rangeKey.toLowerCase()}-${hex.slice(0, 8)}`;

  return {
    schema_version: 1,
    audit_id: auditId,
    manifest_digest: manifestDigest,
    generated_at: generatedAt,
    evidence_class: 'backtest',
    influences_execution: false,
    range_key: snapshot.rangeKey,
    range_label: snapshot.label,
    net_usd: snapshot.netUsd,
    metrics,
    corr_desks: ['alpaca-1', 'alpaca-2', 'alpaca-3'],
    corr_matrix: snapshot.corr.map((row) => [...row]),
    alerts: filteredAlerts,
    rules: portfolioRules,
    auditor_note: safeNote,
    options: {
      includeCorrelationMatrix,
      includeConfiguredRules,
      includeAcknowledgedAlerts,
    },
  };
}

export function formatPortfolioRiskAuditCsv(report: PortfolioRiskAuditReport): {
  filename: string;
  content: string;
} {
  const row = (cells: (string | number | boolean | null | undefined)[]) =>
    cells.map(sanitizeCsvCell).join(',');

  const lines: string[] = [];

  // Section 1: Provenance & Executive Risk Summary
  lines.push(row(['SECTION', 'KEY', 'VALUE', 'DETAIL', 'STATUS']));
  lines.push(row(['AUDIT_META', 'Audit ID', report.audit_id, report.range_label, 'verified']));
  lines.push(row(['AUDIT_META', 'Generated At (UTC)', report.generated_at, 'Fib Station Backtest Laboratory', 'read_only']));
  lines.push(row(['AUDIT_META', 'Manifest Digest', report.manifest_digest, 'evidence_class=backtest', 'influences_execution=false']));
  lines.push(row(['KPI_SUMMARY', 'Net Synthetic P&L (USD)', `$${report.net_usd.toLocaleString('en-US')}`, report.range_key, 'synthetic']));
  lines.push(row(['KPI_SUMMARY', 'Max Underwater Drawdown', `${report.metrics.maxDrawdownPct.toFixed(2)}%`, report.range_key, report.alerts.some((a) => a.metric === 'max_drawdown_pct') ? 'BREACH' : 'OK']));
  lines.push(row(['KPI_SUMMARY', 'Daily 95% VaR (Loss Magnitude)', `$${report.metrics.dailyVarUsd.toLocaleString('en-US')}`, report.range_key, report.alerts.some((a) => a.metric === 'daily_var_usd') ? 'BREACH' : 'OK']));
  lines.push(row(['KPI_SUMMARY', 'Combined Gross Exposure', `${report.metrics.grossExposurePct.toFixed(1)}%`, report.range_key, report.alerts.some((a) => a.metric === 'gross_exposure_pct') ? 'BREACH' : 'OK']));
  lines.push(row(['KPI_SUMMARY', 'Portfolio Net Beta (SPY)', report.metrics.netBeta.toFixed(2), report.range_key, report.alerts.some((a) => a.metric === 'net_beta') ? 'BREACH' : 'OK']));
  lines.push(row(['KPI_SUMMARY', 'Peak Cross-Desk Correlation', report.metrics.maxCrossDeskCorr.toFixed(2), report.range_key, report.alerts.some((a) => a.metric === 'cross_desk_corr') ? 'BREACH' : 'OK']));
  lines.push(row(['KPI_SUMMARY', 'Active Unacknowledged Breaches', report.alerts.filter((a) => !a.acknowledged).length, `${report.alerts.length} total in report`, report.alerts.some((a) => !a.acknowledged) ? 'ACTION_REQUIRED' : 'CLEAR']));

  if (report.auditor_note) {
    lines.push(row(['AUDITOR_NOTE', 'Comment', report.auditor_note, 'redacted', 'recorded']));
  }

  lines.push('');

  // Section 2: Active Risk Threshold Breaches
  lines.push(row(['BREACH_ID', 'RULE_NAME', 'SEVERITY', 'CURRENT_VALUE', 'THRESHOLD_LIMIT', 'DELTA', 'ACKNOWLEDGED', 'MESSAGE']));
  if (report.alerts.length === 0) {
    lines.push(row(['NONE', 'All configured thresholds within bounds', 'info', '0', '0', 'within_limit', 'true', 'No breaches detected for selected range.']));
  } else {
    for (const alert of report.alerts) {
      lines.push(
        row([
          alert.id,
          alert.ruleName,
          alert.severity.toUpperCase(),
          alert.formattedCurrent,
          alert.formattedThreshold,
          alert.deltaSummary,
          alert.acknowledged ? 'yes' : 'no',
          redactSensitiveText(alert.message),
        ])
      );
    }
  }

  if (report.options.includeCorrelationMatrix) {
    lines.push('');
    lines.push(row(['CORRELATION_MATRIX', report.corr_desks[0], report.corr_desks[1], report.corr_desks[2]]));
    report.corr_matrix.forEach((vals, idx) => {
      lines.push(
        row([
          report.corr_desks[idx] ?? `desk-${idx + 1}`,
          vals[0]?.toFixed(2) ?? '',
          vals[1]?.toFixed(2) ?? '',
          vals[2]?.toFixed(2) ?? '',
        ])
      );
    });
  }

  if (report.options.includeConfiguredRules) {
    lines.push('');
    lines.push(row(['RULE_ID', 'RULE_NAME', 'METRIC', 'OPERATOR', 'THRESHOLD', 'SEVERITY', 'ENABLED', 'DESCRIPTION']));
    for (const r of report.rules) {
      lines.push(
        row([
          r.id,
          r.name,
          METRIC_METADATA[r.metric]?.label ?? r.metric,
          OPERATOR_SYMBOLS[r.operator],
          formatMetricValue(r.threshold, r.unit),
          r.severity.toUpperCase(),
          r.enabled ? 'enabled' : 'disabled',
          redactSensitiveText(r.description),
        ])
      );
    }
  }

  return {
    filename: `${report.audit_id}-summary.csv`,
    content: lines.join('\n'),
  };
}

export function generatePortfolioRiskAuditPdfBytes(report: PortfolioRiskAuditReport): {
  filename: string;
  bytes: Uint8Array;
} {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'letter',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth(); // 612
  const pageH = doc.internal.pageSize.getHeight(); // 792
  const margin = 40;
  const contentW = pageW - margin * 2;
  let y = 0;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 56) {
      doc.addPage();
      y = 48;
    }
  };

  // Top Header Banner (Obsidian architectural aesthetic)
  doc.setFillColor(15, 22, 36);
  doc.rect(0, 0, pageW, 92, 'F');
  doc.setFillColor(217, 164, 82);
  doc.rect(0, 92, pageW, 3, 'F');

  doc.setTextColor(243, 244, 246);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('Fib Station — Portfolio Risk Audit Report', margin, 36);

  doc.setTextColor(217, 164, 82);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(`Window: ${report.range_label}  ·  Audit ID: ${report.audit_id}`, margin, 55);

  doc.setTextColor(156, 163, 175);
  doc.setFont('courier', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Generated: ${report.generated_at}  ·  PAPER / SYNTHETIC  ·  evidence_class: backtest  ·  influences_execution: false`,
    margin,
    74
  );

  y = 114;

  // Section 1: Executive KPI Grid (3 columns x 2 rows)
  doc.setTextColor(20, 26, 38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text('1. Executive Risk Snapshot', margin, y);
  y += 12;

  const breachedMetrics = new Set(report.alerts.map((a) => a.metric));
  const kpis = [
    {
      label: 'Net Synthetic P&L',
      value: `${report.net_usd >= 0 ? '+' : '-'}$${Math.abs(report.net_usd).toLocaleString('en-US')}`,
      status: 'SYNTHETIC',
      alert: false,
    },
    {
      label: 'Max Underwater Drawdown',
      value: `${report.metrics.maxDrawdownPct.toFixed(2)}%`,
      status: breachedMetrics.has('max_drawdown_pct') ? 'BREACH' : 'WITHIN LIMIT',
      alert: breachedMetrics.has('max_drawdown_pct'),
    },
    {
      label: 'Daily 95% VaR (Loss)',
      value: `-$${report.metrics.dailyVarUsd.toLocaleString('en-US')}`,
      status: breachedMetrics.has('daily_var_usd') ? 'BREACH' : 'WITHIN LIMIT',
      alert: breachedMetrics.has('daily_var_usd'),
    },
    {
      label: 'Combined Gross Exposure',
      value: `${report.metrics.grossExposurePct.toFixed(1)}%`,
      status: breachedMetrics.has('gross_exposure_pct') ? 'BREACH' : 'WITHIN LIMIT',
      alert: breachedMetrics.has('gross_exposure_pct'),
    },
    {
      label: 'Portfolio Net Beta (SPY)',
      value: report.metrics.netBeta.toFixed(2),
      status: breachedMetrics.has('net_beta') ? 'BREACH' : 'WITHIN LIMIT',
      alert: breachedMetrics.has('net_beta'),
    },
    {
      label: 'Peak Cross-Desk Correlation',
      value: report.metrics.maxCrossDeskCorr.toFixed(2),
      status: breachedMetrics.has('cross_desk_corr') ? 'BREACH' : 'WITHIN LIMIT',
      alert: breachedMetrics.has('cross_desk_corr'),
    },
  ];

  const cardGap = 10;
  const cardW = (contentW - cardGap * 2) / 3;
  const cardH = 52;

  kpis.forEach((kpi, idx) => {
    const col = idx % 3;
    const rowIdx = Math.floor(idx / 3);
    const cx = margin + col * (cardW + cardGap);
    const cy = y + rowIdx * (cardH + 8);

    doc.setFillColor(kpi.alert ? 254 : 247, kpi.alert ? 242 : 249, kpi.alert ? 242 : 252);
    doc.setDrawColor(kpi.alert ? 220 : 210, kpi.alert ? 38 : 218, kpi.alert ? 38 : 230);
    doc.roundedRect(cx, cy, cardW, cardH, 4, 4, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 110, 128);
    doc.text(kpi.label, cx + 10, cy + 16);

    doc.setFont('courier', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(kpi.alert ? 185 : 15, kpi.alert ? 28 : 23, kpi.alert ? 28 : 42);
    doc.text(kpi.value, cx + 10, cy + 34);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(kpi.alert ? 185 : 22, kpi.alert ? 28 : 130, kpi.alert ? 28 : 78);
    doc.text(kpi.status, cx + 10, cy + 45);
  });

  y += cardH * 2 + 28;

  // Section 2: Active Threshold Breaches & Notifications
  ensureSpace(90);
  doc.setTextColor(20, 26, 38);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  const unackedCount = report.alerts.filter((a) => !a.acknowledged).length;
  doc.text(
    `2. Risk Threshold Breaches (${report.alerts.length} in report · ${unackedCount} unacknowledged)`,
    margin,
    y
  );
  y += 12;

  if (report.alerts.length === 0) {
    doc.setFillColor(240, 253, 244);
    doc.setDrawColor(134, 239, 172);
    doc.roundedRect(margin, y, contentW, 28, 4, 4, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(21, 128, 61);
    doc.text(
      'All enabled portfolio risk threshold rules are currently within configured limits.',
      margin + 12,
      y + 18
    );
    y += 42;
  } else {
    // Table Header
    doc.setFillColor(23, 32, 49);
    doc.rect(margin, y, contentW, 22, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(243, 244, 246);
    doc.text('Rule Name', margin + 8, y + 14);
    doc.text('Severity', margin + 172, y + 14);
    doc.text('Current', margin + 236, y + 14);
    doc.text('Limit', margin + 308, y + 14);
    doc.text('State', margin + 382, y + 14);
    doc.text('Delta', margin + 432, y + 14);
    y += 22;

    report.alerts.forEach((alert, idx) => {
      ensureSpace(38);
      const rowH = 34;
      doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, rowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(alert.ruleName.slice(0, 32), margin + 8, y + 13);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(redactSensitiveText(alert.message).slice(0, 92), margin + 8, y + 26);

      // Severity color
      doc.setFont('courier', 'bold');
      doc.setFontSize(8);
      if (alert.severity === 'critical') doc.setTextColor(185, 28, 28);
      else if (alert.severity === 'warning') doc.setTextColor(180, 83, 9);
      else doc.setTextColor(29, 78, 216);
      doc.text(alert.severity.toUpperCase(), margin + 172, y + 13);

      doc.setTextColor(15, 23, 42);
      doc.text(alert.formattedCurrent, margin + 236, y + 13);
      doc.text(alert.formattedThreshold, margin + 308, y + 13);
      doc.text(alert.acknowledged ? 'ACK' : 'OPEN', margin + 382, y + 13);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text(alert.deltaSummary.slice(0, 22), margin + 432, y + 13);

      y += rowH;
    });
    y += 18;
  }

  // Section 3: Cross-Desk Correlation Matrix (optional)
  if (report.options.includeCorrelationMatrix) {
    ensureSpace(125);
    doc.setTextColor(20, 26, 38);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text('3. Cross-Desk Correlation Matrix', margin, y);
    y += 12;

    const corrRule = report.rules.find((r) => r.metric === 'cross_desk_corr' && r.enabled);
    const corrCeiling = corrRule ? corrRule.threshold : 0.35;
    const colW = contentW / 4;

    // Header row
    doc.setFillColor(23, 32, 49);
    doc.rect(margin, y, contentW, 20, 'F');
    doc.setFont('courier', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(243, 244, 246);
    doc.text('Desk ID', margin + 10, y + 13);
    report.corr_desks.forEach((desk, i) => {
      doc.text(desk, margin + colW * (i + 1) + 10, y + 13);
    });
    y += 20;

    report.corr_matrix.forEach((vals, ri) => {
      doc.setDrawColor(226, 232, 240);
      doc.setFillColor(ri % 2 === 0 ? 255 : 248, ri % 2 === 0 ? 255 : 250, ri % 2 === 0 ? 255 : 252);
      doc.rect(margin, y, contentW, 22, 'FD');

      doc.setFont('courier', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(30, 41, 59);
      doc.text(report.corr_desks[ri] ?? `desk-${ri + 1}`, margin + 10, y + 14);

      vals.forEach((v, ci) => {
        const isBreach = ri !== ci && Math.abs(v) > corrCeiling;
        if (isBreach) doc.setTextColor(180, 83, 9);
        else if (ri === ci) doc.setTextColor(71, 85, 105);
        else doc.setTextColor(21, 128, 61);
        doc.setFont('courier', isBreach ? 'bold' : 'normal');
        doc.text(
          `${v.toFixed(2)}${isBreach ? ' *' : ''}`,
          margin + colW * (ci + 1) + 10,
          y + 14
        );
      });
      y += 22;
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`* Off-diagonal correlation exceeding configured ceiling (> ${corrCeiling.toFixed(2)}).`, margin, y + 11);
    y += 26;
  }

  // Section 4: Configured Portfolio Risk Threshold Rules (optional)
  if (report.options.includeConfiguredRules) {
    ensureSpace(95);
    doc.setTextColor(20, 26, 38);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.text(`4. Configured Portfolio Threshold Rules (${report.rules.length})`, margin, y);
    y += 12;

    doc.setFillColor(23, 32, 49);
    doc.rect(margin, y, contentW, 20, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(243, 244, 246);
    doc.text('Rule Name', margin + 8, y + 13);
    doc.text('Metric', margin + 175, y + 13);
    doc.text('Threshold', margin + 345, y + 13);
    doc.text('Severity', margin + 430, y + 13);
    doc.text('State', margin + 485, y + 13);
    y += 20;

    report.rules.forEach((rule, idx) => {
      ensureSpace(24);
      doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(margin, y, contentW, 22, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(rule.name.slice(0, 32), margin + 8, y + 14);
      doc.setTextColor(71, 85, 105);
      doc.text((METRIC_METADATA[rule.metric]?.label ?? rule.metric).slice(0, 30), margin + 175, y + 14);

      doc.setFont('courier', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${OPERATOR_SYMBOLS[rule.operator]} ${formatMetricValue(rule.threshold, rule.unit)}`,
        margin + 345,
        y + 14
      );
      doc.setFont('courier', 'normal');
      doc.text(rule.severity.toUpperCase(), margin + 430, y + 14);
      doc.text(rule.enabled ? 'ON' : 'OFF', margin + 485, y + 14);
      y += 22;
    });
    y += 18;
  }

  // Optional Auditor Note
  if (report.auditor_note) {
    ensureSpace(64);
    doc.setTextColor(20, 26, 38);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Auditor Note', margin, y);
    y += 10;

    const wrapped = doc.splitTextToSize(report.auditor_note, contentW - 20) as string[];
    const boxH = Math.max(28, wrapped.length * 12 + 16);
    ensureSpace(boxH + 10);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, y, contentW, boxH, 4, 4, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(wrapped, margin + 10, y + 16);
    y += boxH + 14;
  }

  // Footer with SHA-256 manifest digest and page numbering on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageH - 38, pageW - margin, pageH - 38);
    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Manifest: ${report.manifest_digest}  ·  Redacted export (no broker credentials or raw prompts)`,
      margin,
      pageH - 24
    );
    doc.text(`Page ${p} of ${totalPages}`, pageW - margin, pageH - 24, { align: 'right' });
  }

  const arrayBuffer = doc.output('arraybuffer');
  return {
    filename: `${report.audit_id}-report.pdf`,
    bytes: new Uint8Array(arrayBuffer),
  };
}
