import React from 'react';
import { Check } from 'lucide-react';
import { LabView, ThemeVariant } from '../../types/lab';

interface ThemeSpecsViewProps {
  theme: ThemeVariant;
  onThemeChange: (t: ThemeVariant) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
  onNavigate: (view: LabView) => void;
}

export const ThemeSpecsView: React.FC<ThemeSpecsViewProps> = ({
  theme,
  onThemeChange,
  reducedMotion,
  onToggleReducedMotion,
  onNavigate,
}) => {
  return (
    <main className="flex-1 p-4 md:p-6 flex flex-col gap-6 max-w-[1440px] w-full mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-outline pb-4">
        <div>
          <h2 className="font-headline text-[24px] text-on-surface">
            Theme Variants &amp; Accessibility Spec
          </h2>
          <p className="text-[13px] text-muted mt-1">
            Switch live between Obsidian Forest, Calm Ocean (with reduced motion), and Host Light warm paper theme.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleReducedMotion}
            className={`min-h-[40px] px-3.5 rounded border text-[12px] font-semibold cursor-pointer ${
              reducedMotion
                ? 'bg-well border-primary text-primary-active'
                : 'bg-surface border-outline text-on-surface hover:border-primary'
            }`}
          >
            Reduced Motion: {reducedMotion ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('replay')}
            className="min-h-[40px] px-4 rounded bg-surface border border-outline-strong text-on-surface text-[13px] font-semibold hover:border-primary cursor-pointer"
          >
            Return to Main Results
          </button>
        </div>
      </div>

      {/* Live Theme Variant Cards */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Obsidian Forest */}
        <article
          style={{ backgroundColor: '#070B09', borderColor: theme === 'obsidian' ? '#E8C97D' : '#1D2822', color: '#F2EFE4' }}
          className="border-2 rounded-xl p-5 flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-[18px]">Obsidian Forest</h3>
              <p className="text-[12px]" style={{ color: '#A3B2A8' }}>
                Default deep mineral canvas (#070B09) with warm gold accents (#C9A96A).
              </p>
            </div>
            {theme === 'obsidian' && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px]" style={{ color: '#E8C97D' }}>
                <Check className="w-3.5 h-3.5" /> Active
              </span>
            )}
          </div>
          <div
            style={{ backgroundColor: '#0C120E', borderColor: '#1D2822' }}
            className="border rounded-lg p-3.5 flex flex-col gap-2"
          >
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] font-semibold" style={{ color: '#A3B2A8' }}>Fri Dec 18 · Desk 1</span>
              <span className="font-mono text-[18px] tabular-nums" style={{ color: '#1FC77E' }}>+2.84%</span>
            </div>
            <p className="text-[12px]">High-contrast dark room workstation for extended replay sessions.</p>
          </div>
          <button
            type="button"
            onClick={() => onThemeChange('obsidian')}
            style={{ backgroundColor: '#C9A96A', color: '#070B09' }}
            className="min-h-[40px] rounded text-[13px] font-semibold mt-auto cursor-pointer"
          >
            Apply Obsidian Forest
          </button>
        </article>

        {/* Calm Ocean */}
        <article
          style={{ backgroundColor: '#081317', borderColor: theme === 'ocean' ? '#E8C97D' : '#1D3640', color: '#EEF4F5' }}
          className="border-2 rounded-xl p-5 flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-[18px]">Calm Ocean Variant</h3>
              <p className="text-[12px]" style={{ color: '#98B0B8' }}>
                Deep slate-ocean surface (#0A171C) with opaque fallback (#081317) &amp; reduced motion.
              </p>
            </div>
            {theme === 'ocean' && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px]" style={{ color: '#E8C97D' }}>
                <Check className="w-3.5 h-3.5" /> Active
              </span>
            )}
          </div>
          <div
            style={{ backgroundColor: '#0A171C', borderColor: '#1D3640' }}
            className="border rounded-lg p-3.5 flex flex-col gap-2"
          >
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] font-semibold" style={{ color: '#98B0B8' }}>Fri Dec 18 · Desk 1</span>
              <span className="font-mono text-[18px] tabular-nums" style={{ color: '#2DD4A0' }}>+2.84%</span>
            </div>
            <p className="text-[12px]">Preserves Marcellus, Instrument Sans, and JetBrains Mono with zero layout shifts.</p>
          </div>
          <button
            type="button"
            onClick={() => onThemeChange('ocean')}
            style={{ backgroundColor: '#C9A96A', color: '#071014' }}
            className="min-h-[40px] rounded text-[13px] font-semibold mt-auto cursor-pointer"
          >
            Apply Calm Ocean
          </button>
        </article>

        {/* Host Light */}
        <article
          style={{ backgroundColor: '#FAF9F5', borderColor: theme === 'light' ? '#8A6B2E' : '#D4D0C5', color: '#121814' }}
          className="border-2 rounded-xl p-5 flex flex-col gap-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-headline text-[18px]">Host Light Variant</h3>
              <p className="text-[12px]" style={{ color: '#4F5D54' }}>
                Warm paper surfaces (#FAF9F5 / #F6F5F0) with deep mineral ink (#121814).
              </p>
            </div>
            {theme === 'light' && (
              <span className="inline-flex items-center gap-1 font-mono text-[11px]" style={{ color: '#8A6B2E' }}>
                <Check className="w-3.5 h-3.5" /> Active
              </span>
            )}
          </div>
          <div
            style={{ backgroundColor: '#F6F5F0', borderColor: '#D4D0C5' }}
            className="border rounded-lg p-3.5 flex flex-col gap-2"
          >
            <div className="flex justify-between items-baseline">
              <span className="text-[11px] font-semibold" style={{ color: '#4F5D54' }}>Fri Dec 18 · Desk 1</span>
              <span className="font-mono text-[18px] tabular-nums" style={{ color: '#8A6B2E' }}>+2.84%</span>
            </div>
            <p className="text-[12px]">Shares identical layout grid, 44px touch targets, and tabular numerals.</p>
          </div>
          <button
            type="button"
            onClick={() => onThemeChange('light')}
            style={{ backgroundColor: '#8A6B2E', color: '#FAF9F5' }}
            className="min-h-[40px] rounded text-[13px] font-semibold mt-auto cursor-pointer"
          >
            Apply Host Light
          </button>
        </article>
      </section>

      {/* Accessibility & Layout Spec Notes */}
      <section className="bg-surface border border-outline rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div>
          <h3 className="font-headline text-[15px] text-on-surface mb-2">Keyboard Focus Order</h3>
          <ol className="list-decimal list-inside text-[13px] text-muted space-y-1">
            <li>Back to Grid</li>
            <li>Destination Tabs (Setup / Replay / Compare / History)</li>
            <li>Run Simulation / Schedule</li>
            <li>Setup Rail Controls</li>
            <li>Transport &amp; Virtual Clock Scrubber</li>
            <li>Chart / Table Toggle &amp; Markers</li>
            <li>Inspector Drawer &amp; Export</li>
          </ol>
        </div>
        <div>
          <h3 className="font-headline text-[15px] text-on-surface mb-2">Responsive Rules</h3>
          <ul className="text-[13px] text-muted space-y-1.5">
            <li>≥1180px: 288px Rail + Chart + 300px Inspector</li>
            <li>769–1179px: Inspector collapses cleanly below canvas</li>
            <li>≤768px (390px / 375px): Single column, chart above details, zero horizontal scroll</li>
          </ul>
        </div>
        <div>
          <h3 className="font-headline text-[15px] text-on-surface mb-2">Typography &amp; Tokens</h3>
          <p className="text-[13px] text-muted leading-relaxed">
            Marcellus for editorial headings, Instrument Sans for UI prose and controls, JetBrains Mono with tabular numerals for all financial metrics and timestamps.
          </p>
        </div>
      </section>
    </main>
  );
};
