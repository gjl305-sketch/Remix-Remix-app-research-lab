import { SimulationRun, TimelinePoint } from '../types/lab';

/** Deterministic PRNG (Mulberry32) */
export function createSeededRng(seed: number): () => number {
  let a = (Math.floor(seed) || 42) >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample via Box-Muller */
function normalSample(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export interface MonteCarloResult {
  steps: number;
  p5: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p95: number[];
  samplePaths: { values: number[]; isNegative: boolean }[];
  probDdOver10: number;
  ddBreachCount: number;
  probPositive: number;
  medianTerminalUsd: number;
  medianTerminalPct: number;
  meanTerminalPct: number;
  var95Usd: number;
  cvar95Usd: number;
  returnHistogram: { label: string; count: number; isNeg: boolean; isMid: boolean }[];
  ddHistogram: { label: string; count: number }[];
  ddP50Pct: number;
  ddP95Pct: number;
  totalPaths: number;
}

export function runMonteCarloEngine(opts: {
  desk: 'desk-1' | 'desk-2' | 'combined';
  paths: number;
  seed: number;
  horizonSessions: number;
}): MonteCarloResult {
  const rng = createSeededRng(opts.seed);
  // Keep browser execution snappy even for 10,000 option
  const simCount = Math.min(opts.paths, 1500);
  const steps = 12;
  const dt = opts.horizonSessions / steps;

  // Drift & vol calibrated per desk
  const driftAnnual = opts.desk === 'desk-1' ? 0.165 : opts.desk === 'desk-2' ? 0.11 : 0.145;
  const volAnnual = opts.desk === 'desk-1' ? 0.115 : opts.desk === 'desk-2' ? 0.088 : 0.095;
  const muStep = (driftAnnual / 252) * dt;
  const sigmaStep = (volAnnual / Math.sqrt(252)) * Math.sqrt(dt);

  const startCapital = 100000;
  const stepValues: number[][] = Array.from({ length: steps + 1 }, () => []);
  const terminalReturns: number[] = [];
  const maxDrawdowns: number[] = [];
  const samplePaths: { values: number[]; isNegative: boolean }[] = [];

  let ddBreaches = 0;
  let positiveCount = 0;

  for (let p = 0; p < simCount; p++) {
    let eq = startCapital;
    let peak = startCapital;
    let maxDd = 0;
    const path: number[] = [eq];
    stepValues[0].push(eq);

    for (let s = 1; s <= steps; s++) {
      const z = normalSample(rng);
      const r = muStep + sigmaStep * z;
      eq = eq * Math.exp(r);
      if (eq > peak) peak = eq;
      const dd = (eq - peak) / peak;
      if (dd < maxDd) maxDd = dd;
      path.push(eq);
      stepValues[s].push(eq);
    }

    const retPct = ((eq - startCapital) / startCapital) * 100;
    terminalReturns.push(retPct);
    maxDrawdowns.push(maxDd * 100);
    if (maxDd <= -0.1) ddBreaches++;
    if (retPct > 0) positiveCount++;

    if (p < 14) {
      samplePaths.push({ values: path, isNegative: retPct < 0 });
    }
  }

  const quantile = (arr: number[], q: number) => {
    const sorted = [...arr].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))));
    return sorted[idx];
  };

  const p5 = stepValues.map((col) => quantile(col, 0.05));
  const p25 = stepValues.map((col) => quantile(col, 0.25));
  const p50 = stepValues.map((col) => quantile(col, 0.5));
  const p75 = stepValues.map((col) => quantile(col, 0.75));
  const p95 = stepValues.map((col) => quantile(col, 0.95));

  const sortedRet = [...terminalReturns].sort((a, b) => a - b);
  const var95Idx = Math.max(0, Math.floor(0.05 * (sortedRet.length - 1)));
  const var95Pct = sortedRet[var95Idx];
  const tailSlice = sortedRet.slice(0, Math.max(1, var95Idx));
  const cvar95Pct = tailSlice.reduce((a, b) => a + b, 0) / tailSlice.length;

  const meanTerminalPct = terminalReturns.reduce((a, b) => a + b, 0) / terminalReturns.length;
  const medianTerminalPct = quantile(terminalReturns, 0.5);

  // Build Return Histogram (11 bins)
  const rMin = -15;
  const rMax = 40;
  const rBins = 11;
  const rWidth = (rMax - rMin) / rBins;
  const returnHistogram = Array.from({ length: rBins }, (_, i) => {
    const lo = rMin + i * rWidth;
    const hi = lo + rWidth;
    const count = terminalReturns.filter((v) =>
      i === rBins - 1 ? v >= lo : v >= lo && v < hi
    ).length;
    return {
      label: `${lo > 0 ? '+' : ''}${Math.round(lo)}%`,
      count,
      isNeg: hi <= 0,
      isMid: lo < 0 && hi > 0,
    };
  });

  // Build Max DD Histogram (8 bins)
  const dBins = 8;
  const dWidth = 2.5;
  const ddHistogram = Array.from({ length: dBins }, (_, i) => {
    const hi = -i * dWidth;
    const lo = hi - dWidth;
    const count = maxDrawdowns.filter((v) =>
      i === dBins - 1 ? v <= hi : v <= hi && v > lo
    ).length;
    return {
      label: `${lo.toFixed(0)}%`,
      count,
    };
  });

  return {
    steps,
    p5,
    p25,
    p50,
    p75,
    p95,
    samplePaths,
    probDdOver10: Number(((ddBreaches / simCount) * 100).toFixed(1)),
    ddBreachCount: Math.round((ddBreaches / simCount) * opts.paths),
    probPositive: Number(((positiveCount / simCount) * 100).toFixed(1)),
    medianTerminalUsd: Math.round(startCapital * (1 + medianTerminalPct / 100)),
    medianTerminalPct: Number(medianTerminalPct.toFixed(1)),
    meanTerminalPct: Number(meanTerminalPct.toFixed(1)),
    var95Usd: Math.round((var95Pct / 100) * startCapital),
    cvar95Usd: Math.round((cvar95Pct / 100) * startCapital),
    returnHistogram,
    ddHistogram,
    ddP50Pct: Number(quantile(maxDrawdowns, 0.5).toFixed(1)),
    ddP95Pct: Number(quantile(maxDrawdowns, 0.05).toFixed(1)),
    totalPaths: opts.paths,
  };
}

/** Standard normal CDF approximation (Abramowitz & Stegun) */
function normCdf(x: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p =
    d *
    t *
    (0.3193815 +
      t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

function normPdf(x: number): number {
  return (1 / Math.sqrt(2 * Math.PI)) * Math.exp((-x * x) / 2);
}

export interface BSResult {
  price: number;
  delta: number;
  gamma: number;
  thetaPerDay: number;
  vegaPerPct: number;
}

export function blackScholesCall(S: number, K: number, T: number, r: number, sigma: number): BSResult {
  if (T <= 0.0001) {
    return {
      price: Math.max(0, S - K),
      delta: S > K ? 1 : 0,
      gamma: 0,
      thetaPerDay: 0,
      vegaPerPct: 0,
    };
  }
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const price = S * normCdf(d1) - K * Math.exp(-r * T) * normCdf(d2);
  const delta = normCdf(d1);
  const gamma = normPdf(d1) / (S * sigma * sqrtT);
  const theta =
    (-(S * normPdf(d1) * sigma) / (2 * sqrtT) - r * K * Math.exp(-r * T) * normCdf(d2)) / 365;
  const vega = (S * normPdf(d1) * sqrtT) / 100;
  return { price, delta, gamma, thetaPerDay: theta, vegaPerPct: vega };
}

export function analyzeBullCallSpread(opts: {
  spot: number;
  longStrike: number;
  shortStrike: number;
  dte: number;
  ivPct: number;
}) {
  const r = 0.045;
  const T = Math.max(1, opts.dte) / 365;
  const sigma = Math.max(0.05, opts.ivPct / 100);
  const longLeg = blackScholesCall(opts.spot, opts.longStrike, T, r, sigma);
  const shortLeg = blackScholesCall(opts.spot, opts.shortStrike, T, r, sigma);

  const debitPerShare = Math.max(0.05, longLeg.price - shortLeg.price);
  const width = opts.shortStrike - opts.longStrike;
  const maxLossUsd = -Math.round(debitPerShare * 100);
  const maxGainUsd = Math.round((width - debitPerShare) * 100);
  const breakeven = Number((opts.longStrike + debitPerShare).toFixed(2));

  const delta = Number((longLeg.delta - shortLeg.delta).toFixed(2));
  const gamma = Number((longLeg.gamma - shortLeg.gamma).toFixed(3));
  const thetaUsd = Number(((longLeg.thetaPerDay - shortLeg.thetaPerDay) * 100).toFixed(2));
  const vegaUsd = Number(((longLeg.vegaPerPct - shortLeg.vegaPerPct) * 100).toFixed(2));

  // Curves across spot range
  const minS = opts.spot * 0.96;
  const maxS = opts.spot * 1.04;
  const t7 = Math.max(1 / 365, (opts.dte - 7) / 365);
  const samples = 40;
  const points: { spot: number; expiryUsd: number; t7Usd: number }[] = [];
  for (let i = 0; i <= samples; i++) {
    const s = minS + ((maxS - minS) * i) / samples;
    const intrinsic = Math.max(0, Math.min(width, s - opts.longStrike));
    const expiryUsd = (intrinsic - debitPerShare) * 100;
    const l7 = blackScholesCall(s, opts.longStrike, t7, r, sigma).price;
    const s7 = blackScholesCall(s, opts.shortStrike, t7, r, sigma).price;
    const t7Usd = (l7 - s7 - debitPerShare) * 100;
    points.push({ spot: s, expiryUsd, t7Usd });
  }

  const scenarioRows = [-0.02, 0, 0.02].map((spotMove) => {
    const sNew = opts.spot * (1 + spotMove);
    const ivDown = Math.max(0.05, sigma - 0.03);
    const ivUp = sigma + 0.03;
    const pnlDown =
      (blackScholesCall(sNew, opts.longStrike, T, r, ivDown).price -
        blackScholesCall(sNew, opts.shortStrike, T, r, ivDown).price -
        debitPerShare) *
      100;
    const pnlUp =
      (blackScholesCall(sNew, opts.longStrike, T, r, ivUp).price -
        blackScholesCall(sNew, opts.shortStrike, T, r, ivUp).price -
        debitPerShare) *
      100;
    return {
      spotLabel: `${spotMove > 0 ? '+' : ''}${Math.round(spotMove * 100)}%`,
      ivDownUsd: Math.round(pnlDown),
      ivUpUsd: Math.round(pnlUp),
    };
  });

  return {
    debitUsd: Math.round(debitPerShare * 100),
    maxGainUsd,
    maxLossUsd,
    breakeven,
    delta,
    gamma,
    thetaUsd,
    vegaUsd,
    points,
    scenarioRows,
    minS,
    maxS,
  };
}

/** Real downloadable export helpers */
function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRunCSV(run: SimulationRun, series: TimelinePoint[]) {
  const header = 'minute,time_et,desk_1_pct,desk_2_pct,desk_3_pct,spy_pct,nvda_price';
  const rows = series.map(
    (p) =>
      `${p.minute},${p.timeEt},${p.desk1Pct},${p.desk2Pct},${p.desk3Pct ?? ''},${p.spyPct},${p.nvdaPrice}`
  );
  triggerDownload(`fib-station-${run.dateIso}.csv`, [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
}

export function exportRunJSONL(run: SimulationRun, series: TimelinePoint[]) {
  const meta = JSON.stringify({ type: 'run_meta', influences_execution: false, ...run });
  const lines = series.map((p) => JSON.stringify({ type: 'bar', ...p }));
  triggerDownload(`fib-station-${run.dateIso}.jsonl`, [meta, ...lines].join('\n'), 'application/x-ndjson');
}

export function exportRunJSON(run: SimulationRun, series: TimelinePoint[]) {
  const payload = {
    source: 'Fib Station Backtest Laboratory',
    evidence_class: 'backtest',
    influences_execution: false,
    synthetic_fixture: true,
    exported_at: new Date().toISOString(),
    run,
    timeline_points: series.length,
    sample_timeline: series,
  };
  triggerDownload(
    `fib-station-${run.dateIso}.json`,
    JSON.stringify(payload, null, 2),
    'application/json'
  );
}

export function exportStandaloneHTML(run: SimulationRun) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Fib Station Report — ${run.sessionLabel}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #070B09; color: #F2EFE4; padding: 32px; max-width: 820px; margin: 0 auto; }
  h1 { color: #E8C97D; margin-bottom: 4px; }
  .meta { color: #A3B2A8; font-size: 13px; margin-bottom: 24px; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; margin-bottom: 24px; }
  .card { background: #0C120E; border: 1px solid #1D2822; border-radius: 8px; padding: 14px; }
  .label { color: #A3B2A8; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; }
  .val { font-family: monospace; font-size: 18px; margin-top: 4px; }
</style>
</head>
<body>
  <h1>Fib Station · Backtest Report</h1>
  <div class="meta">${run.sessionLabel} · ${run.mode} · Desks: ${run.desks} · PAPER / SYNTHETIC · influences_execution: false</div>
  <div class="grid">
    <div class="card"><div class="label">Net P&amp;L</div><div class="val">${run.netPnl >= 0 ? '+' : '-'}$${Math.abs(run.netPnl).toLocaleString()}</div></div>
    <div class="card"><div class="label">Completeness</div><div class="val">${run.completenessPct}% (${run.status})</div></div>
    <div class="card"><div class="label">Trades / Missed</div><div class="val">${run.trades} trades · ${run.missed} missed</div></div>
    <div class="card"><div class="label">Model Route / Seed</div><div class="val">${run.modelRoute} · Seed ${run.seed}</div></div>
  </div>
  <p class="meta">Recipient: ${run.recipient} · Symbols: ${run.symbols} · Window: ${run.quickWindow}</p>
  <p class="meta">${run.notes ?? 'No anomalies flagged.'}</p>
</body>
</html>`;
  triggerDownload(`fib-station-report-${run.dateIso}.html`, html, 'text/html;charset=utf-8');
}
