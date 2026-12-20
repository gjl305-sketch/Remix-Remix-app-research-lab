import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWalkForwardComparison } from './walkForwardMetrics.ts';

test('buildWalkForwardComparison produces 4 folds, 5 equity points, and 78.4% aggregate WFE', () => {
  const summary = buildWalkForwardComparison(100000);

  assert.equal(summary.folds.length, 4);
  assert.equal(summary.equitySeries.length, 5);
  assert.equal(summary.totalOosNet, 9420);
  assert.equal(summary.totalIsNet, 12020);
  assert.equal(summary.aggregateEfficiencyPct, 78.4);
  assert.equal(summary.avgOosSharpe, 1.64);
  assert.equal(summary.equitySeries[0].oosEquity, 100000);
  assert.equal(summary.equitySeries[4].oosEquity, 109420);
  assert.equal(summary.equitySeries[4].alphaSpread, summary.totalAlphaVsSpy);
});
