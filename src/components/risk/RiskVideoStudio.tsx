import React, { useRef, useState } from 'react';
import { Download, Film, ImagePlus, ShieldAlert, Sparkles, X } from 'lucide-react';
import {
  BacktestApiError,
  generateRiskVideo,
  type GeneratedVideoResponse,
} from '../../api/backtestClient';

interface RiskVideoStudioProps {
  defaultPrompt: string;
}

type VideoMode = 'text' | 'image';

export const RiskVideoStudio: React.FC<RiskVideoStudioProps> = ({ defaultPrompt }) => {
  const [mode, setMode] = useState<VideoMode>('text');
  const [prompt, setPrompt] = useState(defaultPrompt);
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16'>('16:9');
  const [duration, setDuration] = useState<'4s' | '6s' | '8s'>('6s');

  const [imageBase64, setImageBase64] = useState<string>('');
  const [imageMimeType, setImageMimeType] = useState<string>('');
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>('');
  const [imageFilename, setImageFilename] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GeneratedVideoResponse | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Please upload a PNG, JPEG, or WebP image to animate.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setError('Uploaded image must be 10 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return;
      setImagePreviewUrl(dataUrl);
      setImageBase64(dataUrl.slice(commaIdx + 1));
      setImageMimeType(file.type);
      setImageFilename(file.name);
    };
    reader.readAsDataURL(file);
  };

  const clearUploadedImage = () => {
    setImageBase64('');
    setImageMimeType('');
    setImagePreviewUrl('');
    setImageFilename('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleGenerate = async () => {
    setError(null);
    if (!prompt.trim()) {
      setError('Enter a clear visual brief for the video.');
      return;
    }
    if (mode === 'image' && !imageBase64) {
      setError('Upload a PNG, JPEG, or WebP image first to animate it into video.');
      return;
    }

    setLoading(true);
    try {
      const res = await generateRiskVideo({
        prompt: prompt.trim(),
        aspect_ratio: aspectRatio,
        duration,
        ...(mode === 'image'
          ? { image_base64: imageBase64, image_mime_type: imageMimeType }
          : {}),
      });
      setResult(res);
    } catch (err) {
      if (err instanceof BacktestApiError) {
        setError(`${err.code}: ${err.message}`);
      } else {
        setError(err instanceof Error ? err.message : 'Video generation failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Risk briefing video studio"
      className="bg-surface border border-outline rounded-xl p-4 flex flex-col gap-3.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="w-4 h-4 text-primary" aria-hidden="true" />
          <h3 className="font-headline text-[16px] text-on-surface">
            Risk Briefing Video Studio (Text-to-Video &amp; Image-to-Video)
          </h3>
        </div>
        <span className="font-mono text-[11px] text-muted">
          gemini-omni-1.2-flash · 720p · 16:9 / 9:16
        </span>
      </div>

      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex bg-well border border-outline rounded-lg p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => setMode('text')}
            className={`min-h-[34px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
              mode === 'text'
                ? 'bg-surface border border-primary text-primary-active'
                : 'text-muted border border-transparent hover:text-on-surface'
            }`}
          >
            Generate Video from Text
          </button>
          <button
            type="button"
            onClick={() => setMode('image')}
            className={`min-h-[34px] px-3 rounded text-[12px] font-semibold cursor-pointer ${
              mode === 'image'
                ? 'bg-surface border border-primary text-primary-active'
                : 'text-muted border border-transparent hover:text-on-surface'
            }`}
          >
            Animate Image into Video
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="text-[11px] text-muted flex items-center gap-1.5">
            <span>Aspect</span>
            <select
              aria-label="Video aspect ratio"
              value={aspectRatio}
              onChange={(e) => setAspectRatio(e.target.value as '16:9' | '9:16')}
              className="min-h-[32px] px-2 rounded bg-well border border-outline text-on-surface font-mono text-[11px]"
            >
              <option value="16:9">16:9 Landscape</option>
              <option value="9:16">9:16 Portrait</option>
            </select>
          </label>
          <label className="text-[11px] text-muted flex items-center gap-1.5">
            <span>Duration</span>
            <select
              aria-label="Video duration"
              value={duration}
              onChange={(e) => setDuration(e.target.value as '4s' | '6s' | '8s')}
              className="min-h-[32px] px-2 rounded bg-well border border-outline text-on-surface font-mono text-[11px]"
            >
              <option value="4s">4s</option>
              <option value="6s">6s</option>
              <option value="8s">8s</option>
            </select>
          </label>
        </div>
      </div>

      {/* Image Upload Dropzone when in Image-to-Video mode */}
      {mode === 'image' && (
        <div className="p-3 rounded-lg bg-well border border-outline flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {imagePreviewUrl ? (
              <img
                src={imagePreviewUrl}
                alt="Uploaded frame to animate"
                className="w-16 h-12 rounded object-cover border border-outline shrink-0"
              />
            ) : (
              <div className="w-16 h-12 rounded bg-surface border border-dashed border-outline flex items-center justify-center shrink-0">
                <ImagePlus className="w-5 h-5 text-muted" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-on-surface truncate">
                {imageFilename || 'Upload a chart snapshot or studio frame (PNG, JPEG, WebP)'}
              </div>
              <div className="text-[11px] text-muted">
                Max 10 MB · Animates seamlessly into {aspectRatio} video
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleFileChange}
              aria-label="Upload image to animate into video"
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[34px] px-3 rounded bg-surface border border-outline hover:border-primary text-on-surface text-[12px] font-semibold cursor-pointer"
            >
              {imagePreviewUrl ? 'Replace Image' : 'Choose Image'}
            </button>
            {imagePreviewUrl && (
              <button
                type="button"
                onClick={clearUploadedImage}
                aria-label="Remove uploaded image"
                className="min-h-[34px] px-2 rounded bg-surface border border-outline hover:border-negative text-muted hover:text-negative cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Prompt Input & Action */}
      <div className="flex flex-col sm:flex-row gap-2">
        <textarea
          aria-label="Video generation prompt"
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            mode === 'image'
              ? 'Describe how the uploaded risk snapshot should animate (e.g., slow camera push, glowing threshold plane sweep)...'
              : 'Describe a cinematic risk briefing visualization from text...'
          }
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
            <span>
              {loading
                ? 'Rendering Video...'
                : mode === 'image'
                  ? 'Animate Image'
                  : 'Generate Video'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setPrompt(defaultPrompt)}
            className="min-h-[34px] px-3 rounded-lg bg-well border border-outline hover:border-primary text-muted hover:text-on-surface text-[11px] font-semibold cursor-pointer"
          >
            Prefill from Alerts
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

      {result ? (
        <div className="bg-well border border-outline rounded-lg p-3 flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-positive">
              {result.mode === 'image_to_video' ? 'Image-to-Video' : 'Text-to-Video'} ·{' '}
              {result.aspect_ratio} · {result.duration} · {result.model}
            </span>
            <a
              href={result.video_data_url}
              download={`fib-station-risk-${result.mode}.mp4`}
              className="min-h-[30px] px-2.5 rounded bg-surface border border-outline hover:border-primary text-on-surface text-[11px] font-semibold inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download MP4</span>
            </a>
          </div>
          <video
            src={result.video_data_url}
            controls
            playsInline
            className={`w-full rounded-lg border border-outline bg-black ${
              result.aspect_ratio === '9:16' ? 'max-h-[420px] max-w-[260px] mx-auto' : 'max-h-[380px]'
            }`}
          />
        </div>
      ) : (
        <div className="p-4 rounded-lg bg-well border border-dashed border-outline text-center text-[12px] text-muted">
          {loading
            ? 'Generating 720p video with Gemini Omni 1.2 Flash — this can take up to 60 seconds...'
            : 'Generate a 16:9 or 9:16 risk briefing video from text, or upload a chart image to animate it.'}
        </div>
      )}
    </section>
  );
};
