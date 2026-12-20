import React, { useState } from 'react';
import { FORENSIC_CANDLES } from '../../data/fixtures';

export const ForensicView: React.FC = () => {
  const [symbol, setSymbol] = useState<'NVDA' | 'AAPL'>('NVDA');
  const candles = FORENSIC_CANDLES[symbol];
  const [selectedIdx, setSelectedIdx] = useState<number>(3);

  const selectedCandle = candles[selectedIdx] ?? candles[3];

  const minP = Math.min(...candles.map((c) => c.low)) - 0.6;
  const maxP = Math.max(...candles.map((c) => c.high)) + 0.6;
  const stopPrice = symbol === 'NVDA' ? 134.2 : 246.9;

  const yOf = (p: number) => 206 - ((p - minP) / (maxP - minP)) * 176;
  const xOf = (i: number) => 90 + i * 80;
  const rsiPts = candles.map((c, i) => `${xOf(i)},${(50 - ((c.rsi - 30) / 50) * 40).toFixed(1)}`).join(' ');

  return (
    <main className="flex-1 p-4 md:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 max-w-[1440px] w-full mx-auto">
      <section className="lg:col-span-8 flex flex-col gap-4">
        <article className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[18px] text-on-surface">
                {symbol} · 5m Candles &amp; Decision Overlays (Fri Dec 18)
              </h2>
              <p className="text-[12px] text-muted">
                Overlays: Entry (Emerald), Exit (Gold), Protection Stop (Crimson), Rejected Candidate (Amber)
              </p>
            </div>
            <div className="inline-flex bg-well border border-outline rounded p-0.5 gap-0.5">
              {(['NVDA', 'AAPL'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSymbol(s);
                    setSelectedIdx(3);
                  }}
                  className={`px-3 py-1.5 rounded font-mono text-[12px] cursor-pointer ${
                    symbol === s ? 'bg-surface text-primary-active' : 'text-muted hover:text-on-surface'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-well border border-outline rounded-lg p-3 sm:p-4 flex flex-col gap-3">
            <svg viewBox="0 0 800 240" className="w-full h-[220px] sm:h-[240px]" role="img" aria-label={`${symbol} candlestick chart`}>
              {[0.25, 0.5, 0.75].map((f) => {
                const p = minP + (maxP - minP) * f;
                const y = yOf(p);
                return (
                  <g key={f}>
                    <line x1={48} y1={y} x2={780} y2={y} stroke="var(--color-chart-grid)" strokeWidth={1} />
                    <text x={4} y={y + 4} fill="var(--color-chart-text)" fontFamily="JetBrains Mono" fontSize={10}>
                      ${p.toFixed(1)}
                    </text>
                  </g>
                );
              })}

              {/* Protection Stop */}
              {stopPrice > minP && (
                <>
                  <line
                    x1={48}
                    y1={yOf(stopPrice)}
                    x2={780}
                    y2={yOf(stopPrice)}
                    stroke="var(--color-negative)"
                    strokeWidth={1.5}
                    strokeDasharray="5,4"
                  />
                  <text x={54} y={yOf(stopPrice) - 5} fill="var(--color-negative)" fontFamily="JetBrains Mono" fontSize={10}>
                    Protection Stop ${stopPrice.toFixed(2)}
                  </text>
                </>
              )}

              {/* Candlesticks */}
              {candles.map((c, i) => {
                const x = xOf(i);
                const bullish = c.close >= c.open;
                const color = bullish ? 'var(--color-positive)' : 'var(--color-negative)';
                const bodyTop = yOf(Math.max(c.open, c.close));
                const bodyBot = yOf(Math.min(c.open, c.close));
                const bodyH = Math.max(4, bodyBot - bodyTop);
                const isSel = i === selectedIdx;
                return (
                  <g key={c.timeEt} onClick={() => setSelectedIdx(i)} className="cursor-pointer">
                    {isSel && (
                      <rect
                        x={x - 16}
                        y={20}
                        width={32}
                        height={196}
                        fill="var(--color-primary)"
                        fillOpacity={0.08}
                        rx={4}
                      />
                    )}
                    <line x1={x} y1={yOf(c.high)} x2={x} y2={yOf(c.low)} stroke={color} strokeWidth={2} />
                    <rect x={x - 9} y={bodyTop} width={18} height={bodyH} fill={color} rx={1} />
                    {c.marker === 'rejected' && (
                      <>
                        <circle cx={x} cy={yOf(c.low) + 12} r={6} fill="var(--color-canvas)" stroke="var(--color-warning)" strokeWidth={2.5} />
                        <text x={x} y={yOf(c.low) + 28} textAnchor="middle" fill="var(--color-warning)" fontFamily="JetBrains Mono" fontSize={10}>
                          {c.markerLabel}
                        </text>
                      </>
                    )}
                    {c.marker === 'entry' && (
                      <>
                        <polygon points={`${x},${yOf(c.low) + 6} ${x - 6},${yOf(c.low) + 18} ${x + 6},${yOf(c.low) + 18}`} fill="var(--color-positive)" />
                        <text x={x + 10} y={yOf(c.low) + 16} fill="var(--color-positive)" fontFamily="JetBrains Mono" fontSize={10}>
                          {c.markerLabel}
                        </text>
                      </>
                    )}
                    {c.marker === 'exit' && (
                      <>
                        <polygon points={`${x},${yOf(c.high) - 4} ${x - 6},${yOf(c.high) - 16} ${x + 6},${yOf(c.high) - 16}`} fill="var(--color-primary-active)" />
                        <text x={x - 4} y={yOf(c.high) - 20} textAnchor="end" fill="var(--color-primary-active)" fontFamily="JetBrains Mono" fontSize={10}>
                          {c.markerLabel}
                        </text>
                      </>
                    )}
                    <text x={x} y={232} textAnchor="middle" fill={isSel ? 'var(--color-primary-active)' : 'var(--color-chart-text)'} fontFamily="JetBrains Mono" fontSize={10}>
                      {c.timeEt}
                    </text>
                  </g>
                );
              })}
            </svg>

            {/* RSI Sub-Panel */}
            <div className="pt-2 border-t border-outline">
              <div className="flex items-center justify-between font-mono text-[11px] text-muted mb-1">
                <span>RSI (14) · {selectedCandle.timeEt} ET</span>
                <span className="tabular-nums text-on-surface">
                  {selectedCandle.rsi.toFixed(1)} ({selectedCandle.rsi >= 55 ? 'Neutral-Bullish' : 'Neutral'})
                </span>
              </div>
              <svg viewBox="0 0 800 56" className="w-full h-[54px]" role="img" aria-label="RSI 14 sub-indicator">
                <line x1={48} y1={14} x2={780} y2={14} stroke="var(--color-chart-axis)" strokeWidth={1} strokeDasharray="3,3" />
                <line x1={48} y1={42} x2={780} y2={42} stroke="var(--color-chart-axis)" strokeWidth={1} strokeDasharray="3,3" />
                <polyline fill="none" stroke="var(--color-primary)" strokeWidth={2} points={rsiPts} />
                <circle
                  cx={xOf(selectedIdx)}
                  cy={50 - ((selectedCandle.rsi - 30) / 50) * 40}
                  r={4}
                  fill="var(--color-primary-active)"
                />
              </svg>
            </div>
          </div>
        </article>
      </section>

      <aside className="lg:col-span-4 bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between border-b border-outline pb-2.5">
          <h2 className="font-headline text-[16px] text-on-surface">Decision Provenance</h2>
          <span className="font-mono text-[12px] text-warning">
            {symbol === 'NVDA' ? 'PKT-1042-D3' : 'PKT-1415-D1'}
          </span>
        </div>

        <details open className="bg-well border border-outline rounded-lg p-3">
          <summary className="text-[13px] font-semibold text-primary-active cursor-pointer">
            1. Selected Bar ({selectedCandle.timeEt} ET)
          </summary>
          <dl className="grid grid-cols-2 gap-y-1 text-[12px] pt-2 font-mono tabular-nums">
            <dt className="text-muted font-body">Open / Close</dt>
            <dd className="text-right">${selectedCandle.open.toFixed(2)} / ${selectedCandle.close.toFixed(2)}</dd>
            <dt className="text-muted font-body">High / Low</dt>
            <dd className="text-right">${selectedCandle.high.toFixed(2)} / ${selectedCandle.low.toFixed(2)}</dd>
            <dt className="text-muted font-body">RSI (14)</dt>
            <dd className="text-right text-primary">{selectedCandle.rsi.toFixed(1)}</dd>
          </dl>
        </details>

        <details open className="bg-well border border-outline rounded-lg p-3">
          <summary className="text-[13px] font-semibold text-positive cursor-pointer">
            2. Executed Entry &amp; Protection
          </summary>
          <dl className="grid grid-cols-2 gap-y-1 text-[12px] pt-2">
            <dt className="text-muted">Fill</dt>
            <dd className="font-mono text-right tabular-nums">
              {symbol === 'NVDA' ? '100 sh @ $136.40' : '200 sh @ $248.15'}
            </dd>
            <dt className="text-muted">Stop</dt>
            <dd className="font-mono text-negative text-right tabular-nums">
              ${stopPrice.toFixed(2)}
            </dd>
            <dt className="text-muted">Trail Exit</dt>
            <dd className="font-mono text-positive text-right tabular-nums">
              {symbol === 'NVDA' ? '$139.10 (+$270)' : '$251.55 (+$680)'}
            </dd>
          </dl>
        </details>

        <details className="bg-well border border-outline rounded-lg p-3">
          <summary className="text-[13px] font-semibold text-on-surface cursor-pointer">
            3. Raw Feature Snapshot (Immutable)
          </summary>
          <p className="font-mono text-[12px] text-muted pt-2 tabular-nums leading-relaxed">
            ATR14: {symbol === 'NVDA' ? '2.14' : '1.82'} · VWAP_dist: +0.38% · Vol_ratio: 1.65× · influences_execution: false
          </p>
        </details>
      </aside>
    </main>
  );
};
