import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRiskHoverMetrics,
  clientXToSvgX,
  computeTooltipPlacement,
  findNearestReplayPoint,
  findNearestUniformIndex,
  formatExactReplayTimestamp,
} from './chartCrosshair';
import { PORTFOLIO_RISK_DATA, REPLAY_EVENTS, TIMELINE_SERIES } from '../data/fixtures';

test('clientXToSvgX maps pointer pixels accurately and clamps out-of-bounds', () => {
  assert.equal(clientXToSvgX(100, 100, 400, 800), 0);
  assert.equal(clientXToSvgX(300, 100, 400, 800), 400);
  assert.equal(clientXToSvgX(500, 100, 400, 800), 800);
  assert.equal(clientXToSvgX(50, 100, 400, 800), 0);
  assert.equal(clientXToSvgX(600, 100, 400, 800), 800);
});

test('findNearestReplayPoint snaps to nearest 5m point and detects Desk 3 gap and nearby events', () => {
  // Midpoint of full 0..390 session is minute 195
  const midHit = findNearestReplayPoint(48 + (800 - 48 - 20) * 0.5, 48, 20, 800, 0, 390, TIMELINE_SERIES, REPLAY_EVENTS);
  assert.ok(midHit);
  assert.equal(midHit.minute, 195);
  assert.equal(midHit.point.timeEt, '12:45');

  // Inside Desk 3 22m gap (13:15 ET = minute 225)
  const gapRatio = 225 / 390;
  const gapSvgX = 48 + (800 - 48 - 20) * gapRatio;
  const gapHit = findNearestReplayPoint(gapSvgX, 48, 20, 800, 0, 390, TIMELINE_SERIES, REPLAY_EVENTS);
  assert.ok(gapHit);
  assert.equal(gapHit.minute, 225);
  assert.equal(gapHit.point.desk3Pct, null);
  assert.equal(gapHit.matchedEvent?.id, 'evt-4');
});

test('findNearestReplayPoint respects 2x zoom window bounds', () => {
  const winMin = 100;
  const winMax = 295;
  const visible = TIMELINE_SERIES.filter((p) => p.minute >= winMin - 5 && p.minute <= winMax + 5);
  // Left edge of plot should snap to minute 100
  const leftHit = findNearestReplayPoint(48, 48, 20, 800, winMin, winMax, visible, REPLAY_EVENTS);
  assert.ok(leftHit);
  assert.equal(leftHit.minute, 100);
  // Right edge of plot should snap to minute 295
  const rightHit = findNearestReplayPoint(780, 48, 20, 800, winMin, winMax, visible, REPLAY_EVENTS);
  assert.ok(rightHit);
  assert.equal(rightHit.minute, 295);
});

test('formatExactReplayTimestamp uses event seconds when near an event and :00 ET otherwise', () => {
  const evt2 = REPLAY_EVENTS.find((e) => e.id === 'evt-2')!;
  assert.equal(
    formatExactReplayTimestamp(70, 'Fri Dec 18, 2026', evt2),
    'Fri Dec 18 · 10:42:15 ET'
  );
  assert.equal(
    formatExactReplayTimestamp(150, 'Fri Dec 18, 2026', null),
    'Fri Dec 18 · 12:00:00 ET'
  );
});

test('findNearestUniformIndex snaps cleanly across Portfolio Risk range indices', () => {
  assert.equal(findNearestUniformIndex(46, 46, 20, 640, 8), 0);
  assert.equal(findNearestUniformIndex(620, 46, 20, 640, 8), 7);
  const midX = 46 + (640 - 46 - 20) * (3 / 7);
  assert.equal(findNearestUniformIndex(midX, 46, 20, 640, 8), 3);
});

test('buildRiskHoverMetrics computes exact timestamp, scaled USD, period delta, and breach status', () => {
  const data1M = PORTFOLIO_RISK_DATA['1M'];
  // Index 2 is Nov 28 with ddPoints[2] === -2.42 (breaches -2.0 threshold)
  const breachMetrics = buildRiskHoverMetrics('1M', 2, data1M, -2.0);
  assert.equal(breachMetrics.exactTimestamp, 'Sat Nov 28, 2026 · 16:00 ET');
  assert.equal(breachMetrics.equityIndex, 100.9);
  assert.equal(breachMetrics.cumulativeReturnPct, 0.9);
  assert.equal(breachMetrics.drawdownPct, -2.42);
  assert.equal(breachMetrics.isBreach, true);
  assert.equal(breachMetrics.limitGapPct, -0.42);

  // Final index should match data.netUsd exactly
  const finalMetrics = buildRiskHoverMetrics('1M', data1M.equityPoints.length - 1, data1M, -2.0);
  assert.equal(finalMetrics.cumulativeUsd, data1M.netUsd);
  assert.equal(finalMetrics.isBreach, false);
  assert.equal(finalMetrics.limitGapPct, 2.0);
});

test('computeTooltipPlacement flips left near right edge and clamps vertically', () => {
  const rightSide = computeTooltipPlacement(120, 100, 600, 260, 220, 140);
  assert.equal(rightSide.side, 'right');
  assert.equal(rightSide.leftPx, 134);

  const leftSide = computeTooltipPlacement(520, 240, 600, 260, 220, 140);
  assert.equal(leftSide.side, 'left');
  assert.ok(leftSide.leftPx + 220 <= 600 - 8);
  assert.ok(leftSide.topPx + 140 <= 260 - 8);
});
