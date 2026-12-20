export type ThemeVariant = 'obsidian' | 'ocean' | 'light';

export type LabView =
  | 'grid'
  | 'replay'
  | 'setup'
  | 'compare'
  | 'history'
  | 'monte-carlo'
  | 'walk-forward'
  | 'optimization'
  | 'forensics'
  | 'forecast'
  | 'strategy-builder'
  | 'options'
  | 'portfolio-risk'
  | 'themes';

export type DeskId = 'desk-1' | 'desk-2' | 'desk-3';

export interface DeskMeta {
  id: DeskId;
  name: string;
  account: string;
  strategy: string;
  shortLabel: string;
  colorVar: string;
  hexFallback: string;
  dashArray?: string;
  coveragePct: number;
  coverageNote: string;
  netPct: number;
  netUsd: number;
  trades: number;
  gapWindow?: { startMin: number; endMin: number; label: string };
}

export type LessonExposure = 'off' | 'on' | 'paired';

export type SimulationMode =
  | 'recorded-fills'
  | 'recorded-session'
  | 'strategy-replay'
  | 'agent-simulation'
  | 'walk-forward'
  | 'monte-carlo';

export interface ReplayEvent {
  id: string;
  minute: number; // 0 = 09:30 ET, 390 = 16:00 ET
  timeEt: string;
  deskId: DeskId;
  deskLabel: string;
  symbol: string;
  kind: 'skipped' | 'entry' | 'exit' | 'gap';
  eventTitle: string;
  packetRef: string;
  action: string;
  fillBasis: string;
  lessonCited: string;
  rationale: string;
  laterMove: string;
  hypotheticalNet: string;
  estimatedCosts: string;
  outcomePositive: boolean;
  deskPctAtMinute: number;
}

export interface TimelinePoint {
  minute: number;
  timeEt: string;
  desk1Pct: number;
  desk2Pct: number;
  desk3Pct: number | null; // null during the 13:10-13:32 gap
  spyPct: number;
  nvdaPrice: number;
}

export interface SimulationRun {
  id: string;
  sessionLabel: string;
  dateIso: string;
  mode: string;
  desks: string;
  deskIds: DeskId[];
  netPnl: number;
  netPct: number;
  trades: number;
  missed: number;
  status: 'Completed' | 'Completed w/ Gaps' | 'Running' | 'Failed';
  completenessPct: number;
  seed: number;
  costsBps: number;
  capitalPerDesk: number;
  lessonExposure: LessonExposure;
  modelRoute: string;
  recipient: string;
  symbols: string;
  quickWindow: string;
  notes?: string;
}

export interface ScheduleItem {
  id: string;
  name: string;
  cadence: string;
  sessionTarget: string;
  budgetUsd: number;
  missPolicy: 'Skip if missed' | 'Run on wake';
  enabled: boolean;
  nextOccurrence: string;
}

export interface TradeKnowledgeItem {
  id: string;
  symbol: string;
  desk: string;
  deskId: DeskId;
  timeEt: string;
  realizedUsd: number;
  realizedPct: number;
  observed: string;
  assessment: string;
  risk: string;
  fills: string;
  outcome: string;
  horizons: string;
  variants: {
    label: string;
    isOriginal: boolean;
    outcomeUsd: number;
    mfe: string;
    mae: string;
    capturePct: number;
  }[];
  chartSeries: number[];
  origExitIndex: number;
  bestExitIndex: number;
  origLabel: string;
  bestLabel: string;
}

export type ExecutionMonitorState =
  | 'replaying'
  | 'queued'
  | 'unknown'
  | 'capability'
  | 'gaps'
  | 'failed';

export type CapabilityState = 'disabled' | 'unknown' | 'enabled';

export type DeliveryPipelineStage =
  | 'requested'
  | 'queued'
  | 'sent'
  | 'acknowledged'
  | 'failed'
  | 'expired';
