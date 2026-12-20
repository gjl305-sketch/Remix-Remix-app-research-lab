export type PortfolioRangeKey = '1W' | '1M' | 'YTD';
export type StressDeskScope = 'combined' | 'desk-1' | 'desk-2' | 'desk-3';

export interface DeskPnlStream {
  id: string;
  label: string;
  shortLabel: string;
  strategy: string;
  colorClass: string;
  /** Periodic P&L return series (%) aligned by timestamp across streams */
  returnsPct: number[];
}

export interface PearsonPairMetrics {
  rowId: string;
  colId: string;
  rowLabel: string;
  colLabel: string;
  r: number;
  rSquared: number;
  covariance: number;
  sampleCount: number;
  strengthLabel:
    | 'Identity'
    | 'Strong Positive'
    | 'Moderate Positive'
    | 'Low / Uncorrelated'
    | 'Moderate Negative'
    | 'Strong Negative';
  diversificationNote: string;
  breachedCeiling: boolean;
}

export interface PearsonCorrelationMatrix {
  range: PortfolioRangeKey;
  includeSpy: boolean;
  sampleCount: number;
  streams: DeskPnlStream[];
  /** Symmetric NxN matrix of exact Pearson r values */
  matrix: number[][];
  pairs: PearsonPairMetrics[][];
  peakOffDiagonalAbsR: number;
  peakPairLabel: string;
  lowestOffDiagonalR: number;
  bestHedgePairLabel: string;
  avgOffDiagonalR: number;
}

export interface MacroStressCell {
  rateShockBps: number;
  volShockPts: number;
  pnlUsd: number;
  pnlPct: number;
  stressedDrawdownPct: number;
  stressedDailyVarUsd: number;
  breachesDdLimit: boolean;
  severity: 'gain' | 'neutral' | 'elevated' | 'severe' | 'critical';
  deskImpacts: {
    deskId: 'desk-1' | 'desk-2' | 'desk-3';
    label: string;
    strategy: string;
    pnlUsd: number;
    pnlPct: number;
  }[];
}

export interface MacroStressMatrixResult {
  range: PortfolioRangeKey;
  scope: StressDeskScope;
  scopeCapitalUsd: number;
  ddLimitPct: number;
  rateShocksBps: number[];
  volShocksPts: number[];
  rows: MacroStressCell[][];
  worstCaseCell: MacroStressCell;
  bestCaseCell: MacroStressCell;
  breachCellCount: number;
  totalCellCount: number;
}

export interface MacroShockPreset {
  id: string;
  label: string;
  description: string;
  rateShockBps: number;
  volShockPts: number;
}

export const MACRO_SHOCK_PRESETS: MacroShockPreset[] = [
  {
    id: 'dovish-relief',
    label: 'Dovish Relief',
    description: '-50 bps rate cut with VIX compression (-5pt)',
    rateShockBps: -50,
    volShockPts: -5,
  },
  {
    id: 'hawkish-surprise',
    label: 'Hawkish CPI',
    description: '+100 bps rate jump with moderate VIX uptick (+5pt)',
    rateShockBps: 100,
    volShockPts: 5,
  },
  {
    id: 'rate-surge-2022',
    label: 'Rate Surge',
    description: '+150 bps yield repricing and elevated volatility (+10pt)',
    rateShockBps: 150,
    volShockPts: 10,
  },
  {
    id: 'vol-crisis',
    label: 'Vol Spike Crisis',
    description: '+50 bps rate stress with sharp VIX spike (+20pt)',
    rateShockBps: 50,
    volShockPts: 20,
  },
  {
    id: 'stagflation-tail',
    label: 'Stagflation Tail',
    description: 'Simultaneous +150 bps rate shock and +20pt VIX crisis',
    rateShockBps: 150,
    volShockPts: 20,
  },
];

export const RATE_SHOCKS_BPS = [-100, -50, 0, 50, 100, 150];
export const VOL_SHOCKS_PTS = [-5, 0, 5, 10, 20];

/**
 * Builds deterministic multi-desk periodic P&L return streams (%) whose exact sample Pearson
 * correlations align with the desk book risk profile across 1W, 1M, and YTD windows.
 */
function buildCalibratedDeskStreams(params: {
  n: number;
  meanD1: number;
  meanD2: number;
  meanD3: number;
  volD1: number;
  volD2: number;
  volD3: number;
  r12: number;
  r13: number;
  r23: number;
  r1Spy: number;
}): DeskPnlStream[] {
  const { n, meanD1, meanD2, meanD3, volD1, volD2, volD3, r12, r13, r23, r1Spy } = params;

  // Deterministic orthonormal-like zero-mean basis factors using harmonic modes
  const makeBasis = (freq: number, phase: number): number[] => {
    const raw = Array.from({ length: n }, (_, i) => Math.sin(((2 * Math.PI * freq) * (i + 0.5)) / n + phase));
    const mean = raw.reduce((s, v) => s + v, 0) / n;
    const centered = raw.map((v) => v - mean);
    const norm = Math.sqrt(centered.reduce((s, v) => s + v * v, 0) / n) || 1;
    return centered.map((v) => v / norm);
  };

  // Gram-Schmidt orthonormalization of 4 deterministic periodic market factors
  const rawFactors = [
    makeBasis(1, 0.3),
    makeBasis(2, 1.1),
    makeBasis(3, 0.7),
    makeBasis(5, 1.9),
  ];
  const ortho: number[][] = [];
  for (const vec of rawFactors) {
    let v = [...vec];
    for (const prev of ortho) {
      const dot = v.reduce((s, x, idx) => s + x * prev[idx], 0) / n;
      v = v.map((x, idx) => x - dot * prev[idx]);
    }
    const std = Math.sqrt(v.reduce((s, x) => s + x * x, 0) / n) || 1;
    ortho.push(v.map((x) => x / std));
  }
  const [f1, f2, f3, f4] = ortho;

  // Exact Cholesky decomposition for 3x3 desk correlation matrix
  const l21 = r12;
  const l22 = Math.sqrt(Math.max(1e-6, 1 - l21 * l21));
  const l31 = r13;
  const l32 = (r23 - l31 * l21) / l22;
  const l33 = Math.sqrt(Math.max(1e-6, 1 - l31 * l31 - l32 * l32));

  const d1 = f1.map((x) => Number((meanD1 + volD1 * x).toFixed(3)));
  const d2 = f1.map((x, i) => Number((meanD2 + volD2 * (l21 * x + l22 * f2[i])).toFixed(3)));
  const d3 = f1.map((x, i) =>
    Number((meanD3 + volD3 * (l31 * x + l32 * f2[i] + l33 * f3[i])).toFixed(3)),
  );
  const spy = f1.map((x, i) =>
    Number((0.06 + 0.24 * (r1Spy * x - 0.18 * f2[i] + Math.sqrt(Math.max(0.05, 1 - r1Spy * r1Spy - 0.0324)) * f4[i])).toFixed(3)),
  );

  return [
    {
      id: 'desk-1',
      label: 'alpaca-1',
      shortLabel: 'D1 · Core',
      strategy: 'Core Momentum',
      colorClass: 'text-desk-1',
      returnsPct: d1,
    },
    {
      id: 'desk-2',
      label: 'alpaca-2',
      shortLabel: 'D2 · Mean Rev',
      strategy: 'Mean Reversion',
      colorClass: 'text-desk-2',
      returnsPct: d2,
    },
    {
      id: 'desk-3',
      label: 'alpaca-3',
      shortLabel: 'D3 · Fib',
      strategy: 'Fib Breakout',
      colorClass: 'text-desk-3',
      returnsPct: d3,
    },
    {
      id: 'spy',
      label: 'SPY',
      shortLabel: 'SPY Bench',
      strategy: 'Market Factor',
      colorClass: 'text-primary-active',
      returnsPct: spy,
    },
  ];
}

/**
 * Deterministic multi-desk periodic P&L return streams (%) for Pearson correlation analysis.
 * 1W = 12 half-day trading sessions; 1M = 20 daily sessions; YTD = 24 bi-weekly sessions.
 */
export const MULTI_DESK_PNL_STREAMS: Record<PortfolioRangeKey, DeskPnlStream[]> = {
  '1W': buildCalibratedDeskStreams({
    n: 12,
    meanD1: 0.24,
    meanD2: 0.09,
    meanD3: -0.05,
    volD1: 0.34,
    volD2: 0.19,
    volD3: 0.31,
    r12: 0.18,
    r13: 0.42,
    r23: -0.12,
    r1Spy: 0.64,
  }),
  '1M': buildCalibratedDeskStreams({
    n: 20,
    meanD1: 0.28,
    meanD2: 0.12,
    meanD3: -0.02,
    volD1: 0.41,
    volD2: 0.22,
    volD3: 0.36,
    r12: 0.22,
    r13: 0.39,
    r23: -0.08,
    r1Spy: 0.58,
  }),
  YTD: buildCalibratedDeskStreams({
    n: 24,
    meanD1: 1.15,
    meanD2: 0.48,
    meanD3: 0.22,
    volD1: 1.45,
    volD2: 0.72,
    volD3: 1.18,
    r12: 0.16,
    r13: 0.46,
    r23: -0.15,
    r1Spy: 0.69,
  }),
};

/**
 * Exact sample Pearson correlation coefficient r in [-1, 1].
 */
export function computePearsonCorrelation(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let covNum = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    covNum += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  const denom = Math.sqrt(varX * varY);
  if (denom < 1e-12) return 0;
  const r = covNum / denom;
  return Math.max(-1, Math.min(1, r));
}

export function computeSampleCovariance(xs: number[], ys: number[]): number {
  const n = Math.min(xs.length, ys.length);
  if (n < 2) return 0;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += (xs[i] - meanX) * (ys[i] - meanY);
  }
  return acc / (n - 1);
}

function classifyPearsonStrength(
  r: number,
  isDiagonal: boolean,
): {
  strengthLabel: PearsonPairMetrics['strengthLabel'];
  diversificationNote: string;
} {
  if (isDiagonal) {
    return {
      strengthLabel: 'Identity',
      diversificationNote: 'Self-correlation baseline (r = 1.00)',
    };
  }
  if (r >= 0.6) {
    return {
      strengthLabel: 'Strong Positive',
      diversificationNote: 'Crowded co-movement; elevates tail concentration risk',
    };
  }
  if (r >= 0.3) {
    return {
      strengthLabel: 'Moderate Positive',
      diversificationNote: 'Shared directional beta during trend regimes',
    };
  }
  if (r <= -0.45) {
    return {
      strengthLabel: 'Strong Negative',
      diversificationNote: 'Strong counter-cyclical natural hedge',
    };
  }
  if (r <= -0.1) {
    return {
      strengthLabel: 'Moderate Negative',
      diversificationNote: 'Constructive drawdown offset across regimes',
    };
  }
  return {
    strengthLabel: 'Low / Uncorrelated',
    diversificationNote: 'Independent alpha stream with high diversification value',
  };
}

export function buildPearsonCorrelationMatrix(params: {
  range: PortfolioRangeKey;
  includeSpy?: boolean;
  corrCeiling?: number;
}): PearsonCorrelationMatrix {
  const includeSpy = params.includeSpy ?? false;
  const corrCeiling = params.corrCeiling ?? 0.35;
  const allStreams = MULTI_DESK_PNL_STREAMS[params.range];
  const streams = includeSpy
    ? allStreams
    : allStreams.filter((s) => s.id !== 'spy');

  const nStreams = streams.length;
  const sampleCount = streams[0]?.returnsPct.length ?? 0;
  const matrix: number[][] = [];
  const pairs: PearsonPairMetrics[][] = [];

  let peakOffDiagonalAbsR = 0;
  let peakPairLabel = 'N/A';
  let lowestOffDiagonalR = 1;
  let bestHedgePairLabel = 'N/A';
  let offDiagSum = 0;
  let offDiagCount = 0;

  for (let i = 0; i < nStreams; i++) {
    const rowVals: number[] = [];
    const rowPairs: PearsonPairMetrics[] = [];
    for (let j = 0; j < nStreams; j++) {
      const isDiag = i === j;
      const r = isDiag
        ? 1
        : computePearsonCorrelation(streams[i].returnsPct, streams[j].returnsPct);
      const cov = computeSampleCovariance(streams[i].returnsPct, streams[j].returnsPct);
      const { strengthLabel, diversificationNote } = classifyPearsonStrength(r, isDiag);
      // Only positive crowding correlation breaches the risk concentration ceiling; negative r is a hedge
      const breachedCeiling = !isDiag && r > corrCeiling;

      rowVals.push(Number(r.toFixed(4)));
      rowPairs.push({
        rowId: streams[i].id,
        colId: streams[j].id,
        rowLabel: streams[i].label,
        colLabel: streams[j].label,
        r: Number(r.toFixed(4)),
        rSquared: Number((r * r).toFixed(4)),
        covariance: Number(cov.toFixed(4)),
        sampleCount,
        strengthLabel,
        diversificationNote,
        breachedCeiling,
      });

      if (j > i) {
        const pairTitle = `${streams[i].label} × ${streams[j].label}`;
        offDiagSum += r;
        offDiagCount += 1;
        if (Math.abs(r) >= peakOffDiagonalAbsR) {
          peakOffDiagonalAbsR = Math.abs(r);
          peakPairLabel = `${pairTitle} (${r >= 0 ? '+' : ''}${r.toFixed(2)})`;
        }
        if (r <= lowestOffDiagonalR) {
          lowestOffDiagonalR = r;
          bestHedgePairLabel = `${pairTitle} (${r >= 0 ? '+' : ''}${r.toFixed(2)})`;
        }
      }
    }
    matrix.push(rowVals);
    pairs.push(rowPairs);
  }

  return {
    range: params.range,
    includeSpy,
    sampleCount,
    streams,
    matrix,
    pairs,
    peakOffDiagonalAbsR: Number(peakOffDiagonalAbsR.toFixed(2)),
    peakPairLabel,
    lowestOffDiagonalR: Number(lowestOffDiagonalR.toFixed(2)),
    bestHedgePairLabel,
    avgOffDiagonalR:
      offDiagCount > 0 ? Number((offDiagSum / offDiagCount).toFixed(2)) : 0,
  };
}

interface DeskMacroProfile {
  deskId: 'desk-1' | 'desk-2' | 'desk-3';
  label: string;
  strategy: string;
  capitalUsd: number;
  /** Linear USD impact per +1 bps rate shock */
  rateLinearPerBp: number;
  /** Quadratic USD convexity per bp^2 (negative for unfavorable convexity on hikes) */
  rateQuadPerBp2: number;
  /** Linear USD impact per +1 VIX point */
  volLinearPerPt: number;
  /** Quadratic USD impact per VIX pt^2 */
  volQuadPerPt2: number;
  /** Cross-shock interaction USD per (bp * volPt) when both spike */
  crossInteraction: number;
}

const DESK_MACRO_PROFILES: DeskMacroProfile[] = [
  {
    deskId: 'desk-1',
    label: 'alpaca-1',
    strategy: 'Core Momentum',
    capitalUsd: 100000,
    rateLinearPerBp: -14.5,
    rateQuadPerBp2: -0.022,
    volLinearPerPt: -115,
    volQuadPerPt2: -2.4,
    crossInteraction: -0.52,
  },
  {
    deskId: 'desk-2',
    label: 'alpaca-2',
    strategy: 'Mean Reversion',
    capitalUsd: 100000,
    rateLinearPerBp: -4.2,
    rateQuadPerBp2: -0.008,
    // Benefits modestly in mild vol expansion (+5pt), breaks down under crisis vol (+20pt)
    volLinearPerPt: 34,
    volQuadPerPt2: -3.1,
    crossInteraction: -0.24,
  },
  {
    deskId: 'desk-3',
    label: 'alpaca-3',
    strategy: 'Fib Breakout',
    capitalUsd: 100000,
    rateLinearPerBp: -9.8,
    rateQuadPerBp2: -0.015,
    volLinearPerPt: -84,
    volQuadPerPt2: -1.9,
    crossInteraction: -0.44,
  },
];

const RANGE_BASELINE_STATE: Record<
  PortfolioRangeKey,
  { exposureScale: number; baseMaxDdPct: number; baseDailyVarUsd: number }
> = {
  '1W': { exposureScale: 1.0, baseMaxDdPct: -1.88, baseDailyVarUsd: 940 },
  '1M': { exposureScale: 0.94, baseMaxDdPct: -2.42, baseDailyVarUsd: 1120 },
  YTD: { exposureScale: 1.06, baseMaxDdPct: -4.15, baseDailyVarUsd: 1680 },
};

function evaluateDeskShockUsd(
  profile: DeskMacroProfile,
  rateShockBps: number,
  volShockPts: number,
  exposureScale: number,
): number {
  const rateTerm =
    profile.rateLinearPerBp * rateShockBps +
    profile.rateQuadPerBp2 * rateShockBps * Math.abs(rateShockBps) * 0.45;
  const volTerm =
    profile.volLinearPerPt * volShockPts +
    profile.volQuadPerPt2 * Math.max(0, volShockPts) * Math.max(0, volShockPts);
  const crossTerm =
    rateShockBps > 0 && volShockPts > 0
      ? profile.crossInteraction * rateShockBps * volShockPts
      : rateShockBps < 0 && volShockPts < 0
        ? Math.abs(profile.crossInteraction) * 0.35 * Math.abs(rateShockBps * volShockPts)
        : 0;

  return Math.round((rateTerm + volTerm + crossTerm) * exposureScale);
}

function classifyStressSeverity(pnlPct: number, breachesDdLimit: boolean): MacroStressCell['severity'] {
  if (pnlPct >= 0.3) return 'gain';
  if (pnlPct >= -0.3) return 'neutral';
  if (pnlPct <= -3.0) return 'critical';
  if (pnlPct <= -1.5 || breachesDdLimit) return 'severe';
  return 'elevated';
}

export function buildMacroShockMatrix(params: {
  range: PortfolioRangeKey;
  scope?: StressDeskScope;
  ddLimitPct?: number;
}): MacroStressMatrixResult {
  const scope = params.scope ?? 'combined';
  const ddLimitPct = params.ddLimitPct ?? -2.0;
  const baseState = RANGE_BASELINE_STATE[params.range];

  const scopeCapitalUsd = scope === 'combined' ? 300000 : 100000;
  const scopeVarMultiplier = scope === 'combined' ? 1.0 : 0.38;

  const rows: MacroStressCell[][] = [];
  let worstCaseCell: MacroStressCell | null = null;
  let bestCaseCell: MacroStressCell | null = null;
  let breachCellCount = 0;
  let totalCellCount = 0;

  for (const rateShockBps of RATE_SHOCKS_BPS) {
    const rowCells: MacroStressCell[] = [];
    for (const volShockPts of VOL_SHOCKS_PTS) {
      const deskImpacts = DESK_MACRO_PROFILES.map((profile) => {
        const pnlUsd = evaluateDeskShockUsd(
          profile,
          rateShockBps,
          volShockPts,
          baseState.exposureScale,
        );
        return {
          deskId: profile.deskId,
          label: profile.label,
          strategy: profile.strategy,
          pnlUsd,
          pnlPct: Number(((pnlUsd / profile.capitalUsd) * 100).toFixed(2)),
        };
      });

      const scopedUsd =
        scope === 'combined'
          ? deskImpacts.reduce((sum, d) => sum + d.pnlUsd, 0)
          : (deskImpacts.find((d) => d.deskId === scope)?.pnlUsd ?? 0);
      const scopedPct = Number(((scopedUsd / scopeCapitalUsd) * 100).toFixed(2));

      // Stressed drawdown: relief gains narrow underwater drawdown toward 0%, while adverse shocks deepen it
      const stressedDrawdownPct = Number(
        Math.min(0, baseState.baseMaxDdPct + scopedPct).toFixed(2),
      );

      // Stressed 1-day VaR expands non-linearly with volatility spikes & rate turbulence
      const volMult = 1 + Math.max(-0.28, volShockPts * 0.048);
      const rateMult = 1 + Math.max(0, Math.abs(rateShockBps) * 0.0018);
      const stressedDailyVarUsd = -Math.round(
        baseState.baseDailyVarUsd * scopeVarMultiplier * volMult * rateMult,
      );

      // Only negative shock scenarios that push stressed drawdown below the DD limit count as shock breaches
      const breachesDdLimit = scopedPct < 0 && stressedDrawdownPct < ddLimitPct;
      const severity = classifyStressSeverity(scopedPct, breachesDdLimit);

      const cell: MacroStressCell = {
        rateShockBps,
        volShockPts,
        pnlUsd: scopedUsd,
        pnlPct: scopedPct,
        stressedDrawdownPct,
        stressedDailyVarUsd,
        breachesDdLimit,
        severity,
        deskImpacts,
      };

      rowCells.push(cell);
      totalCellCount += 1;
      if (breachesDdLimit) breachCellCount += 1;
      if (!worstCaseCell || cell.pnlUsd < worstCaseCell.pnlUsd) worstCaseCell = cell;
      if (!bestCaseCell || cell.pnlUsd > bestCaseCell.pnlUsd) bestCaseCell = cell;
    }
    rows.push(rowCells);
  }

  return {
    range: params.range,
    scope,
    scopeCapitalUsd,
    ddLimitPct,
    rateShocksBps: RATE_SHOCKS_BPS,
    volShocksPts: VOL_SHOCKS_PTS,
    rows,
    worstCaseCell: worstCaseCell!,
    bestCaseCell: bestCaseCell!,
    breachCellCount,
    totalCellCount,
  };
}
