import {
  DeskMeta,
  ReplayEvent,
  ScheduleItem,
  SimulationRun,
  TimelinePoint,
  TradeKnowledgeItem,
} from '../types/lab';

export const DESKS: DeskMeta[] = [
  {
    id: 'desk-1',
    name: 'Desk 1',
    account: 'alpaca-1',
    strategy: 'Core',
    shortLabel: 'Desk 1 · alpaca-1 · Core',
    colorVar: 'var(--color-desk-1)',
    hexFallback: '#7FA8FF',
    coveragePct: 100,
    coverageNote: '100% · Complete',
    netPct: 2.84,
    netUsd: 2840,
    trades: 14,
  },
  {
    id: 'desk-2',
    name: 'Desk 2',
    account: 'alpaca-2',
    strategy: 'Mean Rev',
    shortLabel: 'Desk 2 · alpaca-2 · Mean Rev',
    colorVar: 'var(--color-desk-2)',
    hexFallback: '#C9A96A',
    dashArray: '6,4',
    coveragePct: 100,
    coverageNote: '100% · Complete',
    netPct: 1.12,
    netUsd: 1120,
    trades: 19,
  },
  {
    id: 'desk-3',
    name: 'Desk 3',
    account: 'alpaca-3',
    strategy: 'Fib',
    shortLabel: 'Desk 3 · alpaca-3 · Fib',
    colorVar: 'var(--color-desk-3)',
    hexFallback: '#8CD4C4',
    dashArray: '2,3',
    coveragePct: 94.2,
    coverageNote: '94.2% · 22m gap',
    netPct: -0.64,
    netUsd: -640,
    trades: 9,
    gapWindow: { startMin: 220, endMin: 242, label: '13:10–13:32 ET gap' },
  },
];

export function formatMinutesToEt(minute: number): string {
  const clamped = Math.max(0, Math.min(390, Math.round(minute)));
  const totalMinutes = 9 * 60 + 30 + clamped;
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function generateTimelineSeries(): TimelinePoint[] {
  const points: TimelinePoint[] = [];
  // Deterministic anchors reproducing Frame 2 curves accurately
  const d1Anchors: [number, number][] = [
    [0, 0.0],
    [45, 0.55],
    [72, 0.88],
    [110, 1.12],
    [160, 1.64],
    [220, 2.02],
    [285, 2.48],
    [340, 2.66],
    [390, 2.84],
  ];
  const d2Anchors: [number, number][] = [
    [0, 0.0],
    [60, 0.25],
    [120, 0.56],
    [180, 0.41],
    [240, 0.72],
    [300, 0.94],
    [390, 1.12],
  ];
  const d3Anchors: [number, number][] = [
    [0, 0.0],
    [55, -0.30],
    [72, -0.25],
    [125, -0.19],
    [195, -0.68],
    [255, -0.84],
    [330, -0.71],
    [390, -0.64],
  ];
  const spyAnchors: [number, number][] = [
    [0, 0.0],
    [75, 0.14],
    [150, 0.25],
    [240, 0.37],
    [320, 0.44],
    [390, 0.48],
  ];
  const nvdaAnchors: [number, number][] = [
    [0, 134.8],
    [72, 135.75],
    [95, 136.4],
    [160, 137.9],
    [220, 137.2],
    [285, 138.6],
    [330, 139.1],
    [390, 138.45],
  ];

  const interp = (anchors: [number, number][], m: number): number => {
    for (let i = 0; i < anchors.length - 1; i++) {
      const [x0, y0] = anchors[i];
      const [x1, y1] = anchors[i + 1];
      if (m >= x0 && m <= x1) {
        const t = (m - x0) / (x1 - x0);
        return y0 + (y1 - y0) * t;
      }
    }
    return anchors[anchors.length - 1][1];
  };

  for (let m = 0; m <= 390; m += 5) {
    const wave = Math.sin(m * 0.19) * 0.04;
    const wave2 = Math.cos(m * 0.13) * 0.03;
    const isGap = m > 220 && m < 242;
    const d1 = m === 0 ? 0 : m === 390 ? 2.84 : Number((interp(d1Anchors, m) + wave).toFixed(2));
    const d2 = m === 0 ? 0 : m === 390 ? 1.12 : Number((interp(d2Anchors, m) + wave2).toFixed(2));
    const d3 = isGap
      ? null
      : m === 0
        ? 0
        : m === 390
          ? -0.64
          : Number((interp(d3Anchors, m) - wave * 0.8).toFixed(2));
    const spy = m === 0 ? 0 : m === 390 ? 0.48 : Number((interp(spyAnchors, m) + wave2 * 0.3).toFixed(2));
    const nvda = Number((interp(nvdaAnchors, m) + Math.sin(m * 0.25) * 0.22).toFixed(2));
    points.push({
      minute: m,
      timeEt: formatMinutesToEt(m),
      desk1Pct: d1,
      desk2Pct: d2,
      desk3Pct: d3,
      spyPct: spy,
      nvdaPrice: nvda,
    });
  }
  return points;
}

export const TIMELINE_SERIES = generateTimelineSeries();

export const REPLAY_EVENTS: ReplayEvent[] = [
  {
    id: 'evt-1',
    minute: 25,
    timeEt: '09:55:00 ET',
    deskId: 'desk-1',
    deskLabel: 'Desk 1 · alpaca-1',
    symbol: 'MSFT',
    kind: 'entry',
    eventTitle: 'Opening Drive Long',
    packetRef: 'PKT-0955-D1',
    action: 'BUY_LIMIT',
    fillBasis: '200 sh @ $442.10',
    lessonCited: 'LSN-019',
    rationale: 'Opening range breakout confirmed by 1.9× relative volume and VWAP slope > +0.12%.',
    laterMove: '+0.84%',
    hypotheticalNet: '+$740.00',
    estimatedCosts: '$3.60',
    outcomePositive: true,
    deskPctAtMinute: 0.32,
  },
  {
    id: 'evt-2',
    minute: 72,
    timeEt: '10:42:15 ET',
    deskId: 'desk-3',
    deskLabel: 'Desk 3 · alpaca-3',
    symbol: 'NVDA',
    kind: 'skipped',
    eventTitle: 'Skipped Entry',
    packetRef: 'PKT-1042-D3',
    action: 'SKIP_ENTRY',
    fillBasis: 'N/A (No fill)',
    lessonCited: 'LSN-041',
    rationale: 'Max concurrent heat (3/3) reached; Fibonacci 0.618 retracement rejected by risk policy.',
    laterMove: '+1.42%',
    hypotheticalNet: '+$410.00',
    estimatedCosts: '$4.20',
    outcomePositive: true,
    deskPctAtMinute: -0.25,
  },
  {
    id: 'evt-3',
    minute: 120,
    timeEt: '11:30:00 ET',
    deskId: 'desk-2',
    deskLabel: 'Desk 2 · alpaca-2',
    symbol: 'QQQ',
    kind: 'entry',
    eventTitle: 'Mean Reversion Long',
    packetRef: 'PKT-1130-D2',
    action: 'BUY_MARKET',
    fillBasis: '150 sh @ $518.40',
    lessonCited: 'LSN-028',
    rationale: '2.1σ deviation below intraday anchored VWAP with RSI divergence on 5m bar.',
    laterMove: '+0.61%',
    hypotheticalNet: '+$475.00',
    estimatedCosts: '$2.90',
    outcomePositive: true,
    deskPctAtMinute: 0.56,
  },
  {
    id: 'evt-4',
    minute: 225,
    timeEt: '13:15:00 ET',
    deskId: 'desk-3',
    deskLabel: 'Desk 3 · alpaca-3',
    symbol: 'TAPE',
    kind: 'gap',
    eventTitle: 'Data Coverage Gap',
    packetRef: 'GAP-1310-D3',
    action: 'FEED_PAUSED',
    fillBasis: '22m missing bars',
    lessonCited: 'N/A',
    rationale: 'Desk 3 historical bar feed dropped between 13:10 ET and 13:32 ET; flagged in Compare.',
    laterMove: 'N/A',
    hypotheticalNet: 'Excluded',
    estimatedCosts: '$0.00',
    outcomePositive: false,
    deskPctAtMinute: -0.78,
  },
  {
    id: 'evt-5',
    minute: 285,
    timeEt: '14:15:00 ET',
    deskId: 'desk-1',
    deskLabel: 'Desk 1 · alpaca-1',
    symbol: 'AAPL',
    kind: 'exit',
    eventTitle: 'Long Fill · 8% Trail',
    packetRef: 'PKT-1415-D1',
    action: 'TRAIL_EXIT',
    fillBasis: '200 sh @ $251.55',
    lessonCited: 'LSN-034',
    rationale: 'Fib 0.382 hold (0.82 conf) exited on 8% trailing stop after hitting +1.8% MFE.',
    laterMove: '+0.28% after exit',
    hypotheticalNet: '+$680.00',
    estimatedCosts: '$3.40',
    outcomePositive: true,
    deskPctAtMinute: 2.48,
  },
  {
    id: 'evt-6',
    minute: 365,
    timeEt: '15:35:00 ET',
    deskId: 'desk-2',
    deskLabel: 'Desk 2 · alpaca-2',
    symbol: 'SPY',
    kind: 'exit',
    eventTitle: 'EOD Profit Lock',
    packetRef: 'PKT-1535-D2',
    action: 'SELL_LIMIT',
    fillBasis: '100 sh @ $592.40',
    lessonCited: 'LSN-012',
    rationale: 'Flattened intraday mean-reversion exposure ahead of closing imbalance auction.',
    laterMove: '+0.04%',
    hypotheticalNet: '+$312.00',
    estimatedCosts: '$2.10',
    outcomePositive: true,
    deskPctAtMinute: 1.06,
  },
];

export const INITIAL_SAVED_RUNS: SimulationRun[] = [
  {
    id: 'run-20261218',
    sessionLabel: 'Fri Dec 18, 2026',
    dateIso: '2026-12-18',
    mode: 'Agent Sim',
    desks: 'D1, D2, D3',
    deskIds: ['desk-1', 'desk-2', 'desk-3'],
    netPnl: 3320,
    netPct: 1.11,
    trades: 42,
    missed: 1,
    status: 'Completed w/ Gaps',
    completenessPct: 98.1,
    seed: 42,
    costsBps: 1.5,
    capitalPerDesk: 100000,
    lessonExposure: 'paired',
    modelRoute: 'Fib + TimesFM',
    recipient: 'Hermes (Research Desk Agent)',
    symbols: 'NVDA, AAPL, SPY, QQQ',
    quickWindow: 'Full RTH (09:30–16:00 ET)',
    notes: 'Desk 3 (alpaca-3) missing 13:10–13:32 ET; flagged in Compare.',
  },
  {
    id: 'run-20261217',
    sessionLabel: 'Thu Dec 17, 2026',
    dateIso: '2026-12-17',
    mode: 'Walk-Forward',
    desks: 'D1, D2',
    deskIds: ['desk-1', 'desk-2'],
    netPnl: 1940,
    netPct: 0.97,
    trades: 31,
    missed: 0,
    status: 'Completed',
    completenessPct: 100,
    seed: 19,
    costsBps: 1.5,
    capitalPerDesk: 100000,
    lessonExposure: 'on',
    modelRoute: 'Fib + TimesFM',
    recipient: 'Hermes + FIBO (Report-only)',
    symbols: 'NVDA, AAPL, SPY',
    quickWindow: 'Full RTH (09:30–16:00 ET)',
    notes: '4-fold rolling OOS verification passed.',
  },
  {
    id: 'run-20261216',
    sessionLabel: 'Wed Dec 16, 2026',
    dateIso: '2026-12-16',
    mode: 'Strategy Replay',
    desks: 'D1, D3',
    deskIds: ['desk-1', 'desk-3'],
    netPnl: 885,
    netPct: 0.44,
    trades: 24,
    missed: 2,
    status: 'Completed',
    completenessPct: 100,
    seed: 7,
    costsBps: 2.0,
    capitalPerDesk: 100000,
    lessonExposure: 'off',
    modelRoute: 'Fibonacci Alone',
    recipient: 'Local Archive Only',
    symbols: 'AAPL, QQQ, MSFT',
    quickWindow: 'Opening Drive (09:30–11:30 ET)',
  },
];

export const INITIAL_SCHEDULES: ScheduleItem[] = [
  {
    id: 'sch-sunday-paired',
    name: 'Sunday Paired Review',
    cadence: 'Weekly · Sun 18:00 ET',
    sessionTarget: 'Previous Completed',
    budgetUsd: 1.5,
    missPolicy: 'Skip if missed',
    enabled: false,
    nextOccurrence: 'Sun Dec 27 · 18:00 America/New_York',
  },
];

export const TRADE_KNOWLEDGE_ITEMS: TradeKnowledgeItem[] = [
  {
    id: 'tk-aapl',
    symbol: 'AAPL',
    desk: 'Desk 1',
    deskId: 'desk-1',
    timeEt: '14:15 ET',
    realizedUsd: 680,
    realizedPct: 1.37,
    observed: '$248.10 · Vol 1.8×',
    assessment: 'Fib 0.382 hold (0.82 conf)',
    risk: 'Approved · 8% Trail',
    fills: '200 sh @ $248.15',
    outcome: 'Exit $251.55 (+1.37%)',
    horizons: '+5m: +0.2% · +15m: +0.6% · +60m: +1.1% · Close: +0.9%',
    variants: [
      { label: '5% (Hyp)', isOriginal: false, outcomeUsd: 410, mfe: '+1.8', mae: '-0.4', capturePct: 45 },
      { label: '8% (Orig)', isOriginal: true, outcomeUsd: 680, mfe: '+1.8', mae: '-0.6', capturePct: 74 },
      { label: '10% (Hyp)', isOriginal: false, outcomeUsd: 910, mfe: '+2.1', mae: '-0.6', capturePct: 88 },
      { label: '15% (Hyp)', isOriginal: false, outcomeUsd: 590, mfe: '+2.1', mae: '-1.2', capturePct: 56 },
    ],
    chartSeries: [95, 70, 40, 55, 25, 38],
    origExitIndex: 3,
    bestExitIndex: 4,
    origLabel: 'Orig 8% (+$680)',
    bestLabel: 'Hyp 10% (+$910)',
  },
  {
    id: 'tk-nvda',
    symbol: 'NVDA',
    desk: 'Desk 3',
    deskId: 'desk-3',
    timeEt: '11:05 ET',
    realizedUsd: 270,
    realizedPct: 1.98,
    observed: '$136.40 · Vol 1.65×',
    assessment: 'Fib 0.618 re-entry (0.76 conf)',
    risk: 'Approved · Stop $134.20',
    fills: '100 sh @ $136.40',
    outcome: 'Exit $139.10 (+1.98%)',
    horizons: '+5m: +0.4% · +15m: +0.9% · +60m: +1.5% · Close: +1.4%',
    variants: [
      { label: '5% (Hyp)', isOriginal: false, outcomeUsd: 185, mfe: '+2.2', mae: '-0.3', capturePct: 52 },
      { label: '8% (Orig)', isOriginal: true, outcomeUsd: 270, mfe: '+2.2', mae: '-0.7', capturePct: 76 },
      { label: '10% (Hyp)', isOriginal: false, outcomeUsd: 340, mfe: '+2.4', mae: '-0.7', capturePct: 84 },
      { label: '15% (Hyp)', isOriginal: false, outcomeUsd: 220, mfe: '+2.4', mae: '-1.4', capturePct: 59 },
    ],
    chartSeries: [92, 78, 52, 46, 22, 34],
    origExitIndex: 3,
    bestExitIndex: 4,
    origLabel: 'Orig 8% (+$270)',
    bestLabel: 'Hyp 10% (+$340)',
  },
  {
    id: 'tk-qqq',
    symbol: 'QQQ',
    desk: 'Desk 2',
    deskId: 'desk-2',
    timeEt: '11:30 ET',
    realizedUsd: 475,
    realizedPct: 0.61,
    observed: '$518.40 · -2.1σ VWAP',
    assessment: 'RSI bull divergence (0.79 conf)',
    risk: 'Approved · Mean Rev Cap',
    fills: '150 sh @ $518.40',
    outcome: 'Exit $521.56 (+0.61%)',
    horizons: '+5m: +0.1% · +15m: +0.3% · +60m: +0.6% · Close: +0.5%',
    variants: [
      { label: '5% (Hyp)', isOriginal: false, outcomeUsd: 390, mfe: '+0.8', mae: '-0.2', capturePct: 68 },
      { label: '8% (Orig)', isOriginal: true, outcomeUsd: 475, mfe: '+0.8', mae: '-0.3', capturePct: 82 },
      { label: '10% (Hyp)', isOriginal: false, outcomeUsd: 440, mfe: '+0.8', mae: '-0.4', capturePct: 75 },
      { label: '15% (Hyp)', isOriginal: false, outcomeUsd: 320, mfe: '+0.8', mae: '-0.6', capturePct: 55 },
    ],
    chartSeries: [90, 82, 58, 28, 36, 44],
    origExitIndex: 3,
    bestExitIndex: 3,
    origLabel: 'Orig 8% (+$475)',
    bestLabel: 'Orig Peak (+$475)',
  },
];

export const WALK_FORWARD_FOLDS = [
  {
    id: 'fold-1',
    label: 'Fold 1',
    short: 'F1',
    inSample: 'Aug 03 – Oct 23',
    oosWindow: 'Oct 26 – Nov 06',
    trades: 28,
    oosNet: 2140,
    maxDd: -2.1,
    sharpe: 1.58,
    status: 'Passed' as const,
  },
  {
    id: 'fold-2',
    label: 'Fold 2',
    short: 'F2',
    inSample: 'Aug 17 – Nov 06',
    oosWindow: 'Nov 09 – Nov 20',
    trades: 31,
    oosNet: 1880,
    maxDd: -3.42,
    sharpe: 1.39,
    status: 'Passed' as const,
  },
  {
    id: 'fold-3',
    label: 'Fold 3',
    short: 'F3',
    inSample: 'Aug 31 – Nov 20',
    oosWindow: 'Nov 23 – Dec 04',
    trades: 24,
    oosNet: 2080,
    maxDd: -1.75,
    sharpe: 1.72,
    status: 'Passed' as const,
  },
  {
    id: 'fold-4',
    label: 'Fold 4',
    short: 'F4',
    inSample: 'Sep 14 – Dec 04',
    oosWindow: 'Dec 07 – Dec 18',
    trades: 42,
    oosNet: 3320,
    maxDd: -1.88,
    sharpe: 1.88,
    status: 'Desk 3 Gap' as const,
  },
];

export interface OptCell {
  trail: string;
  fib: string;
  sharpe: number;
  mar: number;
  netProfit: number;
  n: number;
  dd: number;
  note?: string;
}

export const OPTIMIZATION_TRAILS = ['5%', '8% (Orig)', '10%', '15%'];
export const OPTIMIZATION_FIBS = ['0.236', '0.382', '0.500', '0.618', '0.786'];

export const OPTIMIZATION_MATRIX: OptCell[] = [
  { trail: '5%', fib: '0.236', sharpe: 0.62, mar: 0.54, netProfit: 680, n: 18, dd: -2.4 },
  { trail: '5%', fib: '0.382', sharpe: 1.04, mar: 0.92, netProfit: 1420, n: 32, dd: -1.9 },
  { trail: '5%', fib: '0.500', sharpe: 1.18, mar: 1.12, netProfit: 1790, n: 39, dd: -1.7 },
  { trail: '5%', fib: '0.618', sharpe: 1.32, mar: 1.28, netProfit: 2140, n: 41, dd: -1.6 },
  { trail: '5%', fib: '0.786', sharpe: 0.45, mar: 0.36, netProfit: 410, n: 14, dd: -2.8 },

  { trail: '8% (Orig)', fib: '0.236', sharpe: 0.88, mar: 0.74, netProfit: 1120, n: 22, dd: -2.1 },
  { trail: '8% (Orig)', fib: '0.382', sharpe: 1.42, mar: 1.38, netProfit: 2480, n: 42, dd: -1.5 },
  { trail: '8% (Orig)', fib: '0.500', sharpe: 1.54, mar: 1.51, netProfit: 2890, n: 42, dd: -1.3 },
  { trail: '8% (Orig)', fib: '0.618', sharpe: 1.61, mar: 1.64, netProfit: 3120, n: 42, dd: -1.2 },
  { trail: '8% (Orig)', fib: '0.786', sharpe: 0.79, mar: 0.68, netProfit: 960, n: 19, dd: -2.3 },

  { trail: '10%', fib: '0.236', sharpe: 0.91, mar: 0.81, netProfit: 1240, n: 21, dd: -2.0 },
  { trail: '10%', fib: '0.382', sharpe: 1.48, mar: 1.45, netProfit: 2740, n: 40, dd: -1.6 },
  { trail: '10%', fib: '0.500', sharpe: 1.72, mar: 1.69, netProfit: 3320, n: 42, dd: -1.6 },
  { trail: '10%', fib: '0.618', sharpe: 1.84, mar: 1.86, netProfit: 3840, n: 42, dd: -1.4, note: 'Plateau Peak' },
  { trail: '10%', fib: '0.786', sharpe: 0.94, mar: 0.78, netProfit: 1310, n: 16, dd: -2.5 },

  { trail: '15%', fib: '0.236', sharpe: 0.54, mar: 0.42, netProfit: 520, n: 15, dd: -3.1 },
  { trail: '15%', fib: '0.382', sharpe: 1.10, mar: 0.89, netProfit: 1640, n: 36, dd: -2.3 },
  { trail: '15%', fib: '0.500', sharpe: 1.24, mar: 1.04, netProfit: 1980, n: 38, dd: -2.2 },
  { trail: '15%', fib: '0.618', sharpe: 1.29, mar: 1.10, netProfit: 2190, n: 38, dd: -2.1 },
  { trail: '15%', fib: '0.786', sharpe: 0.38, mar: 0.29, netProfit: 280, n: 12, dd: -3.4 },
];

export interface ForensicCandle {
  idx: number;
  timeEt: string;
  open: number;
  high: number;
  low: number;
  close: number;
  rsi: number;
  marker?: 'rejected' | 'entry' | 'exit';
  markerLabel?: string;
}

export const FORENSIC_CANDLES: Record<'NVDA' | 'AAPL', ForensicCandle[]> = {
  NVDA: [
    { idx: 0, timeEt: '10:25', open: 135.1, high: 135.9, low: 134.4, close: 135.7 },
    { idx: 1, timeEt: '10:30', open: 135.7, high: 136.3, low: 135.2, close: 136.1 },
    { idx: 2, timeEt: '10:35', open: 136.1, high: 136.6, low: 135.4, close: 135.5 },
    { idx: 3, timeEt: '10:42', open: 135.5, high: 136.2, low: 134.9, close: 135.9, marker: 'rejected' as const, markerLabel: 'Rejected (Heat 3/3)' },
    { idx: 4, timeEt: '11:05', open: 135.9, high: 137.4, low: 135.7, close: 137.1, marker: 'entry' as const, markerLabel: 'Entry $136.40' },
    { idx: 5, timeEt: '11:15', open: 137.1, high: 138.1, low: 136.8, close: 137.8 },
    { idx: 6, timeEt: '11:30', open: 137.8, high: 138.3, low: 137.0, close: 137.2 },
    { idx: 7, timeEt: '11:45', open: 137.2, high: 139.2, low: 137.1, close: 138.9 },
    { idx: 8, timeEt: '12:00', open: 138.9, high: 139.5, low: 138.2, close: 139.1, marker: 'exit' as const, markerLabel: 'Exit $139.10' },
  ].map((c, i) => ({ ...c, rsi: [52.1, 56.8, 50.4, 54.0, 63.8, 67.2, 60.5, 65.4, 62.4][i] })),
  AAPL: [
    { idx: 0, timeEt: '13:35', open: 247.4, high: 248.1, low: 247.0, close: 247.9 },
    { idx: 1, timeEt: '13:45', open: 247.9, high: 248.5, low: 247.5, close: 248.2 },
    { idx: 2, timeEt: '13:55', open: 248.2, high: 248.6, low: 247.7, close: 247.8 },
    { idx: 3, timeEt: '14:05', open: 247.8, high: 248.3, low: 247.4, close: 248.1, marker: 'rejected' as const, markerLabel: 'Skipped (Spread)' },
    { idx: 4, timeEt: '14:15', open: 248.1, high: 249.4, low: 248.0, close: 249.1, marker: 'entry' as const, markerLabel: 'Entry $248.15' },
    { idx: 5, timeEt: '14:30', open: 249.1, high: 250.3, low: 248.9, close: 250.0 },
    { idx: 6, timeEt: '14:45', open: 250.0, high: 250.8, low: 249.6, close: 250.2 },
    { idx: 7, timeEt: '15:00', open: 250.2, high: 251.9, low: 250.1, close: 251.6 },
    { idx: 8, timeEt: '15:15', open: 251.6, high: 252.0, low: 250.9, close: 251.55, marker: 'exit' as const, markerLabel: 'Exit $251.55' },
  ].map((c, i) => ({ ...c, rsi: [48.2, 53.5, 49.8, 52.1, 61.2, 66.4, 63.0, 69.1, 64.7][i] })),
};

export const PORTFOLIO_RISK_DATA = {
  '1W': {
    label: '1W (Dec 14 – Dec 18)',
    netUsd: 3320,
    maxDdPct: -1.88,
    grossExp: '68.4%',
    netBeta: '0.41',
    dailyVar: '-$940',
    equityPoints: [100, 100.8, 100.4, 101.6, 102.4, 103.32],
    ddPoints: [0, 0, -1.88, -0.62, -0.94, 0],
    labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri AM', 'Fri Close'],
    corr: [
      [1.0, 0.18, 0.42],
      [0.18, 1.0, -0.12],
      [0.42, -0.12, 1.0],
    ],
  },
  '1M': {
    label: '1M (Nov 20 – Dec 18)',
    netUsd: 7840,
    maxDdPct: -2.42,
    grossExp: '64.2%',
    netBeta: '0.38',
    dailyVar: '-$1,120',
    equityPoints: [100, 101.4, 100.9, 103.2, 104.8, 105.6, 106.5, 107.84],
    ddPoints: [0, -0.4, -2.42, -0.8, 0, -1.1, -0.5, 0],
    labels: ['Nov 20', 'Nov 24', 'Nov 28', 'Dec 02', 'Dec 06', 'Dec 10', 'Dec 14', 'Dec 18'],
    corr: [
      [1.0, 0.22, 0.39],
      [0.22, 1.0, -0.08],
      [0.39, -0.08, 1.0],
    ],
  },
  YTD: {
    label: 'YTD (2026 Synthetic Book)',
    netUsd: 42650,
    maxDdPct: -4.15,
    grossExp: '71.0%',
    netBeta: '0.44',
    dailyVar: '-$1,680',
    equityPoints: [100, 104.2, 102.8, 109.5, 114.2, 119.0, 124.8, 131.4, 137.2, 142.65],
    ddPoints: [0, -1.2, -4.15, -1.9, -0.8, -2.3, -1.5, -0.9, -1.4, 0],
    labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Sep', 'Nov', 'Dec'],
    corr: [
      [1.0, 0.16, 0.46],
      [0.16, 1.0, -0.15],
      [0.46, -0.15, 1.0],
    ],
  },
};
