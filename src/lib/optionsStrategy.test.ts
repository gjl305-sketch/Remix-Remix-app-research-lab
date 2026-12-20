import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeMultiLegStrategy,
  buildStrategyLegs,
  priceOptionLeg,
  UNDERLYING_CONFIGS,
} from './optionsStrategy.ts';

test('Black-Scholes put-call parity holds within 1e-4', () => {
  const spot = 592.4;
  const strike = 595;
  const timeYears = 30 / 365;
  const iv = 0.185;
  const r = 0.045;

  const call = priceOptionLeg({ spot, strike, timeYears, iv, riskFreeRate: r, kind: 'call' });
  const put = priceOptionLeg({ spot, strike, timeYears, iv, riskFreeRate: r, kind: 'put' });

  const lhs = call.price - put.price;
  const rhs = spot - strike * Math.exp(-r * timeYears);
  assert.ok(Math.abs(lhs - rhs) < 1e-4, `Expected parity ${lhs} ≈ ${rhs}`);
  assert.ok(Math.abs(call.delta - put.delta - 1) < 1e-4, 'Call delta - Put delta should equal 1');
  assert.ok(Math.abs(call.gamma - put.gamma) < 1e-6, 'Call and Put gamma must match');
  assert.ok(Math.abs(call.vegaPerPct - put.vegaPerPct) < 1e-6, 'Call and Put vega must match');
});

test('Iron Condor 4-leg strategy yields net credit, dual breakevens, defined risk, and positive theta', () => {
  const cfg = UNDERLYING_CONFIGS.SPY;
  const legs = buildStrategyLegs('iron-condor', 'SPY');
  assert.equal(legs.length, 4);

  const analysis = analyzeMultiLegStrategy({
    spot: cfg.spot,
    dte: 30,
    ivPct: cfg.defaultIvPct,
    legs,
  });

  // Iron Condor is a credit strategy (netDebitUsd < 0)
  assert.ok(analysis.netDebitUsd < 0, `Expected net credit, got debit ${analysis.netDebitUsd}`);
  assert.equal(analysis.unboundedGain, false);
  assert.equal(analysis.unboundedLoss, false);
  assert.equal(analysis.breakevens.length, 2, `Expected 2 breakevens, got ${analysis.breakevens}`);
  assert.ok(analysis.breakevens[0] < cfg.spot && analysis.breakevens[1] > cfg.spot);
  // Wing width is 10 points ($1,000), so maxGain + |maxLoss| should equal $1,000
  const totalWidth = analysis.maxGainUsd + Math.abs(analysis.maxLossUsd);
  assert.ok(Math.abs(totalWidth - 1000) < 1.5, `Expected $1000 wing width, got ${totalWidth}`);
  // Short premium in the middle has positive theta and negative vega
  assert.ok(analysis.netGreeks.thetaUsd > 0, 'Iron Condor should have positive daily theta');
  assert.ok(analysis.netGreeks.vegaUsd < 0, 'Iron Condor should be short vega');
});

test('Bull Call Spread yields net debit, single breakeven, and positive delta', () => {
  const cfg = UNDERLYING_CONFIGS.NVDA;
  const legs = buildStrategyLegs('bull-call', 'NVDA');
  const analysis = analyzeMultiLegStrategy({
    spot: cfg.spot,
    dte: 30,
    ivPct: cfg.defaultIvPct,
    legs,
  });

  assert.ok(analysis.netDebitUsd > 0, 'Bull call spread should be a net debit');
  assert.equal(analysis.breakevens.length, 1);
  assert.ok(analysis.netGreeks.delta > 0, 'Bull call spread should have positive net delta');
  // Max loss equals net debit paid
  assert.ok(Math.abs(Math.abs(analysis.maxLossUsd) - analysis.netDebitUsd) < 1);
});

test('Payoff matrices have 9 spot rows x 5 columns and T+0 ATM base cell is ~0 P&L', () => {
  const cfg = UNDERLYING_CONFIGS.SPY;
  const legs = buildStrategyLegs('iron-butterfly', 'SPY');
  const analysis = analyzeMultiLegStrategy({
    spot: cfg.spot,
    dte: 30,
    ivPct: cfg.defaultIvPct,
    legs,
  });

  assert.equal(analysis.timeDecayMatrix.rows.length, 9);
  assert.equal(analysis.timeDecayMatrix.columns.length, 5);
  assert.equal(analysis.ivShockMatrix.rows.length, 9);
  assert.equal(analysis.ivShockMatrix.columns.length, 5);

  const atmTimeRow = analysis.timeDecayMatrix.rows.find((r) => r.isAtm);
  assert.ok(atmTimeRow);
  assert.ok(Math.abs(atmTimeRow.cells[0].pnlUsd) < 0.05, 'T+0 at ATM spot should be ~0 P&L');

  const atmIvRow = analysis.ivShockMatrix.rows.find((r) => r.isAtm);
  assert.ok(atmIvRow);
  assert.ok(Math.abs(atmIvRow.cells[2].pnlUsd) < 0.05, 'Base IV at ATM spot should be ~0 P&L');
  // Iron Butterfly is short vega: IV -6pt should be profitable, IV +6pt should lose money at ATM
  assert.ok(atmIvRow.cells[0].pnlUsd > 0, 'IV crush should benefit Iron Butterfly');
  assert.ok(atmIvRow.cells[4].pnlUsd < 0, 'IV spike should hurt Iron Butterfly');
});
