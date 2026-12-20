import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextOccurrences,
  computePreflight,
  evaluatePairedExperienceStudy,
  evaluatePortfolioActionReward,
  redactSensitiveText,
  resolveDeskScope,
  runScenarioStressEngine,
  sanitizeCsvCell,
  escapeHtml,
} from './backtestEngine';

test('desk scope resolution enforces authoritative allowlist and rejects aliases', () => {
  const valid = resolveDeskScope(['alpaca-3', 'alpaca-1', 'alpaca-2']);
  assert.equal(valid.ok, true);
  // Numeric ordering preserved
  assert.deepEqual(
    valid.desks.map((d) => d.desk_id),
    ['alpaca-1', 'alpaca-2', 'alpaca-3']
  );

  // Agent aliases must never pass as brokerage desks
  const hermes = resolveDeskScope(['hermes']);
  assert.equal(hermes.ok, false);
  assert.equal(hermes.code, 'invalid_scope');

  const fibo = resolveDeskScope(['fibo']);
  assert.equal(fibo.ok, false);
  assert.equal(fibo.code, 'invalid_scope');

  // Unrecognized ID must be rejected, never silently defaulted to Desk 1
  const unknown = resolveDeskScope(['alpaca-99']);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, 'forbidden');
});

test('preflight validates future dates, options refusal, paid budget gate, and manifest determinism', () => {
  const req = {
    mode: 'agent_simulation',
    desk_ids: ['alpaca-1', 'alpaca-2', 'alpaca-3'],
    session: { start: '2026-12-18', end: '2026-12-18', timezone: 'America/New_York' },
    capital: { basis: 'equal' as const, amount_usd: 10000 },
    lessons: 'paired' as const,
    seed: 42,
    budget: { max_runtime_seconds: 1800, max_model_calls: 1200, max_paid_usd: 0 },
  };
  const p1 = computePreflight(req);
  const p2 = computePreflight({ ...req, desk_ids: ['alpaca-3', 'alpaca-1', 'alpaca-2'] });
  assert.equal(p1.eligible, true);
  assert.equal(p1.manifest_digest, p2.manifest_digest);
  assert.equal(p1.evidence_class, 'backtest');
  assert.equal(p1.influences_execution, false);
  assert.ok(p1.warnings.some((w) => w.includes('Desk 3')));

  // Future date rejected
  const future = computePreflight({
    ...req,
    session: { start: '2026-12-22', end: '2026-12-22' },
  });
  assert.equal(future.eligible, false);
  assert.equal(future.code, 'invalid_scope');

  // Options mode explicitly unavailable
  const opts = computePreflight({ ...req, mode: 'options' });
  assert.equal(opts.eligible, false);
  assert.equal(opts.code, 'mode_unavailable');

  // Zero paid budget refuses paid model routing
  const paid = computePreflight({ ...req, model: 'paid-frontier-v1' });
  assert.equal(paid.eligible, false);
  assert.equal(paid.code, 'budget_exceeded');

  // Recorded fills ignores custom symbols box
  const fills = computePreflight({ ...req, mode: 'recorded_fills', symbols: 'NVDA, AAPL' });
  assert.equal(fills.eligible, true);
  assert.equal(fills.normalized_request.symbols_applied, null);
});

test('TensorTrade reward accounting handles flat cash, holding, round-trip fee once, reject, and missing quote', () => {
  // Flat cash in rising market -> zero market exposure (never short!)
  const flatRising = evaluatePortfolioActionReward({
    action: 'flat',
    startingCashUsd: 10000,
    startingShares: 0,
    decisionPrice: 100,
    terminalPrice: 120,
    feeBpsPerSide: 5,
    slippageBps: 5,
  });
  assert.equal(flatRising.status, 'scored');
  assert.equal(flatRising.netRewardUsd, 0);
  assert.equal(flatRising.exposureUsd, 0);

  // Flat cash in falling market -> zero market exposure
  const flatFalling = evaluatePortfolioActionReward({
    action: 'flat',
    startingCashUsd: 10000,
    startingShares: 0,
    decisionPrice: 100,
    terminalPrice: 80,
    feeBpsPerSide: 5,
    slippageBps: 5,
  });
  assert.equal(flatFalling.netRewardUsd, 0);

  // Holding an existing position preserves exposure with zero new fees
  const holdPos = evaluatePortfolioActionReward({
    action: 'hold',
    startingCashUsd: 5000,
    startingShares: 50,
    decisionPrice: 100,
    terminalPrice: 104,
    feeBpsPerSide: 5,
    slippageBps: 5,
  });
  assert.equal(holdPos.feesUsd, 0);
  assert.equal(holdPos.netRewardUsd, 200);

  // Round trip buy then exit deducts fees once per leg (no double subtraction)
  const buyLeg = evaluatePortfolioActionReward({
    action: 'buy',
    startingCashUsd: 10000,
    startingShares: 0,
    decisionPrice: 100,
    terminalPrice: 100,
    orderQty: 10,
    feeBpsPerSide: 10, // 0.1% -> $1 fee on $1000
    slippageBps: 0,
  });
  assert.equal(buyLeg.feesUsd, 1);
  assert.equal(buyLeg.netRewardUsd, -1);

  // Rejected order touches nothing
  const rejected = evaluatePortfolioActionReward({
    action: 'reject',
    startingCashUsd: 10000,
    startingShares: 0,
    decisionPrice: 100,
    terminalPrice: 110,
    orderQty: 20,
    feeBpsPerSide: 10,
    slippageBps: 5,
  });
  assert.equal(rejected.endingShares, 0);
  assert.equal(rejected.feesUsd, 0);
  assert.equal(rejected.netRewardUsd, 0);

  // Missing terminal quote while holding -> unknown (never 0)
  const missingQuote = evaluatePortfolioActionReward({
    action: 'hold',
    startingCashUsd: 5000,
    startingShares: 50,
    decisionPrice: 100,
    terminalPrice: null,
    feeBpsPerSide: 5,
    slippageBps: 5,
  });
  assert.equal(missingQuote.status, 'unknown');
  assert.equal(missingQuote.netRewardUsd, null);
});

test('experience learning paired study rejects mismatches and returns unknown when no scored outcomes exist', () => {
  // Deliberately balanced pair with no outcomes -> economic result must remain unknown
  const balancedNoOutcomes = evaluatePairedExperienceStudy([
    {
      pairId: 'p1',
      deskId: 'alpaca-1',
      packetId: 'pkt-100',
      modelRouteOff: 'local-v4',
      modelRouteOn: 'local-v4',
      decisionTimeEt: '10:15',
      actionOff: 'buy',
      actionOn: 'buy',
      outcomeOffUsd: null,
      outcomeOnUsd: null,
    },
  ]);
  assert.equal(balancedNoOutcomes.validPairs, 1);
  assert.equal(balancedNoOutcomes.scoredPairs, 0);
  assert.equal(balancedNoOutcomes.economicResultStatus, 'unknown');
  assert.equal(balancedNoOutcomes.netDeltaUsd, null);

  // Excludes duplicate packet IDs and mismatched model routes
  const mixed = evaluatePairedExperienceStudy([
    {
      pairId: 'p1',
      deskId: 'alpaca-1',
      packetId: 'pkt-1',
      modelRouteOff: 'local-v4',
      modelRouteOn: 'local-v4',
      decisionTimeEt: '10:00',
      actionOff: 'buy',
      actionOn: 'flat',
      outcomeOffUsd: -50,
      outcomeOnUsd: 0,
    },
    {
      pairId: 'p2-dup',
      deskId: 'alpaca-1',
      packetId: 'pkt-1',
      modelRouteOff: 'local-v4',
      modelRouteOn: 'local-v4',
      decisionTimeEt: '10:00',
      actionOff: 'buy',
      actionOn: 'flat',
      outcomeOffUsd: -50,
      outcomeOnUsd: 0,
    },
    {
      pairId: 'p3-mismatch',
      deskId: 'alpaca-2',
      packetId: 'pkt-2',
      modelRouteOff: 'local-v4',
      modelRouteOn: 'fallback-v3',
      decisionTimeEt: '10:05',
      actionOff: 'buy',
      actionOn: 'buy',
      outcomeOffUsd: 20,
      outcomeOnUsd: 25,
    },
  ]);
  assert.equal(mixed.scoredPairs, 1);
  assert.equal(mixed.changedDecision, 1);
  assert.equal(mixed.betterOutcome, 1);
  assert.equal(mixed.netDeltaUsd, 50);
  assert.equal(mixed.exclusions.length, 2);
});

test('scenario stress engine is seed-reproducible, handles zero volatility, cost widening, and insufficient samples', () => {
  const baseCfg = {
    seed: 42,
    paths: 300,
    horizonDays: 15,
    widerSpreadBps: 0,
    openingGapPct: 0,
    correlatedDeclinePct: 0,
    costStressMultiplier: 1,
    lossThresholdPct: -5,
  };
  const runA = runScenarioStressEngine(baseCfg);
  const runB = runScenarioStressEngine(baseCfg);
  assert.equal(runA.status, 'ok');
  assert.equal(runA.p50ReturnPct, runB.p50ReturnPct);
  assert.equal(runA.p5ReturnPct, runB.p5ReturnPct);

  // Widening costs reduces median terminal return
  const stressed = runScenarioStressEngine({
    ...baseCfg,
    widerSpreadBps: 25,
    costStressMultiplier: 3,
    correlatedDeclinePct: 5,
  });
  assert.ok((stressed.p50ReturnPct ?? 0) < (runA.p50ReturnPct ?? 0));

  // Zero-volatility constant-price case
  const zeros = Array(10).fill(0);
  const flat = runScenarioStressEngine({
    ...baseCfg,
    historicalDailyReturnsByDesk: [zeros, zeros, zeros],
  });
  assert.equal(flat.status, 'ok');
  assert.equal(flat.p5ReturnPct, 0);
  assert.equal(flat.p50ReturnPct, 0);
  assert.equal(flat.p95ReturnPct, 0);

  // Insufficient sessions rejected honestly
  const tiny = runScenarioStressEngine({
    ...baseCfg,
    historicalDailyReturnsByDesk: [[0.01, -0.01], [0.01, -0.01], [0.01, -0.01]],
  });
  assert.equal(tiny.status, 'insufficient_evidence');
  assert.equal(tiny.p50ReturnPct, null);
});

test('export sanitization neutralizes CSV formulas, escapes HTML, and redacts credentials', () => {
  assert.equal(sanitizeCsvCell('=CMD|"/C calc"!A0'), `"'=CMD|""/C calc""!A0"`);
  assert.equal(sanitizeCsvCell('+1+1'), `"'+1+1"`);
  assert.equal(sanitizeCsvCell('-2+3'), `"'-2+3"`);
  assert.equal(sanitizeCsvCell('@SUM(A1:A5)'), `"'@SUM(A1:A5)"`);
  assert.equal(sanitizeCsvCell('NVDA'), `"NVDA"`);

  assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(
    redactSensitiveText('Account acct1-alpaca token Bearer abc.def.ghi'),
    'Account [REDACTED-ACCOUNT] token Bearer [REDACTED]'
  );
});

test('schedule next-3 occurrence calculator computes Sunday America/Chicago occurrences', () => {
  const occ = computeNextOccurrences(
    { dayOfWeek: 0, hour: 10, minute: 0, timezone: 'America/Chicago', recurring: true },
    '2026-12-20T01:00:00Z',
    3
  );
  assert.equal(occ.length, 3);
  assert.ok(occ.every((o) => o.startsWith('Sun ') && o.includes('10:00')));
});
