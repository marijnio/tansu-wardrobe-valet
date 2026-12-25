import React, { useEffect, useMemo, useState } from 'react';
import { Copy, Download, Loader2, Share2, X } from 'lucide-react';
import { useValet } from '../context/ValetContext';
import { triggerBlobDownload } from '../utils/garmentDisplay';
import {
  canCopyImageToClipboard,
  canNativeShareImageFile,
  renderOutfitShareImage,
  type OutfitShareOptions,
  type RenderedOutfitShareImage,
  type ShareableOutfit,
} from '../utils/outfitShareImage';

interface OutfitShareModalProps {
  outfit: ShareableOutfit;
  onClose: () => void;
}

export function OutfitShareModal({ outfit, onClose }: OutfitShareModalProps) {
  const { showToast } = useValet();
  const hasBriefing = Boolean(outfit.briefing?.trim());
  const hasWeather = Boolean(outfit.weatherSummary?.trim() || outfit.dateLabel?.trim());
  const hasValet = Boolean(outfit.valet);

  const [options, setOptions] = useState<OutfitShareOptions>({
    includeBriefing: hasBriefing,
    includeWeather: hasWeather,
    includeValetBadge: hasValet,
  });
  const [rendered, setRendered] = useState<RenderedOutfitShareImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'share' | 'copy' | null>(null);

  useEffect(() => {
    let cancelled = false;
    let localUrl: string | null = null;
    setRendering(true);
    setError(null);

    renderOutfitShareImage(outfit, options)
      .then((result) => {
        if (cancelled) return;
        localUrl = URL.createObjectURL(result.blob);
        setRendered(result);
        setPreviewUrl(localUrl);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Failed to generate outfit image.'
        );
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
      if (localUrl) {
        URL.revokeObjectURL(localUrl);
      }
    };
  }, [outfit, options]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const shareFile = useMemo(() => {
    if (!rendered) return null;
    return new File([rendered.blob], rendered.filename, {
      type: 'image/png',
    });
  }, [rendered]);

  const canNativeShare = useMemo(
    () => (shareFile ? canNativeShareImageFile(shareFile) : false),
    [shareFile]
  );
  const canCopy = useMemo(() => canCopyImageToClipboard(), []);

  const handleNativeShare = async () => {
    if (!shareFile) return;
    setBusyAction('share');
    try {
      await navigator.share({
        files: [shareFile],
        title: outfit.title,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      showToast('Could not open share sheet. Try downloading the image instead.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownload = () => {
    if (!rendered) return;
    triggerBlobDownload(rendered.blob, rendered.filename);
    showToast('Outfit image downloaded.');
  };

  const handleCopy = async () => {
    if (!rendered || !canCopy) return;
    setBusyAction('copy');
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ 'image/png': rendered.blob }),
      ]);
      showToast('Outfit image copied — paste into WhatsApp or Telegram.');
    } catch {
      showToast('Could not copy image. Try downloading the PNG instead.');
    } finally {
      setBusyAction(null);
    }
  };

  const toggleOption = (key: keyof OutfitShareOptions) => {
    setOptions((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Share outfit image"
    >
      <div
        className="tansu-modal w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-[var(--ink)] m-0 truncate">
              Share outfit
            </h2>
            <p className="text-xs text-muted m-0 mt-0.5 truncate">
              {outfit.title} · ready for WhatsApp, Telegram, or saving
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="tansu-btn tansu-btn-ghost p-1.5 shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* Toggle Pills */}
        {(hasBriefing || hasWeather || hasValet) && (
          <div className="px-5 py-3 border-b border-[var(--border)] bg-[var(--bg)]/60 flex flex-wrap items-center gap-2 shrink-0">
            <span className="text-[11px] font-medium text-muted mr-0.5">
              Include:
            </span>
            {hasBriefing && (
              <button
                type="button"
                aria-pressed={options.includeBriefing}
                onClick={() => toggleOption('includeBriefing')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer border transition-colors ${
                  options.includeBriefing
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)]'
                    : 'bg-white border-[var(--border)] text-muted hover:text-[var(--ink)]'
                }`}
              >
                Valet note
              </button>
            )}
            {hasWeather && (
              <button
                type="button"
                aria-pressed={options.includeWeather}
                onClick={() => toggleOption('includeWeather')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer border transition-colors ${
                  options.includeWeather
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)]'
                    : 'bg-white border-[var(--border)] text-muted hover:text-[var(--ink)]'
                }`}
              >
                Weather
              </button>
            )}
            {hasValet && (
              <button
                type="button"
                aria-pressed={options.includeValetBadge}
                onClick={() => toggleOption('includeValetBadge')}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer border transition-colors ${
                  options.includeValetBadge
                    ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)]'
                    : 'bg-white border-[var(--border)] text-muted hover:text-[var(--ink)]'
                }`}
              >
                Valet badge
              </button>
            )}
          </div>
        )}

        {/* Live Preview */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1 min-h-0 bg-[var(--bg)] flex flex-col items-center justify-center">
          {error ? (
            <div className="p-6 text-center text-xs text-muted space-y-2">
              <p className="m-0 text-[var(--ink)] font-medium">
                Could not generate preview
              </p>
              <p className="m-0">{error}</p>
            </div>
          ) : previewUrl ? (
            <div className="relative w-full flex justify-center">
              <img
                src={previewUrl}
                alt={`Shareable preview of ${outfit.title}`}
                className={`max-w-full max-h-[56vh] w-auto h-auto rounded-xl border border-[var(--border)] shadow-sm object-contain transition-opacity ${
                  rendering ? 'opacity-60' : 'opacity-100'
                }`}
              />
              {rendering && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/90 border border-[var(--border)] text-xs font-medium text-[var(--ink)] shadow-xs">
                    <Loader2 size={13} className="animate-spin" /> Updating…
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="py-16 flex flex-col items-center gap-2 text-xs text-muted">
              <Loader2 size={20} className="animate-spin" />
              <span>Rendering lookbook image…</span>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-[var(--border)] bg-white flex flex-wrap items-center justify-end gap-2 shrink-0">
          {canCopy && (
            <button
              type="button"
              disabled={!rendered || rendering || busyAction !== null}
              onClick={() => void handleCopy()}
              className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs bg-white"
            >
              {busyAction === 'copy' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Copy size={13} />
              )}
              <span>Copy image</span>
            </button>
          )}
          <button
            type="button"
            disabled={!rendered || rendering || busyAction !== null}
            onClick={handleDownload}
            className={`tansu-btn px-3.5 py-2 text-xs ${
              canNativeShare
                ? 'tansu-btn-secondary bg-white'
                : 'tansu-btn-primary'
            }`}
          >
            <Download size={13} />
            <span>Download PNG</span>
          </button>
          {canNativeShare && (
            <button
              type="button"
              disabled={!shareFile || rendering || busyAction !== null}
              onClick={() => void handleNativeShare()}
              className="tansu-btn tansu-btn-primary px-4 py-2 text-xs"
            >
              {busyAction === 'share' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Share2 size={13} />
              )}
              <span>Share…</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
