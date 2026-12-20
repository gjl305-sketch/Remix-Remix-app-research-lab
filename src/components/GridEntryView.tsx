import React, { useState } from 'react';
import {
  GripVertical,
  ChevronsDownUp,
  ChevronsUpDown,
  AlertTriangle,
  LayoutGrid,
  FlaskConical,
  Menu,
  ArrowUpDown,
  Sun,
  Waves,
  Moon,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { DESKS } from '../data/fixtures';
import { CapabilityState, LabView, SimulationRun, ThemeVariant } from '../types/lab';

interface GridEntryViewProps {
  latestRun: SimulationRun;
  capabilityState: CapabilityState;
  capabilityLoading: boolean;
  onRetryCapability: () => Promise<void>;
  onSetServerCapability: (state: CapabilityState) => Promise<void>;
  onNavigate: (view: LabView) => void;
  theme: ThemeVariant;
  onThemeChange: (t: ThemeVariant) => void;
  cardSwapped: boolean;
  onToggleCardSwap: () => void;
}

export const GridEntryView: React.FC<GridEntryViewProps> = ({
  latestRun,
  capabilityState,
  capabilityLoading,
  onRetryCapability,
  onSetServerCapability,
  onNavigate,
  theme,
  onThemeChange,
  cardSwapped,
  onToggleCardSwap,
}) => {
  const [expanded, setExpanded] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);

  const cycleServerCapability = () => {
    const next: CapabilityState =
      capabilityState === 'disabled'
        ? 'unknown'
        : capabilityState === 'unknown'
          ? 'enabled'
          : 'disabled';
    void onSetServerCapability(next);
  };

  const capCopy =
    capabilityState === 'disabled'
      ? {
          label: 'Disabled',
          title: 'New runs are disabled on this server. You can still review saved runs.',
          desc: 'Server gate FIB_BACKTEST_RUN_ENABLED=false · Read-only replay & history remain open · WS/TG state does not affect research.',
          border: 'border-warning',
          text: 'text-warning',
        }
      : capabilityState === 'unknown'
        ? {
            label: 'Unknown',
            title: 'Run availability could not be checked.',
            desc: 'Capability endpoint unreachable · Saved runs remain readable · Retry status without triggering a run.',
            border: 'border-warning',
            text: 'text-warning',
          }
        : {
            label: 'Enabled',
            title: 'PAPER worker slot available for isolated simulation runs.',
            desc: 'Server gate FIB_BACKTEST_RUN_ENABLED=true · Full replay, setup & bounded execution queue · influences_execution: false.',
            border: 'border-positive',
            text: 'text-positive',
          };

  const labCard = (
    <article
      key="lab"
      className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-4"
    >
      {/* Card Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleCardSwap}
            title="Reorder card position"
            aria-label="Reorder Backtest Laboratory card"
            className="min-h-[44px] min-w-[40px] -ml-2 rounded text-muted hover:text-on-surface inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active"
          >
            <GripVertical className="w-5 h-5" aria-hidden="true" />
          </button>
          <div>
            <h1 className="font-headline text-[19px] leading-[24px] text-on-surface">
              Backtest Laboratory
            </h1>
            <p className="font-mono text-[11px] text-muted tabular-nums whitespace-nowrap">
              PAPER · SIM · Data 16:00 ET
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          aria-label="Toggle focus expansion"
          className="min-h-[44px] min-w-[44px] rounded bg-surface-alt border border-outline text-muted hover:text-primary-active inline-flex items-center justify-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active"
        >
          {expanded ? (
            <ChevronsDownUp className="w-5 h-5" aria-hidden="true" />
          ) : (
            <ChevronsUpDown className="w-5 h-5" aria-hidden="true" />
          )}
        </button>
      </div>

      {/* Capability Notice (Live Server Gate) */}
      <div
        role="alert"
        className={`bg-well border ${capCopy.border} rounded-lg p-3 flex flex-col gap-2`}
      >
        <div className="flex items-start gap-2.5">
          <AlertTriangle className={`w-4 h-4 ${capCopy.text} shrink-0 mt-0.5`} aria-hidden="true" />
          <div className="flex flex-col gap-0.5 flex-1">
            <p className="text-[13px] font-semibold text-on-surface">{capCopy.title}</p>
            <p className="text-[12px] text-muted">{capCopy.desc}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline">
          <button
            type="button"
            onClick={cycleServerCapability}
            disabled={capabilityLoading}
            className="min-h-[36px] px-3 rounded bg-surface-alt border border-outline text-muted hover:text-on-surface text-[12px] font-semibold cursor-pointer disabled:opacity-60"
          >
            Server Gate: <span className={capCopy.text}>{capCopy.label}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (capabilityState === 'unknown') {
                void onSetServerCapability('disabled');
              } else {
                void onRetryCapability();
              }
            }}
            disabled={capabilityLoading}
            className="min-h-[36px] px-3 rounded bg-surface-alt border border-outline-strong text-on-surface hover:border-primary text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${capabilityLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Retry status</span>
          </button>
        </div>
      </div>

      {/* Expandable Summary & Coverage */}
      {expanded && (
        <div className="flex flex-col gap-4">
          <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-muted tracking-wide">Latest Saved Run</span>
              <span className={`font-mono text-[12px] tabular-nums ${latestRun.netPnl >= 0 ? 'text-positive' : 'text-negative'}`}>
                {latestRun.netPnl >= 0 ? '+' : '-'}${Math.abs(latestRun.netPnl).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Net
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[14px] text-on-surface">
                {latestRun.sessionLabel.replace(', 2026', '')} · {latestRun.deskIds.length} Desks
              </span>
              <span className="font-mono text-[12px] text-muted tabular-nums">
                {latestRun.trades} trades · {latestRun.missed} missed
              </span>
            </div>
            <div className="pt-2 mt-1 border-t border-outline flex flex-col gap-1.5 text-[11px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted shrink-0">Fill verification</span>
                <span className="font-mono text-warning tabular-nums text-right truncate">
                  broker fill verification incomplete
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted shrink-0">Broker reconciliation</span>
                <span className="font-mono text-muted tabular-nums">pending</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted shrink-0">Live packet feed</span>
                <span className="font-mono text-muted tabular-nums text-right truncate">
                  No current packet observations
                </span>
              </div>
            </div>
          </div>

          <section aria-label="Historical coverage by desk" className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold text-muted tracking-wide">
                Historical Coverage by Desk
              </h2>
              <span className="font-mono text-[12px] text-muted tabular-nums">Fri Dec 18 ET</span>
            </div>
            <ul className="divide-y divide-outline bg-surface-alt border border-outline rounded-lg overflow-hidden">
              {DESKS.map((desk) => (
                <li key={desk.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-1 rounded-sm shrink-0"
                      style={{ backgroundColor: desk.colorVar }}
                      aria-hidden="true"
                    />
                    <span className="text-[13px] text-on-surface truncate">{desk.shortLabel}</span>
                  </div>
                  <span
                    className={`font-mono text-[12px] tabular-nums whitespace-nowrap shrink-0 ${
                      desk.coveragePct === 100 ? 'text-positive' : 'text-warning'
                    }`}
                  >
                    {desk.coverageNote}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {/* Actions */}
      <div className="grid grid-cols-2 gap-2 pt-3 border-t border-outline">
        <button
          type="button"
          onClick={() => onNavigate('replay')}
          className="min-h-[44px] px-4 rounded bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center justify-center hover:bg-primary-active transition-colors cursor-pointer"
        >
          Open Laboratory
        </button>
        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="min-h-[44px] px-4 rounded bg-surface-alt border border-outline-strong text-on-surface text-[13px] font-semibold inline-flex items-center justify-center hover:border-primary hover:text-primary-active transition-colors cursor-pointer"
        >
          History
        </button>
      </div>
    </article>
  );

  const watchlistCard = (
    <article
      key="watchlist"
      className="bg-surface-alt border border-outline rounded-xl p-4 flex items-center justify-between gap-2"
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleCardSwap}
          aria-label="Swap card order"
          className="min-h-[40px] min-w-[36px] -ml-1 rounded text-muted hover:text-on-surface inline-flex items-center justify-center cursor-pointer"
        >
          <ArrowUpDown className="w-4 h-4" aria-hidden="true" />
        </button>
        <div>
          <h2 className="font-headline text-[15px] text-on-surface">Execution Watchlist</h2>
          <p className="font-mono text-[12px] text-muted tabular-nums">
            NVDA · AAPL · SPY · QQQ
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => onNavigate('forensics')}
        className="text-[12px] font-semibold text-primary hover:text-primary-active inline-flex items-center gap-1 cursor-pointer"
      >
        <span>Inspect</span>
        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </article>
  );

  const quickLabs: { id: LabView; title: string; sub: string }[] = [
    { id: 'setup', title: 'Setup & Execution', sub: 'Exchange window, preflight & live queue' },
    { id: 'monte-carlo', title: 'Monte Carlo Theater', sub: 'Seeded bootstrap & stress controls' },
    { id: 'walk-forward', title: 'Walk-Forward Lab', sub: '4-fold IS/OOS validation' },
    { id: 'optimization', title: 'Parameter Optimization', sub: 'Trail × Fib heatmap' },
    { id: 'forensics', title: 'Trade Forensics', sub: '5m candles & provenance' },
    { id: 'forecast', title: 'Forecast Studio', sub: 'Drift baseline & TimesFM gate' },
    { id: 'strategy-builder', title: 'Strategy Builder', sub: 'Rules & YAML compiler' },
    { id: 'options', title: 'Options Research', sub: 'Contract sandbox (execution disabled)' },
    { id: 'portfolio-risk', title: 'Portfolio Risk', sub: 'Drawdown & correlations' },
    { id: 'themes', title: 'Theme & Specs', sub: 'Calm Ocean & Host Light' },
  ];

  return (
    <div className="min-h-screen bg-canvas flex flex-col justify-between">
      <header className="px-4 py-3 bg-surface-alt border-b border-outline flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="font-headline text-[17px] text-on-surface whitespace-nowrap">
            Fib Station · Grid
          </span>
          <span className="text-[12px] text-muted hidden sm:inline">· Market Closed</span>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-[11px] text-muted tabular-nums hidden md:inline" title="WebSocket feed state does not determine historical research readiness">
            WS: Idle · TG: Off
          </span>
          <button
            type="button"
            onClick={() =>
              onThemeChange(theme === 'obsidian' ? 'ocean' : theme === 'ocean' ? 'light' : 'obsidian')
            }
            className="min-h-[36px] px-2.5 rounded bg-well border border-outline text-muted hover:text-on-surface text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {theme === 'obsidian' && <Moon className="w-3.5 h-3.5 text-primary" />}
            {theme === 'ocean' && <Waves className="w-3.5 h-3.5 text-desk-3" />}
            {theme === 'light' && <Sun className="w-3.5 h-3.5 text-primary" />}
            <span>{theme === 'obsidian' ? 'Obsidian' : theme === 'ocean' ? 'Ocean' : 'Light'}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1160px] mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 flex flex-col gap-4 max-w-[440px] w-full mx-auto lg:mx-0">
          <div className="bg-surface-alt border border-outline rounded-lg px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex flex-col">
              <span className="font-mono text-[12px] text-on-surface tabular-nums">
                Sun Dec 20 · 07:51 ET
              </span>
              <span className="text-[12px] text-muted">
                Historical research available for completed sessions
              </span>
            </div>
            <span className="font-mono text-[11px] font-semibold text-primary whitespace-nowrap">
              SYNTHETIC
            </span>
          </div>

          {cardSwapped ? (
            <>
              {watchlistCard}
              {labCard}
            </>
          ) : (
            <>
              {labCard}
              {watchlistCard}
            </>
          )}
        </div>

        <section className="lg:col-span-7 flex flex-col gap-4">
          <div className="bg-surface border border-outline rounded-xl p-5 flex flex-col gap-4">
            <div>
              <h2 className="font-headline text-[20px] text-on-surface">
                Research Laboratory Modules
              </h2>
              <p className="text-[13px] text-muted mt-1">
                Isolated PAPER simulation workbench backed by <span className="font-mono text-on-surface">/api/backtest/*</span> with{' '}
                <span className="font-mono text-on-surface">influences_execution: false</span>.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {quickLabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className="text-left p-3 rounded-lg bg-well border border-outline hover:border-primary transition-colors flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-on-surface">{item.title}</div>
                    <div className="text-[12px] text-muted truncate">{item.sub}</div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        </section>
      </main>

      <nav
        aria-label="Grid terminal navigation"
        className="bg-surface-alt border-t border-outline px-4 py-1.5 flex items-center justify-around lg:justify-center lg:gap-12"
      >
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          className="min-h-[44px] px-4 flex flex-col items-center justify-center text-muted hover:text-on-surface cursor-pointer"
        >
          <LayoutGrid className="w-5 h-5" aria-hidden="true" />
          <span className="text-[11px] font-semibold mt-0.5">Grid</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('replay')}
          className="min-h-[44px] px-4 flex flex-col items-center justify-center text-primary-active cursor-pointer"
        >
          <FlaskConical className="w-5 h-5" aria-hidden="true" />
          <span className="text-[11px] font-semibold mt-0.5">Research</span>
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          className="min-h-[44px] px-4 flex flex-col items-center justify-center text-muted hover:text-on-surface cursor-pointer"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span className="text-[11px] font-semibold mt-0.5">Menu</span>
        </button>
      </nav>

      {menuOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-4"
          onClick={() => setMenuOpen(false)}
        >
          <div
            className="bg-surface border border-outline-strong rounded-xl w-full max-w-[380px] p-4 flex flex-col gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-outline pb-2">
              <h3 className="font-headline text-[17px] text-on-surface">Quick Navigation</h3>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="text-[12px] text-muted hover:text-on-surface px-2 py-1 cursor-pointer"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['setup', 'replay', 'compare', 'history', 'monte-carlo', 'themes'] as LabView[]).map(
                (v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => {
                      onNavigate(v);
                      setMenuOpen(false);
                    }}
                    className="min-h-[40px] rounded bg-well border border-outline text-[13px] font-semibold text-on-surface hover:border-primary capitalize cursor-pointer"
                  >
                    {v.replace('-', ' ')}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
