export type UnderlyingSymbol = 'SPY' | 'NVDA';
export type OptionSide = 'long' | 'short';
export type OptionKind = 'call' | 'put';
export type StrategyPresetId =
  | 'iron-condor'
  | 'bull-call'
  | 'iron-butterfly'
  | 'long-strangle'
  | 'call-backspread';

export interface UnderlyingConfig {
  symbol: UnderlyingSymbol;
  name: string;
  spot: number;
  defaultIvPct: number;
  strikeStep: number;
}

export const UNDERLYING_CONFIGS: Record<UnderlyingSymbol, UnderlyingConfig> = {
  SPY: {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF',
    spot: 592.4,
    defaultIvPct: 18.5,
    strikeStep: 5,
  },
  NVDA: {
    symbol: 'NVDA',
    name: 'NVIDIA Corp.',
    spot: 136.4,
    defaultIvPct: 42.0,
    strikeStep: 5,
  },
};

export interface OptionLeg {
  id: string;
  side: OptionSide;
  kind: OptionKind;
  strike: number;
  qty: number;
}

export interface StrategyPresetMeta {
  id: StrategyPresetId;
  label: string;
  shortLabel: string;
  legCountLabel: string;
  outlook: string;
  description: string;
}

export const STRATEGY_PRESETS: StrategyPresetMeta[] = [
  {
    id: 'iron-condor',
    label: 'Iron Condor',
    shortLabel: 'Iron Condor',
    legCountLabel: '4-Leg',
    outlook: 'Neutral / Range-Bound',
    description: 'Defined-risk short strangle hedged with outer wings for theta harvest.',
  },
  {
    id: 'bull-call',
    label: 'Bull Call Spread',
    shortLabel: 'Bull Call',
    legCountLabel: '2-Leg',
    outlook: 'Moderately Bullish',
    description: 'Vertical debit call spread capping upside to reduce vega and premium outlay.',
  },
  {
    id: 'iron-butterfly',
    label: 'Short Iron Butterfly',
    shortLabel: 'Iron Fly',
    legCountLabel: '4-Leg',
    outlook: 'Pinned / Vol Crush',
    description: 'ATM short straddle paired with protective wings targeting max profit at spot.',
  },
  {
    id: 'long-strangle',
    label: 'Long Strangle',
    shortLabel: 'Strangle',
    legCountLabel: '2-Leg',
    outlook: 'High Volatility Breakout',
    description: 'Long OTM put and OTM call benefiting from large directional moves or IV expansion.',
  },
  {
    id: 'call-backspread',
    label: 'Call Ratio Backspread',
    shortLabel: '1x2 Backspread',
    legCountLabel: '2-Leg (1x2)',
    outlook: 'Convex Upside Breakout',
    description: 'Short 1 near-ATM call financed by long 2 OTM calls for convex upside gamma.',
  },
];

export function buildStrategyLegs(
  preset: StrategyPresetId,
  underlying: UnderlyingSymbol,
): OptionLeg[] {
  if (underlying === 'SPY') {
    switch (preset) {
      case 'iron-condor':
        return [
          { id: 'leg-1', side: 'long', kind: 'put', strike: 565, qty: 1 },
          { id: 'leg-2', side: 'short', kind: 'put', strike: 575, qty: 1 },
          { id: 'leg-3', side: 'short', kind: 'call', strike: 610, qty: 1 },
          { id: 'leg-4', side: 'long', kind: 'call', strike: 620, qty: 1 },
        ];
      case 'bull-call':
        return [
          { id: 'leg-1', side: 'long', kind: 'call', strike: 590, qty: 1 },
          { id: 'leg-2', side: 'short', kind: 'call', strike: 605, qty: 1 },
        ];
      case 'iron-butterfly':
        return [
          { id: 'leg-1', side: 'long', kind: 'put', strike: 575, qty: 1 },
          { id: 'leg-2', side: 'short', kind: 'put', strike: 590, qty: 1 },
          { id: 'leg-3', side: 'short', kind: 'call', strike: 590, qty: 1 },
          { id: 'leg-4', side: 'long', kind: 'call', strike: 605, qty: 1 },
        ];
      case 'long-strangle':
        return [
          { id: 'leg-1', side: 'long', kind: 'put', strike: 580, qty: 1 },
          { id: 'leg-2', side: 'long', kind: 'call', strike: 605, qty: 1 },
        ];
      case 'call-backspread':
        return [
          { id: 'leg-1', side: 'short', kind: 'call', strike: 590, qty: 1 },
          { id: 'leg-2', side: 'long', kind: 'call', strike: 600, qty: 2 },
        ];
    }
  }

  // NVDA
  switch (preset) {
    case 'iron-condor':
      return [
        { id: 'leg-1', side: 'long', kind: 'put', strike: 115, qty: 1 },
        { id: 'leg-2', side: 'short', kind: 'put', strike: 125, qty: 1 },
        { id: 'leg-3', side: 'short', kind: 'call', strike: 150, qty: 1 },
        { id: 'leg-4', side: 'long', kind: 'call', strike: 160, qty: 1 },
      ];
    case 'bull-call':
      return [
        { id: 'leg-1', side: 'long', kind: 'call', strike: 135, qty: 1 },
        { id: 'leg-2', side: 'short', kind: 'call', strike: 150, qty: 1 },
      ];
    case 'iron-butterfly':
      return [
        { id: 'leg-1', side: 'long', kind: 'put', strike: 120, qty: 1 },
        { id: 'leg-2', side: 'short', kind: 'put', strike: 135, qty: 1 },
        { id: 'leg-3', side: 'short', kind: 'call', strike: 135, qty: 1 },
        { id: 'leg-4', side: 'long', kind: 'call', strike: 150, qty: 1 },
      ];
    case 'long-strangle':
      return [
        { id: 'leg-1', side: 'long', kind: 'put', strike: 125, qty: 1 },
        { id: 'leg-2', side: 'long', kind: 'call', strike: 150, qty: 1 },
      ];
    case 'call-backspread':
      return [
        { id: 'leg-1', side: 'short', kind: 'call', strike: 135, qty: 1 },
        { id: 'leg-2', side: 'long', kind: 'call', strike: 145, qty: 2 },
      ];
  }
}

export function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

export function normCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

export interface PricedOptionLeg {
  price: number;
  intrinsic: number;
  timeValue: number;
  delta: number;
  gamma: number;
  thetaDaily: number;
  vegaPerPct: number;
  rhoPerPct: number;
}

export function priceOptionLeg(params: {
  spot: number;
  strike: number;
  timeYears: number;
  iv: number;
  riskFreeRate?: number;
  kind: OptionKind;
}): PricedOptionLeg {
  const S = Math.max(0.01, params.spot);
  const K = Math.max(0.01, params.strike);
  const T = Math.max(0, params.timeYears);
  const sigma = Math.max(0.01, params.iv);
  const r = params.riskFreeRate ?? 0.045;
  const intrinsic = params.kind === 'call' ? Math.max(0, S - K) : Math.max(0, K - S);

  if (T <= 1e-6) {
    let delta = 0;
    if (params.kind === 'call') {
      delta = S > K ? 1 : S < K ? 0 : 0.5;
    } else {
      delta = S < K ? -1 : S > K ? 0 : -0.5;
    }
    return {
      price: intrinsic,
      intrinsic,
      timeValue: 0,
      delta,
      gamma: 0,
      thetaDaily: 0,
      vegaPerPct: 0,
      rhoPerPct: 0,
    };
  }

  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const pdfD1 = normPdf(d1);
  const discountK = K * Math.exp(-r * T);

  const price =
    params.kind === 'call'
      ? Math.max(0, S * normCdf(d1) - discountK * normCdf(d2))
      : Math.max(0, discountK * normCdf(-d2) - S * normCdf(-d1));

  const delta = params.kind === 'call' ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = pdfD1 / (S * sigma * sqrtT);
  const vegaPerPct = S * pdfD1 * sqrtT * 0.01;

  const thetaAnnual =
    params.kind === 'call'
      ? -(S * pdfD1 * sigma) / (2 * sqrtT) - r * discountK * normCdf(d2)
      : -(S * pdfD1 * sigma) / (2 * sqrtT) + r * discountK * normCdf(-d2);
  const thetaDaily = thetaAnnual / 365;

  const rhoPerPct =
    params.kind === 'call'
      ? discountK * T * normCdf(d2) * 0.01
      : -discountK * T * normCdf(-d2) * 0.01;

  return {
    price,
    intrinsic,
    timeValue: Math.max(0, price - intrinsic),
    delta,
    gamma,
    thetaDaily,
    vegaPerPct,
    rhoPerPct,
  };
}

export interface LegAnalytics {
  leg: OptionLeg;
  unitPrice: number;
  intrinsic: number;
  timeValue: number;
  /** Positive = debit paid, negative = credit received */
  entryCostUsd: number;
  positionDelta: number;
  positionGamma: number;
  positionThetaUsd: number;
  positionVegaUsd: number;
  positionRhoUsd: number;
}

export interface PortfolioGreeksSummary {
  delta: number;
  gamma: number;
  thetaUsd: number;
  vegaUsd: number;
  rhoUsd: number;
}

export interface PayoffCurvePoint {
  spot: number;
  expiryUsd: number;
  midDteUsd: number;
}

export interface PayoffMatrixCell {
  pnlUsd: number;
  roiPct: number;
}

export interface PayoffMatrixRow {
  shockPct: number;
  shockLabel: string;
  spotPrice: number;
  isAtm: boolean;
  cells: PayoffMatrixCell[];
}

export interface PayoffMatrixColumn {
  key: string;
  label: string;
  sublabel: string;
}

export interface PayoffMatrix {
  columns: PayoffMatrixColumn[];
  rows: PayoffMatrixRow[];
}

export interface MultiLegAnalysis {
  spot: number;
  dte: number;
  ivPct: number;
  legSummaries: LegAnalytics[];
  netGreeks: PortfolioGreeksSummary;
  /** Positive = Net Debit paid; Negative = Net Credit received */
  netDebitUsd: number;
  maxGainUsd: number;
  maxLossUsd: number;
  unboundedGain: boolean;
  unboundedLoss: boolean;
  capitalAtRiskUsd: number;
  riskRewardRatio: number | null;
  breakevens: number[];
  payoffCurve: PayoffCurvePoint[];
  timeDecayMatrix: PayoffMatrix;
  ivShockMatrix: PayoffMatrix;
}

const CONTRACT_MULTIPLIER = 100;
const MATRIX_SPOT_SHOCKS = [-8, -6, -4, -2, 0, 2, 4, 6, 8];

export function evaluatePortfolioValueUsd(
  legs: OptionLeg[],
  spot: number,
  timeYears: number,
  iv: number,
  riskFreeRate: number,
): number {
  let total = 0;
  for (const leg of legs) {
    const sign = leg.side === 'long' ? 1 : -1;
    const priced = priceOptionLeg({
      spot,
      strike: leg.strike,
      timeYears,
      iv,
      riskFreeRate,
      kind: leg.kind,
    });
    total += sign * leg.qty * CONTRACT_MULTIPLIER * priced.price;
  }
  return total;
}

export function analyzeMultiLegStrategy(params: {
  spot: number;
  dte: number;
  ivPct: number;
  riskFreeRate?: number;
  legs: OptionLeg[];
}): MultiLegAnalysis {
  const spot = Math.max(1, params.spot);
  const dte = Math.max(1, Math.round(params.dte));
  const ivPct = Math.min(200, Math.max(2, params.ivPct));
  const iv = ivPct / 100;
  const r = params.riskFreeRate ?? 0.045;
  const T = dte / 365;
  const activeLegs = params.legs.filter((l) => l.qty > 0 && l.strike > 0);

  const legSummaries: LegAnalytics[] = activeLegs.map((leg) => {
    const sign = leg.side === 'long' ? 1 : -1;
    const priced = priceOptionLeg({
      spot,
      strike: leg.strike,
      timeYears: T,
      iv,
      riskFreeRate: r,
      kind: leg.kind,
    });
    const scale = sign * leg.qty * CONTRACT_MULTIPLIER;
    return {
      leg,
      unitPrice: priced.price,
      intrinsic: priced.intrinsic,
      timeValue: priced.timeValue,
      entryCostUsd: scale * priced.price,
      positionDelta: scale * priced.delta,
      positionGamma: scale * priced.gamma,
      positionThetaUsd: scale * priced.thetaDaily,
      positionVegaUsd: scale * priced.vegaPerPct,
      positionRhoUsd: scale * priced.rhoPerPct,
    };
  });

  const netGreeks: PortfolioGreeksSummary = legSummaries.reduce(
    (acc, item) => ({
      delta: acc.delta + item.positionDelta,
      gamma: acc.gamma + item.positionGamma,
      thetaUsd: acc.thetaUsd + item.positionThetaUsd,
      vegaUsd: acc.vegaUsd + item.positionVegaUsd,
      rhoUsd: acc.rhoUsd + item.positionRhoUsd,
    }),
    { delta: 0, gamma: 0, thetaUsd: 0, vegaUsd: 0, rhoUsd: 0 },
  );

  const netDebitUsd = legSummaries.reduce((sum, item) => sum + item.entryCostUsd, 0);

  // Determine plotting range spanning all strikes and +/- 12% around spot
  const strikes = activeLegs.map((l) => l.strike);
  const minStrike = strikes.length > 0 ? Math.min(...strikes) : spot;
  const maxStrike = strikes.length > 0 ? Math.max(...strikes) : spot;
  const rangeMin = Math.max(1, Math.min(spot * 0.86, minStrike * 0.94));
  const rangeMax = Math.max(spot * 1.14, maxStrike * 1.06);

  // Build curve sample spots including exact strikes & current spot for crisp kinks
  const steps = 64;
  const spotSet = new Set<number>();
  for (let i = 0; i <= steps; i++) {
    const s = rangeMin + ((rangeMax - rangeMin) * i) / steps;
    spotSet.add(Number(s.toFixed(4)));
  }
  spotSet.add(Number(spot.toFixed(4)));
  for (const k of strikes) {
    if (k >= rangeMin && k <= rangeMax) {
      spotSet.add(Number(k.toFixed(4)));
    }
  }
  const sortedSpots = Array.from(spotSet).sort((a, b) => a - b);

  const midT = (dte * 0.5) / 365;
  const payoffCurve: PayoffCurvePoint[] = sortedSpots.map((s) => {
    const expiryVal = evaluatePortfolioValueUsd(activeLegs, s, 0, iv, r);
    const midVal = evaluatePortfolioValueUsd(activeLegs, s, midT, iv, r);
    return {
      spot: s,
      expiryUsd: expiryVal - netDebitUsd,
      midDteUsd: midVal - netDebitUsd,
    };
  });

  // Check tail slopes at extreme high spot (for calls) and low spot (near 0) to detect unbounded gain/loss
  const upperSlope = activeLegs.reduce((slope, leg) => {
    if (leg.kind !== 'call') return slope;
    return slope + (leg.side === 'long' ? 1 : -1) * leg.qty * CONTRACT_MULTIPLIER;
  }, 0);
  const unboundedGain = upperSlope > 0.0001;
  const unboundedLoss = upperSlope < -0.0001;

  // Evaluate exact boundary values at 0.01, every strike, and far upper bound to find defined max gain / max loss
  const criticalSpots = [0.01, ...strikes, rangeMin, rangeMax];
  const criticalPnls = criticalSpots.map(
    (s) => evaluatePortfolioValueUsd(activeLegs, s, 0, iv, r) - netDebitUsd,
  );
  const curvePnls = payoffCurve.map((p) => p.expiryUsd);
  const allPnls = [...criticalPnls, ...curvePnls];

  const maxGainUsd = Math.max(...allPnls);
  const maxLossUsd = Math.min(...allPnls);

  // Breakeven detection across sorted payoffCurve
  const breakevens: number[] = [];
  for (let i = 1; i < payoffCurve.length; i++) {
    const prev = payoffCurve[i - 1];
    const curr = payoffCurve[i];
    if (Math.abs(prev.expiryUsd) < 1e-3) {
      breakevens.push(prev.spot);
    } else if (
      (prev.expiryUsd < 0 && curr.expiryUsd > 0) ||
      (prev.expiryUsd > 0 && curr.expiryUsd < 0)
    ) {
      const frac = Math.abs(prev.expiryUsd) / (Math.abs(prev.expiryUsd) + Math.abs(curr.expiryUsd));
      breakevens.push(prev.spot + frac * (curr.spot - prev.spot));
    }
  }
  // Deduplicate breakevens within $0.10
  const dedupedBreakevens: number[] = [];
  for (const be of breakevens.sort((a, b) => a - b)) {
    if (dedupedBreakevens.length === 0 || Math.abs(be - dedupedBreakevens[dedupedBreakevens.length - 1]) > 0.1) {
      dedupedBreakevens.push(Number(be.toFixed(2)));
    }
  }

  // Capital at risk for ROI% normalization
  const finiteLossMagnitude = Math.abs(Math.min(0, maxLossUsd));
  const capitalAtRiskUsd = Math.max(
    1,
    unboundedLoss
      ? Math.max(finiteLossMagnitude, Math.abs(netDebitUsd), spot * 20)
      : finiteLossMagnitude > 0.01
        ? finiteLossMagnitude
        : Math.max(1, Math.abs(netDebitUsd)),
  );

  const riskRewardRatio =
    unboundedGain || unboundedLoss || finiteLossMagnitude < 0.01
      ? null
      : Number((maxGainUsd / finiteLossMagnitude).toFixed(2));

  // Build Time Decay Payoff Matrix (Spot Shock rows x Remaining DTE columns)
  const timeFractions = [
    { key: 't0', label: 'T+0', remainFrac: 1.0 },
    { key: 't25', label: '25% Elapsed', remainFrac: 0.75 },
    { key: 't50', label: '50% Elapsed', remainFrac: 0.5 },
    { key: 't75', label: '75% Elapsed', remainFrac: 0.25 },
    { key: 'exp', label: 'Expiry', remainFrac: 0.0 },
  ];

  const timeColumns: PayoffMatrixColumn[] = timeFractions.map((tf) => {
    const remDays = Math.round(dte * tf.remainFrac);
    return {
      key: tf.key,
      label: tf.label,
      sublabel: remDays === 0 ? '0 DTE' : `${remDays} DTE`,
    };
  });

  const timeRows: PayoffMatrixRow[] = MATRIX_SPOT_SHOCKS.map((shockPct) => {
    const targetSpot = Number((spot * (1 + shockPct / 100)).toFixed(2));
    const cells: PayoffMatrixCell[] = timeFractions.map((tf) => {
      const tRemain = (dte * tf.remainFrac) / 365;
      const val = evaluatePortfolioValueUsd(activeLegs, targetSpot, tRemain, iv, r);
      const pnlUsd = val - netDebitUsd;
      const roiPct = (pnlUsd / capitalAtRiskUsd) * 100;
      return {
        pnlUsd: Math.abs(pnlUsd) < 0.005 ? 0 : pnlUsd,
        roiPct: Math.abs(roiPct) < 0.005 ? 0 : roiPct,
      };
    });
    return {
      shockPct,
      shockLabel: shockPct === 0 ? 'Spot (0%)' : `${shockPct > 0 ? '+' : ''}${shockPct}%`,
      spotPrice: targetSpot,
      isAtm: shockPct === 0,
      cells,
    };
  });

  // Build IV Shock Payoff Matrix (Spot Shock rows x IV Shifts at current T+0)
  const ivShifts = [-6, -3, 0, 3, 6];
  const ivColumns: PayoffMatrixColumn[] = ivShifts.map((shift) => {
    const effIv = Math.max(2, ivPct + shift);
    return {
      key: `iv_${shift}`,
      label: shift === 0 ? 'Base IV' : `IV ${shift > 0 ? '+' : ''}${shift}pt`,
      sublabel: `${effIv.toFixed(1)}%`,
    };
  });

  const ivRows: PayoffMatrixRow[] = MATRIX_SPOT_SHOCKS.map((shockPct) => {
    const targetSpot = Number((spot * (1 + shockPct / 100)).toFixed(2));
    const cells: PayoffMatrixCell[] = ivShifts.map((shift) => {
      const effIv = Math.max(2, ivPct + shift) / 100;
      const val = evaluatePortfolioValueUsd(activeLegs, targetSpot, T, effIv, r);
      const pnlUsd = val - netDebitUsd;
      const roiPct = (pnlUsd / capitalAtRiskUsd) * 100;
      return {
        pnlUsd: Math.abs(pnlUsd) < 0.005 ? 0 : pnlUsd,
        roiPct: Math.abs(roiPct) < 0.005 ? 0 : roiPct,
      };
    });
    return {
      shockPct,
      shockLabel: shockPct === 0 ? 'Spot (0%)' : `${shockPct > 0 ? '+' : ''}${shockPct}%`,
      spotPrice: targetSpot,
      isAtm: shockPct === 0,
      cells,
    };
  });

  return {
    spot,
    dte,
    ivPct,
    legSummaries,
    netGreeks,
    netDebitUsd,
    maxGainUsd,
    maxLossUsd,
    unboundedGain,
    unboundedLoss,
    capitalAtRiskUsd,
    riskRewardRatio,
    breakevens: dedupedBreakevens,
    payoffCurve,
    timeDecayMatrix: { columns: timeColumns, rows: timeRows },
    ivShockMatrix: { columns: ivColumns, rows: ivRows },
  };
}
