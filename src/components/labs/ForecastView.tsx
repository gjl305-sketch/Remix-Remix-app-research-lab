import React, { useState } from 'react';

const HORIZONS = {
  '30': {
    label: '+30 min (6 bars)',
    rmse: '0.34',
    mae: '0.26',
    coverage: '83.3%',
    dirAcc: '66.7%',
    medianPts: '460,118 540,114 640,104 780,96',
    realizedPts: '460,118 540,108 640,94 780,88',
    conePts: '460,118 540,98 640,78 780,58 780,152 640,144 540,136 460,118',
  },
  '60': {
    label: '+60 min (12 bars)',
    rmse: '0.41',
    mae: '0.31',
    coverage: '80.0%',
    dirAcc: '62.5%',
    medianPts: '460,118 540,110 640,98 780,82',
    realizedPts: '460,118 540,102 640,92 780,76',
    conePts: '460,118 540,92 640,68 780,44 780,164 640,150 540,140 460,118',
  },
  '150': {
    label: '+150 min (Close)',
    rmse: '0.58',
    mae: '0.44',
    coverage: '76.7%',
    dirAcc: '58.3%',
    medianPts: '460,118 540,120 640,112 780,106',
    realizedPts: '460,118 540,112 640,100 780,94',
    conePts: '460,118 540,86 640,56 780,34 780,186 640,168 540,148 460,118',
  },
} as const;

export const ForecastView: React.FC = () => {
  const [horizonKey, setHorizonKey] = useState<'30' | '60' | '150'>('30');
  const [showRealized, setShowRealized] = useState(true);
  const h = HORIZONS[horizonKey];

  return (
    <main className="flex-1 p-4 md:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1440px] w-full mx-auto">
      <section className="lg:col-span-8 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-headline text-[18px] text-on-surface">
              Observed Price vs. TimesFM Forecast Horizon
            </h2>
            <p className="text-[12px] text-muted">
              Solid line = Observed historical tape (through 13:30 ET) · Dashed = Predicted curve + 80% CI
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="fc-horizon" className="text-[11px] font-semibold text-muted">
              Horizon
            </label>
            <select
              id="fc-horizon"
              value={horizonKey}
              onChange={(e) => setHorizonKey(e.target.value as '30' | '60' | '150')}
              className="min-h-[40px] rounded bg-well border border-outline text-on-surface font-mono text-[12px] px-3"
            >
              <option value="30">+30 min (6 bars)</option>
              <option value="60">+60 min (12 bars)</option>
              <option value="150">+150 min (Close)</option>
            </select>
          </div>
        </div>

        <div className="bg-well border border-outline rounded-lg p-3 sm:p-4">
          <svg viewBox="0 0 800 250" className="w-full h-[240px]" role="img" aria-label="Observed price vs predicted forecast with uncertainty cone">
            <rect x={460} y={20} width={320} height={210} fill="var(--color-primary)" fillOpacity={0.05} />
            <line x1={460} y1={20} x2={460} y2={230} stroke="var(--color-primary-active)" strokeWidth={1.5} strokeDasharray="4,4" />
            <text x={320} y={34} fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10.5}>
              OBSERVED TAPE
            </text>
            <text x={472} y={34} fill="var(--color-primary-active)" fontFamily="JetBrains Mono" fontSize={10.5}>
              PREDICTED HORIZON ({h.label})
            </text>
            {/* 80% CI Cone */}
            <polygon fill="var(--color-primary)" fillOpacity={0.18} points={h.conePts} />
            {/* Observed */}
            <polyline fill="none" stroke="var(--color-desk-1)" strokeWidth={2.5} points="40,175 120,162 200,148 280,156 370,132 460,118" />
            {/* Predicted Median */}
            <polyline fill="none" stroke="var(--color-primary-active)" strokeWidth={2.5} strokeDasharray="6,4" points={h.medianPts} />
            {/* Realized Post-Hoc */}
            {showRealized && (
              <polyline fill="none" stroke="var(--color-positive)" strokeWidth={2} points={h.realizedPts} />
            )}
          </svg>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px] text-muted">
          <div className="flex flex-wrap items-center gap-4 font-semibold">
            <span className="text-desk-1">Observed Tape (Solid)</span>
            <span className="text-primary-active">Predicted Median + 80% CI (Dashed)</span>
            <label className="inline-flex items-center gap-1.5 text-positive cursor-pointer">
              <input
                type="checkbox"
                checked={showRealized}
                onChange={(e) => setShowRealized(e.target.checked)}
                className="w-4 h-4 rounded accent-primary"
              />
              <span>Realized Post-Hoc (Emerald)</span>
            </label>
          </div>
          <span className="font-mono text-[11px]">influences_execution: false</span>
        </div>
      </section>

      <aside className="lg:col-span-4 flex flex-col gap-3">
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-2">
          <span className="text-[11px] font-semibold text-muted tracking-wide">
            Forecast Error Metrics
          </span>
          <dl className="grid grid-cols-2 gap-y-2 text-[13px] pt-1 font-mono tabular-nums">
            <dt className="text-muted font-body">RMSE</dt>
            <dd className="text-on-surface text-right">{h.rmse}</dd>
            <dt className="text-muted font-body">MAE</dt>
            <dd className="text-on-surface text-right">{h.mae}</dd>
            <dt className="text-muted font-body">80% CI Coverage</dt>
            <dd className="text-positive text-right">{h.coverage}</dd>
            <dt className="text-muted font-body">Directional Acc</dt>
            <dd className="text-positive text-right">{h.dirAcc}</dd>
          </dl>
        </article>
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-2">
          <span className="text-[11px] font-semibold text-muted tracking-wide">Data Boundary</span>
          <p className="text-[13px] text-on-surface leading-relaxed">
            Predictions use only bars available at 13:30 ET. Realized emerald overlay is strictly post-hoc evaluation and never leaks into simulated decisions.
          </p>
        </article>
      </aside>
    </main>
  );
};
