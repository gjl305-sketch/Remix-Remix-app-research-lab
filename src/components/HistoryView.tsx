import React, { useEffect, useMemo, useState } from 'react';
import { Moon, Plus, Check, Copy, Link2Off, ShieldCheck, Trash2 } from 'lucide-react';
import {
  BacktestApiError,
  createAgentDelivery,
  createScopedShare,
  fetchDeliveryStatus,
  fetchSanitizedExport,
  generateIdempotencyKey,
  revokeScopedShare,
  verifyScopedShare,
  type ApiDailyRow,
  type ApiDeliveryRecord,
  type ApiRunRecord,
  type ApiScheduleRecord,
  type ApiShareRecord,
} from '../api/backtestClient';
import { computeNextOccurrences, type AgentDestination } from '../lib/backtestEngine';
import { DeliveryPipelineStage, SimulationRun } from '../types/lab';

interface HistoryViewProps {
  runs: ApiRunRecord[];
  dailyRows: ApiDailyRow[];
  activeRun: ApiRunRecord;
  schedules: ApiScheduleRecord[];
  onReopenRun: (run: SimulationRun) => void;
  onDuplicateRun: (run: SimulationRun) => void;
  onToggleSchedule: (id: string, enabled: boolean, version: number) => Promise<void>;
  onCreateSchedule: (payload: {
    name: string;
    timezone: string;
    dayOfWeek: number;
    hour: number;
    minute: number;
    recurring: boolean;
    missPolicy: 'Skip if missed' | 'Run on wake';
  }) => Promise<void>;
  onDeleteSchedule: (id: string, version: number) => Promise<void>;
  onGoCompare: () => void;
}

function triggerFileDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  runs,
  dailyRows,
  activeRun,
  schedules,
  onReopenRun,
  onDuplicateRun,
  onToggleSchedule,
  onCreateSchedule,
  onDeleteSchedule,
  onGoCompare,
}) => {
  const [historyTab, setHistoryTab] = useState<'runs' | 'daily'>('runs');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([runs[0]?.id ?? '']);

  // Schedule creation state
  const [showNewSchedule, setShowNewSchedule] = useState(false);
  const [newSchedName, setNewSchedName] = useState('Sunday Research Replay');
  const [newSchedTz, setNewSchedTz] = useState('America/Chicago');
  const [newSchedDay, setNewSchedDay] = useState(0); // Sunday
  const [newSchedHour, setNewSchedHour] = useState(10);
  const [newSchedPolicy, setNewSchedPolicy] = useState<'Skip if missed' | 'Run on wake'>('Skip if missed');

  // Report Drawer state
  const [reportRun, setReportRun] = useState<ApiRunRecord>(activeRun);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  // Scoped share state
  const [activeShare, setActiveShare] = useState<ApiShareRecord | null>(null);
  const [shareStatusNotice, setShareStatusNotice] = useState<string | null>(null);

  // Agent delivery state
  const [destination, setDestination] = useState<AgentDestination>('hermes');
  const [delivery, setDelivery] = useState<ApiDeliveryRecord | null>(null);
  const [sendingPreview, setSendingPreview] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  useEffect(() => {
    if (!runs.some((r) => r.id === reportRun.id) && runs[0]) {
      setReportRun(runs[0]);
    }
  }, [runs, reportRun.id]);

  // Poll active delivery until acknowledged
  useEffect(() => {
    if (!delivery || delivery.stage === 'acknowledged' || delivery.stage === 'failed') return;
    let active = true;
    const t = window.setInterval(async () => {
      try {
        const res = await fetchDeliveryStatus(delivery.id);
        if (active) setDelivery(res.delivery);
      } catch {
        // ignore transient errors
      }
    }, 180);
    return () => {
      active = false;
      window.clearInterval(t);
    };
  }, [delivery]);

  const previewOccurrences = useMemo(
    () =>
      computeNextOccurrences(
        { dayOfWeek: newSchedDay, hour: newSchedHour, minute: 0, timezone: newSchedTz, recurring: true },
        '2026-12-20T01:00:00Z',
        3
      ),
    [newSchedDay, newSchedHour, newSchedTz]
  );

  const filteredRuns = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return runs;
    return runs.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.sessionLabel.toLowerCase().includes(q) ||
        r.mode.toLowerCase().includes(q) ||
        r.desks.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
    );
  }, [runs, query]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleServerExport = async (format: 'csv' | 'jsonl' | 'json' | 'html') => {
    try {
      const res = await fetchSanitizedExport(reportRun.id, format);
      const mimeMap = {
        csv: 'text/csv;charset=utf-8',
        jsonl: 'application/x-ndjson;charset=utf-8',
        json: 'application/json;charset=utf-8',
        html: 'text/html;charset=utf-8',
      };
      triggerFileDownload(res.filename, res.content, mimeMap[format]);
      setExportNotice(`Downloaded sanitized ${res.filename} (${res.tradeCount} events).`);
      window.setTimeout(() => setExportNotice(null), 3200);
    } catch (err) {
      setExportNotice(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleCreateAndCopyShare = async () => {
    try {
      const { share } = await createScopedShare(reportRun.id);
      setActiveShare(share);
      const shareUrl = `${window.location.origin}/#/history?share=${encodeURIComponent(share.id)}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
      } catch {
        // clipboard unavailable in headless browser
      }
      setShareStatusNotice(`Issued scoped token ${share.id} (24h expiry, credentials redacted).`);
    } catch (err) {
      setShareStatusNotice(err instanceof Error ? err.message : 'Share creation failed.');
    }
  };

  const handleRevokeShare = async () => {
    if (!activeShare) return;
    try {
      const { share } = await revokeScopedShare(activeShare.id);
      setActiveShare(share);
      setShareStatusNotice(`Share ${share.id} revoked on server (reads now return HTTP 403).`);
    } catch (err) {
      setShareStatusNotice(err instanceof Error ? err.message : 'Revocation failed.');
    }
  };

  const handleVerifyShare = async () => {
    if (!activeShare) return;
    try {
      const res = await verifyScopedShare(activeShare.id);
      setShareStatusNotice(
        `Verified 200 OK · Scoped summary for ${res.summary?.run_id ?? activeShare.run_id} (audit events: ${res.share.audit_trail.length}).`
      );
    } catch (err) {
      if (err instanceof BacktestApiError) {
        setShareStatusNotice(`Server refused read (HTTP ${err.status} ${err.code}): ${err.message}`);
      }
    }
  };

  const handleSendToAgent = async () => {
    setSendingPreview(true);
    setDeliveryError(null);
    try {
      const key = generateIdempotencyKey(`dlv-${destination}`);
      const res = await createAgentDelivery(reportRun.id, destination, key);
      setDelivery(res.delivery);
    } catch (err) {
      setDeliveryError(err instanceof Error ? err.message : 'Delivery failed.');
    } finally {
      setSendingPreview(false);
    }
  };

  const handleCreateScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSchedName.trim()) return;
    await onCreateSchedule({
      name: newSchedName.trim(),
      timezone: newSchedTz,
      dayOfWeek: newSchedDay,
      hour: newSchedHour,
      minute: 0,
      recurring: true,
      missPolicy: newSchedPolicy,
    });
    setShowNewSchedule(false);
  };

  const pipelineStage: DeliveryPipelineStage = delivery?.stage ?? 'requested';
  const stageOrder: DeliveryPipelineStage[] = [
    'requested',
    'queued',
    'sent',
    'acknowledged',
    'failed',
    'expired',
  ];

  const isStageDone = (stage: DeliveryPipelineStage) => {
    if (!delivery) return false;
    const currentIdx = stageOrder.indexOf(pipelineStage);
    const idx = stageOrder.indexOf(stage);
    return idx < currentIdx && currentIdx <= 3;
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0">
      <main className="flex-1 min-w-0 p-4 md:p-5 flex flex-col gap-5">
        {/* Saved Runs & Daily Rows */}
        <section aria-label="Saved simulation runs" className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <h2 className="font-headline text-[18px] text-on-surface">
                {historyTab === 'runs' ? `Saved Runs (${filteredRuns.length})` : `Daily Ledger (${dailyRows.length})`}
              </h2>
              <div className="inline-flex bg-well p-1 rounded border border-outline" role="tablist" aria-label="History view selector">
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyTab === 'runs'}
                  onClick={() => setHistoryTab('runs')}
                  className={`min-h-[32px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
                    historyTab === 'runs' ? 'bg-surface text-primary-active' : 'text-muted hover:text-on-surface'
                  }`}
                >
                  Saved Runs
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={historyTab === 'daily'}
                  onClick={() => setHistoryTab('daily')}
                  className={`min-h-[32px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
                    historyTab === 'daily' ? 'bg-surface text-primary-active' : 'text-muted hover:text-on-surface'
                  }`}
                >
                  Daily Rows
                </button>
              </div>
            </div>

            {historyTab === 'runs' && (
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search saved runs"
                  placeholder="Filter by ID, date, desk, or mode..."
                  className="min-h-[40px] px-3 rounded bg-well border border-outline text-on-surface text-[13px] w-full sm:w-64 focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={onGoCompare}
                  className="min-h-[40px] px-3.5 rounded bg-surface-alt border border-outline text-on-surface text-[12px] font-semibold hover:border-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  Compare Selected ({selectedIds.length})
                </button>
              </div>
            )}
          </div>

          {historyTab === 'runs' ? (
            <div className="overflow-x-auto bg-well border border-outline rounded-lg">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-alt border-b border-outline text-[11px] font-semibold text-muted">
                  <tr>
                    <th scope="col" className="px-3 py-2.5 w-10">
                      <span className="sr-only">Select</span>
                    </th>
                    <th scope="col" className="px-3 py-2.5">Session &amp; ID</th>
                    <th scope="col" className="px-3 py-2.5">Mode &amp; Desks</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Net P&amp;L</th>
                    <th scope="col" className="px-3 py-2.5">Status</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline text-[13px]">
                  {filteredRuns.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted">
                        No saved runs match &ldquo;{query}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredRuns.map((run) => {
                      const isActiveReport = run.id === reportRun.id;
                      return (
                        <tr
                          key={run.id}
                          onClick={() => setReportRun(run)}
                          className={`cursor-pointer transition-colors ${
                            isActiveReport ? 'bg-surface' : 'hover:bg-surface-alt/60'
                          }`}
                        >
                          <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(run.id)}
                              onChange={() => toggleSelected(run.id)}
                              aria-label={`Select ${run.sessionLabel}`}
                              className="w-4 h-4 rounded accent-primary cursor-pointer"
                            />
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[12px] text-on-surface tabular-nums whitespace-nowrap">
                            <div>{run.sessionLabel}</div>
                            <div className="text-[10px] text-muted">{run.id}</div>
                          </td>
                          <td className="px-3 py-2.5 text-on-surface whitespace-nowrap">
                            <div>{run.mode} · {run.desks}</div>
                            {run.provenance?.legacy_record && (
                              <span className="text-[10px] font-mono text-muted">legacy_evidence</span>
                            )}
                          </td>
                          <td
                            className={`px-3 py-2.5 font-mono text-[12px] text-right tabular-nums whitespace-nowrap ${
                              run.netPnl >= 0 ? 'text-positive' : 'text-negative'
                            }`}
                          >
                            {run.netPnl >= 0 ? '+' : '-'}${Math.abs(run.netPnl).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td
                            className={`px-3 py-2.5 font-mono text-[12px] whitespace-nowrap ${
                              run.status === 'Completed'
                                ? 'text-positive'
                                : run.status === 'Completed w/ Gaps'
                                  ? 'text-warning'
                                  : 'text-negative'
                            }`}
                          >
                            {run.status}
                          </td>
                          <td
                            className="px-3 py-2.5 text-right whitespace-nowrap space-x-3"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() => onReopenRun(run)}
                              className="text-primary hover:text-primary-active text-[12px] font-semibold cursor-pointer"
                            >
                              Reopen
                            </button>
                            <button
                              type="button"
                              onClick={() => onDuplicateRun(run)}
                              className="text-muted hover:text-on-surface text-[12px] font-semibold cursor-pointer"
                            >
                              Clone Draft
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto bg-well border border-outline rounded-lg">
              <table className="w-full text-left border-collapse font-mono text-[12px] tabular-nums">
                <thead className="bg-surface-alt border-b border-outline text-[11px] text-muted">
                  <tr>
                    <th className="px-3 py-2.5">Date (ET)</th>
                    <th className="px-3 py-2.5">Desk ID</th>
                    <th className="px-3 py-2.5 text-right">Trades</th>
                    <th className="px-3 py-2.5 text-right">Net P&amp;L</th>
                    <th className="px-3 py-2.5 text-right">Coverage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline">
                  {dailyRows.map((row, idx) => (
                    <tr key={`${row.date}-${row.desk_id}-${idx}`}>
                      <td className="px-3 py-2 text-on-surface">{row.date}</td>
                      <td className="px-3 py-2 text-primary-active">{row.desk_id}</td>
                      <td className="px-3 py-2 text-right text-on-surface">{row.trades}</td>
                      <td className={`px-3 py-2 text-right ${row.net_pnl >= 0 ? 'text-positive' : 'text-negative'}`}>
                        {row.net_pnl >= 0 ? '+' : '-'}${Math.abs(row.net_pnl).toFixed(2)} ({row.net_pct >= 0 ? '+' : ''}{row.net_pct.toFixed(2)}%)
                      </td>
                      <td className={`px-3 py-2 text-right ${row.verified ? 'text-positive' : 'text-warning'}`}>
                        {row.coverage_pct}% {row.verified ? 'Verified' : 'Gap'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Schedules */}
        <section id="schedules" aria-label="Experiment schedules" className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[18px] text-on-surface">Schedules</h2>
              <p className="text-[12px] text-muted">
                Saved disabled by default. Preview next 3 occurrences in any IANA timezone (including Sundays).
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewSchedule((s) => !s)}
              className="min-h-[40px] px-3.5 rounded bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-primary-active transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New Schedule</span>
            </button>
          </div>

          {showNewSchedule && (
            <form
              onSubmit={(e) => void handleCreateScheduleSubmit(e)}
              className="bg-well border border-primary/50 rounded-lg p-3.5 flex flex-col gap-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                <div className="sm:col-span-2">
                  <label htmlFor="sched-name" className="block text-[11px] font-semibold text-muted mb-1">
                    Schedule Name
                  </label>
                  <input
                    id="sched-name"
                    type="text"
                    required
                    value={newSchedName}
                    onChange={(e) => setNewSchedName(e.target.value)}
                    className="w-full min-h-[38px] px-2.5 rounded bg-surface border border-outline text-on-surface text-[12px]"
                  />
                </div>
                <div>
                  <label htmlFor="sched-tz" className="block text-[11px] font-semibold text-muted mb-1">
                    IANA Timezone
                  </label>
                  <select
                    id="sched-tz"
                    value={newSchedTz}
                    onChange={(e) => setNewSchedTz(e.target.value)}
                    className="w-full min-h-[38px] px-2 rounded bg-surface border border-outline text-on-surface text-[12px]"
                  >
                    <option value="America/Chicago">America/Chicago</option>
                    <option value="America/New_York">America/New_York</option>
                    <option value="America/Los_Angeles">America/Los_Angeles</option>
                    <option value="UTC">UTC</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="sched-day" className="block text-[11px] font-semibold text-muted mb-1">
                    Day &amp; Hour
                  </label>
                  <div className="flex gap-1">
                    <select
                      id="sched-day"
                      value={newSchedDay}
                      onChange={(e) => setNewSchedDay(Number(e.target.value))}
                      className="flex-1 min-h-[38px] px-1.5 rounded bg-surface border border-outline text-on-surface text-[12px]"
                    >
                      <option value={0}>Sun</option>
                      <option value={1}>Mon</option>
                      <option value={5}>Fri</option>
                      <option value={6}>Sat</option>
                    </select>
                    <input
                      aria-label="Hour"
                      type="number"
                      min={0}
                      max={23}
                      value={newSchedHour}
                      onChange={(e) => setNewSchedHour(Math.min(23, Math.max(0, Number(e.target.value) || 0)))}
                      className="w-14 min-h-[38px] px-2 rounded bg-surface border border-outline font-mono text-on-surface text-[12px]"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="sched-policy" className="block text-[11px] font-semibold text-muted mb-1">
                    Missed Policy
                  </label>
                  <select
                    id="sched-policy"
                    value={newSchedPolicy}
                    onChange={(e) =>
                      setNewSchedPolicy(e.target.value as 'Skip if missed' | 'Run on wake')
                    }
                    className="w-full min-h-[38px] px-2 rounded bg-surface border border-outline text-on-surface text-[12px]"
                  >
                    <option>Skip if missed</option>
                    <option>Run on wake</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline">
                <div className="text-[11px] font-mono text-muted">
                  Next 3 occurrences: {previewOccurrences.join(' · ')}
                </div>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded bg-primary text-on-primary text-[12px] font-semibold hover:bg-primary-active cursor-pointer"
                >
                  Save Schedule (Default Off)
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {schedules.map((sch) => (
              <article
                key={sch.id}
                className="bg-well border border-outline rounded-lg p-4 flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-headline text-[16px] text-on-surface">{sch.name}</span>
                  <span
                    className={`font-mono text-[11px] font-semibold ${
                      sch.enabled ? 'text-positive' : 'text-muted'
                    }`}
                  >
                    {sch.enabled ? `Active (v${sch.version})` : `Paused · Default Off (v${sch.version})`}
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-y-1 text-[12px]">
                  <dt className="text-muted">Cadence</dt>
                  <dd className="font-mono text-on-surface text-right">{sch.cadence}</dd>
                  <dt className="text-muted">Session Target</dt>
                  <dd className="font-mono text-on-surface text-right">{sch.sessionTarget}</dd>
                  <dt className="text-muted">Paid Ceiling / Policy</dt>
                  <dd className="font-mono text-on-surface text-right tabular-nums">
                    ${sch.budgetUsd.toFixed(2)} · {sch.missPolicy}
                  </dd>
                </dl>
                {sch.nextOccurrences && sch.nextOccurrences.length > 0 && (
                  <div className="text-[11px] font-mono text-muted border-t border-outline pt-1.5">
                    Next 3: {sch.nextOccurrences.slice(0, 3).join(' | ')}
                  </div>
                )}
                <div className="flex gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void onToggleSchedule(sch.id, true, sch.version)}
                    className={`min-h-[38px] flex-1 rounded border text-[12px] font-semibold cursor-pointer ${
                      sch.enabled
                        ? 'bg-surface border-positive text-positive'
                        : 'bg-surface border-outline-strong text-on-surface hover:border-primary'
                    }`}
                  >
                    Enable
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleSchedule(sch.id, false, sch.version)}
                    className={`min-h-[38px] flex-1 rounded border text-[12px] font-semibold cursor-pointer ${
                      !sch.enabled
                        ? 'bg-surface border-outline-strong text-on-surface'
                        : 'bg-surface border-outline text-muted hover:text-on-surface'
                    }`}
                  >
                    Pause
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${sch.name}`}
                    onClick={() => void onDeleteSchedule(sch.id, sch.version)}
                    className="min-h-[38px] px-2.5 rounded bg-surface border border-outline text-muted hover:text-negative hover:border-negative cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}

            {/* Sleeping-Host State */}
            <article className="bg-well border border-warning rounded-lg p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-headline text-[16px] text-on-surface">
                  Host Status: Sleeping
                </span>
                <Moon className="w-5 h-5 text-warning" aria-hidden="true" />
              </div>
              <p className="text-[12px] text-muted leading-relaxed">
                A sleeping hub cannot fire an in-process Sunday job. Policy: <span className="font-mono text-on-surface">defer_until_next_authorized_start</span> — never forces a Fly or Sprite wake.
              </p>
              <span className="font-mono text-[12px] text-muted tabular-nums mt-auto">
                Next window: {schedules[0]?.nextOccurrences?.[0] ?? 'Sun Dec 20 · 10:00 America/Chicago'}
              </span>
            </article>
          </div>
        </section>
      </main>

      {/* Right 380px Report Drawer */}
      <aside
        id="report-drawer"
        aria-label="Report export and agent delivery drawer"
        className="w-full lg:w-[360px] xl:w-[380px] shrink-0 bg-surface border-t lg:border-t-0 lg:border-l border-outline p-4 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between border-b border-outline pb-3">
          <div className="min-w-0">
            <h2 className="font-headline text-[18px] text-on-surface">Report Drawer</h2>
            <p className="font-mono text-[12px] text-muted tabular-nums truncate">
              {reportRun.id} · {reportRun.sessionLabel}
            </p>
          </div>
          <span className="text-[12px] font-semibold text-positive">Saved</span>
        </div>

        {/* Server-Sanitized Export Downloads */}
        <section className="flex flex-col gap-2">
          <h3 className="text-[11px] font-semibold text-muted tracking-wide">
            Server-Sanitized Exports (Formula &amp; Secret Redacted)
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => void handleServerExport('csv')}
              className="min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] hover:border-primary cursor-pointer"
            >
              CSV
            </button>
            <button
              type="button"
              onClick={() => void handleServerExport('jsonl')}
              className="min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] hover:border-primary cursor-pointer"
            >
              JSONL
            </button>
            <button
              type="button"
              onClick={() => void handleServerExport('json')}
              className="min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] hover:border-primary cursor-pointer"
            >
              JSON
            </button>
            <button
              type="button"
              onClick={() => void handleServerExport('html')}
              className="min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] hover:border-primary col-span-3 cursor-pointer"
            >
              Offline HTML (Escaped)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[42px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] hover:border-primary col-span-2 cursor-pointer"
            >
              Print to PDF (Browser)
            </button>
            <button
              type="button"
              disabled
              aria-disabled="true"
              title="Server-side PDF rendering is unavailable in this scope"
              className="min-h-[42px] rounded bg-surface-alt border border-outline text-muted font-mono text-[11px] opacity-60 cursor-not-allowed"
            >
              Server PDF
            </button>
          </div>
          {exportNotice && (
            <div className="text-[11px] text-positive inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{exportNotice}</span>
            </div>
          )}
        </section>

        {/* Scoped Share Link */}
        <section className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold text-muted tracking-wide">Scoped Share Link</h3>
            <span className="font-mono text-[11px] text-muted tabular-nums">
              {activeShare ? (activeShare.revoked ? 'Revoked' : 'Active · 24h') : 'Not Issued'}
            </span>
          </div>
          <p className="text-[12px] text-muted">
            Authenticated read-only artifact · Redacts credentials, account IDs &amp; raw prompts.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void handleCreateAndCopyShare()}
              className="min-h-[38px] flex-1 px-2.5 rounded bg-surface border border-outline-strong text-on-surface text-[12px] font-semibold inline-flex items-center justify-center gap-1 hover:border-primary cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Issue &amp; Copy</span>
            </button>
            <button
              type="button"
              disabled={!activeShare}
              onClick={() => void handleVerifyShare()}
              className="min-h-[38px] px-2.5 rounded bg-surface border border-outline text-on-surface text-[12px] font-semibold inline-flex items-center gap-1 hover:border-primary disabled:opacity-45 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Verify</span>
            </button>
            <button
              type="button"
              disabled={!activeShare || activeShare.revoked}
              onClick={() => void handleRevokeShare()}
              className="min-h-[38px] px-2.5 rounded bg-surface border border-negative text-negative text-[12px] font-semibold inline-flex items-center gap-1 disabled:opacity-45 cursor-pointer"
            >
              <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Revoke</span>
            </button>
          </div>
          {shareStatusNotice && (
            <div className="text-[11px] font-mono text-primary-active leading-snug">
              {shareStatusNotice}
            </div>
          )}
        </section>

        {/* Send to Agent Pipeline */}
        <section className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold text-primary tracking-wide">
              Send to Agent · Report-Only
            </h3>
            <span className="font-mono text-[11px] text-muted">No wake</span>
          </div>

          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Authorized report recipient">
            {(['hermes', 'fibo'] as AgentDestination[]).map((dest) => (
              <button
                key={dest}
                type="button"
                aria-pressed={destination === dest}
                onClick={() => setDestination(dest)}
                className={`min-h-[36px] rounded border font-mono text-[12px] uppercase cursor-pointer ${
                  destination === dest
                    ? 'bg-surface border-primary text-primary-active'
                    : 'bg-surface-alt border-outline text-muted hover:text-on-surface'
                }`}
              >
                {dest}
              </button>
            ))}
          </div>

          <p className="text-[12px] text-muted">
            Authorized: Hermes, FIBO (never a 4th brokerage account). Queues for sleeping recipient without waking it.
          </p>

          <div className="grid grid-cols-4 gap-1 text-center text-[11px] font-semibold" aria-label="Artifact lifecycle">
            <span className="py-1 rounded bg-surface border border-positive text-positive">Saved</span>
            <span className={`py-1 rounded bg-surface border ${delivery && (pipelineStage === 'sent' || pipelineStage === 'acknowledged') ? 'border-positive text-positive' : 'border-outline text-muted'}`}>
              Delivered
            </span>
            <span className={`py-1 rounded bg-surface border ${delivery && pipelineStage === 'acknowledged' ? 'border-primary text-primary-active' : 'border-outline text-muted'}`}>
              Reviewed
            </span>
            <span className="py-1 rounded bg-surface border border-outline text-muted">Validated</span>
          </div>

          <div className="pt-2 border-t border-outline flex flex-col gap-1.5">
            <span className="text-[11px] font-semibold text-muted">Delivery Status Pipeline</span>
            <div className="grid grid-cols-3 gap-1 text-center font-mono text-[11px]">
              {stageOrder.map((st) => {
                const isCurrent = delivery !== null && pipelineStage === st;
                const done = isStageDone(st);
                return (
                  <span
                    key={st}
                    className={`py-1 rounded bg-surface border capitalize ${
                      isCurrent
                        ? 'border-primary text-primary-active'
                        : done
                          ? 'border-positive text-positive'
                          : 'border-outline text-muted'
                    }`}
                  >
                    {st}
                  </span>
                );
              })}
            </div>
          </div>

          <div className="font-mono text-[12px] text-muted tabular-nums">
            Receipt: {delivery ? delivery.receipt_id : 'Pending explicit send'}
          </div>
          {deliveryError && (
            <div role="alert" className="text-[11px] text-negative">
              {deliveryError}
            </div>
          )}
          <button
            type="button"
            disabled={sendingPreview}
            onClick={() => void handleSendToAgent()}
            className="min-h-[42px] w-full rounded bg-primary text-on-primary text-[13px] font-semibold hover:bg-primary-active disabled:opacity-60 transition-colors cursor-pointer"
          >
            {sendingPreview
              ? 'Queueing Delivery...'
              : `Send Report to ${destination.toUpperCase()}`}
          </button>
        </section>
      </aside>
    </div>
  );
};
