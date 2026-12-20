/**
 * Typed client for /api/backtest/* endpoints.
 * Handles both HTTP error statuses and legacy HTTP 200 in-body typed refusals.
 */

import type {
  AgentDestination,
  AuthoritativeDeskRecord,
  PreflightRequest,
  PreflightResponse,
  ResearchDeskId,
} from '../lib/backtestEngine';
import type { DeliveryPipelineStage, ReplayEvent, ScheduleItem, SimulationRun, TimelinePoint } from '../types/lab';
import type { RiskThresholdRule } from '../lib/riskAlerts';

export interface CapabilitiesResponse {
  schema_version: 1;
  read_access: boolean;
  run_enabled: boolean;
  run_disabled_reason: string | null;
  permitted_desk_ids: ResearchDeskId[];
  desks: AuthoritativeDeskRecord[];
  enabled_modes: { mode: string; supported: boolean; reason: string | null }[];
  date_coverage: {
    latest_completed_session_et: string;
    earliest_available_session_et: string;
    timezone: string;
    per_desk: {
      desk_id: ResearchDeskId;
      coverage_pct: number;
      verified: boolean;
      gap_window: AuthoritativeDeskRecord['gap_window'];
    }[];
  };
  scheduling: {
    available: boolean;
    host_status: 'sleeping' | 'online';
    default_active: boolean;
    guarantee: string;
  };
  limits: {
    max_runtime_seconds: number;
    max_model_calls: number;
    max_paid_usd: number;
    max_sweep_combinations: number;
    max_scenario_paths: number;
  };
  forecast_backends: { id: string; status: 'available' | 'unavailable'; reason: string | null }[];
  report_formats: {
    csv: boolean;
    jsonl: boolean;
    json: boolean;
    html: boolean;
    print_pdf: boolean;
    server_pdf: boolean;
  };
  allowed_destinations: AgentDestination[];
  evidence_class: 'backtest';
  influences_execution: false;
}

export interface ApiRunRecord extends SimulationRun {
  schema_version?: 1;
  evidence_class?: 'backtest';
  influences_execution?: false;
  created_at?: string;
  manifest_digest?: string;
  research_desk_ids?: ResearchDeskId[];
  gaps?: { desk_id: ResearchDeskId; start_et: string; end_et: string; reason: string }[];
  provenance?: {
    engine_version: string;
    feed: string;
    cost_model: string;
    legacy_record: boolean;
  };
  equity_curve?: TimelinePoint[];
  trade_events?: ReplayEvent[];
}

export interface ApiScheduleRecord extends ScheduleItem {
  version: number;
  timezone: string;
  dayOfWeek: number;
  hour: number;
  minute: number;
  recurring: boolean;
  nextOccurrences: string[];
  hostStatus: 'sleeping' | 'online';
}

export interface ApiJobStatus {
  schema_version: 1;
  job_id: string;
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
  manifest_digest: string;
  evidence_class: 'backtest';
  influences_execution: false;
}

export interface ApiDailyRow {
  date: string;
  desk_id: ResearchDeskId;
  trades: number;
  net_pnl: number;
  net_pct: number;
  coverage_pct: number;
  verified: boolean;
}

export interface ApiShareRecord {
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

export interface ApiDeliveryRecord {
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

export class BacktestApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function parseJsonSafe<T>(res: Response): Promise<T> {
  const data = (await res.json()) as T & { code?: string; message?: string; state?: string };
  if (!res.ok) {
    throw new BacktestApiError(
      data?.code ?? 'http_error',
      data?.message ?? `Request failed (${res.status})`,
      res.status
    );
  }
  // Handle HTTP 200 in-body typed refusal (legacy POST /api/backtest/run contract)
  if (data && typeof data === 'object' && data.state === 'not_enabled') {
    throw new BacktestApiError(
      data.code ?? 'backtest_run_not_enabled',
      data.message ?? 'New runs are disabled on this server. You can still review saved runs.',
      200
    );
  }
  return data;
}

export function generateIdempotencyKey(prefix = 'job'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export async function fetchCapabilities(): Promise<CapabilitiesResponse> {
  const res = await fetch('/api/backtest/capabilities', { cache: 'no-store' });
  return parseJsonSafe<CapabilitiesResponse>(res);
}

export async function toggleServerCapability(
  state: 'enabled' | 'disabled' | 'unknown'
): Promise<{ run_enabled: boolean; probe_mode: string }> {
  const res = await fetch('/api/backtest/capabilities/toggle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ state }),
  });
  return parseJsonSafe(res);
}

export async function fetchRuns(params?: {
  agentId?: string;
  mode?: string;
  status?: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<{ runs: ApiRunRecord[]; total: number; hasMore: boolean }> {
  const qs = new URLSearchParams();
  if (params?.agentId) qs.set('agentId', params.agentId);
  if (params?.mode) qs.set('mode', params.mode);
  if (params?.status) qs.set('status', params.status);
  if (params?.search) qs.set('search', params.search);
  qs.set('limit', String(params?.limit ?? 30));
  qs.set('offset', String(params?.offset ?? 0));
  const res = await fetch(`/api/backtest/runs?${qs.toString()}`, { cache: 'no-store' });
  return parseJsonSafe(res);
}

export async function fetchRunById(id: string): Promise<ApiRunRecord> {
  const res = await fetch(`/api/backtest/run?id=${encodeURIComponent(id)}`, { cache: 'no-store' });
  return parseJsonSafe(res);
}

export async function fetchRunEvents(
  runId: string,
  cursor = 0,
  limit = 20
): Promise<{ events: ReplayEvent[]; total: number; next_cursor: string | null }> {
  const res = await fetch(
    `/api/backtest/events?run_id=${encodeURIComponent(runId)}&cursor=${cursor}&limit=${limit}`,
    { cache: 'no-store' }
  );
  return parseJsonSafe(res);
}

export async function fetchDailyRows(limit = 14): Promise<{ rows: ApiDailyRow[]; total: number }> {
  const res = await fetch(`/api/backtest/daily?limit=${limit}`, { cache: 'no-store' });
  return parseJsonSafe(res);
}

export async function postPreflight(payload: PreflightRequest): Promise<PreflightResponse> {
  const res = await fetch('/api/backtest/preflight', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as PreflightResponse;
  return data;
}

export async function submitSimulationJob(
  payload: PreflightRequest & { manifest_digest: string },
  idempotencyKey: string
): Promise<{ job_id: string; state: string; status_url: string; deduplicated?: boolean }> {
  const res = await fetch('/api/backtest/jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res);
}

export async function fetchJobStatus(jobId: string): Promise<ApiJobStatus> {
  const res = await fetch(`/api/backtest/jobs?id=${encodeURIComponent(jobId)}`, { cache: 'no-store' });
  return parseJsonSafe(res);
}

export async function cancelSimulationJob(jobId: string): Promise<{ job_id: string; state: string }> {
  const res = await fetch('/api/backtest/jobs/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ job_id: jobId }),
  });
  return parseJsonSafe(res);
}

export async function fetchSanitizedExport(
  runId: string,
  format: 'csv' | 'jsonl' | 'json' | 'html'
): Promise<{ filename: string; content: string; runCount: number; tradeCount: number }> {
  const res = await fetch(
    `/api/backtest/export?id=${encodeURIComponent(runId)}&format=${encodeURIComponent(format)}`,
    { cache: 'no-store' }
  );
  return parseJsonSafe(res);
}

export async function fetchSchedules(): Promise<{
  host_status: 'sleeping' | 'online';
  guarantee: string;
  schedules: ApiScheduleRecord[];
}> {
  const res = await fetch('/api/backtest/schedules', { cache: 'no-store' });
  return parseJsonSafe(res);
}

export async function mutateSchedule(payload: Record<string, unknown>): Promise<{
  schedule?: ApiScheduleRecord;
  deleted?: string;
}> {
  const res = await fetch('/api/backtest/schedules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res);
}

export async function createScopedShare(runId: string): Promise<{ share: ApiShareRecord }> {
  const res = await fetch('/api/backtest/shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ action: 'create', run_id: runId, expires_in_hours: 24 }),
  });
  return parseJsonSafe(res);
}

export async function revokeScopedShare(shareId: string): Promise<{ share: ApiShareRecord }> {
  const res = await fetch('/api/backtest/shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ action: 'revoke', share_id: shareId }),
  });
  return parseJsonSafe(res);
}

export async function verifyScopedShare(shareId: string): Promise<{
  share: ApiShareRecord;
  summary: { run_id: string; sessionLabel: string; mode: string; netPct: number } | null;
}> {
  const res = await fetch(`/api/backtest/shares?id=${encodeURIComponent(shareId)}`, {
    cache: 'no-store',
  });
  return parseJsonSafe(res);
}

export async function createAgentDelivery(
  runId: string,
  destination: AgentDestination,
  idempotencyKey: string
): Promise<{ delivery: ApiDeliveryRecord; deduplicated?: boolean }> {
  const res = await fetch('/api/backtest/deliveries', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({ run_id: runId, destination }),
  });
  return parseJsonSafe(res);
}

export async function fetchDeliveryStatus(id: string): Promise<{ delivery: ApiDeliveryRecord }> {
  const res = await fetch(`/api/backtest/deliveries?id=${encodeURIComponent(id)}`, {
    cache: 'no-store',
  });
  return parseJsonSafe(res);
}

// --- Custom Risk Threshold Rules & Alerts ---

export interface RiskThresholdsStateResponse {
  schema_version: 1;
  rules: RiskThresholdRule[];
  acknowledged_ids: string[];
  updated_at: string;
}

export async function fetchRiskThresholds(): Promise<RiskThresholdsStateResponse> {
  const res = await fetch('/api/backtest/risk-thresholds', { cache: 'no-store' });
  return parseJsonSafe<RiskThresholdsStateResponse>(res);
}

export async function mutateRiskThresholds(
  payload: Record<string, unknown>
): Promise<RiskThresholdsStateResponse & { rule?: RiskThresholdRule }> {
  const res = await fetch('/api/backtest/risk-thresholds', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(payload),
  });
  return parseJsonSafe(res);
}

// --- Server-Side Gemini AI Clients ---

export interface RiskDecisionAnswer {
  id?: string;
  question_id?: string;
  type?: string;
  value?: unknown;
  choice?: string;
  label?: string;
  score?: number;
  confidence?: number;
  probability?: number;
  probabilities?: Record<string, number>;
  [key: string]: unknown;
}

export interface RiskDecisionResponse {
  schema_version: 1;
  model: string;
  scope: string;
  answers: RiskDecisionAnswer[];
  evaluated_at: string;
}

export async function requestRiskDecision(
  summary: string,
  scope: 'portfolio' | 'setup'
): Promise<RiskDecisionResponse> {
  const res = await fetch('/api/ai/risk-decision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ summary, scope }),
  });
  return parseJsonSafe<RiskDecisionResponse>(res);
}

export interface EditableLayersResponse {
  schema_version: 1;
  model: string;
  svg: string;
  preview_png_data_url: string | null;
  created_at: string;
}

export async function generateEditableSvgLayers(prompt: string): Promise<EditableLayersResponse> {
  const res = await fetch('/api/ai/editable-layers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify({ prompt }),
  });
  return parseJsonSafe<EditableLayersResponse>(res);
}

export interface GeneratedVideoResponse {
  schema_version: 1;
  model: string;
  mode: 'text_to_video' | 'image_to_video';
  aspect_ratio: '16:9' | '9:16';
  duration: string;
  mime_type: string;
  video_data_url: string;
  created_at: string;
}

export async function generateRiskVideo(payload: {
  prompt: string;
  aspect_ratio: '16:9' | '9:16';
  duration?: '4s' | '6s' | '8s';
  image_base64?: string;
  image_mime_type?: string;
}): Promise<GeneratedVideoResponse> {
  const res = await fetch('/api/ai/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(payload),
  });
  return parseJsonSafe<GeneratedVideoResponse>(res);
}

export interface PortfolioRiskAuditExportParams {
  range: '1W' | '1M' | 'YTD';
  format: 'pdf' | 'csv';
  includeCorrelationMatrix?: boolean;
  includeConfiguredRules?: boolean;
  includeAcknowledgedAlerts?: boolean;
  auditorNote?: string;
}

export async function exportPortfolioRiskAudit(
  params: PortfolioRiskAuditExportParams
): Promise<{
  blob: Blob;
  filename: string;
  auditId: string;
  manifestDigest: string;
}> {
  const res = await fetch('/api/backtest/portfolio-risk/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    let code = 'http_error';
    let message = `Audit export failed (${res.status})`;
    try {
      const errJson = (await res.json()) as { code?: string; message?: string };
      if (errJson.code) code = errJson.code;
      if (errJson.message) message = errJson.message;
    } catch {
      // ignore non-json error body
    }
    throw new BacktestApiError(code, message, res.status);
  }

  const blob = await res.blob();
  const disp = res.headers.get('content-disposition') ?? '';
  const match = disp.match(/filename="([^"]+)"/i);
  const fallbackName = `fib-station-risk-audit-${params.range.toLowerCase()}.${params.format}`;
  return {
    blob,
    filename: match?.[1] ?? fallbackName,
    auditId: res.headers.get('x-audit-id') ?? 'aud-risk',
    manifestDigest: res.headers.get('x-manifest-digest') ?? '',
  };
}


