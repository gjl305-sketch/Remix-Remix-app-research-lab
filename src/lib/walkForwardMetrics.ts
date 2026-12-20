import { WALK_FORWARD_FOLDS } from '../data/fixtures';

export interface WalkForwardFoldComparison {
  id: string;
  label: string;
  short: string;
  inSample: string;
  oosWindow: string;
  trades: number;
  isNet: number;
  oosNet: number;
  spyNet: number;
  efficiencyPct: number;
  alphaVsSpyUsd: number;
  isSharpe: number;
  oosSharpe: number;
  spySharpe: number;
  maxDd: number;
  status: 'Passed' | 'Desk 3 Gap';
}

export interface WalkForwardEquityPoint {
  id: string;
  label: string;
  windowLabel: string;
  oosEquity: number;
  isEquity: number;
  spyEquity: number;
  alphaSpread: number;
}

export interface WalkForwardSummary {
  folds: WalkForwardFoldComparison[];
  equitySeries: WalkForwardEquityPoint[];
  totalIsNet: number;
  totalOosNet: number;
  totalSpyNet: number;
  totalAlphaVsSpy: number;
  aggregateEfficiencyPct: number;
  avgOosSharpe: number;
  avgIsSharpe: number;
  worstMaxDd: number;
}

const BENCHMARK_SUPPLEMENTS: Record<
  string,
  { isNet: number; spyNet: number; isSharpe: number; spySharpe: number }
> = {
  'fold-1': { isNet: 2680, spyNet: 920, isSharpe: 1.94, spySharpe: 0.92 },
  'fold-2': { isNet: 2540, spyNet: 1150, isSharpe: 1.86, spySharpe: 1.04 },
  'fold-3': { isNet: 2640, spyNet: 680, isSharpe: 2.08, spySharpe: 0.78 },
  'fold-4': { isNet: 4160, spyNet: 1410, isSharpe: 2.24, spySharpe: 1.12 },
};

export function buildWalkForwardComparison(initialCapital = 100000): WalkForwardSummary {
  const folds: WalkForwardFoldComparison[] = WALK_FORWARD_FOLDS.map((f) => {
    const sup = BENCHMARK_SUPPLEMENTS[f.id] ?? {
      isNet: Math.round(f.oosNet * 1.28),
      spyNet: Math.round(f.oosNet * 0.45),
      isSharpe: Number((f.sharpe + 0.35).toFixed(2)),
      spySharpe: 0.95,
    };
    const efficiencyPct = Number(((f.oosNet / Math.max(1, sup.isNet)) * 100).toFixed(1));
    return {
      id: f.id,
      label: f.label,
      short: f.short,
      inSample: f.inSample,
      oosWindow: f.oosWindow,
      trades: f.trades,
      isNet: sup.isNet,
      oosNet: f.oosNet,
      spyNet: sup.spyNet,
      efficiencyPct,
      alphaVsSpyUsd: f.oosNet - sup.spyNet,
      isSharpe: sup.isSharpe,
      oosSharpe: f.sharpe,
      spySharpe: sup.spySharpe,
      maxDd: f.maxDd,
      status: f.status,
    };
  });

  let oosEquity = initialCapital;
  let isEquity = initialCapital;
  let spyEquity = initialCapital;

  const equitySeries: WalkForwardEquityPoint[] = [
    {
      id: 'start',
      label: 'Start',
      windowLabel: 'Baseline Capital',
      oosEquity,
      isEquity,
      spyEquity,
      alphaSpread: 0,
    },
  ];

  for (const fold of folds) {
    oosEquity += fold.oosNet;
    isEquity += fold.isNet;
    spyEquity += fold.spyNet;
    equitySeries.push({
      id: fold.id,
      label: fold.label,
      windowLabel: fold.oosWindow,
      oosEquity,
      isEquity,
      spyEquity,
      alphaSpread: oosEquity - spyEquity,
    });
  }

  const totalIsNet = folds.reduce((sum, f) => sum + f.isNet, 0);
  const totalOosNet = folds.reduce((sum, f) => sum + f.oosNet, 0);
  const totalSpyNet = folds.reduce((sum, f) => sum + f.spyNet, 0);
  const aggregateEfficiencyPct = Number(((totalOosNet / Math.max(1, totalIsNet)) * 100).toFixed(1));
  const avgOosSharpe = Number(
    (folds.reduce((sum, f) => sum + f.oosSharpe, 0) / Math.max(1, folds.length)).toFixed(2),
  );
  const avgIsSharpe = Number(
    (folds.reduce((sum, f) => sum + f.isSharpe, 0) / Math.max(1, folds.length)).toFixed(2),
  );
  const worstMaxDd = Math.min(...folds.map((f) => f.maxDd));

  return {
    folds,
    equitySeries,
    totalIsNet,
    totalOosNet,
    totalSpyNet,
    totalAlphaVsSpy: totalOosNet - totalSpyNet,
    aggregateEfficiencyPct,
    avgOosSharpe,
    avgIsSharpe,
    worstMaxDd,
  };
}
