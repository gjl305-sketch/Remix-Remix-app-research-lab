import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVolatilitySurfaceAnalysis,
  evaluateImpliedVolPct,
  projectSurfacePoint,
  SURFACE_MONEYNESS_SHIFTS,
  SURFACE_TENORS_DTE,
} from './volatilitySurface.ts';

test('normal equity skew produces higher OTM put IV than OTM call IV and positive smile convexity', () => {
  const analysis = buildVolatilitySurfaceAnalysis({
    underlying: 'SPY',
    spot: 592.4,
    baseAtmIvPct: 18.5,
    activeDte: 30,
    regime: 'normal',
  });

  assert.equal(analysis.grid.length, SURFACE_TENORS_DTE.length);
  assert.equal(analysis.grid[0].length, SURFACE_MONEYNESS_SHIFTS.length);
  assert.equal(analysis.smileRows.length, SURFACE_MONEYNESS_SHIFTS.length);

  // Put 25d IV > Call 25d IV -> positive risk reversal (put skew)
  assert.ok(
    analysis.put25DeltaIvPct > analysis.call25DeltaIvPct,
    `Expected put skew: ${analysis.put25DeltaIvPct} > ${analysis.call25DeltaIvPct}`,
  );
  assert.ok(analysis.riskReversal25d > 0);
  // Convex smile wings -> positive butterfly
  assert.ok(analysis.butterfly25d > 0, `Expected positive butterfly, got ${analysis.butterfly25d}`);
  // Normal equity skew has upward contango
  assert.equal(analysis.termStructureRegime, 'Contango');
  assert.ok(analysis.termSlopePts > 0);
});

test('crash-skew regime inverts term structure into backwardation and steepens put skew', () => {
  const normal = buildVolatilitySurfaceAnalysis({
    underlying: 'SPY',
    spot: 592.4,
    baseAtmIvPct: 22.0,
    activeDte: 30,
    regime: 'normal',
  });
  const crash = buildVolatilitySurfaceAnalysis({
    underlying: 'SPY',
    spot: 592.4,
    baseAtmIvPct: 22.0,
    activeDte: 30,
    regime: 'crash-skew',
  });

  assert.equal(crash.termStructureRegime, 'Backwardation');
  assert.ok(crash.termSlopePts < 0, `Expected negative slope in crash, got ${crash.termSlopePts}`);
  assert.ok(
    crash.riskReversal25d > normal.riskReversal25d,
    `Expected steeper put skew in crash (${crash.riskReversal25d}) vs normal (${normal.riskReversal25d})`,
  );
});

test('symmetric regime minimizes directional skew while preserving wing smile curvature', () => {
  const sym = buildVolatilitySurfaceAnalysis({
    underlying: 'NVDA',
    spot: 136.4,
    baseAtmIvPct: 42.0,
    activeDte: 30,
    regime: 'symmetric',
  });
  assert.ok(Math.abs(sym.riskReversal25d) < 1.2, `Expected near-zero RR, got ${sym.riskReversal25d}`);
  assert.ok(sym.butterfly25d > 0.2, `Expected positive wing butterfly, got ${sym.butterfly25d}`);
});

test('evaluateImpliedVolPct respects floor and projectSurfacePoint outputs finite coordinates', () => {
  const iv = evaluateImpliedVolPct({
    spot: 100,
    strike: 140,
    dte: 14,
    baseAtmIvPct: 12,
    regime: 'normal',
    underlying: 'SPY',
  });
  assert.ok(iv >= 4);

  const p = projectSurfacePoint({
    xNorm: 0.5,
    yNorm: -0.5,
    zNorm: 0.25,
    yawDeg: -38,
    pitchDeg: 28,
    centerX: 300,
    centerY: 160,
    scale: 120,
  });
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.depth));
});
