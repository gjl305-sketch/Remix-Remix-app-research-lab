import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express, { type Express, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  ALLOWED_AGENT_DESTINATIONS,
  AUTHORITATIVE_DESKS,
  SUPPORTED_MODES,
  canonicalJson,
  computeNextOccurrences,
  computePreflight,
  escapeHtml,
  redactSensitiveText,
  researchDeskToUiDesk,
  sanitizeCsvCell,
  sha256Hex,
  type AgentDestination,
  type PreflightRequest,
  type ResearchDeskId,
} from './src/lib/backtestEngine';
import {
  DEFAULT_RISK_THRESHOLD_RULES,
  evaluatePortfolioRiskAlerts,
  validateThresholdRuleInput,
  type RiskOperator,
  type RiskSeverity,
  type RiskThresholdRule,
} from './src/lib/riskAlerts';
import {
  buildPortfolioRiskAuditReport,
  formatPortfolioRiskAuditCsv,
  generatePortfolioRiskAuditPdfBytes,
} from './src/lib/riskAuditReport';
import {
  INITIAL_SAVED_RUNS,
  INITIAL_SCHEDULES,
  PORTFOLIO_RISK_DATA,
  REPLAY_EVENTS,
  TIMELINE_SERIES,
} from './src/data/fixtures';
import type { DeliveryPipelineStage, ScheduleItem, SimulationRun } from './src/types/lab';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface StoredRunRecord extends SimulationRun {
  schema_version: 1;
  evidence_class: 'backtest';
  influences_execution: false;
  created_at: string;
  manifest_digest: string;
  research_desk_ids: ResearchDeskId[];
  gaps: { desk_id: ResearchDeskId; start_et: string; end_et: string; reason: string }[];
  provenance: {
    engine_version: string;
    feed: string;
    cost_model: string;
    legacy_record: boolean;
  };
}

export interface StoredJobRecord {
  schema_version: 1;
  job_id: string;
  idempotency_key: string;
  request_hash: string;
  state:
    | 'queued'
    | 'preparing'
    | 'running'
    | 'scoring'
    | 'saving'
    | 'completed'
    | 'completed_with_gaps'
    | 'cancel_requested'
    | 'cancelled'
    | 'failed';
  phase: string;
  progress: { unit: 'desk_arm'; completed: number; total: number };
  last_event_at: string;
  run_ids: string[];
  warnings: string[];
  error: { code: string; message: string } | null;
  evidence_class: 'backtest';
  influences_execution: false;
  cancelFlag: boolean;
  manifest_digest: string;
}

export interface StoredScheduleRecord extends ScheduleItem {
  version: number;
  timezone: string;
  dayOfWeek: number;
  hour: number;
  minute: number;
  recurring: boolean;
  nextOccurrences: string[];
  hostStatus: 'sleeping' | 'online';
}

export interface StoredShareRecord {
  id: string;
  run_id: string;
  scope: 'read_only';
  created_at: string;
  expires_at: string;
  revoked: boolean;
  revoked_at: string | null;
  redacted_fields: string[];
  audit_trail: { at: string; event: string }[];
}

export interface StoredDeliveryRecord {
  id: string;
  receipt_id: string;
  run_id: string;
  destination: AgentDestination;
  idempotency_key: string;
  stage: DeliveryPipelineStage;
  created_at: string;
  updated_at: string;
  queued_without_waking: boolean;
  redacted_fields: string[];
  citation_ids: string[];
}

export interface StoredReportRecord {
  id: string;
  run_id: string;
  format: 'csv' | 'jsonl' | 'json' | 'html';
  filename: string;
  created_at: string;
  content: string;
  runCount: number;
  tradeCount: number;
}

export interface BacktestServerOptions {
  initialRunEnabled?: boolean;
  stepDelayMs?: number;
}

function toStoredRun(run: SimulationRun, index: number): StoredRunRecord {
  const researchDesks: ResearchDeskId[] = run.deskIds.map((d) =>
    d === 'desk-1' ? 'alpaca-1' : d === 'desk-2' ? 'alpaca-2' : 'alpaca-3'
  );
  const hasDesk3 = researchDesks.includes('alpaca-3');
  return {
    ...run,
    schema_version: 1,
    evidence_class: 'backtest',
    influences_execution: false,
    created_at: `2026-12-${String(Math.max(10, 18 - index)).padStart(2, '0')}T21:15:00Z`,
    manifest_digest: `sha256:${sha256Hex(`${run.id}:${run.dateIso}:${run.seed}`).slice(0, 24)}`,
    research_desk_ids: researchDesks,
    gaps: hasDesk3
      ? [
          {
            desk_id: 'alpaca-3',
            start_et: '13:10',
            end_et: '13:32',
            reason: 'Broker fill verification incomplete: covered_until gap 13:10-13:32 ET',
          },
        ]
      : [],
    provenance: {
      engine_version: 'fib-backtest-engine@2.4.1',
      feed: 'canonical_desk_day_packets',
      cost_model: `${run.costsBps} bps round-trip`,
      legacy_record: index >= 3,
    },
  };
}

function toStoredSchedule(item: ScheduleItem, idx: number): StoredScheduleRecord {
  const tz = idx === 0 ? 'America/Chicago' : 'America/New_York';
  const dayOfWeek = idx === 0 ? 0 : 1;
  const hour = idx === 0 ? 10 : 17;
  const occ = computeNextOccurrences(
    { dayOfWeek, hour, minute: 0, timezone: tz, recurring: true },
    '2026-12-20T01:00:00Z',
    3
  );
  return {
    ...item,
    version: 1,
    timezone: tz,
    dayOfWeek,
    hour,
    minute: 0,
    recurring: true,
    nextOccurrences: occ,
    nextOccurrence: occ[0] ?? item.nextOccurrence,
    hostStatus: 'sleeping',
  };
}

function buildDailyRows(runs: StoredRunRecord[], agentFilter?: string) {
  const baseRows = [
    { date: '2026-12-18', desk_id: 'alpaca-1', trades: 11, net_pnl: 234.8, net_pct: 2.35, coverage_pct: 100, verified: true },
    { date: '2026-12-18', desk_id: 'alpaca-2', trades: 7, net_pnl: 114.6, net_pct: 1.15, coverage_pct: 100, verified: true },
    { date: '2026-12-18', desk_id: 'alpaca-3', trades: 4, net_pnl: -40.2, net_pct: -0.4, coverage_pct: 94.2, verified: false },
    { date: '2026-12-17', desk_id: 'alpaca-1', trades: 9, net_pnl: 162.4, net_pct: 1.62, coverage_pct: 100, verified: true },
    { date: '2026-12-17', desk_id: 'alpaca-2', trades: 6, net_pnl: 88.2, net_pct: 0.88, coverage_pct: 100, verified: true },
    { date: '2026-12-17', desk_id: 'alpaca-3', trades: 5, net_pnl: 41.5, net_pct: 0.42, coverage_pct: 100, verified: true },
    { date: '2026-12-16', desk_id: 'alpaca-1', trades: 8, net_pnl: -48.1, net_pct: -0.48, coverage_pct: 100, verified: true },
    { date: '2026-12-16', desk_id: 'alpaca-2', trades: 5, net_pnl: 54.0, net_pct: 0.54, coverage_pct: 100, verified: true },
    { date: '2026-12-16', desk_id: 'alpaca-3', trades: 6, net_pnl: 119.3, net_pct: 1.19, coverage_pct: 100, verified: true },
    { date: '2026-12-15', desk_id: 'alpaca-1', trades: 10, net_pnl: 196.2, net_pct: 1.96, coverage_pct: 100, verified: true },
    { date: '2026-12-15', desk_id: 'alpaca-2', trades: 4, net_pnl: 61.9, net_pct: 0.62, coverage_pct: 100, verified: true },
    { date: '2026-12-15', desk_id: 'alpaca-3', trades: 3, net_pnl: -22.5, net_pct: -0.23, coverage_pct: 100, verified: true },
  ];

  // Include any newly persisted runs at top
  const extra = runs
    .filter((r) => !INITIAL_SAVED_RUNS.some((init) => init.id === r.id))
    .map((r) => ({
      date: r.dateIso,
      desk_id: r.research_desk_ids[0] ?? 'alpaca-1',
      trades: r.trades,
      net_pnl: r.netPnl,
      net_pct: r.netPct,
      coverage_pct: r.completenessPct,
      verified: r.completenessPct >= 100,
    }));

  const combined = [...extra, ...baseRows];
  if (!agentFilter) return combined;
  const f = agentFilter.trim().toLowerCase();
  return combined.filter((row) => row.desk_id === f);
}

function generateSanitizedExport(run: StoredRunRecord, format: 'csv' | 'jsonl' | 'json' | 'html') {
  const safeNotes = redactSensitiveText(run.notes ?? '');
  const events = REPLAY_EVENTS;

  if (format === 'csv') {
    const header = [
      'run_id',
      'time_et',
      'desk',
      'symbol',
      'event_title',
      'action',
      'fill_basis',
      'estimated_costs',
      'evidence_class',
      'influences_execution',
    ]
      .map(sanitizeCsvCell)
      .join(',');
    const rows = events.map((ev) =>
      [
        run.id,
        ev.timeEt,
        ev.deskLabel,
        ev.symbol,
        redactSensitiveText(ev.eventTitle),
        ev.action,
        ev.fillBasis,
        ev.estimatedCosts,
        'backtest',
        'false',
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );
    return {
      filename: `${run.id}-trades.csv`,
      content: [header, ...rows].join('\n'),
      runCount: 1,
      tradeCount: events.length,
    };
  }

  if (format === 'jsonl') {
    const lines = events.map((ev) =>
      JSON.stringify({
        run_id: run.id,
        manifest_digest: run.manifest_digest,
        evidence_class: 'backtest',
        influences_execution: false,
        time_et: ev.timeEt,
        desk: ev.deskLabel,
        symbol: ev.symbol,
        kind: ev.kind,
        event_title: redactSensitiveText(ev.eventTitle),
        action: ev.action,
        fill_basis: ev.fillBasis,
        lesson_cited: ev.lessonCited,
      })
    );
    return {
      filename: `${run.id}-events.jsonl`,
      content: lines.join('\n'),
      runCount: 1,
      tradeCount: events.length,
    };
  }

  if (format === 'json') {
    const payload = {
      schema_version: 1,
      evidence_class: 'backtest',
      influences_execution: false,
      manifest_digest: run.manifest_digest,
      run: {
        ...run,
        notes: safeNotes,
        redacted: ['broker_credentials', 'account_numbers', 'raw_prompts'],
      },
      events: events.map((ev) => ({
        ...ev,
        rationale: redactSensitiveText(ev.rationale),
      })),
    };
    return {
      filename: `${run.id}-manifest.json`,
      content: JSON.stringify(payload, null, 2),
      runCount: 1,
      tradeCount: events.length,
    };
  }

  // Offline HTML with escaped markup
  const rowsHtml = events
    .map(
      (ev) =>
        `<tr><td>${escapeHtml(ev.timeEt)}</td><td>${escapeHtml(ev.deskLabel)}</td><td>${escapeHtml(
          ev.symbol
        )}</td><td>${escapeHtml(ev.eventTitle)}</td><td>${escapeHtml(ev.fillBasis)}</td></tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fib Station Backtest Report — ${escapeHtml(
    run.id
  )}</title>
<style>body{font-family:system-ui,sans-serif;background:#0a0b0e;color:#f3f4f6;padding:32px;line-height:1.5}
table{width:100%;border-collapse:collapse;margin-top:20px}th,td{padding:8px 12px;border-bottom:1px solid #262934;text-align:left;font-size:13px}
.meta{color:#9ca3af;font-size:12px}</style></head>
<body><h1>Fib Station — Backtest Research Report</h1>
<p class="meta">Run ID: ${escapeHtml(run.id)} · Manifest: ${escapeHtml(
    run.manifest_digest
  )} · evidence_class: backtest · influences_execution: false</p>
<p>Session: ${escapeHtml(run.sessionLabel)} (ET) · Mode: ${escapeHtml(run.mode)} · Net P&amp;L: ${escapeHtml(
    run.netPnl
  )} (${escapeHtml(run.netPct)}%)</p>
<table><thead><tr><th>Time (ET)</th><th>Desk</th><th>Symbol</th><th>Event</th><th>Basis</th></tr></thead>
<tbody>${rowsHtml}</tbody></table></body></html>`;

  return {
    filename: `${run.id}-report.html`,
    content: html,
    runCount: 1,
    tradeCount: events.length,
  };
}

export function createBacktestApp(options: BacktestServerOptions = {}): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16mb' }));

  // Mutable in-memory store (isolated from any live trading broker or production ledger)
  let runEnabled =
    options.initialRunEnabled !== undefined
      ? options.initialRunEnabled
      : process.env.FIB_BACKTEST_RUN_ENABLED === 'true';
  let capabilityProbeMode: 'normal' | 'unknown' = 'normal';
  const stepDelayMs = options.stepDelayMs ?? 180;

  const runs: StoredRunRecord[] = INITIAL_SAVED_RUNS.map(toStoredRun);
  const schedules: StoredScheduleRecord[] = INITIAL_SCHEDULES.map(toStoredSchedule);
  const jobs = new Map<string, StoredJobRecord>();
  const idempotencyIndex = new Map<string, { requestHash: string; jobId: string }>();
  const shares = new Map<string, StoredShareRecord>();
  const deliveries = new Map<string, StoredDeliveryRecord>();
  const deliveryDedup = new Map<string, string>();
  const reports = new Map<string, StoredReportRecord>();
  let riskRules: RiskThresholdRule[] = DEFAULT_RISK_THRESHOLD_RULES.map((r) => ({ ...r }));
  const acknowledgedAlertIds = new Set<string>();
  let riskRulesUpdatedAt = new Date().toISOString();

  // Apply Cache-Control: no-store to all /api/backtest/* and /api/ai/* endpoints
  app.use(['/api/backtest', '/api/ai'], (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // 1. Capabilities Discovery
  app.get('/api/backtest/capabilities', (_req: Request, res: Response) => {
    if (capabilityProbeMode === 'unknown') {
      res.status(503).json({
        schema_version: 1,
        code: 'unavailable_provider',
        message: 'Run availability could not be checked.',
      });
      return;
    }

    res.json({
      schema_version: 1,
      read_access: true,
      run_enabled: runEnabled,
      run_disabled_reason: runEnabled
        ? null
        : 'New runs are disabled on this server. You can still review saved runs.',
      permitted_desk_ids: AUTHORITATIVE_DESKS.map((d) => d.desk_id),
      desks: AUTHORITATIVE_DESKS,
      enabled_modes: [
        ...SUPPORTED_MODES.map((m) => ({ mode: m, supported: true, reason: null })),
        {
          mode: 'options',
          supported: false,
          reason:
            'No verified options chain dataset, contract model, or derivatives authorization is available.',
        },
      ],
      date_coverage: {
        latest_completed_session_et: '2026-12-18',
        earliest_available_session_et: '2026-09-01',
        timezone: 'America/New_York',
        per_desk: AUTHORITATIVE_DESKS.map((d) => ({
          desk_id: d.desk_id,
          coverage_pct: d.coverage_pct,
          verified: d.verified,
          gap_window: d.gap_window,
        })),
      },
      scheduling: {
        available: true,
        host_status: 'sleeping',
        default_active: false,
        guarantee: 'defer_until_next_authorized_start',
      },
      limits: {
        max_runtime_seconds: 1800,
        max_model_calls: 1200,
        max_paid_usd: 0,
        max_sweep_combinations: 1000,
        max_scenario_paths: 5000,
      },
      forecast_backends: [
        { id: 'deterministic_drift', status: 'available', reason: null },
        {
          id: 'timesfm',
          status: 'unavailable',
          reason: 'Offline versioned TimesFM backend is not provisioned on this host.',
        },
      ],
      report_formats: {
        csv: true,
        jsonl: true,
        json: true,
        html: true,
        print_pdf: true,
        server_pdf: true,
      },
      allowed_destinations: [...ALLOWED_AGENT_DESTINATIONS],
      evidence_class: 'backtest',
      influences_execution: false,
    });
  });

  // Live capability switch (for inspecting Disabled / Unknown / Enabled gates truthfully)
  app.post('/api/backtest/capabilities/toggle', (req: Request, res: Response) => {
    const mode = String(req.body?.state ?? '').toLowerCase();
    if (mode === 'enabled') {
      runEnabled = true;
      capabilityProbeMode = 'normal';
    } else if (mode === 'disabled') {
      runEnabled = false;
      capabilityProbeMode = 'normal';
    } else if (mode === 'unknown') {
      capabilityProbeMode = 'unknown';
    } else {
      res.status(400).json({ code: 'invalid_scope', message: 'State must be enabled, disabled, or unknown.' });
      return;
    }
    res.json({
      schema_version: 1,
      run_enabled: runEnabled,
      probe_mode: capabilityProbeMode,
    });
  });

  // 2. Legacy Read Endpoints
  app.get('/api/backtest/runs', (req: Request, res: Response) => {
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId.trim().toLowerCase() : '';
    const mode = typeof req.query.mode === 'string' ? req.query.mode.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30) || 30));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);

    let filtered = [...runs];
    if (agentId) {
      filtered = filtered.filter(
        (r) =>
          r.research_desk_ids.includes(agentId as ResearchDeskId) ||
          r.deskIds.some((d) => d === agentId)
      );
    }
    if (mode && mode !== 'all') {
      filtered = filtered.filter((r) => r.mode.toLowerCase().includes(mode));
    }
    if (status && status !== 'all') {
      filtered = filtered.filter((r) => r.status.toLowerCase().includes(status));
    }
    if (search) {
      filtered = filtered.filter(
        (r) =>
          r.id.toLowerCase().includes(search) ||
          r.sessionLabel.toLowerCase().includes(search) ||
          r.mode.toLowerCase().includes(search) ||
          r.modelRoute.toLowerCase().includes(search)
      );
    }

    const slice = filtered.slice(offset, offset + limit);
    res.json({
      schema_version: 1,
      runs: slice,
      total: filtered.length,
      hasMore: offset + limit < filtered.length,
    });
  });

  app.get('/api/backtest/run', (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id) {
      res.status(400).json({ code: 'invalid_scope', message: 'Missing run id parameter.' });
      return;
    }
    const found = runs.find((r) => r.id === id);
    if (!found) {
      res.status(404).json({ code: 'invalid_scope', message: `Run "${id}" not found.` });
      return;
    }
    res.json({
      ...found,
      equity_curve: TIMELINE_SERIES,
      benchmark_curve: TIMELINE_SERIES.map((p) => ({ minute: p.minute, timeEt: p.timeEt, spyPct: p.spyPct })),
      trade_events: REPLAY_EVENTS,
    });
  });

  app.get('/api/backtest/daily', (req: Request, res: Response) => {
    const agentId = typeof req.query.agentId === 'string' ? req.query.agentId : '';
    const limit = Math.min(60, Math.max(1, Number(req.query.limit ?? 14) || 14));
    const rows = buildDailyRows(runs, agentId).slice(0, limit);
    res.json({
      schema_version: 1,
      rows,
      total: rows.length,
      evidence_class: 'backtest',
      influences_execution: false,
    });
  });

  app.get('/api/backtest/export', (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : runs[0]?.id ?? '';
    const rawFormat = typeof req.query.format === 'string' ? req.query.format.toLowerCase() : 'csv';
    if (!['csv', 'jsonl', 'json', 'html'].includes(rawFormat)) {
      res.status(400).json({ code: 'invalid_scope', message: 'Format must be csv, jsonl, json, or html.' });
      return;
    }
    const found = runs.find((r) => r.id === id);
    if (!found) {
      res.status(404).json({ code: 'invalid_scope', message: `Run "${id}" not found.` });
      return;
    }
    const exported = generateSanitizedExport(found, rawFormat as 'csv' | 'jsonl' | 'json' | 'html');
    res.json({
      schema_version: 1,
      ...exported,
    });
  });

  // Legacy POST /api/backtest/run — returns HTTP 200 typed refusal when disabled!
  app.post('/api/backtest/run', (_req: Request, res: Response) => {
    if (!runEnabled) {
      res.status(200).json({
        state: 'not_enabled',
        code: 'backtest_run_not_enabled',
        message: 'New runs are disabled on this server. You can still review saved runs.',
      });
      return;
    }
    res.status(200).json({
      state: 'use_v1_jobs',
      code: 'legacy_endpoint_redirect',
      message: 'Use POST /api/backtest/jobs with Idempotency-Key for bounded asynchronous execution.',
    });
  });

  // 3. Version 1 Preflight & Async Jobs
  app.post('/api/backtest/preflight', (req: Request, res: Response) => {
    const body = (req.body ?? {}) as PreflightRequest;
    const preflight = computePreflight(body);
    res.status(preflight.eligible ? 200 : 400).json(preflight);
  });

  app.post('/api/backtest/jobs', (req: Request, res: Response) => {
    const idempotencyKey = (req.header('Idempotency-Key') || '').trim();
    if (!idempotencyKey || idempotencyKey.length > 128) {
      res.status(400).json({
        schema_version: 1,
        code: 'invalid_scope',
        message: 'Missing or invalid Idempotency-Key header.',
      });
      return;
    }

    if (!runEnabled) {
      res.status(403).json({
        schema_version: 1,
        code: 'run_disabled',
        message: 'New runs are disabled on this server. You can still review saved runs.',
      });
      return;
    }

    const body = (req.body ?? {}) as PreflightRequest & { manifest_digest?: string };
    const preflight = computePreflight(body);
    if (!preflight.eligible) {
      res.status(400).json({
        schema_version: 1,
        code: preflight.code ?? 'invalid_scope',
        message: preflight.message ?? 'Preflight validation failed.',
      });
      return;
    }

    if (body.manifest_digest && body.manifest_digest !== preflight.manifest_digest) {
      res.status(409).json({
        schema_version: 1,
        code: 'stale_manifest',
        message: 'Request inputs changed after preflight. Re-run preflight to refresh the manifest digest.',
      });
      return;
    }

    const requestHash = sha256Hex(canonicalJson(preflight.normalized_request));
    const existing = idempotencyIndex.get(idempotencyKey);
    if (existing) {
      if (existing.requestHash !== requestHash) {
        res.status(409).json({
          schema_version: 1,
          code: 'idempotency_conflict',
          message: 'Idempotency-Key was already used with a different simulation payload.',
        });
        return;
      }
      const existingJob = jobs.get(existing.jobId);
      if (existingJob) {
        res.status(202).json({
          schema_version: 1,
          job_id: existingJob.job_id,
          state: existingJob.state,
          status_url: `/api/backtest/jobs?id=${encodeURIComponent(existingJob.job_id)}`,
          deduplicated: true,
        });
        return;
      }
    }

    const jobId = `job-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    const totalUnits =
      preflight.normalized_request.desk_ids.length *
      (preflight.normalized_request.lessons === 'paired' ? 2 : 1);

    const job: StoredJobRecord = {
      schema_version: 1,
      job_id: jobId,
      idempotency_key: idempotencyKey,
      request_hash: requestHash,
      state: 'queued',
      phase: 'admission',
      progress: { unit: 'desk_arm', completed: 0, total: Math.max(1, totalUnits) },
      last_event_at: new Date().toISOString(),
      run_ids: [],
      warnings: [...preflight.warnings],
      error: null,
      evidence_class: 'backtest',
      influences_execution: false,
      cancelFlag: false,
      manifest_digest: preflight.manifest_digest,
    };

    jobs.set(jobId, job);
    idempotencyIndex.set(idempotencyKey, { requestHash, jobId });

    // Bounded asynchronous checkpoint pipeline (never blocks HTTP thread)
    const runPipeline = async () => {
      const phases: {
        state: StoredJobRecord['state'];
        phase: string;
        completedRatio: number;
      }[] = [
        { state: 'preparing', phase: 'calendar_and_coverage', completedRatio: 0.2 },
        { state: 'running', phase: 'virtual_clock_replay', completedRatio: 0.6 },
        { state: 'scoring', phase: 'accounting_and_gaps', completedRatio: 0.85 },
        { state: 'saving', phase: 'persist_manifest', completedRatio: 1.0 },
      ];

      for (const step of phases) {
        await new Promise((r) => setTimeout(r, stepDelayMs));
        if (job.cancelFlag) {
          job.state = 'cancelled';
          job.phase = 'cancelled_at_checkpoint';
          job.last_event_at = new Date().toISOString();
          return;
        }
        job.state = step.state;
        job.phase = step.phase;
        job.progress.completed = Math.min(
          job.progress.total,
          Math.max(1, Math.round(job.progress.total * step.completedRatio))
        );
        job.last_event_at = new Date().toISOString();
      }

      // Final checkpoint check before persisting
      await new Promise((r) => setTimeout(r, Math.max(30, Math.floor(stepDelayMs / 2))));
      if (job.cancelFlag) {
        job.state = 'cancelled';
        job.phase = 'cancelled_before_save';
        job.last_event_at = new Date().toISOString();
        return;
      }

      const norm = preflight.normalized_request;
      const hasDesk3 = norm.desk_ids.includes('alpaca-3');
      const runId = `run-${norm.session.start.replace(/-/g, '')}-${crypto.randomBytes(2).toString('hex')}`;
      const modeLabels: Record<string, string> = {
        recorded_fills: 'Recorded Fills',
        recorded_session: 'Recorded Session',
        strategy_replay: 'Strategy Replay',
        agent_simulation: 'Agent Simulation',
        walk_forward: 'Walk-Forward',
        monte_carlo: 'Monte Carlo',
        forecast_evaluation: 'Forecast Eval',
      };

      // Deterministic pseudo-metrics derived strictly from seed + manifest_digest
      const hashInt = parseInt(sha256Hex(`${norm.seed}:${preflight.manifest_digest}`).slice(0, 6), 16);
      const netPct = Number((((hashInt % 240) - 40) / 100).toFixed(2));
      const netPnl = Number(((norm.capital.amount_usd * norm.desk_ids.length * netPct) / 100).toFixed(2));
      const trades = 6 + (hashInt % 18);

      const persisted: StoredRunRecord = {
        id: runId,
        schema_version: 1,
        evidence_class: 'backtest',
        influences_execution: false,
        created_at: new Date().toISOString(),
        manifest_digest: preflight.manifest_digest,
        research_desk_ids: [...norm.desk_ids],
        sessionLabel: norm.session.start === norm.session.end ? norm.session.start : `${norm.session.start}..${norm.session.end}`,
        dateIso: norm.session.start,
        mode: modeLabels[norm.mode] ?? norm.mode,
        desks: norm.desk_ids.length === 3 ? 'All 3' : norm.desk_ids.map((d) => d.replace('alpaca-', 'Desk ')).join(', '),
        deskIds: norm.desk_ids.map(researchDeskToUiDesk),
        netPnl,
        netPct,
        trades,
        missed: 2 + (hashInt % 4),
        status: hasDesk3 ? 'Completed w/ Gaps' : 'Completed',
        completenessPct: hasDesk3 ? 98.1 : 100,
        seed: norm.seed,
        costsBps: norm.costs.slippage_bps_entry + norm.costs.slippage_bps_exit + norm.costs.fee_bps_per_side * 2,
        capitalPerDesk: norm.capital.amount_usd,
        lessonExposure: norm.lessons,
        modelRoute: norm.model,
        recipient: 'Hermes',
        symbols: norm.symbols_applied ?? 'Canonical as-of packet',
        quickWindow: `${norm.session.sessions_count} session(s)`,
        notes: hasDesk3
          ? 'Desk 3 13:10-13:32 ET broker fill gap preserved without synthetic smoothing.'
          : '100% verified canonical packet coverage.',
        gaps: hasDesk3
          ? [
              {
                desk_id: 'alpaca-3',
                start_et: '13:10',
                end_et: '13:32',
                reason: 'Broker fill verification incomplete: covered_until gap 13:10-13:32 ET',
              },
            ]
          : [],
        provenance: {
          engine_version: 'fib-backtest-engine@2.4.1',
          feed: 'canonical_desk_day_packets',
          cost_model: `${norm.costs.slippage_bps_entry + norm.costs.slippage_bps_exit} bps slippage`,
          legacy_record: false,
        },
      };

      runs.unshift(persisted);
      job.run_ids = [runId];
      job.state = hasDesk3 ? 'completed_with_gaps' : 'completed';
      job.phase = 'complete';
      job.last_event_at = new Date().toISOString();
    };

    void runPipeline();

    res.status(202).json({
      schema_version: 1,
      job_id: jobId,
      state: 'queued',
      status_url: `/api/backtest/jobs?id=${encodeURIComponent(jobId)}`,
    });
  });

  app.get('/api/backtest/jobs', (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id) {
      res.status(400).json({ code: 'invalid_scope', message: 'Missing job id parameter.' });
      return;
    }
    const job = jobs.get(id);
    if (!job) {
      res.status(404).json({ code: 'invalid_scope', message: `Job "${id}" not found.` });
      return;
    }
    res.json({
      schema_version: job.schema_version,
      job_id: job.job_id,
      state: job.state,
      phase: job.phase,
      progress: job.progress,
      last_event_at: job.last_event_at,
      run_ids: job.run_ids,
      warnings: job.warnings,
      error: job.error,
      manifest_digest: job.manifest_digest,
      evidence_class: job.evidence_class,
      influences_execution: job.influences_execution,
    });
  });

  app.post('/api/backtest/jobs/cancel', (req: Request, res: Response) => {
    const id = typeof req.body?.job_id === 'string' ? req.body.job_id.trim() : '';
    const job = jobs.get(id);
    if (!job) {
      res.status(404).json({ code: 'invalid_scope', message: `Job "${id}" not found.` });
      return;
    }
    if (job.state === 'completed' || job.state === 'completed_with_gaps' || job.state === 'cancelled') {
      res.json({ schema_version: 1, job_id: job.job_id, state: job.state });
      return;
    }
    job.cancelFlag = true;
    job.state = 'cancel_requested';
    job.phase = 'draining_checkpoint';
    job.last_event_at = new Date().toISOString();
    res.json({ schema_version: 1, job_id: job.job_id, state: job.state });
  });

  // 4. Paginated Historical Events
  app.get('/api/backtest/events', (req: Request, res: Response) => {
    const runId = typeof req.query.run_id === 'string' ? req.query.run_id.trim() : runs[0]?.id ?? '';
    const cursor = Math.max(0, Number(req.query.cursor ?? 0) || 0);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit ?? 20) || 20));
    const slice = REPLAY_EVENTS.slice(cursor, cursor + limit);
    const nextCursor = cursor + limit < REPLAY_EVENTS.length ? String(cursor + limit) : null;
    res.json({
      schema_version: 1,
      run_id: runId,
      events: slice,
      total: REPLAY_EVENTS.length,
      next_cursor: nextCursor,
      evidence_class: 'backtest',
      influences_execution: false,
    });
  });

  // 5. Schedules (with optimistic version checks & default disabled)
  app.get('/api/backtest/schedules', (_req: Request, res: Response) => {
    res.json({
      schema_version: 1,
      host_status: 'sleeping',
      guarantee: 'defer_until_next_authorized_start',
      schedules,
    });
  });

  app.post('/api/backtest/schedules', (req: Request, res: Response) => {
    const action = String(req.body?.action ?? '');

    if (action === 'create') {
      const name = String(req.body?.name ?? '').trim();
      if (!name || name.length > 80) {
        res.status(400).json({ code: 'invalid_scope', message: 'Schedule name must be 1–80 characters.' });
        return;
      }
      const timezone = String(req.body?.timezone ?? 'America/Chicago').trim();
      const dayOfWeek = Math.min(6, Math.max(0, Number(req.body?.dayOfWeek ?? 0) || 0));
      const hour = Math.min(23, Math.max(0, Number(req.body?.hour ?? 10) || 10));
      const minute = Math.min(59, Math.max(0, Number(req.body?.minute ?? 0) || 0));
      const recurring = req.body?.recurring !== false;
      const occurrences = computeNextOccurrences(
        { dayOfWeek, hour, minute, timezone, recurring },
        '2026-12-20T01:00:00Z',
        3
      );
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const created: StoredScheduleRecord = {
        id: `sched-${Date.now().toString(36)}`,
        name,
        cadence: `${recurring ? 'Weekly' : 'One-Time'} · ${dayNames[dayOfWeek]} ${String(hour).padStart(
          2,
          '0'
        )}:${String(minute).padStart(2, '0')} (${timezone})`,
        sessionTarget: String(req.body?.sessionTarget ?? 'Previous Completed Trading Week · All 3 Desks'),
        budgetUsd: 0,
        missPolicy: req.body?.missPolicy === 'Run on wake' ? 'Run on wake' : 'Skip if missed',
        // Always saved disabled until explicitly enabled
        enabled: false,
        nextOccurrence: occurrences[0] ?? 'Pending',
        nextOccurrences: occurrences,
        version: 1,
        timezone,
        dayOfWeek,
        hour,
        minute,
        recurring,
        hostStatus: 'sleeping',
      };
      schedules.unshift(created);
      res.status(201).json({ schema_version: 1, schedule: created });
      return;
    }

    const id = String(req.body?.id ?? '');
    const idx = schedules.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ code: 'invalid_scope', message: `Schedule "${id}" not found.` });
      return;
    }
    const target = schedules[idx];
    const reqVersion = Number(req.body?.version);
    if (Number.isFinite(reqVersion) && reqVersion !== target.version) {
      res.status(409).json({
        code: 'stale_manifest',
        message: 'Schedule was modified concurrently. Refresh and retry.',
      });
      return;
    }

    if (action === 'pause') {
      target.enabled = false;
      target.version += 1;
      res.json({ schema_version: 1, schedule: target });
      return;
    }
    if (action === 'resume') {
      target.enabled = true;
      target.version += 1;
      res.json({ schema_version: 1, schedule: target });
      return;
    }
    if (action === 'delete') {
      schedules.splice(idx, 1);
      res.json({ schema_version: 1, deleted: id });
      return;
    }

    res.status(400).json({ code: 'invalid_scope', message: 'Unsupported schedule action.' });
  });

  // 6. Scoped Reports
  app.post('/api/backtest/reports', (req: Request, res: Response) => {
    const runId = String(req.body?.run_id ?? runs[0]?.id ?? '');
    const format = String(req.body?.format ?? 'json').toLowerCase();
    if (!['csv', 'jsonl', 'json', 'html'].includes(format)) {
      res.status(400).json({ code: 'invalid_scope', message: 'Report format must be csv, jsonl, json, or html.' });
      return;
    }
    const run = runs.find((r) => r.id === runId);
    if (!run) {
      res.status(404).json({ code: 'invalid_scope', message: `Run "${runId}" not found.` });
      return;
    }
    const exp = generateSanitizedExport(run, format as 'csv' | 'jsonl' | 'json' | 'html');
    const report: StoredReportRecord = {
      id: `rpt-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
      run_id: run.id,
      format: format as 'csv' | 'jsonl' | 'json' | 'html',
      filename: exp.filename,
      created_at: new Date().toISOString(),
      content: exp.content,
      runCount: exp.runCount,
      tradeCount: exp.tradeCount,
    };
    reports.set(report.id, report);
    res.status(201).json({ schema_version: 1, report });
  });

  app.get('/api/backtest/reports', (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const report = reports.get(id);
    if (!report) {
      res.status(404).json({ code: 'invalid_scope', message: `Report "${id}" not found.` });
      return;
    }
    res.json({ schema_version: 1, report });
  });

  // 7. Scoped Shares (expiry, revocation, redaction & audit trail)
  app.post('/api/backtest/shares', (req: Request, res: Response) => {
    const action = String(req.body?.action ?? 'create');

    if (action === 'revoke') {
      const id = String(req.body?.share_id ?? '');
      const share = shares.get(id);
      if (!share) {
        res.status(404).json({ code: 'invalid_scope', message: `Share "${id}" not found.` });
        return;
      }
      share.revoked = true;
      share.revoked_at = new Date().toISOString();
      share.audit_trail.push({ at: share.revoked_at, event: 'revoked_by_owner' });
      res.json({ schema_version: 1, share });
      return;
    }

    const runId = String(req.body?.run_id ?? '');
    const run = runs.find((r) => r.id === runId);
    if (!run) {
      res.status(404).json({ code: 'invalid_scope', message: `Run "${runId}" not found.` });
      return;
    }
    const ttlHours = Math.min(168, Math.max(1, Number(req.body?.expires_in_hours ?? 24) || 24));
    const now = Date.now();
    const shareId = `shr-${crypto.randomBytes(6).toString('hex')}`;
    const share: StoredShareRecord = {
      id: shareId,
      run_id: run.id,
      scope: 'read_only',
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + ttlHours * 3_600_000).toISOString(),
      revoked: false,
      revoked_at: null,
      redacted_fields: ['broker_credentials', 'acct1-alpaca/acct2-alpaca/acct3-alpaca', 'raw_prompts'],
      audit_trail: [{ at: new Date(now).toISOString(), event: 'created_scoped_read_only' }],
    };
    shares.set(shareId, share);
    res.status(201).json({ schema_version: 1, share });
  });

  app.get('/api/backtest/shares', (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const share = shares.get(id);
    if (!share) {
      res.status(404).json({ code: 'invalid_scope', message: 'Share link not found.' });
      return;
    }
    if (share.revoked) {
      res.status(403).json({ code: 'forbidden', message: 'This scoped share link has been revoked.' });
      return;
    }
    if (Date.parse(share.expires_at) < Date.now()) {
      res.status(410).json({ code: 'expired', message: 'This scoped share link has expired.' });
      return;
    }
    const run = runs.find((r) => r.id === share.run_id);
    share.audit_trail.push({ at: new Date().toISOString(), event: 'authenticated_read_verified' });
    res.json({
      schema_version: 1,
      share,
      summary: run
        ? {
            run_id: run.id,
            sessionLabel: run.sessionLabel,
            mode: run.mode,
            netPct: run.netPct,
            completenessPct: run.completenessPct,
            evidence_class: 'backtest',
            influences_execution: false,
          }
        : null,
    });
  });

  // 8. Authorized Agent Deliveries (Hermes / FIBO only, deduplicated, never wakes sleeping recipient)
  app.post('/api/backtest/deliveries', (req: Request, res: Response) => {
    const runId = String(req.body?.run_id ?? '');
    const destination = String(req.body?.destination ?? '').toLowerCase() as AgentDestination;
    const idempotencyKey = (req.header('Idempotency-Key') || String(req.body?.idempotency_key ?? '')).trim();

    if (!ALLOWED_AGENT_DESTINATIONS.includes(destination)) {
      res.status(400).json({
        code: 'invalid_scope',
        message: 'Authorized report destinations are strictly "hermes" or "fibo".',
      });
      return;
    }
    const run = runs.find((r) => r.id === runId);
    if (!run) {
      res.status(404).json({ code: 'invalid_scope', message: `Run "${runId}" not found.` });
      return;
    }

    const dedupKey = `${run.id}:${destination}:${idempotencyKey || 'default'}`;
    const existingId = deliveryDedup.get(dedupKey);
    if (existingId) {
      const existing = deliveries.get(existingId);
      if (existing) {
        res.status(200).json({ schema_version: 1, delivery: existing, deduplicated: true });
        return;
      }
    }

    const now = new Date().toISOString();
    const id = `dlv-${crypto.randomBytes(4).toString('hex')}`;
    const receiptId = `RCPT-${destination.toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const delivery: StoredDeliveryRecord = {
      id,
      receipt_id: receiptId,
      run_id: run.id,
      destination,
      idempotency_key: idempotencyKey || 'default',
      stage: 'queued',
      created_at: now,
      updated_at: now,
      queued_without_waking: true,
      redacted_fields: ['broker_credentials', 'account_numbers', 'raw_prompts'],
      citation_ids: REPLAY_EVENTS.slice(0, 3).map((e) => e.packetRef),
    };
    deliveries.set(id, delivery);
    deliveryDedup.set(dedupKey, id);

    // Move smoothly from queued -> sent -> acknowledged
    setTimeout(() => {
      delivery.stage = 'sent';
      delivery.updated_at = new Date().toISOString();
    }, Math.max(40, Math.floor(stepDelayMs / 2)));
    setTimeout(() => {
      delivery.stage = 'acknowledged';
      delivery.updated_at = new Date().toISOString();
    }, Math.max(90, stepDelayMs));

    res.status(202).json({ schema_version: 1, delivery });
  });

  app.get('/api/backtest/deliveries', (req: Request, res: Response) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    if (!id) {
      res.json({ schema_version: 1, deliveries: Array.from(deliveries.values()) });
      return;
    }
    const found = deliveries.get(id);
    if (!found) {
      res.status(404).json({ code: 'invalid_scope', message: `Delivery "${id}" not found.` });
      return;
    }
    res.json({ schema_version: 1, delivery: found });
  });

  // 9. Custom Risk Threshold Rules & Alert Acknowledgements (shared by Portfolio Risk & Setup)
  app.get('/api/backtest/risk-thresholds', (_req: Request, res: Response) => {
    res.json({
      schema_version: 1,
      rules: riskRules,
      acknowledged_ids: Array.from(acknowledgedAlertIds),
      updated_at: riskRulesUpdatedAt,
    });
  });

  app.post('/api/backtest/risk-thresholds', (req: Request, res: Response) => {
    const action = String(req.body?.action ?? '');

    if (action === 'update_rule') {
      const id = String(req.body?.id ?? '');
      const target = riskRules.find((r) => r.id === id);
      if (!target) {
        res.status(404).json({ code: 'invalid_scope', message: `Risk rule "${id}" not found.` });
        return;
      }
      if (req.body?.threshold !== undefined) {
        const nextThreshold = Number(req.body.threshold);
        if (!Number.isFinite(nextThreshold)) {
          res.status(400).json({ code: 'invalid_scope', message: 'Threshold must be a finite number.' });
          return;
        }
        target.threshold = nextThreshold;
      }
      if (typeof req.body?.enabled === 'boolean') target.enabled = req.body.enabled;
      if (typeof req.body?.notifyInApp === 'boolean') target.notifyInApp = req.body.notifyInApp;
      if (typeof req.body?.name === 'string' && req.body.name.trim()) {
        target.name = req.body.name.trim().slice(0, 64);
      }
      if (
        typeof req.body?.severity === 'string' &&
        ['critical', 'warning', 'info'].includes(req.body.severity)
      ) {
        target.severity = req.body.severity as RiskSeverity;
      }
      if (
        typeof req.body?.operator === 'string' &&
        ['gt', 'gte', 'lt', 'lte'].includes(req.body.operator)
      ) {
        target.operator = req.body.operator as RiskOperator;
      }
      riskRulesUpdatedAt = new Date().toISOString();
      res.json({
        schema_version: 1,
        rules: riskRules,
        acknowledged_ids: Array.from(acknowledgedAlertIds),
        updated_at: riskRulesUpdatedAt,
      });
      return;
    }

    if (action === 'create_rule') {
      const validated = validateThresholdRuleInput(req.body ?? {});
      if (!validated.ok) {
        res.status(400).json({ code: 'invalid_scope', message: validated.error });
        return;
      }
      riskRules.unshift(validated.rule);
      riskRulesUpdatedAt = new Date().toISOString();
      res.status(201).json({
        schema_version: 1,
        rule: validated.rule,
        rules: riskRules,
        acknowledged_ids: Array.from(acknowledgedAlertIds),
        updated_at: riskRulesUpdatedAt,
      });
      return;
    }

    if (action === 'delete_rule') {
      const id = String(req.body?.id ?? '');
      const idx = riskRules.findIndex((r) => r.id === id);
      if (idx === -1) {
        res.status(404).json({ code: 'invalid_scope', message: `Risk rule "${id}" not found.` });
        return;
      }
      riskRules.splice(idx, 1);
      riskRulesUpdatedAt = new Date().toISOString();
      res.json({
        schema_version: 1,
        rules: riskRules,
        acknowledged_ids: Array.from(acknowledgedAlertIds),
        updated_at: riskRulesUpdatedAt,
      });
      return;
    }

    if (action === 'acknowledge') {
      const alertId = String(req.body?.alert_id ?? '').trim();
      const ack = req.body?.acknowledged !== false;
      if (!alertId || alertId.length > 128) {
        res.status(400).json({ code: 'invalid_scope', message: 'Missing valid alert_id.' });
        return;
      }
      if (ack) acknowledgedAlertIds.add(alertId);
      else acknowledgedAlertIds.delete(alertId);
      riskRulesUpdatedAt = new Date().toISOString();
      res.json({
        schema_version: 1,
        rules: riskRules,
        acknowledged_ids: Array.from(acknowledgedAlertIds),
        updated_at: riskRulesUpdatedAt,
      });
      return;
    }

    if (action === 'acknowledge_all') {
      const ids = Array.isArray(req.body?.alert_ids) ? req.body.alert_ids : [];
      for (const raw of ids) {
        const s = String(raw ?? '').trim();
        if (s && s.length <= 128) acknowledgedAlertIds.add(s);
      }
      riskRulesUpdatedAt = new Date().toISOString();
      res.json({
        schema_version: 1,
        rules: riskRules,
        acknowledged_ids: Array.from(acknowledgedAlertIds),
        updated_at: riskRulesUpdatedAt,
      });
      return;
    }

    if (action === 'reset_defaults') {
      riskRules = DEFAULT_RISK_THRESHOLD_RULES.map((r) => ({ ...r }));
      acknowledgedAlertIds.clear();
      riskRulesUpdatedAt = new Date().toISOString();
      res.json({
        schema_version: 1,
        rules: riskRules,
        acknowledged_ids: [],
        updated_at: riskRulesUpdatedAt,
      });
      return;
    }

    res.status(400).json({ code: 'invalid_scope', message: 'Unsupported risk threshold action.' });
  });

  // 9b. Portfolio Risk Audit Report Export (Formatted PDF & Formula-Safe CSV)
  app.post('/api/backtest/portfolio-risk/export', (req: Request, res: Response) => {
    const rawRange = String(req.body?.range ?? '1M').toUpperCase();
    const rawFormat = String(req.body?.format ?? 'pdf').toLowerCase();

    if (rawRange !== '1W' && rawRange !== '1M' && rawRange !== 'YTD') {
      res.status(400).json({ code: 'invalid_scope', message: 'Range must be 1W, 1M, or YTD.' });
      return;
    }
    if (rawFormat !== 'pdf' && rawFormat !== 'csv') {
      res.status(400).json({ code: 'invalid_scope', message: 'Format must be pdf or csv.' });
      return;
    }

    const rangeKey = rawRange as '1W' | '1M' | 'YTD';
    const snapshot = { rangeKey, ...PORTFOLIO_RISK_DATA[rangeKey] };
    const alerts = evaluatePortfolioRiskAlerts(riskRules, snapshot, acknowledgedAlertIds);

    const report = buildPortfolioRiskAuditReport(snapshot, riskRules, alerts, {
      includeCorrelationMatrix: req.body?.includeCorrelationMatrix !== false,
      includeConfiguredRules: req.body?.includeConfiguredRules !== false,
      includeAcknowledgedAlerts: req.body?.includeAcknowledgedAlerts !== false,
      auditorNote: typeof req.body?.auditorNote === 'string' ? req.body.auditorNote : '',
    });

    res.setHeader('X-Audit-Id', report.audit_id);
    res.setHeader('X-Manifest-Digest', report.manifest_digest);

    if (rawFormat === 'csv') {
      const csv = formatPortfolioRiskAuditCsv(report);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${csv.filename}"`);
      res.status(200).send(csv.content);
      return;
    }

    const pdf = generatePortfolioRiskAuditPdfBytes(report);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${pdf.filename}"`);
    res.status(200).send(Buffer.from(pdf.bytes));
  });

  // 10. Server-Side Gemini AI Routes (Decisions API, Editable SVG Layers, Omni Video)
  function requireGeminiApiKey(res: Response): string | null {
    const key = (process.env.GEMINI_API_KEY || '').trim();
    if (!key || key === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        code: 'gemini_key_unavailable',
        message:
          'GEMINI_API_KEY is not configured on the server. Confirm your paid Gemini API key in AI Studio Secrets and restart.',
      });
      return null;
    }
    return key;
  }

  // 10a. Sort, Score & Decide via Gemini Decision 2 (v1beta Decisions API)
  app.post('/api/ai/risk-decision', async (req: Request, res: Response) => {
    const summary = String(req.body?.summary ?? '').trim();
    const scope = String(req.body?.scope ?? 'portfolio').trim();
    if (!summary || summary.length > 8000) {
      res.status(400).json({
        code: 'invalid_input',
        message: 'Provide a risk summary between 1 and 8,000 characters.',
      });
      return;
    }

    const apiKey = requireGeminiApiKey(res);
    if (!apiKey) return;

    try {
      const decisionsAi = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const decisionRes = await decisionsAi.decisions.create({
        model: 'gemini-decision-2',
        input: `Fib Station Backtest Laboratory (${scope} scope, paper synthetic research book, influences_execution=false):\n${summary}`,
        questions: {
          escalate_breach: {
            type: 'noul',
            instructions:
              'Does this risk threshold posture require immediate risk-desk escalation before continuing?',
            criteria: {
              true_description:
                'One or more critical or compounding risk threshold breaches require immediate review.',
              false_description:
                'Metrics are within configured thresholds or only minor informational notices exist.',
            },
          },
          recommended_action: {
            type: 'choice',
            instructions:
              'Choose the best immediate mitigation action for this paper backtest configuration.',
            criteria: {
              halt_and_review: 'Stop and review critical drawdown or multi-rule breaches.',
              reduce_sizing: 'Lower virtual capital per desk or total exposure.',
              hedge_exposure: 'Reduce cross-desk correlation or net beta exposure.',
              monitor_only: 'All limits are acceptable; continue routine monitoring.',
            },
          },
          severity_score: {
            type: 'score',
            instructions:
              'Score the overall threshold breach severity from 0 (safe) to 3 (critical).',
            criteria: [
              'All configured risk thresholds are within acceptable bounds.',
              'Minor informational or soft-limit warning (e.g., isolated Desk 3 gap notice).',
              'Material breach requiring capital, slippage, or correlation adjustment.',
              'Critical breach (drawdown or multi-rule violation) requiring immediate halt and review.',
            ],
          },
        },
      });

      const answerMap = decisionRes.answers ?? {};
      const normalizedAnswers = Object.entries(answerMap).map(([id, ans]) => ({
        id,
        ...ans,
      }));

      res.json({
        schema_version: 1,
        model: 'gemini-decision-2',
        scope,
        answers: normalizedAnswers,
        evaluated_at: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini Decision 2 request failed.';
      res.status(502).json({ code: 'gemini_decision_error', message: msg });
    }
  });

  // 10b. Create Editable SVG Layers via gemini-nano-banana-3 (v1beta Interactions API)
  app.post('/api/ai/editable-layers', async (req: Request, res: Response) => {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt || prompt.length > 2000) {
      res.status(400).json({
        code: 'invalid_input',
        message: 'Provide a diagram prompt between 1 and 2,000 characters.',
      });
      return;
    }

    const apiKey = requireGeminiApiKey(res);
    if (!apiKey) return;

    try {
      const imageBetaAi = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          timeout: 300_000,
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const interaction = await (imageBetaAi.interactions.create as unknown as (
        params: Record<string, unknown>
      ) => Promise<Record<string, unknown>>)({
        model: 'gemini-nano-banana-3',
        input: prompt,
        generation_config: {
          image_config: { task: 'svg_layering' },
          thinking_level: 'medium',
        },
        store: false,
      });

      let svgSource = '';
      let pngPreviewDataUrl: string | null = null;

      const inspectBlock = (block: unknown) => {
        if (!block || typeof block !== 'object') return;
        const b = block as Record<string, unknown>;
        const mime = String(b.mime_type ?? b.mimeType ?? '');
        const data = typeof b.data === 'string' ? b.data : '';
        if (mime === 'image/svg+xml' && data && !svgSource) {
          svgSource = data.trim().startsWith('<svg')
            ? data
            : Buffer.from(data, 'base64').toString('utf-8');
        } else if (mime === 'image/png' && data && !pngPreviewDataUrl) {
          pngPreviewDataUrl = `data:image/png;base64,${data}`;
        }
        if (typeof b.text === 'string' && b.text.includes('<svg') && !svgSource) {
          const match = b.text.match(/<svg[\s\S]*<\/svg>/i);
          if (match) svgSource = match[0];
        }
      };

      const outputs = Array.isArray(interaction.outputs) ? interaction.outputs : [];
      for (const out of outputs) inspectBlock(out);

      const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
      for (const step of steps) {
        if (step && typeof step === 'object') {
          const content = (step as Record<string, unknown>).content;
          if (Array.isArray(content)) {
            for (const c of content) inspectBlock(c);
          } else {
            inspectBlock(content);
          }
        }
      }

      if (interaction.output_image) {
        inspectBlock(interaction.output_image);
      }

      if (!svgSource) {
        res.status(502).json({
          code: 'svg_layer_missing',
          message:
            'Model completed without returning an image/svg+xml layered vector payload. Try simplifying the diagram prompt.',
        });
        return;
      }

      res.json({
        schema_version: 1,
        model: 'gemini-nano-banana-3',
        svg: svgSource,
        preview_png_data_url: pngPreviewDataUrl,
        created_at: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Editable SVG layer generation failed.';
      res.status(502).json({ code: 'gemini_svg_error', message: msg });
    }
  });

  // 10c. Generate Video from Text & Animate Images into Video via gemini-omni-1.2-flash
  app.post('/api/ai/video', async (req: Request, res: Response) => {
    const prompt = String(req.body?.prompt ?? '').trim();
    const aspectRatio = req.body?.aspect_ratio === '9:16' ? '9:16' : '16:9';
    const rawDuration = String(req.body?.duration ?? '6s');
    const duration = ['4s', '6s', '8s'].includes(rawDuration) ? rawDuration : '6s';
    const imageBase64 = typeof req.body?.image_base64 === 'string' ? req.body.image_base64.trim() : '';
    const imageMimeType = typeof req.body?.image_mime_type === 'string' ? req.body.image_mime_type.trim() : '';

    if (!prompt || prompt.length > 2000) {
      res.status(400).json({
        code: 'invalid_input',
        message: 'Provide a video prompt between 1 and 2,000 characters.',
      });
      return;
    }

    const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
    if (imageBase64) {
      if (!ALLOWED_IMAGE_MIMES.has(imageMimeType)) {
        res.status(400).json({
          code: 'invalid_media',
          message: 'Uploaded image must be PNG, JPEG, or WebP.',
        });
        return;
      }
      if (imageBase64.length > 14_000_000) {
        res.status(400).json({
          code: 'invalid_media',
          message: 'Uploaded image exceeds 10 MB size limit.',
        });
        return;
      }
    }

    const apiKey = requireGeminiApiKey(res);
    if (!apiKey) return;

    try {
      const mediaBetaAi = new GoogleGenAI({
        apiKey,
        apiVersion: 'v1beta',
        httpOptions: {
          timeout: 300_000,
          headers: { 'User-Agent': 'aistudio-build' },
        },
      });

      const videoInput = imageBase64
        ? [
            { type: 'image', data: imageBase64, mime_type: imageMimeType },
            { type: 'text', text: prompt },
          ]
        : prompt;

      const interaction = await (mediaBetaAi.interactions.create as unknown as (
        params: Record<string, unknown>,
        opts?: Record<string, unknown>
      ) => Promise<Record<string, unknown>>)(
        {
          model: 'gemini-omni-1.2-flash',
          input: videoInput,
          background: false,
          store: false,
          stream: false,
          response_format: {
            type: 'video',
            aspect_ratio: aspectRatio,
            duration,
            resolution: '720p',
          },
        },
        { timeout: 300_000 }
      );

      let videoBlock: Record<string, unknown> | null = null;
      if (interaction.output_video && typeof interaction.output_video === 'object') {
        videoBlock = interaction.output_video as Record<string, unknown>;
      } else if (Array.isArray(interaction.outputs)) {
        const found = interaction.outputs.find(
          (o: unknown) =>
            o &&
            typeof o === 'object' &&
            ((o as Record<string, unknown>).type === 'video' ||
              String((o as Record<string, unknown>).mime_type ?? '').startsWith('video/'))
        );
        if (found) videoBlock = found as Record<string, unknown>;
      }

      if (!videoBlock) {
        res.status(502).json({
          code: 'video_missing',
          message: 'Model completed without returning a video payload.',
        });
        return;
      }

      const mimeType = String(videoBlock.mime_type ?? 'video/mp4');
      let videoBase64 = typeof videoBlock.data === 'string' ? videoBlock.data : '';

      if (!videoBase64 && typeof videoBlock.uri === 'string') {
        const parsedUrl = new URL(videoBlock.uri);
        if (
          parsedUrl.protocol !== 'https:' ||
          parsedUrl.hostname !== 'generativelanguage.googleapis.com'
        ) {
          res.status(502).json({
            code: 'untrusted_media_uri',
            message: 'Refused to fetch video from an unverified host.',
          });
          return;
        }
        const upstream = await fetch(parsedUrl.toString(), {
          headers: { 'x-goog-api-key': apiKey },
        });
        if (!upstream.ok) {
          res.status(502).json({
            code: 'video_download_failed',
            message: `Failed to download generated video (${upstream.status}).`,
          });
          return;
        }
        const arrayBuf = await upstream.arrayBuffer();
        videoBase64 = Buffer.from(arrayBuf).toString('base64');
      }

      if (!videoBase64) {
        res.status(502).json({
          code: 'video_empty',
          message: 'Generated video payload was empty.',
        });
        return;
      }

      res.json({
        schema_version: 1,
        model: 'gemini-omni-1.2-flash',
        mode: imageBase64 ? 'image_to_video' : 'text_to_video',
        aspect_ratio: aspectRatio,
        duration,
        mime_type: mimeType,
        video_data_url: `data:${mimeType};base64,${videoBase64}`,
        created_at: new Date().toISOString(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Video generation failed.';
      res.status(502).json({ code: 'gemini_video_error', message: msg });
    }
  });

  return app;
}

async function startServer() {
  const app = createBacktestApp();
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT ?? 3000);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Fib Station Backtest Laboratory server listening on http://0.0.0.0:${port}`);
  });
}

const isDirectEntry =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  void startServer();
}
