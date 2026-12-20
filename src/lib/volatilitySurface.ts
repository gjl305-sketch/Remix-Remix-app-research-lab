import type { UnderlyingSymbol } from './optionsStrategy';

export type VolRegimeId = 'normal' | 'crash-skew' | 'earnings-event' | 'symmetric';

export interface VolRegimeMeta {
  id: VolRegimeId;
  label: string;
  shortLabel: string;
  description: string;
}

export const VOL_REGIMES: VolRegimeMeta[] = [
  {
    id: 'normal',
    label: 'Normal Equity Skew',
    shortLabel: 'Normal Skew',
    description: 'Standard downside put smirk with gentle upward term contango.',
  },
  {
    id: 'crash-skew',
    label: 'Crash / Steep Put Skew',
    shortLabel: 'Crash Skew',
    description: 'Front-end vol inversion with heavy OTM put wing demand.',
  },
  {
    id: 'earnings-event',
    label: 'Event / Earnings Kink',
    shortLabel: 'Event Vol',
    description: 'Elevated near-term implied vol hump with pronounced bimodal wings.',
  },
  {
    id: 'symmetric',
    label: 'Symmetric Smile',
    shortLabel: 'Symmetric',
    description: 'Balanced two-sided tail convexity with minimal directional skew.',
  },
];

export const SURFACE_TENORS_DTE = [7, 14, 30, 45, 60, 90] as const;
export const SMILE_CHART_TENORS_DTE = [14, 30, 45, 60] as const;
export const SURFACE_MONEYNESS_SHIFTS = [-15, -12, -9, -6, -3, 0, 3, 6, 9, 12, 15] as const;

export interface VolSurfaceNode {
  tenorIdx: number;
  moneynessIdx: number;
  dte: number;
  moneynessPct: number; // e.g. 85..115
  shiftPct: number; // e.g. -15..+15
  strike: number;
  ivPct: number;
}

export interface SmileCurveRow {
  shiftPct: number;
  shiftLabel: string;
  moneynessPct: number;
  strike: number;
  dte14: number;
  dte30: number;
  dte45: number;
  dte60: number;
}

export interface TenorSkewPoint {
  dte: number;
  label: string;
  atmIv: number;
  put25dIv: number;
  call25dIv: number;
  riskReversal25d: number;
  butterfly25d: number;
}

export interface VolatilitySurfaceAnalysis {
  underlying: UnderlyingSymbol;
  spot: number;
  baseAtmIvPct: number;
  activeDte: number;
  regime: VolRegimeId;
  tenors: number[];
  moneynessShifts: number[];
  /** grid[tenorIdx][moneynessIdx] */
  grid: VolSurfaceNode[][];
  smileRows: SmileCurveRow[];
  tenorSkewSeries: TenorSkewPoint[];
  activeAtmIvPct: number;
  put25DeltaIvPct: number;
  call25DeltaIvPct: number;
  /** Put 25d IV - Call 25d IV (positive = downside put skew) */
  riskReversal25d: number;
  /** 0.5 * (Put 25d + Call 25d) - ATM IV (positive = convex smile wings) */
  butterfly25d: number;
  /** 60 DTE ATM IV - 14 DTE ATM IV (> 0 contango, < 0 backwardation) */
  termSlopePts: number;
  termStructureRegime: 'Contango' | 'Flat' | 'Backwardation';
  minIvPct: number;
  maxIvPct: number;
}

interface RegimeCoefficients {
  /** Positive skewCoeff raises OTM put IV relative to OTM call IV */
  skewCoeff: number;
  /** Positive curvCoeff lifts both wings (smile convexity) */
  curvCoeff: number;
  /** Term slope multiplier across sqrt(T / T30) */
  termSlopeFactor: number;
  /** Optional near-term event bump */
  frontBumpPts: number;
}

function getRegimeCoefficients(
  regime: VolRegimeId,
  underlying: UnderlyingSymbol,
): RegimeCoefficients {
  const isSingleStock = underlying === 'NVDA';
  const baseScale = isSingleStock ? 1.35 : 1.0;

  switch (regime) {
    case 'normal':
      return {
        skewCoeff: 26 * baseScale,
        curvCoeff: 175 * baseScale,
        termSlopeFactor: 0.08,
        frontBumpPts: 0,
      };
    case 'crash-skew':
      return {
        skewCoeff: 52 * baseScale,
        curvCoeff: 280 * baseScale,
        termSlopeFactor: -0.18,
        frontBumpPts: isSingleStock ? 6.5 : 4.2,
      };
    case 'earnings-event':
      return {
        skewCoeff: 18 * baseScale,
        curvCoeff: 320 * baseScale,
        termSlopeFactor: -0.12,
        frontBumpPts: isSingleStock ? 11.0 : 5.5,
      };
    case 'symmetric':
      return {
        skewCoeff: 3 * baseScale,
        curvCoeff: 260 * baseScale,
        termSlopeFactor: 0.05,
        frontBumpPts: 0,
      };
  }
}

/**
 * Evaluates smooth implied volatility (%) for a given strike, spot, tenor DTE, and vol regime.
 */
export function evaluateImpliedVolPct(params: {
  spot: number;
  strike: number;
  dte: number;
  baseAtmIvPct: number;
  regime: VolRegimeId;
  underlying: UnderlyingSymbol;
}): number {
  const S = Math.max(1, params.spot);
  const K = Math.max(0.5, params.strike);
  const dte = Math.max(3, params.dte);
  const baseIv = Math.max(4, params.baseAtmIvPct);
  const coeff = getRegimeCoefficients(params.regime, params.underlying);

  const timeRatio = Math.max(0.15, dte / 30);
  const sqrtRatio = Math.sqrt(timeRatio);

  // ATM term structure
  const frontEventBoost =
    coeff.frontBumpPts > 0 ? coeff.frontBumpPts * Math.exp(-(dte - 7) / 16) : 0;
  const atmIv = baseIv * (1 + coeff.termSlopeFactor * (sqrtRatio - 1)) + frontEventBoost;

  // Log-moneyness k = ln(K / S)
  const k = Math.log(K / S);

  // Smile & skew steepen at shorter tenors (~1 / sqrt(T))
  const skewTerm = (coeff.skewCoeff * -k) / Math.pow(timeRatio, 0.28);
  const wingCurvature = (coeff.curvCoeff * k * k) / Math.pow(timeRatio, 0.32);

  // Softly dampen extreme upside call drop so IV remains realistic & positive
  const rawIv = atmIv + skewTerm + wingCurvature;
  const floorIv = Math.max(4, atmIv * 0.58);
  return Number(Math.max(floorIv, rawIv).toFixed(2));
}

function evaluateTenorSkewPoint(params: {
  spot: number;
  dte: number;
  baseAtmIvPct: number;
  regime: VolRegimeId;
  underlying: UnderlyingSymbol;
}): TenorSkewPoint {
  const { spot, dte, baseAtmIvPct, regime, underlying } = params;
  const atmIv = evaluateImpliedVolPct({
    spot,
    strike: spot,
    dte,
    baseAtmIvPct,
    regime,
    underlying,
  });

  // Approximate 25-delta strikes using z = 0.6745 * sigma * sqrt(T)
  const sigmaAtm = atmIv / 100;
  const T = dte / 365;
  const zOffset = Math.min(0.18, Math.max(0.025, 0.6745 * sigmaAtm * Math.sqrt(T)));
  const put25Strike = spot * Math.exp(-zOffset);
  const call25Strike = spot * Math.exp(zOffset);

  const put25dIv = evaluateImpliedVolPct({
    spot,
    strike: put25Strike,
    dte,
    baseAtmIvPct,
    regime,
    underlying,
  });
  const call25dIv = evaluateImpliedVolPct({
    spot,
    strike: call25Strike,
    dte,
    baseAtmIvPct,
    regime,
    underlying,
  });

  const riskReversal25d = Number((put25dIv - call25dIv).toFixed(2));
  const butterfly25d = Number(((put25dIv + call25dIv) * 0.5 - atmIv).toFixed(2));

  return {
    dte,
    label: `${dte} DTE`,
    atmIv,
    put25dIv,
    call25dIv,
    riskReversal25d,
    butterfly25d,
  };
}

export function buildVolatilitySurfaceAnalysis(params: {
  underlying: UnderlyingSymbol;
  spot: number;
  baseAtmIvPct: number;
  activeDte: number;
  regime: VolRegimeId;
}): VolatilitySurfaceAnalysis {
  const { underlying, spot, baseAtmIvPct, activeDte, regime } = params;
  const tenors = [...SURFACE_TENORS_DTE];
  const moneynessShifts = [...SURFACE_MONEYNESS_SHIFTS];

  let minIvPct = Infinity;
  let maxIvPct = -Infinity;

  const grid: VolSurfaceNode[][] = tenors.map((dte, tenorIdx) =>
    moneynessShifts.map((shiftPct, moneynessIdx) => {
      const moneynessPct = 100 + shiftPct;
      const strike = Number((spot * (moneynessPct / 100)).toFixed(2));
      const ivPct = evaluateImpliedVolPct({
        spot,
        strike,
        dte,
        baseAtmIvPct,
        regime,
        underlying,
      });
      if (ivPct < minIvPct) minIvPct = ivPct;
      if (ivPct > maxIvPct) maxIvPct = ivPct;
      return {
        tenorIdx,
        moneynessIdx,
        dte,
        moneynessPct,
        shiftPct,
        strike,
        ivPct,
      };
    }),
  );

  const smileRows: SmileCurveRow[] = moneynessShifts.map((shiftPct) => {
    const moneynessPct = 100 + shiftPct;
    const strike = Number((spot * (moneynessPct / 100)).toFixed(2));
    return {
      shiftPct,
      shiftLabel: shiftPct === 0 ? 'ATM' : `${shiftPct > 0 ? '+' : ''}${shiftPct}%`,
      moneynessPct,
      strike,
      dte14: evaluateImpliedVolPct({ spot, strike, dte: 14, baseAtmIvPct, regime, underlying }),
      dte30: evaluateImpliedVolPct({ spot, strike, dte: 30, baseAtmIvPct, regime, underlying }),
      dte45: evaluateImpliedVolPct({ spot, strike, dte: 45, baseAtmIvPct, regime, underlying }),
      dte60: evaluateImpliedVolPct({ spot, strike, dte: 60, baseAtmIvPct, regime, underlying }),
    };
  });

  const tenorSkewSeries: TenorSkewPoint[] = tenors.map((dte) =>
    evaluateTenorSkewPoint({ spot, dte, baseAtmIvPct, regime, underlying }),
  );

  const activeSkew = evaluateTenorSkewPoint({
    spot,
    dte: activeDte,
    baseAtmIvPct,
    regime,
    underlying,
  });

  const atm14 = tenorSkewSeries.find((t) => t.dte === 14)?.atmIv ?? activeSkew.atmIv;
  const atm60 = tenorSkewSeries.find((t) => t.dte === 60)?.atmIv ?? activeSkew.atmIv;
  const termSlopePts = Number((atm60 - atm14).toFixed(2));
  const termStructureRegime: VolatilitySurfaceAnalysis['termStructureRegime'] =
    termSlopePts > 0.35 ? 'Contango' : termSlopePts < -0.35 ? 'Backwardation' : 'Flat';

  return {
    underlying,
    spot,
    baseAtmIvPct,
    activeDte,
    regime,
    tenors,
    moneynessShifts,
    grid,
    smileRows,
    tenorSkewSeries,
    activeAtmIvPct: activeSkew.atmIv,
    put25DeltaIvPct: activeSkew.put25dIv,
    call25DeltaIvPct: activeSkew.call25dIv,
    riskReversal25d: activeSkew.riskReversal25d,
    butterfly25d: activeSkew.butterfly25d,
    termSlopePts,
    termStructureRegime,
    minIvPct: Number(minIvPct.toFixed(2)),
    maxIvPct: Number(maxIvPct.toFixed(2)),
  };
}

export interface ProjectedPoint2D {
  x: number;
  y: number;
  depth: number;
}

/**
 * Pure 3D orthographic-perspective projection for the interactive volatility surface plot.
 * Inputs xNorm (moneyness), yNorm (tenor), zNorm (IV height) live in [-1, 1].
 */
export function projectSurfacePoint(params: {
  xNorm: number;
  yNorm: number;
  zNorm: number;
  yawDeg: number;
  pitchDeg: number;
  centerX: number;
  centerY: number;
  scale: number;
}): ProjectedPoint2D {
  const yaw = (params.yawDeg * Math.PI) / 180;
  const pitch = (params.pitchDeg * Math.PI) / 180;

  const cosY = Math.cos(yaw);
  const sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch);
  const sinP = Math.sin(pitch);

  // Rotate around vertical Z axis (yaw)
  const x1 = params.xNorm * cosY - params.yNorm * sinY;
  const y1 = params.xNorm * sinY + params.yNorm * cosY;
  const z1 = params.zNorm;

  // Tilt by elevation angle (pitch)
  const y2 = y1 * cosP - z1 * sinP;
  const z2 = y1 * sinP + z1 * cosP;

  // Gentle perspective foreshortening for spatial depth
  const cameraDist = 4.8;
  const persp = cameraDist / (cameraDist - y2 * 0.85);

  return {
    x: Number((params.centerX + x1 * params.scale * persp).toFixed(2)),
    y: Number((params.centerY - z2 * params.scale * 0.78 * persp).toFixed(2)),
    depth: Number(y2.toFixed(4)),
  };
}

/**
 * Maps normalized IV intensity t in [0, 1] to a curated Obsidian-compatible teal -> gold -> crimson hex ramp.
 */
export function ivColorRamp(t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  // Low IV: #4DB8A8 (teal), Mid IV: #D4B46A (warm gold), High IV: #E05A5A (crimson)
  const stops: [number, [number, number, number]][] = [
    [0.0, [77, 184, 168]],
    [0.48, [196, 168, 102]],
    [0.78, [222, 128, 72]],
    [1.0, [224, 90, 90]],
  ];

  for (let i = 1; i < stops.length; i++) {
    const [t0, c0] = stops[i - 1];
    const [t1, c1] = stops[i];
    if (clamped <= t1) {
      const f = (clamped - t0) / Math.max(1e-6, t1 - t0);
      const r = Math.round(c0[0] + (c1[0] - c0[0]) * f);
      const g = Math.round(c0[1] + (c1[1] - c0[1]) * f);
      const b = Math.round(c0[2] + (c1[2] - c0[2]) * f);
      return `rgb(${r}, ${g}, ${b})`;
    }
  }
  return 'rgb(224, 90, 90)';
}
