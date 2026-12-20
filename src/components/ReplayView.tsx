import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  SkipForward,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  ZoomIn,
  ZoomOut,
  Maximize2,
} from 'lucide-react';
import { DESKS, REPLAY_EVENTS, TIMELINE_SERIES, formatMinutesToEt } from '../data/fixtures';
import { fetchRunEvents } from '../api/backtestClient';
import {
  clientXToSvgX,
  computeTooltipPlacement,
  findNearestReplayPoint,
  formatExactReplayTimestamp,
  type ReplayCrosshairHit,
} from '../lib/chartCrosshair';
import { DeskId, LabView, LessonExposure, ReplayEvent, SimulationRun } from '../types/lab';

interface ReplayViewProps {
  activeRun: SimulationRun;
  onNavigate: (view: LabView) => void;
  onOpenReport: () => void;
}

export const ReplayView: React.FC<ReplayViewProps> = ({
  activeRun,
  onNavigate,
  onOpenReport,
}) => {
  const [visibleDesks, setVisibleDesks] = useState<Record<DeskId, boolean>>({
    'desk-1': true,
    'desk-2': true,
    'desk-3': true,
  });
  const [lessonExposure, setLessonExposure] = useState<LessonExposure>(activeRun.lessonExposure);
  const [showNvdaOverlay, setShowNvdaOverlay] = useState(false);
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');
  const [events, setEvents] = useState<ReplayEvent[]>(REPLAY_EVENTS);

  const [minute, setMinute] = useState<number>(72); // 10:42 ET default matching Frame 2
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 4 | 10 | 60>(1);
  const [selectedEventId, setSelectedEventId] = useState<string>('evt-2');
  // Strict separation: Later Outcome stays hidden behind an explicit reveal control
  const [laterOutcomeRevealed, setLaterOutcomeRevealed] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<1 | 2>(1);
  const [hoverHit, setHoverHit] = useState<ReplayCrosshairHit | null>(null);
  const [hoverAnchor, setHoverAnchor] = useState<{
    xPx: number;
    yPx: number;
    w: number;
    h: number;
  } | null>(null);
  const replayChartWrapRef = useRef<HTMLDivElement>(null);
  const replaySvgRef = useRef<SVGSVGElement>(null);

  // Hydrate paginated historical events for activeRun from /api/backtest/events
  useEffect(() => {
    let active = true;
    void fetchRunEvents(activeRun.id, 0, 20)
      .then((res) => {
        if (active && res.events.length > 0) {
          setEvents(res.events);
        }
      })
      .catch(() => {
        // Retain loaded events
      });
    return () => {
      active = false;
    };
  }, [activeRun.id]);

  // Playback loop (viewer-only, never submits a backend job)
  useEffect(() => {
    if (!isPlaying) return;
    const stepMs = 180;
    const timer = window.setInterval(() => {
      setMinute((prev) => {
        const next = prev + Math.max(1, Math.round(speed * 0.5));
        if (next >= 390) {
          setIsPlaying(false);
          return 390;
        }
        return next;
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, speed]);

  // Keyboard scrubbing (ArrowLeft / ArrowRight / Space)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        setMinute((m) => Math.min(390, m + 5));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setIsPlaying(false);
        setMinute((m) => Math.max(0, m - 5));
      } else if (e.key === ' ' && tag !== 'BUTTON') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Nearest timeline point for live readouts
  const currentPoint = useMemo(() => {
    const idx = Math.min(
      TIMELINE_SERIES.length - 1,
      Math.max(0, Math.round(minute / 5))
    );
    return TIMELINE_SERIES[idx];
  }, [minute]);

  const selectedEvent: ReplayEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? events[1] ?? events[0],
    [events, selectedEventId]
  );

  const selectEvent = (evt: ReplayEvent) => {
    setSelectedEventId(evt.id);
    setMinute(evt.minute);
    setIsPlaying(false);
    setLaterOutcomeRevealed(false);
  };

  const toggleDesk = (id: DeskId) => {
    setVisibleDesks((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleStepNext = () => {
    const nextEvt = events.find((e) => e.minute > minute) ?? events[0];
    if (nextEvt) selectEvent(nextEvt);
  };

  const handleJumpDecision = () => {
    const decision = events.find((e) => e.kind === 'skipped') ?? events[1];
    if (decision) selectEvent(decision);
  };

  const handleJumpClose = () => {
    setMinute(390);
    setSelectedEventId('evt-6');
    setIsPlaying(false);
    setLaterOutcomeRevealed(false);
  };

  // Zoom window calculation (centered on playhead when zoomed to 2x)
  const [winMin, winMax] = useMemo(() => {
    if (zoomLevel === 1) return [0, 390] as const;
    const halfSpan = 97.5;
    let lo = Math.max(0, minute - halfSpan);
    let hi = Math.min(390, lo + 195);
    if (hi === 390) lo = 195;
    return [lo, hi] as const;
  }, [zoomLevel, minute]);

  // SVG chart coordinates (viewBox 800 x 260)
  const chartW = 800;
  const xPadL = 48;
  const xPadR = 20;
  const yTop = 26;
  const yBottom = 224;
  const yMin = -1.5;
  const yMax = 3.2;

  const xOf = (m: number) =>
    xPadL + ((m - winMin) / Math.max(1, winMax - winMin)) * (chartW - xPadL - xPadR);
  const yOf = (pct: number) => yBottom - ((pct - yMin) / (yMax - yMin)) * (yBottom - yTop);
  const yOfNvda = (price: number) => yBottom - ((price - 134) / (140 - 134)) * (yBottom - yTop);

  const visibleSeries = useMemo(
    () => TIMELINE_SERIES.filter((p) => p.minute >= winMin - 5 && p.minute <= winMax + 5),
    [winMin, winMax]
  );

  const desk1Points = useMemo(
    () => visibleSeries.map((p) => `${xOf(p.minute).toFixed(1)},${yOf(p.desk1Pct).toFixed(1)}`).join(' '),
    [visibleSeries, winMin, winMax]
  );
  const desk2Points = useMemo(
    () => visibleSeries.map((p) => `${xOf(p.minute).toFixed(1)},${yOf(p.desk2Pct).toFixed(1)}`).join(' '),
    [visibleSeries, winMin, winMax]
  );
  const spyPoints = useMemo(
    () => visibleSeries.map((p) => `${xOf(p.minute).toFixed(1)},${yOf(p.spyPct).toFixed(1)}`).join(' '),
    [visibleSeries, winMin, winMax]
  );
  const nvdaPoints = useMemo(
    () => visibleSeries.map((p) => `${xOf(p.minute).toFixed(1)},${yOfNvda(p.nvdaPrice).toFixed(1)}`).join(' '),
    [visibleSeries, winMin, winMax]
  );

  // Split Desk 3 into before-gap and after-gap polylines so the missing 22m window is visibly open (never smoothed)
  const desk3Before = useMemo(
    () =>
      visibleSeries
        .filter((p) => p.minute <= 220 && p.desk3Pct !== null)
        .map((p) => `${xOf(p.minute).toFixed(1)},${yOf(p.desk3Pct as number).toFixed(1)}`)
        .join(' '),
    [visibleSeries, winMin, winMax]
  );
  const desk3After = useMemo(
    () =>
      visibleSeries
        .filter((p) => p.minute >= 242 && p.desk3Pct !== null)
        .map((p) => `${xOf(p.minute).toFixed(1)},${yOf(p.desk3Pct as number).toFixed(1)}`)
        .join(' '),
    [visibleSeries, winMin, winMax]
  );

  const playheadX = Math.max(xPadL, Math.min(chartW - xPadR, xOf(minute)));
  const clockDisplay = `${formatMinutesToEt(minute)}:${minute === 72 ? '15' : '00'} ET`;
  const exposureFactor = lessonExposure === 'off' ? 0.85 : lessonExposure === 'on' ? 1.05 : 1.0;

  // Clear hover crosshair when zoom window or view mode changes so coordinates stay synced
  useEffect(() => {
    setHoverHit(null);
    setHoverAnchor(null);
  }, [zoomLevel, viewMode]);

  const updateReplayHover = (clientX: number, clientY: number) => {
    const svgEl = replaySvgRef.current;
    const wrapEl = replayChartWrapRef.current;
    if (!svgEl || !wrapEl) return;
    const svgRect = svgEl.getBoundingClientRect();
    const wrapRect = wrapEl.getBoundingClientRect();
    if (svgRect.width <= 0 || svgRect.height <= 0) return;

    const svgX = clientXToSvgX(clientX, svgRect.left, svgRect.width, chartW);
    const hit = findNearestReplayPoint(
      svgX,
      xPadL,
      xPadR,
      chartW,
      winMin,
      winMax,
      visibleSeries,
      events
    );
    if (!hit) {
      setHoverHit(null);
      setHoverAnchor(null);
      return;
    }

    const snappedPxX = (hit.x / chartW) * svgRect.width + (svgRect.left - wrapRect.left);
    const localY = Math.max(0, Math.min(wrapRect.height, clientY - wrapRect.top));
    setHoverHit(hit);
    setHoverAnchor({
      xPx: snappedPxX,
      yPx: localY,
      w: wrapRect.width,
      h: wrapRect.height,
    });
  };

  const handleReplayPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    updateReplayHover(e.clientX, e.clientY);
  };

  const handleReplayPointerLeave = () => {
    setHoverHit(null);
    setHoverAnchor(null);
  };

  const handleReplayChartClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const svgEl = replaySvgRef.current;
    if (!svgEl) return;
    const rect = svgEl.getBoundingClientRect();
    const svgX = clientXToSvgX(e.clientX, rect.left, rect.width, chartW);
    const hit = findNearestReplayPoint(
      svgX,
      xPadL,
      xPadR,
      chartW,
      winMin,
      winMax,
      visibleSeries,
      events
    );
    if (hit) {
      setMinute(hit.minute);
      setIsPlaying(false);
    }
  };

  // Focal Y value for horizontal crosshair guide on Replay chart
  const hoverFocalPct = useMemo(() => {
    if (!hoverHit) return null;
    if (visibleDesks['desk-1']) return hoverHit.point.desk1Pct;
    if (visibleDesks['desk-2']) return hoverHit.point.desk2Pct;
    if (visibleDesks['desk-3'] && hoverHit.point.desk3Pct !== null) return hoverHit.point.desk3Pct;
    return hoverHit.point.spyPct;
  }, [hoverHit, visibleDesks]);

  const hoverFocalY = hoverFocalPct !== null ? yOf(hoverFocalPct) : null;

  const replayTooltipPos = useMemo(() => {
    if (!hoverAnchor || !hoverHit) return null;
    const estHeight =
      88 +
      (visibleDesks['desk-1'] ? 20 : 0) +
      (visibleDesks['desk-2'] ? 20 : 0) +
      (visibleDesks['desk-3'] ? 20 : 0) +
      (showNvdaOverlay ? 20 : 0) +
      (hoverHit.matchedEvent ? 32 : 0);
    return computeTooltipPlacement(
      hoverAnchor.xPx,
      hoverAnchor.yPx,
      hoverAnchor.w,
      hoverAnchor.h,
      236,
      estHeight
    );
  }, [hoverAnchor, hoverHit, visibleDesks, showNvdaOverlay]);

  return (
    <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-x-hidden">
      {/* Left 288px Setup Rail */}
      <aside
        aria-label="Compact setup rail"
        className="w-full lg:w-[280px] xl:w-[288px] shrink-0 bg-surface border-b lg:border-b-0 lg:border-r border-outline p-4 flex flex-col gap-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-[16px] text-on-surface">Session Parameters</h2>
          <button
            type="button"
            onClick={() => onNavigate('setup')}
            className="text-[12px] font-semibold text-primary hover:text-primary-active cursor-pointer"
          >
            Edit all
          </button>
        </div>

        <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-1">
          <span className="text-[11px] font-semibold text-muted tracking-wide">Saved Run (ET)</span>
          <span className="font-mono text-[13px] font-medium text-on-surface tabular-nums truncate">
            {activeRun.sessionLabel}
          </span>
          <span className="text-[12px] text-muted">
            {activeRun.mode} · {activeRun.id}
          </span>
        </div>

        {/* Desk toggles */}
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-semibold text-muted tracking-wide">Active PAPER Desks</span>
          {DESKS.map((desk) => (
            <label
              key={desk.id}
              className="flex items-center justify-between p-2.5 rounded-lg bg-surface-alt border border-outline cursor-pointer min-h-[44px] hover:border-outline-strong transition-colors"
            >
              <span className="flex items-center gap-2 text-[13px] text-on-surface min-w-0">
                <span
                  className="w-3.5 inline-block shrink-0"
                  style={{
                    borderTop: `2.5px ${desk.id === 'desk-2' ? 'dashed' : desk.id === 'desk-3' ? 'dotted' : 'solid'} ${desk.colorVar}`,
                  }}
                  aria-hidden="true"
                />
                <span className="truncate">{desk.shortLabel}</span>
              </span>
              <input
                type="checkbox"
                checked={visibleDesks[desk.id]}
                onChange={() => toggleDesk(desk.id)}
                className="w-4 h-4 rounded accent-primary cursor-pointer"
              />
            </label>
          ))}
        </div>

        {/* Lesson Exposure */}
        <div className="bg-surface-alt border border-outline rounded-lg p-3 flex flex-col gap-2">
          <span className="text-[11px] font-semibold text-muted tracking-wide">Lesson Exposure</span>
          <div className="grid grid-cols-3 gap-1" role="group" aria-label="Lesson exposure mode">
            {(['off', 'on', 'paired'] as LessonExposure[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={lessonExposure === mode}
                onClick={() => setLessonExposure(mode)}
                className={`min-h-[36px] rounded text-[12px] font-semibold capitalize cursor-pointer transition-colors ${
                  lessonExposure === mode
                    ? 'bg-well border border-primary text-primary-active'
                    : 'bg-well border border-outline text-muted hover:text-on-surface'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between text-[12px] text-muted pt-1 cursor-pointer">
            <span>Overlay NVDA price</span>
            <input
              type="checkbox"
              checked={showNvdaOverlay}
              onChange={(e) => setShowNvdaOverlay(e.target.checked)}
              className="w-4 h-4 rounded accent-primary cursor-pointer"
            />
          </label>
          <span className="text-[12px] text-muted tabular-nums">
            Benchmark: SPY (+{currentPoint.spyPct.toFixed(2)}%)
          </span>
        </div>

        {/* Quick Links */}
        <div className="mt-auto flex flex-col gap-2 pt-3 border-t border-outline">
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="min-h-[44px] px-3 rounded bg-surface-alt border border-outline-strong text-on-surface text-[13px] font-semibold inline-flex items-center justify-between hover:border-primary transition-colors cursor-pointer"
          >
            <span>Learning &amp; Compare</span>
            <ChevronRight className="w-4 h-4 text-primary" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onOpenReport}
            className="min-h-[44px] px-3 rounded bg-surface-alt border border-outline-strong text-on-surface text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 hover:border-primary transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-primary" aria-hidden="true" />
            <span>Export &amp; Share Report</span>
          </button>
        </div>
      </aside>

      {/* Center Canvas */}
      <main className="flex-1 min-w-0 p-4 flex flex-col gap-4 bg-canvas">
        {/* Top KPI Strip */}
        <section aria-label="Session summary metrics" className="grid grid-cols-2 xl:grid-cols-4 gap-2.5">
          {DESKS.map((desk) => {
            const isDesk3Gap = desk.id === 'desk-3' && currentPoint.desk3Pct === null;
            const livePct = isDesk3Gap
              ? null
              : (desk.id === 'desk-1'
                  ? currentPoint.desk1Pct
                  : desk.id === 'desk-2'
                    ? currentPoint.desk2Pct
                    : (currentPoint.desk3Pct as number)) * exposureFactor;
            const liveUsd = livePct === null ? null : Math.round(livePct * 1000);
            const active = visibleDesks[desk.id];
            return (
              <button
                key={desk.id}
                type="button"
                onClick={() => toggleDesk(desk.id)}
                className={`text-left bg-surface border rounded-lg p-3 flex flex-col gap-1 transition-colors cursor-pointer ${
                  active ? 'border-outline hover:border-primary/60' : 'border-outline/50 opacity-50'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[12px] font-semibold truncate" style={{ color: desk.colorVar }}>
                    {desk.name} · {desk.account}
                  </span>
                  <span
                    className={`font-mono text-[11px] tabular-nums shrink-0 ${
                      desk.coveragePct < 100 ? 'text-warning' : 'text-muted'
                    }`}
                  >
                    {desk.coveragePct < 100 ? `${desk.coveragePct}% cov` : `${desk.trades}T`}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className={`font-mono text-[19px] font-medium tabular-nums ${
                      livePct === null
                        ? 'text-warning'
                        : livePct >= 0
                          ? 'text-positive'
                          : 'text-negative'
                    }`}
                  >
                    {livePct === null
                      ? 'N/A'
                      : `${livePct >= 0 ? '+' : ''}${livePct.toFixed(2)}%`}
                  </span>
                  <span
                    className={`font-mono text-[12px] tabular-nums ${
                      liveUsd === null
                        ? 'text-warning'
                        : liveUsd >= 0
                          ? 'text-positive'
                          : 'text-negative'
                    }`}
                  >
                    {liveUsd === null
                      ? 'Gap'
                      : `${liveUsd >= 0 ? '+' : '-'}$${Math.abs(liveUsd).toLocaleString()}`}
                  </span>
                </div>
              </button>
            );
          })}

          <article className="bg-surface border border-outline rounded-lg p-3 flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-muted">SPY Benchmark</span>
              <span className="font-mono text-[11px] text-muted tabular-nums">09:30–16:00</span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-[19px] font-medium text-positive tabular-nums">
                +{currentPoint.spyPct.toFixed(2)}%
              </span>
              <span className="font-mono text-[12px] text-muted tabular-nums">
                +${Math.round(currentPoint.spyPct * 1000).toLocaleString()}
              </span>
            </div>
          </article>
        </section>

        {/* Transport & Virtual Clock */}
        <section
          aria-label="Replay transport controls"
          className="bg-surface border border-outline rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (minute >= 390) setMinute(0);
                setIsPlaying((p) => !p);
              }}
              aria-label={isPlaying ? 'Pause replay' : 'Play replay'}
              className="min-h-[42px] min-w-[42px] rounded bg-primary text-on-primary inline-flex items-center justify-center hover:bg-primary-active transition-colors cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="w-5 h-5 fill-current" aria-hidden="true" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={handleStepNext}
              aria-label="Step forward one event"
              className="min-h-[42px] min-w-[42px] rounded bg-surface-alt border border-outline text-on-surface inline-flex items-center justify-center hover:border-primary transition-colors cursor-pointer"
            >
              <SkipForward className="w-4 h-4" aria-hidden="true" />
            </button>
            <div className="inline-flex items-center bg-well border border-outline rounded p-0.5 gap-0.5" role="group" aria-label="Replay speed">
              {([1, 4, 10, 60] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={speed === s}
                  onClick={() => setSpeed(s)}
                  className={`min-h-[34px] px-2.5 rounded font-mono text-[12px] tabular-nums cursor-pointer transition-colors ${
                    speed === s
                      ? 'bg-surface border border-primary text-primary-active'
                      : 'text-muted border border-transparent hover:text-on-surface'
                  }`}
                >
                  {s}×
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleJumpDecision}
              className="min-h-[40px] px-3 rounded bg-surface-alt border border-outline text-on-surface text-[12px] font-semibold hover:border-primary transition-colors cursor-pointer whitespace-nowrap"
            >
              Jump to Decision
            </button>
            <button
              type="button"
              onClick={handleJumpClose}
              className="min-h-[40px] px-3 rounded bg-surface-alt border border-outline text-on-surface text-[12px] font-semibold hover:border-primary transition-colors cursor-pointer whitespace-nowrap"
            >
              Jump to Close
            </button>
          </div>

          {/* Virtual Clock */}
          <div className="flex items-center gap-2.5 bg-well border border-primary rounded px-3.5 py-1.5">
            <span className="text-[11px] font-semibold text-primary tracking-wide">Virtual Clock</span>
            <span className="font-mono text-[18px] font-medium text-on-surface tabular-nums">
              {clockDisplay}
            </span>
          </div>
        </section>

        {/* Chart / Table Evidence Well */}
        <section
          aria-label="Synchronized equity and market chart"
          className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3 flex-1"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-[16px] text-on-surface">
                Synchronized Equity Curves (Normalized %) {showNvdaOverlay ? '& NVDA Price' : ''}
              </h2>
              <p className="text-[12px] text-muted">
                Hover chart for exact timestamp &amp; metrics · Click to scrub · Arrow keys ±5m.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {viewMode === 'chart' && (
                <div className="inline-flex bg-well p-1 rounded border border-outline gap-0.5" role="group" aria-label="Chart zoom controls">
                  <button
                    type="button"
                    aria-label="Zoom in 2x"
                    onClick={() => setZoomLevel(2)}
                    className={`min-h-[32px] px-2 rounded text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                      zoomLevel === 2 ? 'bg-surface text-primary-active' : 'text-muted hover:text-on-surface'
                    }`}
                  >
                    <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>2×</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Fit to full session window"
                    onClick={() => setZoomLevel(1)}
                    className={`min-h-[32px] px-2 rounded text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                      zoomLevel === 1 ? 'bg-surface text-primary-active' : 'text-muted hover:text-on-surface'
                    }`}
                  >
                    {zoomLevel === 2 ? <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" /> : <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    <span>Fit</span>
                  </button>
                </div>
              )}
              <div className="inline-flex bg-well p-1 rounded border border-outline" role="tablist" aria-label="Chart or Table view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'chart'}
                  onClick={() => setViewMode('chart')}
                  className={`min-h-[34px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
                    viewMode === 'chart'
                      ? 'bg-surface text-primary-active'
                      : 'text-muted hover:text-on-surface'
                  }`}
                >
                  Chart
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === 'table'}
                  onClick={() => setViewMode('table')}
                  className={`min-h-[34px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
                    viewMode === 'table'
                      ? 'bg-surface text-primary-active'
                      : 'text-muted hover:text-on-surface'
                  }`}
                >
                  Table
                </button>
              </div>
            </div>
          </div>

          {viewMode === 'chart' ? (
            <div className="bg-well border border-outline rounded-lg p-3 sm:p-4 flex flex-col gap-3">
              <div
                ref={replayChartWrapRef}
                data-testid="replay-chart-container"
                className="relative"
              >
                <svg
                  ref={replaySvgRef}
                  viewBox={`0 0 ${chartW} 260`}
                  className="w-full h-[220px] sm:h-[260px] select-none cursor-crosshair touch-none"
                  role="img"
                  aria-label="Three desk equity curves from 09:30 to 16:00 ET"
                  onPointerMove={handleReplayPointerMove}
                  onPointerDown={handleReplayPointerMove}
                  onPointerLeave={handleReplayPointerLeave}
                  onClick={handleReplayChartClick}
                >
                  <defs>
                    <clipPath id="replay-plot-clip">
                      <rect x={xPadL} y={yTop - 8} width={chartW - xPadL - xPadR} height={yBottom - yTop + 16} />
                    </clipPath>
                  </defs>

                  {/* Gridlines */}
                  {[3.0, 1.5, 0.0, -1.5].map((val) => {
                    const y = yOf(val);
                    const hiddenByTag =
                      hoverHit !== null &&
                      hoverFocalY !== null &&
                      Math.abs(y - hoverFocalY) < 15;
                    return (
                      <g key={val}>
                        <line
                          x1={xPadL}
                          y1={y}
                          x2={chartW - xPadR}
                          y2={y}
                          stroke={val === 0 ? 'var(--color-chart-axis)' : 'var(--color-chart-grid)'}
                          strokeWidth={1}
                        />
                        {!hiddenByTag && (
                          <text
                            x={6}
                            y={y + 4}
                            fill="var(--color-chart-text)"
                            fontFamily="JetBrains Mono"
                            fontSize={10.5}
                          >
                            {val > 0 ? `+${val.toFixed(1)}%` : `${val.toFixed(1)}%`}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  <g clipPath="url(#replay-plot-clip)">
                    {/* Desk 3 22m Gap Band (13:10-13:32 ET) */}
                    {visibleDesks['desk-3'] && (
                      <g>
                        <rect
                          x={xOf(220)}
                          y={yTop}
                          width={Math.max(4, xOf(242) - xOf(220))}
                          height={yBottom - yTop}
                          fill="var(--color-warning)"
                          fillOpacity={0.08}
                        />
                        <text
                          x={(xOf(220) + xOf(242)) / 2}
                          y={yTop + 14}
                          textAnchor="middle"
                          fill="var(--color-warning)"
                          fontFamily="JetBrains Mono"
                          fontSize={9.5}
                        >
                          D3 Gap
                        </text>
                      </g>
                    )}

                    {/* SPY Benchmark */}
                    <polyline
                      fill="none"
                      stroke="var(--color-muted)"
                      strokeWidth={1.5}
                      strokeOpacity={0.55}
                      points={spyPoints}
                    />

                    {/* Optional NVDA Price Overlay */}
                    {showNvdaOverlay && (
                      <polyline
                        fill="none"
                        stroke="var(--color-primary-active)"
                        strokeWidth={1.2}
                        strokeOpacity={0.45}
                        strokeDasharray="3,3"
                        points={nvdaPoints}
                      />
                    )}

                    {/* Desk 1 (Solid) */}
                    {visibleDesks['desk-1'] && (
                      <polyline
                        fill="none"
                        stroke="var(--color-desk-1)"
                        strokeWidth={2.5}
                        points={desk1Points}
                      />
                    )}

                    {/* Desk 2 (Dashed) */}
                    {visibleDesks['desk-2'] && (
                      <polyline
                        fill="none"
                        stroke="var(--color-desk-2)"
                        strokeWidth={2}
                        strokeDasharray="6,4"
                        points={desk2Points}
                      />
                    )}

                    {/* Desk 3 (Dotted with gap break — never smoothed across missing interval) */}
                    {visibleDesks['desk-3'] && (
                      <>
                        <polyline
                          fill="none"
                          stroke="var(--color-desk-3)"
                          strokeWidth={2}
                          strokeDasharray="2,3"
                          points={desk3Before}
                        />
                        <polyline
                          fill="none"
                          stroke="var(--color-desk-3)"
                          strokeWidth={2}
                          strokeDasharray="2,3"
                          points={desk3After}
                        />
                      </>
                    )}

                    {/* Virtual Clock Playhead */}
                    <line
                      x1={playheadX}
                      y1={yTop - 6}
                      x2={playheadX}
                      y2={yBottom + 6}
                      stroke="var(--color-primary-active)"
                      strokeWidth={1.5}
                      strokeDasharray="3,3"
                    />

                    {/* Interactive Hover Crosshair & Active Curve Snap Dots */}
                    {hoverHit && (
                      <g className="pointer-events-none" data-testid="replay-crosshair-lines">
                        <line
                          x1={hoverHit.x}
                          y1={yTop - 6}
                          x2={hoverHit.x}
                          y2={yBottom + 6}
                          stroke="var(--color-on-surface)"
                          strokeOpacity={0.48}
                          strokeWidth={1}
                          strokeDasharray="2,2"
                        />
                        {hoverFocalY !== null && (
                          <line
                            x1={xPadL}
                            y1={hoverFocalY}
                            x2={chartW - xPadR}
                            y2={hoverFocalY}
                            stroke="var(--color-on-surface)"
                            strokeOpacity={0.28}
                            strokeWidth={1}
                            strokeDasharray="2,3"
                          />
                        )}
                        {/* SPY Snap Dot */}
                        <circle
                          cx={hoverHit.x}
                          cy={yOf(hoverHit.point.spyPct)}
                          r={3.5}
                          fill="var(--color-canvas)"
                          stroke="var(--color-muted)"
                          strokeWidth={1.8}
                        />
                        {/* Optional NVDA Snap Dot */}
                        {showNvdaOverlay && (
                          <circle
                            cx={hoverHit.x}
                            cy={yOfNvda(hoverHit.point.nvdaPrice)}
                            r={3.5}
                            fill="var(--color-canvas)"
                            stroke="var(--color-primary-active)"
                            strokeWidth={1.8}
                          />
                        )}
                        {/* Desk 1 Snap Marker */}
                        {visibleDesks['desk-1'] && (
                          <g>
                            <circle
                              cx={hoverHit.x}
                              cy={yOf(hoverHit.point.desk1Pct)}
                              r={7}
                              fill="var(--color-desk-1)"
                              fillOpacity={0.18}
                            />
                            <circle
                              cx={hoverHit.x}
                              cy={yOf(hoverHit.point.desk1Pct)}
                              r={4}
                              fill="var(--color-desk-1)"
                              stroke="var(--color-canvas)"
                              strokeWidth={1.5}
                            />
                          </g>
                        )}
                        {/* Desk 2 Snap Marker */}
                        {visibleDesks['desk-2'] && (
                          <g>
                            <circle
                              cx={hoverHit.x}
                              cy={yOf(hoverHit.point.desk2Pct)}
                              r={6.5}
                              fill="var(--color-desk-2)"
                              fillOpacity={0.18}
                            />
                            <circle
                              cx={hoverHit.x}
                              cy={yOf(hoverHit.point.desk2Pct)}
                              r={3.8}
                              fill="var(--color-desk-2)"
                              stroke="var(--color-canvas)"
                              strokeWidth={1.5}
                            />
                          </g>
                        )}
                        {/* Desk 3 Snap Marker (hidden cleanly during missing 22m gap) */}
                        {visibleDesks['desk-3'] && hoverHit.point.desk3Pct !== null && (
                          <g>
                            <circle
                              cx={hoverHit.x}
                              cy={yOf(hoverHit.point.desk3Pct)}
                              r={6.5}
                              fill="var(--color-desk-3)"
                              fillOpacity={0.18}
                            />
                            <circle
                              cx={hoverHit.x}
                              cy={yOf(hoverHit.point.desk3Pct)}
                              r={3.8}
                              fill="var(--color-desk-3)"
                              stroke="var(--color-canvas)"
                              strokeWidth={1.5}
                            />
                          </g>
                        )}
                      </g>
                    )}

                    {/* Clickable Event Markers */}
                    {events.map((evt) => {
                      if (!visibleDesks[evt.deskId]) return null;
                      if (evt.minute < winMin || evt.minute > winMax) return null;
                      const cx = xOf(evt.minute);
                      const cy = yOf(evt.deskPctAtMinute);
                      const isSelected = evt.id === selectedEventId;
                      const strokeColor =
                        evt.kind === 'skipped' || evt.kind === 'gap'
                          ? 'var(--color-warning)'
                          : evt.kind === 'exit'
                            ? 'var(--color-positive)'
                            : 'var(--color-desk-1)';
                      return (
                        <g
                          key={evt.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectEvent(evt);
                          }}
                          className="cursor-pointer"
                        >
                          {isSelected && (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={11}
                              fill="none"
                              stroke="var(--color-primary-active)"
                              strokeWidth={1.2}
                              strokeOpacity={0.7}
                            />
                          )}
                          <circle
                            cx={cx}
                            cy={cy}
                            r={isSelected ? 6.5 : 5}
                            fill="var(--color-canvas)"
                            stroke={strokeColor}
                            strokeWidth={2.5}
                          />
                        </g>
                      );
                    })}
                  </g>

                  {/* Y-axis focal readout tag when hovering */}
                  {hoverHit && hoverFocalY !== null && hoverFocalPct !== null && (
                    <g className="pointer-events-none">
                      <rect
                        x={2}
                        y={Math.max(yTop - 8, Math.min(yBottom - 10, hoverFocalY - 9))}
                        width={43}
                        height={18}
                        rx={3}
                        fill="var(--color-surface)"
                        stroke="var(--color-primary)"
                        strokeWidth={1}
                      />
                      <text
                        x={23.5}
                        y={Math.max(yTop - 8, Math.min(yBottom - 10, hoverFocalY - 9)) + 12.5}
                        textAnchor="middle"
                        fill="var(--color-primary-active)"
                        fontFamily="JetBrains Mono"
                        fontSize={9.5}
                        fontWeight={600}
                      >
                        {hoverFocalPct >= 0 ? `+${hoverFocalPct.toFixed(1)}%` : `${hoverFocalPct.toFixed(1)}%`}
                      </text>
                    </g>
                  )}

                  {/* X-axis labels */}
                  {[
                    { m: winMin, label: formatMinutesToEt(Math.round(winMin)) },
                    { m: Math.round((winMin + winMax) * 0.25), label: formatMinutesToEt(Math.round((winMin + winMax) * 0.25)) },
                    { m: Math.round((winMin + winMax) * 0.5), label: formatMinutesToEt(Math.round((winMin + winMax) * 0.5)) },
                    { m: Math.round((winMin + winMax) * 0.75), label: formatMinutesToEt(Math.round((winMin + winMax) * 0.75)) },
                    { m: winMax, label: `${formatMinutesToEt(Math.round(winMax))} ET` },
                  ].map((tick, idx) => {
                    const tx = xOf(tick.m);
                    const hiddenByTag =
                      hoverHit !== null && Math.abs(tx - hoverHit.x) < 42;
                    if (hiddenByTag) return null;
                    return (
                      <text
                        key={idx}
                        x={tx}
                        y={248}
                        textAnchor={idx === 0 ? 'start' : idx === 4 ? 'end' : 'middle'}
                        fill={Math.abs(minute - tick.m) < 12 ? 'var(--color-primary-active)' : 'var(--color-chart-text)'}
                        fontFamily="JetBrains Mono"
                        fontSize={10.5}
                      >
                        {tick.label}
                      </text>
                    );
                  })}

                  {/* X-axis hover timestamp tag */}
                  {hoverHit && (
                    <g className="pointer-events-none">
                      <rect
                        x={Math.max(xPadL, Math.min(chartW - xPadR - 64, hoverHit.x - 32))}
                        y={233}
                        width={64}
                        height={19}
                        rx={3}
                        fill="var(--color-surface)"
                        stroke="var(--color-primary)"
                        strokeWidth={1}
                      />
                      <text
                        x={Math.max(xPadL, Math.min(chartW - xPadR - 64, hoverHit.x - 32)) + 32}
                        y={246}
                        textAnchor="middle"
                        fill="var(--color-primary-active)"
                        fontFamily="JetBrains Mono"
                        fontSize={9.5}
                        fontWeight={600}
                      >
                        {hoverHit.point.timeEt} ET
                      </text>
                    </g>
                  )}
                </svg>

                {/* Floating Crosshair Tooltip */}
                {hoverHit && replayTooltipPos && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="replay-crosshair-tooltip"
                    className="pointer-events-none absolute z-20 w-[236px] bg-surface/95 backdrop-blur-sm border border-outline-strong rounded-lg shadow-xl px-3 py-2.5 text-[11px] flex flex-col gap-1.5"
                    style={{
                      left: `${replayTooltipPos.leftPx}px`,
                      top: `${replayTooltipPos.topPx}px`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-outline pb-1.5">
                      <span className="font-mono text-[11px] font-semibold text-on-surface tabular-nums truncate">
                        {formatExactReplayTimestamp(
                          hoverHit.minute,
                          activeRun.sessionLabel,
                          hoverHit.matchedEvent
                        )}
                      </span>
                      <span className="font-mono text-[10px] text-muted tabular-nums shrink-0">
                        +{hoverHit.minute}m
                      </span>
                    </div>

                    <div className="flex flex-col gap-1 font-mono tabular-nums">
                      {visibleDesks['desk-1'] && (() => {
                        const pct = hoverHit.point.desk1Pct * exposureFactor;
                        const usd = Math.round(pct * 1000);
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-on-surface">
                              <span
                                className="w-2.5 inline-block shrink-0"
                                style={{ borderTop: '2px solid var(--color-desk-1)' }}
                                aria-hidden="true"
                              />
                              <span>Desk 1</span>
                            </span>
                            <span className={pct >= 0 ? 'text-positive' : 'text-negative'}>
                              {pct >= 0 ? '+' : ''}
                              {pct.toFixed(2)}% ({usd >= 0 ? '+' : '-'}${Math.abs(usd).toLocaleString()})
                            </span>
                          </div>
                        );
                      })()}

                      {visibleDesks['desk-2'] && (() => {
                        const pct = hoverHit.point.desk2Pct * exposureFactor;
                        const usd = Math.round(pct * 1000);
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-on-surface">
                              <span
                                className="w-2.5 inline-block shrink-0"
                                style={{ borderTop: '2px dashed var(--color-desk-2)' }}
                                aria-hidden="true"
                              />
                              <span>Desk 2</span>
                            </span>
                            <span className={pct >= 0 ? 'text-positive' : 'text-negative'}>
                              {pct >= 0 ? '+' : ''}
                              {pct.toFixed(2)}% ({usd >= 0 ? '+' : '-'}${Math.abs(usd).toLocaleString()})
                            </span>
                          </div>
                        );
                      })()}

                      {visibleDesks['desk-3'] && (() => {
                        const isGap = hoverHit.point.desk3Pct === null;
                        const pct = isGap ? null : (hoverHit.point.desk3Pct as number) * exposureFactor;
                        const usd = pct === null ? null : Math.round(pct * 1000);
                        return (
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-on-surface">
                              <span
                                className="w-2.5 inline-block shrink-0"
                                style={{ borderTop: '2px dotted var(--color-desk-3)' }}
                                aria-hidden="true"
                              />
                              <span>Desk 3</span>
                            </span>
                            {isGap || pct === null || usd === null ? (
                              <span className="text-warning">Gap (No feed)</span>
                            ) : (
                              <span className={pct >= 0 ? 'text-positive' : 'text-negative'}>
                                {pct >= 0 ? '+' : ''}
                                {pct.toFixed(2)}% ({usd >= 0 ? '+' : '-'}${Math.abs(usd).toLocaleString()})
                              </span>
                            )}
                          </div>
                        );
                      })()}

                      <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-outline/60">
                        <span className="text-muted">SPY Benchmark</span>
                        <span className="text-muted">
                          {hoverHit.point.spyPct >= 0 ? '+' : ''}
                          {hoverHit.point.spyPct.toFixed(2)}%
                        </span>
                      </div>

                      {showNvdaOverlay && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-primary">NVDA Price</span>
                          <span className="text-primary-active">
                            ${hoverHit.point.nvdaPrice.toFixed(2)}
                          </span>
                        </div>
                      )}
                    </div>

                    {hoverHit.matchedEvent && (
                      <div className="pt-1.5 border-t border-outline flex items-center justify-between gap-2 text-[10.5px]">
                        <span
                          className={`truncate font-medium ${
                            hoverHit.matchedEvent.kind === 'skipped' || hoverHit.matchedEvent.kind === 'gap'
                              ? 'text-warning'
                              : 'text-primary-active'
                          }`}
                        >
                          {hoverHit.matchedEvent.symbol} · {hoverHit.matchedEvent.eventTitle}
                        </span>
                        <span className="font-mono text-[9.5px] text-muted shrink-0">Click</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Scrubber */}
              <div className="flex items-center gap-3 pt-2 border-t border-outline">
                <label htmlFor="replay-scrubber" className="text-[12px] font-semibold text-muted">
                  Timeline
                </label>
                <input
                  id="replay-scrubber"
                  type="range"
                  min={0}
                  max={390}
                  step={1}
                  value={minute}
                  onChange={(e) => {
                    setMinute(Number(e.target.value));
                    setIsPlaying(false);
                  }}
                  className="flex-1 h-2 bg-surface-alt rounded cursor-pointer"
                />
                <span className="font-mono text-[12px] text-muted tabular-nums whitespace-nowrap">
                  {minute} / 390m
                </span>
              </div>

              {/* Event Quick Chips */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {events.map((evt) => (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => selectEvent(evt)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono tabular-nums cursor-pointer transition-colors ${
                      evt.id === selectedEventId
                        ? 'bg-surface border border-primary text-primary-active'
                        : 'bg-surface-alt border border-outline text-muted hover:text-on-surface'
                    }`}
                  >
                    {evt.timeEt.slice(0, 5)} · {evt.symbol}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="bg-well border border-outline rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-surface-alt border-b border-outline">
                  <tr className="text-[11px] font-semibold text-muted">
                    <th scope="col" className="px-4 py-2.5">Time (ET)</th>
                    <th scope="col" className="px-4 py-2.5">Desk</th>
                    <th scope="col" className="px-4 py-2.5">Symbol</th>
                    <th scope="col" className="px-4 py-2.5">Event</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Post-Event</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline font-mono text-[12px] tabular-nums">
                  {events.map((evt) => (
                    <tr
                      key={evt.id}
                      onClick={() => selectEvent(evt)}
                      className={`cursor-pointer transition-colors ${
                        evt.id === selectedEventId ? 'bg-surface' : 'hover:bg-surface-alt'
                      }`}
                    >
                      <td className="px-4 py-2.5 text-on-surface">{evt.timeEt.replace(' ET', '')}</td>
                      <td
                        className="px-4 py-2.5"
                        style={{
                          color:
                            evt.deskId === 'desk-1'
                              ? 'var(--color-desk-1)'
                              : evt.deskId === 'desk-2'
                                ? 'var(--color-desk-2)'
                                : 'var(--color-desk-3)',
                        }}
                      >
                        {evt.deskLabel.split(' · ')[0]}
                      </td>
                      <td className="px-4 py-2.5 text-on-surface">{evt.symbol}</td>
                      <td
                        className={`px-4 py-2.5 font-body ${
                          evt.kind === 'skipped' || evt.kind === 'gap'
                            ? 'text-warning'
                            : 'text-on-surface'
                        }`}
                      >
                        {evt.eventTitle}
                      </td>
                      <td className="px-4 py-2.5 text-right text-muted">
                        {laterOutcomeRevealed ? evt.hypotheticalNet : 'Hidden'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {/* Right 300px Inspector Drawer */}
      <aside
        aria-label="Event and decision inspector"
        className="w-full lg:w-[300px] shrink-0 bg-surface border-t lg:border-t-0 lg:border-l border-outline p-4 flex flex-col gap-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-outline pb-3">
          <div>
            <span
              className={`text-[11px] font-semibold tracking-wide ${
                selectedEvent.kind === 'skipped' || selectedEvent.kind === 'gap'
                  ? 'text-warning'
                  : 'text-positive'
              }`}
            >
              {selectedEvent.eventTitle}
            </span>
            <h2 className="font-headline text-[19px] text-on-surface mt-0.5">
              {selectedEvent.symbol} · {selectedEvent.deskLabel.split(' · ')[0]}
            </h2>
          </div>
          <span className="font-mono text-[12px] text-muted tabular-nums whitespace-nowrap">
            {selectedEvent.timeEt}
          </span>
        </div>

        {/* Observed Then (Strictly isolated from post-event outcomes) */}
        <section className="flex flex-col gap-2">
          <h3 className="text-[11px] font-semibold text-primary tracking-wide">
            Observed Then ({selectedEvent.timeEt})
          </h3>
          <dl className="bg-well border border-outline rounded-lg p-3 grid grid-cols-2 gap-y-1.5 text-[12px]">
            <dt className="text-muted">Packet Ref</dt>
            <dd className="font-mono text-on-surface text-right tabular-nums">
              {selectedEvent.packetRef}
            </dd>
            <dt className="text-muted">Action</dt>
            <dd
              className={`font-mono text-right ${
                selectedEvent.kind === 'skipped' || selectedEvent.kind === 'gap'
                  ? 'text-warning'
                  : 'text-on-surface'
              }`}
            >
              {selectedEvent.action}
            </dd>
            <dt className="text-muted">Fill Basis</dt>
            <dd className="font-mono text-muted text-right">{selectedEvent.fillBasis}</dd>
            <dt className="text-muted">Lesson Cited</dt>
            <dd className="font-mono text-primary text-right">{selectedEvent.lessonCited}</dd>
          </dl>
          <p className="text-[12px] leading-relaxed text-muted bg-surface-alt border border-outline rounded-lg p-3">
            Rationale: {selectedEvent.rationale}
          </p>
        </section>

        {/* Later Outcome — Strictly behind explicit reveal */}
        <section className="flex flex-col gap-2 pt-3 border-t border-outline">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[11px] font-semibold text-muted tracking-wide">
              Later Outcome (Post-Event)
            </h3>
            <button
              type="button"
              aria-expanded={laterOutcomeRevealed}
              onClick={() => setLaterOutcomeRevealed((r) => !r)}
              className="min-h-[32px] px-2.5 rounded bg-surface-alt border border-outline text-[11px] font-semibold text-primary hover:border-primary inline-flex items-center gap-1 cursor-pointer"
            >
              {laterOutcomeRevealed ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Hide Outcome</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reveal Later Outcome</span>
                </>
              )}
            </button>
          </div>

          {laterOutcomeRevealed ? (
            <dl className="bg-well border border-outline rounded-lg p-3 grid grid-cols-2 gap-y-1.5 text-[12px]">
              <dt className="text-muted">+30m Move</dt>
              <dd className={`font-mono text-right tabular-nums ${selectedEvent.outcomePositive ? 'text-positive' : 'text-muted'}`}>
                {selectedEvent.laterMove}
              </dd>
              <dt className="text-muted">Hypothetical Net</dt>
              <dd className={`font-mono text-right tabular-nums ${selectedEvent.outcomePositive ? 'text-positive' : 'text-muted'}`}>
                {selectedEvent.hypotheticalNet}
              </dd>
              <dt className="text-muted">Costs (Est.)</dt>
              <dd className="font-mono text-on-surface text-right tabular-nums">
                {selectedEvent.estimatedCosts}
              </dd>
            </dl>
          ) : (
            <div className="bg-well border border-outline rounded-lg p-3 text-[12px] text-muted">
              Withheld by default to keep <span className="text-on-surface">Observed Then</span> evidence free of hindsight leakage.
            </div>
          )}
        </section>

        <div className="mt-auto flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onNavigate('forensics')}
            className="min-h-[42px] px-4 rounded bg-surface-alt border border-outline-strong text-on-surface text-[13px] font-semibold inline-flex items-center justify-center hover:border-primary transition-colors cursor-pointer"
          >
            Open Forensic Candles
          </button>
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="min-h-[42px] px-4 rounded bg-primary text-on-primary text-[13px] font-semibold inline-flex items-center justify-center hover:bg-primary-active transition-colors cursor-pointer"
          >
            Open Trade Knowledge
          </button>
        </div>
      </aside>
    </div>
  );
};
