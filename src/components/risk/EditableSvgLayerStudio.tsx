import React, { useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  EyeOff,
  Layers,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { BacktestApiError, generateEditableSvgLayers } from '../../api/backtestClient';

interface EditableSvgLayerStudioProps {
  defaultPrompt: string;
}

interface ParsedLayer {
  uid: string;
  label: string;
  visible: boolean;
  fillOverride: string;
  strokeOverride: string;
}

interface ParsedTextNode {
  index: number;
  text: string;
}

function sanitizeSvgString(rawSvg: string): string {
  return DOMPurify.sanitize(rawSvg, {
    USE_PROFILES: { svg: true, svgFilters: true },
  });
}

function parseSvgStructure(svgString: string): {
  layers: ParsedLayer[];
  texts: ParsedTextNode[];
} {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    if (!svg) return { layers: [], texts: [] };

    const topGroups = Array.from(svg.children).filter(
      (el) => el.tagName.toLowerCase() === 'g'
    );
    const layerNodes = topGroups.length > 0 ? topGroups : Array.from(svg.children);

    const layers: ParsedLayer[] = layerNodes.map((el, idx) => ({
      uid: `layer-${idx}`,
      label:
        el.getAttribute('id') ||
        el.getAttribute('data-name') ||
        el.getAttribute('aria-label') ||
        `Layer ${idx + 1} (${el.tagName})`,
      visible: el.getAttribute('display') !== 'none',
      fillOverride: '',
      strokeOverride: '',
    }));

    const textEls = Array.from(svg.querySelectorAll('text'));
    const texts: ParsedTextNode[] = textEls.slice(0, 16).map((el, index) => ({
      index,
      text: el.textContent ?? '',
    }));

    return { layers, texts };
  } catch {
    return { layers: [], texts: [] };
  }
}

function applyLayerEditsToSvg(
  baseSvg: string,
  layerOrder: ParsedLayer[],
  textEdits: ParsedTextNode[]
): string {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(baseSvg, 'image/svg+xml');
    const svg = doc.querySelector('svg');
    if (!svg) return baseSvg;

    const topGroups = Array.from(svg.children).filter(
      (el) => el.tagName.toLowerCase() === 'g'
    );
    const originalNodes = topGroups.length > 0 ? topGroups : Array.from(svg.children);

    // Apply text edits
    const textEls = Array.from(svg.querySelectorAll('text'));
    for (const edit of textEdits) {
      if (textEls[edit.index]) {
        textEls[edit.index].textContent = edit.text;
      }
    }

    // Reorder & style layers
    const nodeByUid = new Map<string, Element>();
    originalNodes.forEach((node, idx) => nodeByUid.set(`layer-${idx}`, node));

    for (const layer of layerOrder) {
      const node = nodeByUid.get(layer.uid);
      if (!node) continue;
      if (!layer.visible) {
        node.setAttribute('display', 'none');
      } else {
        node.removeAttribute('display');
      }
      if (layer.fillOverride) {
        node.setAttribute('fill', layer.fillOverride);
        node.querySelectorAll('path, rect, circle, polygon, ellipse').forEach((child) => {
          if (child.getAttribute('fill') !== 'none') {
            child.setAttribute('fill', layer.fillOverride);
          }
        });
      }
      if (layer.strokeOverride) {
        node.setAttribute('stroke', layer.strokeOverride);
        node.querySelectorAll('path, rect, circle, polygon, line, polyline').forEach((child) => {
          if (child.getAttribute('stroke') && child.getAttribute('stroke') !== 'none') {
            child.setAttribute('stroke', layer.strokeOverride);
          }
        });
      }
      svg.appendChild(node);
    }

    const serialized = new XMLSerializer().serializeToString(svg);
    return sanitizeSvgString(serialized);
  } catch {
    return baseSvg;
  }
}

export const EditableSvgLayerStudio: React.FC<EditableSvgLayerStudioProps> = ({ defaultPrompt }) => {
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [baseSvg, setBaseSvg] = useState<string>('');
  const [previewPng, setPreviewPng] = useState<string | null>(null);
  const [layers, setLayers] = useState<ParsedLayer[]>([]);
  const [texts, setTexts] = useState<ParsedTextNode[]>([]);

  const renderedSvg = useMemo(() => {
    if (!baseSvg) return '';
    return applyLayerEditsToSvg(baseSvg, layers, texts);
  }, [baseSvg, layers, texts]);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const res = await generateEditableSvgLayers(prompt.trim());
      const cleanSvg = sanitizeSvgString(res.svg);
      const parsed = parseSvgStructure(cleanSvg);
      setBaseSvg(cleanSvg);
      setPreviewPng(res.preview_png_data_url);
      setLayers(parsed.layers);
      setTexts(parsed.texts);
    } catch (err) {
      if (err instanceof BacktestApiError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : 'SVG layer generation failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleLayerVisibility = (uid: string) => {
    setLayers((prev) => prev.map((l) => (l.uid === uid ? { ...l, visible: !l.visible } : l)));
  };

  const moveLayer = (index: number, dir: -1 | 1) => {
    setLayers((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const updateLayerColor = (uid: string, field: 'fillOverride' | 'strokeOverride', value: string) => {
    setLayers((prev) => prev.map((l) => (l.uid === uid ? { ...l, [field]: value } : l)));
  };

  const updateTextCopy = (index: number, value: string) => {
    setTexts((prev) => prev.map((t) => (t.index === index ? { ...t, text: value } : t)));
  };

  const handleDownloadSvg = () => {
    if (!renderedSvg) return;
    const blob = new Blob([renderedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fib-station-risk-diagram-layers.svg';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-label="Editable SVG risk diagram studio"
      className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-primary" aria-hidden="true" />
          <h3 className="font-headline text-[16px] text-on-surface">
            Create Editable SVG Layers · Risk Diagram Studio
          </h3>
        </div>
        <span className="font-mono text-[11px] text-muted">
          gemini-nano-banana-3 · task: svg_layering · DOMPurify sanitized
        </span>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <textarea
          aria-label="Editable SVG diagram prompt"
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe a layered risk alert infographic or portfolio guardrail schematic..."
          className="flex-1 px-3 py-2 rounded-lg bg-well border border-outline text-on-surface text-[13px] focus:border-primary focus:outline-none"
        />
        <div className="flex sm:flex-col gap-2 shrink-0">
          <button
            type="button"
            disabled={loading || !prompt.trim()}
            onClick={() => void handleGenerate()}
            className="min-h-[40px] px-4 rounded-lg bg-primary text-on-primary text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-primary-active disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{loading ? 'Generating Layers...' : 'Generate SVG Layers'}</span>
          </button>
          <button
            type="button"
            onClick={() => setPrompt(defaultPrompt)}
            className="min-h-[34px] px-3 rounded-lg bg-well border border-outline hover:border-primary text-muted hover:text-on-surface text-[11px] font-semibold cursor-pointer"
          >
            Prefill from Risk Book
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-well border border-negative text-[12px] text-negative flex items-start gap-2"
        >
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="font-mono text-[11px] break-words">{error}</div>
        </div>
      )}

      {renderedSvg ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Sanitized SVG Live Canvas */}
          <div className="lg:col-span-7 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                Live Editable Vector Canvas ({layers.length} layers)
              </span>
              <button
                type="button"
                onClick={handleDownloadSvg}
                className="min-h-[30px] px-2.5 rounded bg-well border border-outline hover:border-primary text-on-surface text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export .svg</span>
              </button>
            </div>
            <div
              className="bg-well border border-outline rounded-lg p-3 min-h-[280px] flex items-center justify-center overflow-auto [&_svg]:max-w-full [&_svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: renderedSvg }}
            />
            {previewPng && (
              <details className="text-[11px] text-muted">
                <summary className="cursor-pointer hover:text-on-surface">
                  View original raster preview
                </summary>
                <img
                  src={previewPng}
                  alt="Generated reference preview"
                  className="mt-2 rounded border border-outline max-h-48 object-contain"
                />
              </details>
            )}
          </div>

          {/* Layer Stack & Inline Text Controls */}
          <div className="lg:col-span-5 flex flex-col gap-3 max-h-[420px] overflow-y-auto pr-1">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-1.5">
                Layer Visibility, Order &amp; Restyling
              </div>
              <ul className="flex flex-col gap-1.5">
                {layers.map((layer, idx) => (
                  <li
                    key={layer.uid}
                    className="p-2 rounded bg-well border border-outline flex items-center justify-between gap-2 text-[12px]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        aria-label={`Toggle ${layer.label}`}
                        onClick={() => toggleLayerVisibility(layer.uid)}
                        className="p-1 rounded bg-surface border border-outline text-on-surface cursor-pointer"
                      >
                        {layer.visible ? (
                          <Eye className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
                        )}
                      </button>
                      <span className="font-mono text-[11px] text-on-surface truncate">
                        {layer.label}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="color"
                        aria-label={`Fill color for ${layer.label}`}
                        title="Override layer fill color"
                        value={layer.fillOverride || '#3b82f6'}
                        onChange={(e) => updateLayerColor(layer.uid, 'fillOverride', e.target.value)}
                        className="w-6 h-6 rounded border border-outline bg-surface cursor-pointer"
                      />
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveLayer(idx, -1)}
                        aria-label={`Move ${layer.label} up`}
                        className="p-1 rounded bg-surface border border-outline disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === layers.length - 1}
                        onClick={() => moveLayer(idx, 1)}
                        aria-label={`Move ${layer.label} down`}
                        className="p-1 rounded bg-surface border border-outline disabled:opacity-40 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {texts.length > 0 && (
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted mb-1.5">
                  Edit Vector Text Labels
                </div>
                <div className="flex flex-col gap-1.5">
                  {texts.map((t) => (
                    <input
                      key={t.index}
                      type="text"
                      aria-label={`SVG text label ${t.index + 1}`}
                      value={t.text}
                      onChange={(e) => updateTextCopy(t.index, e.target.value)}
                      className="w-full min-h-[32px] px-2.5 rounded bg-well border border-outline text-on-surface font-mono text-[11px]"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="p-5 rounded-lg bg-well border border-dashed border-outline text-center text-[12px] text-muted">
          Generate a layered SVG risk schematic to toggle individual &lt;g&gt; layers, reorder depth, restyle colors, edit copy inline, and export clean vector artwork.
        </div>
      )}
    </section>
  );
};
