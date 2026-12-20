import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, FileSpreadsheet, FileText, ShieldAlert, X } from 'lucide-react';
import { BacktestApiError, exportPortfolioRiskAudit } from '../../api/backtestClient';
import {
  buildPortfolioRiskAuditReport,
  type PortfolioRiskAuditReport,
} from '../../lib/riskAuditReport';
import type {
  PortfolioSnapshotInput,
  RiskAlertNotification,
  RiskThresholdRule,
} from '../../lib/riskAlerts';

interface RiskAuditExportDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshot: PortfolioSnapshotInput;
  rules: RiskThresholdRule[];
  alerts: RiskAlertNotification[];
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const RiskAuditExportDrawer: React.FC<RiskAuditExportDrawerProps> = ({
  open,
  onClose,
  snapshot,
  rules,
  alerts,
}) => {
  const [includeCorrelationMatrix, setIncludeCorrelationMatrix] = useState(true);
  const [includeConfiguredRules, setIncludeConfiguredRules] = useState(true);
  const [includeAcknowledgedAlerts, setIncludeAcknowledgedAlerts] = useState(true);
  const [auditorNote, setAuditorNote] = useState('');
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'csv' | null>(null);
  const [exportReceipt, setExportReceipt] = useState<{
    format: 'pdf' | 'csv';
    filename: string;
    auditId: string;
    manifestDigest: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const previewReport: PortfolioRiskAuditReport = useMemo(
    () =>
      buildPortfolioRiskAuditReport(snapshot, rules, alerts, {
        includeCorrelationMatrix,
        includeConfiguredRules,
        includeAcknowledgedAlerts,
        auditorNote,
        generatedAt: 'Live Preview',
      }),
    [
      snapshot,
      rules,
      alerts,
      includeCorrelationMatrix,
      includeConfiguredRules,
      includeAcknowledgedAlerts,
      auditorNote,
    ]
  );

  if (!open) return null;

  const handleDownload = async (format: 'pdf' | 'csv') => {
    setExportingFormat(format);
    setExportError(null);
    setExportReceipt(null);
    try {
      const res = await exportPortfolioRiskAudit({
        range: snapshot.rangeKey,
        format,
        includeCorrelationMatrix,
        includeConfiguredRules,
        includeAcknowledgedAlerts,
        auditorNote,
      });
      triggerBlobDownload(res.blob, res.filename);
      setExportReceipt({
        format,
        filename: res.filename,
        auditId: res.auditId,
        manifestDigest: res.manifestDigest,
      });
    } catch (err) {
      if (err instanceof BacktestApiError) {
        setExportError(`${err.code}: ${err.message}`);
      } else {
        setExportError(err instanceof Error ? err.message : 'Audit export failed.');
      }
    } finally {
      setExportingFormat(null);
    }
  };

  const breachedMetrics = new Set(previewReport.alerts.map((a) => a.metric));

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Export portfolio risk audit report"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[560px] h-full bg-surface border-l border-outline-strong flex flex-col overflow-hidden shadow-2xl">
        {/* Drawer Header */}
        <div className="px-5 py-4 bg-surface-alt border-b border-outline flex items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-[17px] text-on-surface">
              Portfolio Risk Audit Report Export
            </h2>
            <p className="font-mono text-[11px] text-muted tabular-nums">
              {previewReport.audit_id} · {previewReport.manifest_digest}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audit export drawer"
            className="min-h-[36px] min-w-[36px] rounded bg-well border border-outline hover:border-primary text-muted hover:text-on-surface inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
          {/* Provenance & Scope Preview */}
          <div className="p-3.5 rounded-lg bg-well border border-outline flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-semibold text-on-surface">
                Audit Scope: {previewReport.range_label}
              </span>
              <span className="font-mono text-[11px] text-positive">
                evidence_class: backtest · exec=false
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 font-mono text-[11px] tabular-nums">
              <div className="p-2 rounded bg-surface border border-outline">
                <span className="block text-[10px] font-body text-muted">Net P&amp;L</span>
                <span className="text-positive font-semibold">
                  +${previewReport.net_usd.toLocaleString('en-US')}
                </span>
              </div>
              <div
                className={`p-2 rounded bg-surface border ${
                  breachedMetrics.has('max_drawdown_pct') ? 'border-negative/60' : 'border-outline'
                }`}
              >
                <span className="block text-[10px] font-body text-muted">Max DD</span>
                <span
                  className={
                    breachedMetrics.has('max_drawdown_pct')
                      ? 'text-negative font-semibold'
                      : 'text-on-surface font-semibold'
                  }
                >
                  {previewReport.metrics.maxDrawdownPct.toFixed(2)}%
                </span>
              </div>
              <div
                className={`p-2 rounded bg-surface border ${
                  breachedMetrics.has('daily_var_usd') ? 'border-warning/60' : 'border-outline'
                }`}
              >
                <span className="block text-[10px] font-body text-muted">Daily VaR</span>
                <span className="text-warning font-semibold">
                  -${previewReport.metrics.dailyVarUsd.toLocaleString('en-US')}
                </span>
              </div>
              <div className="p-2 rounded bg-surface border border-outline">
                <span className="block text-[10px] font-body text-muted">Gross Exp</span>
                <span className="text-on-surface font-semibold">
                  {previewReport.metrics.grossExposurePct.toFixed(1)}%
                </span>
              </div>
              <div className="p-2 rounded bg-surface border border-outline">
                <span className="block text-[10px] font-body text-muted">Net Beta</span>
                <span className="text-on-surface font-semibold">
                  {previewReport.metrics.netBeta.toFixed(2)}
                </span>
              </div>
              <div
                className={`p-2 rounded bg-surface border ${
                  breachedMetrics.has('cross_desk_corr') ? 'border-warning/60' : 'border-outline'
                }`}
              >
                <span className="block text-[10px] font-body text-muted">Peak Corr</span>
                <span
                  className={
                    breachedMetrics.has('cross_desk_corr')
                      ? 'text-warning font-semibold'
                      : 'text-on-surface font-semibold'
                  }
                >
                  {previewReport.metrics.maxCrossDeskCorr.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Report Sections & Options */}
          <fieldset className="p-3.5 rounded-lg bg-well border border-outline flex flex-col gap-2.5">
            <legend className="text-[11px] font-semibold uppercase tracking-wide text-muted px-1">
              Included Audit Sections
            </legend>

            <label className="flex items-center justify-between gap-2 text-[12px] text-on-surface cursor-pointer">
              <span>Cross-Desk Correlation Matrix (3×3 desks)</span>
              <input
                type="checkbox"
                checked={includeCorrelationMatrix}
                onChange={(e) => setIncludeCorrelationMatrix(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-[12px] text-on-surface cursor-pointer">
              <span>Configured Portfolio Threshold Rules ({previewReport.rules.length})</span>
              <input
                type="checkbox"
                checked={includeConfiguredRules}
                onChange={(e) => setIncludeConfiguredRules(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
            </label>

            <label className="flex items-center justify-between gap-2 text-[12px] text-on-surface cursor-pointer">
              <span>Include Acknowledged Breaches ({alerts.filter((a) => a.acknowledged).length})</span>
              <input
                type="checkbox"
                checked={includeAcknowledgedAlerts}
                onChange={(e) => setIncludeAcknowledgedAlerts(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
            </label>
          </fieldset>

          {/* Optional Auditor Comment */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="audit-note-input" className="text-[12px] font-semibold text-on-surface">
              Auditor Note (Optional · Automatically Redacted)
            </label>
            <textarea
              id="audit-note-input"
              rows={3}
              maxLength={600}
              value={auditorNote}
              onChange={(e) => setAuditorNote(e.target.value)}
              placeholder="Add committee sign-off notes, exception context, or mitigation tracking..."
              className="w-full px-3 py-2 rounded-lg bg-well border border-outline text-on-surface text-[12px] focus:border-primary focus:outline-none"
            />
          </div>

          {/* Breaches Preview Table */}
          <div className="flex flex-col gap-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Breaches Included in Export ({previewReport.alerts.length})
            </div>
            {previewReport.alerts.length === 0 ? (
              <div className="p-3 rounded-lg bg-well border border-outline text-[12px] text-positive">
                0 threshold breaches in scope — clean audit pass.
              </div>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {previewReport.alerts.map((a) => (
                  <li
                    key={a.id}
                    className="p-2.5 rounded-lg bg-well border border-outline flex items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-on-surface truncate">{a.ruleName}</div>
                      <div className="font-mono text-[11px] text-muted tabular-nums">
                        {a.formattedCurrent} vs {a.formattedThreshold} ·{' '}
                        {a.acknowledged ? 'Acknowledged' : 'Open'}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[10px] uppercase px-1.5 py-0.5 rounded border shrink-0 ${
                        a.severity === 'critical'
                          ? 'text-negative border-negative/50'
                          : a.severity === 'warning'
                            ? 'text-warning border-warning/50'
                            : 'text-primary border-primary/50'
                      }`}
                    >
                      {a.severity}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Error or Download Receipt */}
          {exportError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-well border border-negative text-[12px] text-negative flex items-start gap-2"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="font-mono text-[11px]">{exportError}</span>
            </div>
          )}

          {exportReceipt && (
            <div
              role="status"
              className="p-3 rounded-lg bg-well border border-positive text-[12px] text-positive flex items-start gap-2"
            >
              <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-semibold">
                  Downloaded {exportReceipt.format.toUpperCase()} Audit Report
                </div>
                <div className="font-mono text-[11px] text-on-surface truncate mt-0.5">
                  {exportReceipt.filename}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sticky Footer Actions */}
        <div className="px-5 py-3.5 bg-surface-alt border-t border-outline grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleDownload('pdf')}
            className="min-h-[42px] px-4 rounded-lg bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center justify-center gap-2 hover:bg-primary-active disabled:opacity-60 transition-colors cursor-pointer"
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>{exportingFormat === 'pdf' ? 'Building PDF...' : 'Download PDF Report'}</span>
          </button>

          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={() => void handleDownload('csv')}
            className="min-h-[42px] px-4 rounded-lg bg-well border border-outline-strong hover:border-primary text-on-surface text-[13px] font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>{exportingFormat === 'csv' ? 'Building CSV...' : 'Download CSV Summary'}</span>
          </button>
        </div>

        <div className="px-5 py-2 bg-surface border-t border-outline text-[11px] text-muted flex items-center justify-between">
          <span>Formula-safe CSV · Redacted PDF provenance</span>
          <span className="inline-flex items-center gap-1 font-mono">
            <Download className="w-3 h-3" aria-hidden="true" />
            no-store
          </span>
        </div>
      </div>
    </div>
  );
};
