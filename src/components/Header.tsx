import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  CheckCheck,
  ChevronDown,
  Play,
  Sun,
  Waves,
  Moon,
  Activity,
  TrendingUp,
  Grid3X3,
  CandlestickChart,
  LineChart,
  Sliders,
  Layers,
  ShieldAlert,
  Palette,
} from 'lucide-react';
import type { RiskAlertNotification } from '../lib/riskAlerts';
import { LabView, ThemeVariant } from '../types/lab';

interface HeaderProps {
  activeView: LabView;
  onNavigate: (view: LabView) => void;
  theme: ThemeVariant;
  onThemeChange: (theme: ThemeVariant) => void;
  onRunQuick: () => void;
  sessionSummary?: string;
  riskAlerts?: RiskAlertNotification[];
  onAcknowledgeAlert?: (alertId: string, acknowledged: boolean) => Promise<void>;
  onAcknowledgeAllAlerts?: (alertIds: string[]) => Promise<void>;
}

const LAB_MODULES: { id: LabView; label: string; desc: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'monte-carlo', label: 'Monte Carlo Theater', desc: 'Seeded bootstrap & VaR fan', icon: Activity },
  { id: 'walk-forward', label: 'Walk-Forward Lab', desc: '4-fold IS/OOS validation', icon: TrendingUp },
  { id: 'optimization', label: 'Parameter Optimization', desc: 'Trail × Fib robustness heatmap', icon: Grid3X3 },
  { id: 'forensics', label: 'Trade Forensics', desc: '5m candles & decision provenance', icon: CandlestickChart },
  { id: 'forecast', label: 'Forecast Studio', desc: 'TimesFM horizon & 80% CI cone', icon: LineChart },
  { id: 'strategy-builder', label: 'Strategy Builder', desc: 'Live rule validation & YAML spec', icon: Sliders },
  { id: 'options', label: 'Options Research', desc: 'Black-Scholes spread & Greeks', icon: Layers },
  { id: 'portfolio-risk', label: 'Portfolio Risk', desc: 'Thresholds, 3D terrain & alerts', icon: ShieldAlert },
  { id: 'themes', label: 'Theme & Specs', desc: 'Calm Ocean, Light & focus order', icon: Palette },
];

const VIEW_TITLES: Record<LabView, string> = {
  grid: 'Fib Station · Grid',
  replay: 'Backtest Laboratory',
  setup: 'Backtest Laboratory · Setup',
  compare: 'Compare & Studies',
  history: 'History & Schedules',
  'monte-carlo': 'Monte Carlo Theater',
  'walk-forward': 'Walk-Forward Laboratory',
  optimization: 'Parameter Optimization',
  forensics: 'Trade Forensic Workstation',
  forecast: 'Forecast Studio',
  'strategy-builder': 'Strategy Builder',
  options: 'Options Research',
  'portfolio-risk': 'Portfolio Risk Dashboard',
  themes: 'Theme Variants & Specs',
};

export const Header: React.FC<HeaderProps> = ({
  activeView,
  onNavigate,
  theme,
  onThemeChange,
  onRunQuick,
  sessionSummary = 'Fri Dec 18, 2026 (ET) · Market Closed',
  riskAlerts = [],
  onAcknowledgeAlert,
  onAcknowledgeAllAlerts,
}) => {
  const [labsOpen, setLabsOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const alertsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setLabsOpen(false);
      }
      if (alertsRef.current && !alertsRef.current.contains(e.target as Node)) {
        setAlertsOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLabsOpen(false);
        setAlertsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const isCoreTab = (tab: LabView) => activeView === tab;
  const isLabModule = LAB_MODULES.some((m) => m.id === activeView);

  const cycleTheme = () => {
    const next: ThemeVariant =
      theme === 'obsidian' ? 'ocean' : theme === 'ocean' ? 'light' : 'obsidian';
    onThemeChange(next);
  };

  const themeLabel =
    theme === 'obsidian' ? 'Obsidian' : theme === 'ocean' ? 'Calm Ocean' : 'Host Light';

  const unackedAlerts = riskAlerts.filter((a) => !a.acknowledged);
  const hasCritical = unackedAlerts.some((a) => a.severity === 'critical');

  return (
    <header className="bg-surface-alt border-b border-outline px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-30 no-print">
      {/* Left: Back to Grid + Title */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onNavigate('grid')}
          className="min-h-[40px] px-3 rounded bg-well border border-outline text-on-surface text-[13px] font-semibold inline-flex items-center gap-1.5 hover:border-primary transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span className="hidden sm:inline">Back to Grid</span>
          <span className="sm:hidden">Grid</span>
        </button>
        <div className="flex items-baseline gap-2.5 min-w-0">
          <h1 className="font-headline text-[18px] leading-[24px] tracking-[-0.1px] text-on-surface truncate">
            {VIEW_TITLES[activeView]}
          </h1>
          <span className="hidden xl:inline font-mono text-[11px] text-muted tabular-nums whitespace-nowrap shrink-0">
            PAPER · SYNTHETIC · influences_execution: false
          </span>
        </div>
      </div>

      {/* Center: Primary Destination Navigation + Labs Dropdown */}
      <nav aria-label="Laboratory destinations" className="flex items-center gap-1 order-3 lg:order-2 w-full lg:w-auto justify-between lg:justify-center">
        <div className="flex items-center gap-1 overflow-x-auto">
          {(['setup', 'replay', 'compare', 'history'] as LabView[]).map((tab) => {
            const active = isCoreTab(tab);
            const label = tab.charAt(0).toUpperCase() + tab.slice(1);
            return (
              <button
                key={tab}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onNavigate(tab)}
                className={`min-h-[40px] px-3.5 rounded text-[13px] font-semibold inline-flex items-center whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active ${
                  active
                    ? 'bg-well border border-primary text-primary-active'
                    : 'text-muted border border-transparent hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            );
          })}

          {/* Labs Popover Menu */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              aria-expanded={labsOpen}
              aria-haspopup="menu"
              onClick={() => {
                setLabsOpen((o) => !o);
                setAlertsOpen(false);
              }}
              className={`min-h-[40px] px-3 rounded text-[13px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active ${
                isLabModule
                  ? 'bg-well border border-primary text-primary-active'
                  : 'text-muted border border-transparent hover:text-on-surface'
              }`}
            >
              <span>Labs</span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${labsOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>

            {labsOpen && (
              <div
                role="menu"
                className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 lg:left-0 lg:right-auto mt-2 sm:w-[320px] bg-surface border border-outline-strong rounded-md p-2 shadow-xl z-50 grid grid-cols-1 gap-0.5 max-h-[75vh] overflow-y-auto"
              >
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-muted border-b border-outline mb-1">
                  Research Modules &amp; Specs
                </div>
                {LAB_MODULES.map((mod) => {
                  const Icon = mod.icon;
                  const active = activeView === mod.id;
                  return (
                    <button
                      key={mod.id}
                      role="menuitem"
                      type="button"
                      onClick={() => {
                        onNavigate(mod.id);
                        setLabsOpen(false);
                      }}
                      className={`w-full text-left px-2.5 py-2 rounded flex items-start gap-2.5 transition-colors cursor-pointer ${
                        active
                          ? 'bg-well text-primary-active border border-primary/50'
                          : 'hover:bg-well text-on-surface border border-transparent'
                      }`}
                    >
                      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${active ? 'text-primary-active' : 'text-primary'}`} aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold leading-tight">{mod.label}</div>
                        <div className="text-[12px] text-muted leading-snug">{mod.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </nav>

      {/* Right: Risk Notifications Bell + Theme Toggle + Session + Primary Run Action */}
      <div className="flex items-center gap-2 shrink-0 order-2 lg:order-3">
        {/* Global Risk Notifications Center */}
        <div className="relative" ref={alertsRef}>
          <button
            type="button"
            aria-expanded={alertsOpen}
            aria-haspopup="dialog"
            aria-label={`Risk threshold notifications (${unackedAlerts.length} active)`}
            onClick={() => {
              setAlertsOpen((o) => !o);
              setLabsOpen(false);
            }}
            className={`min-h-[40px] px-2.5 rounded bg-well border transition-colors inline-flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active ${
              unackedAlerts.length > 0
                ? hasCritical
                  ? 'border-negative/70 text-negative'
                  : 'border-warning/70 text-warning'
                : 'border-outline text-muted hover:text-on-surface hover:border-primary'
            }`}
          >
            <Bell className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="font-mono tabular-nums">{unackedAlerts.length}</span>
          </button>

          {alertsOpen && (
            <div
              role="dialog"
              aria-label="Active risk threshold notifications"
              className="fixed sm:absolute left-4 right-4 sm:left-auto sm:right-0 mt-2 sm:w-[370px] bg-surface border border-outline-strong rounded-lg p-3 shadow-xl z-50 flex flex-col gap-2.5 max-h-[75vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between gap-2 border-b border-outline pb-2">
                <div>
                  <div className="text-[13px] font-semibold text-on-surface">
                    Risk Threshold Notifications
                  </div>
                  <div className="font-mono text-[11px] text-muted tabular-nums">
                    {unackedAlerts.length} unread · {riskAlerts.length} total triggered
                  </div>
                </div>
                {unackedAlerts.length > 0 && onAcknowledgeAllAlerts && (
                  <button
                    type="button"
                    onClick={() => void onAcknowledgeAllAlerts(unackedAlerts.map((a) => a.id))}
                    className="text-[11px] font-semibold text-primary hover:underline inline-flex items-center gap-1 cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Ack all</span>
                  </button>
                )}
              </div>

              {riskAlerts.length === 0 ? (
                <div className="py-4 text-center text-[12px] text-positive">
                  All portfolio &amp; setup risk thresholds are clear.
                </div>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {riskAlerts.map((alert) => (
                    <li
                      key={alert.id}
                      className={`p-2.5 rounded-md border text-[12px] flex items-start justify-between gap-2 ${
                        alert.acknowledged
                          ? 'bg-surface-alt border-outline opacity-60'
                          : 'bg-well border-outline-strong'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              alert.severity === 'critical'
                                ? 'text-negative'
                                : alert.severity === 'warning'
                                  ? 'text-warning'
                                  : 'text-primary'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="font-semibold text-on-surface truncate">
                            {alert.ruleName}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-muted mt-0.5">
                          {alert.contextLabel} · {alert.formattedCurrent} (limit {alert.formattedThreshold})
                        </div>
                      </div>
                      {onAcknowledgeAlert && !alert.acknowledged && (
                        <button
                          type="button"
                          onClick={() => void onAcknowledgeAlert(alert.id, true)}
                          title="Acknowledge notification"
                          aria-label={`Acknowledge ${alert.ruleName}`}
                          className="p-1.5 rounded bg-surface border border-outline hover:border-positive text-positive shrink-0 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="grid grid-cols-2 gap-2 border-t border-outline pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('portfolio-risk');
                    setAlertsOpen(false);
                  }}
                  className="min-h-[34px] px-2.5 rounded bg-well border border-outline hover:border-primary text-[12px] font-semibold text-on-surface cursor-pointer"
                >
                  Portfolio Risk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('setup');
                    setAlertsOpen(false);
                  }}
                  className="min-h-[34px] px-2.5 rounded bg-well border border-outline hover:border-primary text-[12px] font-semibold text-on-surface cursor-pointer"
                >
                  Setup Guardrails
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={cycleTheme}
          title={`Switch theme (Current: ${themeLabel})`}
          aria-label={`Switch theme, current theme ${themeLabel}`}
          className="min-h-[40px] px-2.5 rounded bg-well border border-outline text-muted hover:text-on-surface hover:border-primary transition-colors inline-flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active"
        >
          {theme === 'obsidian' && <Moon className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
          {theme === 'ocean' && <Waves className="w-3.5 h-3.5 text-desk-3" aria-hidden="true" />}
          {theme === 'light' && <Sun className="w-3.5 h-3.5 text-primary" aria-hidden="true" />}
          <span className="hidden sm:inline">{themeLabel}</span>
        </button>

        <div className="hidden 2xl:block text-right pr-1">
          <div className="font-mono text-[11px] text-on-surface tabular-nums leading-tight">{sessionSummary}</div>
          <div className="font-mono text-[11px] text-muted tabular-nums leading-tight">Completeness: 98.1% · Completed</div>
        </div>

        {activeView !== 'setup' && (
          <button
            type="button"
            onClick={onRunQuick}
            className="min-h-[40px] px-3.5 rounded bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center gap-1.5 hover:bg-primary-active transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-active"
          >
            <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
            <span className="hidden sm:inline">New Run</span>
            <span className="sm:hidden">Run</span>
          </button>
        )}
      </div>
    </header>
  );
};
