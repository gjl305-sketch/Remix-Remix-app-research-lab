import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMacroShockMatrix,
  buildPearsonCorrelationMatrix,
  computePearsonCorrelation,
  RATE_SHOCKS_BPS,
  VOL_SHOCKS_PTS,
} from './portfolioStress.ts';

test('computePearsonCorrelation handles exact positive, negative, and constant series', () => {
  assert.ok(Math.abs(computePearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]) - 1) < 1e-9);
  assert.ok(Math.abs(computePearsonCorrelation([1, 2, 3, 4], [10, 8, 6, 4]) + 1) < 1e-9);
  assert.equal(computePearsonCorrelation([5, 5, 5], [1, 2, 3]), 0);
});

test('buildPearsonCorrelationMatrix computes symmetric NxN matrices with unit diagonal and SPY toggle', () => {
  const m3 = buildPearsonCorrelationMatrix({ range: '1W', includeSpy: false, corrCeiling: 0.35 });
  assert.equal(m3.streams.length, 3);
  assert.equal(m3.matrix.length, 3);
  for (let i = 0; i < 3; i++) {
    assert.equal(m3.matrix[i][i], 1);
    for (let j = 0; j < 3; j++) {
      assert.equal(m3.matrix[i][j], m3.matrix[j][i], 'Correlation matrix must be symmetric');
      assert.ok(m3.matrix[i][j] >= -1 && m3.matrix[i][j] <= 1);
    }
  }
  // Desk 1 & Desk 3 should be positively correlated (~+0.42) and breach ceiling; Desk 2 & Desk 3 negatively correlated (~-0.12) and NOT breach
  assert.ok(Math.abs(m3.matrix[0][1] - 0.18) < 0.01, `Expected D1xD2 ≈ 0.18, got ${m3.matrix[0][1]}`);
  assert.ok(Math.abs(m3.matrix[0][2] - 0.42) < 0.01, `Expected D1xD3 ≈ 0.42, got ${m3.matrix[0][2]}`);
  assert.ok(Math.abs(m3.matrix[1][2] + 0.12) < 0.01, `Expected D2xD3 ≈ -0.12, got ${m3.matrix[1][2]}`);
  assert.equal(m3.pairs[0][2].breachedCeiling, true);
  assert.equal(m3.pairs[1][2].breachedCeiling, false);

  const m4 = buildPearsonCorrelationMatrix({ range: 'YTD', includeSpy: true, corrCeiling: 0.35 });
  assert.equal(m4.streams.length, 4);
  assert.equal(m4.sampleCount, 24);
  assert.ok(Math.abs(m4.matrix[0][2] - 0.46) < 0.01, `Expected YTD D1xD3 ≈ 0.46, got ${m4.matrix[0][2]}`);
});

test('buildMacroShockMatrix generates 6x5 grid with neutral base cell and severe stagflation tail', () => {
  const stress = buildMacroShockMatrix({ range: '1W', scope: 'combined', ddLimitPct: -2.0 });
  assert.equal(stress.rows.length, RATE_SHOCKS_BPS.length);
  assert.equal(stress.rows[0].length, VOL_SHOCKS_PTS.length);
  assert.equal(stress.totalCellCount, 30);

  // Base cell (rate=0, vol=0) is at row index 2, col index 1
  const baseCell = stress.rows[2][1];
  assert.equal(baseCell.rateShockBps, 0);
  assert.equal(baseCell.volShockPts, 0);
  assert.equal(baseCell.pnlUsd, 0);
  assert.equal(baseCell.stressedDrawdownPct, -1.88);
  assert.equal(baseCell.breachesDdLimit, false);

  // Stagflation tail (+150bps, +20pt VIX) must be worst case and breach DD limit
  const tailCell = stress.rows[5][4];
  assert.equal(tailCell.rateShockBps, 150);
  assert.equal(tailCell.volShockPts, 20);
  assert.ok(tailCell.pnlUsd < -8000, `Expected severe tail loss, got ${tailCell.pnlUsd}`);
  assert.equal(tailCell.breachesDdLimit, true);
  assert.equal(tailCell.severity, 'critical');
  assert.equal(stress.worstCaseCell.pnlUsd, tailCell.pnlUsd);

  // Dovish relief (-100bps, -5pt VIX) should yield positive gain and never flag DD breach even on 1M
  const relief1M = buildMacroShockMatrix({ range: '1M', scope: 'combined', ddLimitPct: -2.0 });
  const reliefCell = relief1M.rows[0][0];
  assert.ok(reliefCell.pnlUsd > 2000, `Expected relief gain, got ${reliefCell.pnlUsd}`);
  assert.equal(reliefCell.severity, 'gain');
  assert.equal(reliefCell.breachesDdLimit, false);
  assert.ok(relief1M.breachCellCount < 30, 'Relief cells should not count as DD breaches');
});

test('buildMacroShockMatrix reflects Desk 2 mean-reversion mild-vol resilience vs crisis breakdown', () => {
  const desk2 = buildMacroShockMatrix({ range: '1W', scope: 'desk-2', ddLimitPct: -2.0 });
  // At 0 bps, +5pt VIX (row 2, col 2), Desk 2 should gain slightly from wider mean-reversion bands
  const mildVol = desk2.rows[2][2];
  assert.ok(mildVol.pnlUsd > 0, `Expected Desk 2 mild vol gain, got ${mildVol.pnlUsd}`);
  // At 0 bps, +20pt VIX (row 2, col 4), crisis correlation breakdown causes a loss
  const crisisVol = desk2.rows[2][4];
  assert.ok(crisisVol.pnlUsd < 0, `Expected Desk 2 crisis vol loss, got ${crisisVol.pnlUsd}`);
});
