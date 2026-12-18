import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderDown,
  Loader2,
  Pencil,
  X,
} from 'lucide-react';
import type { CustomCategory, Garment } from '@tansu/shared';
import { api } from '../api/client';
import {
  formatGarmentListingText,
  formatPhotoMeta,
  isLowResPhoto,
  triggerBlobDownload,
} from '../utils/garmentDisplay';

export interface LightboxPhotoItem {
  id?: string;
  imageUrl: string;
  thumbUrl?: string;
  width?: number | null;
  height?: number | null;
  sizeBytes?: number | null;
  isPending?: boolean;
}

interface GarmentPhotoLightboxProps {
  garment?: Garment | null;
  photos?: LightboxPhotoItem[];
  title?: string;
  subtitle?: string | null;
  initialIndex?: number;
  listingText?: string;
  customCategories?: CustomCategory[];
  onClose: () => void;
  onEdit?: (garment: Garment) => void;
  onNotify?: (message: string) => void;
}

export function GarmentPhotoLightbox({
  garment,
  photos,
  title,
  subtitle,
  initialIndex = 0,
  listingText,
  customCategories,
  onClose,
  onEdit,
  onNotify,
}: GarmentPhotoLightboxProps) {
  const items = useMemo<LightboxPhotoItem[]>(() => {
    if (photos && photos.length > 0) return photos;
    if (!garment) return [];
    if (garment.photos && garment.photos.length > 0) {
      return garment.photos.map((p) => ({
        id: p.id,
        imageUrl: p.image_path,
        thumbUrl: p.thumb_path,
        width: p.width,
        height: p.height,
        sizeBytes: p.size_bytes,
      }));
    }
    if (garment.image_path || garment.thumb_path) {
      return [
        {
          imageUrl: (garment.image_path || garment.thumb_path)!,
          thumbUrl: (garment.thumb_path || garment.image_path)!,
        },
      ];
    }
    return [];
  }, [garment, photos]);

  const [activeIndex, setActiveIndex] = useState(() =>
    Math.max(0, Math.min(initialIndex, Math.max(0, items.length - 1)))
  );
  const [downloadingSingle, setDownloadingSingle] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveIndex(
      Math.max(0, Math.min(initialIndex, Math.max(0, items.length - 1)))
    );
  }, [initialIndex, items.length]);

  useEffect(() => {
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    closeBtnRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previousActive?.focus();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (items.length > 1 && e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      } else if (items.length > 1 && e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => (prev + 1) % items.length);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [items.length, onClose]);

  if (items.length === 0) return null;

  const safeIndex = Math.max(0, Math.min(activeIndex, items.length - 1));
  const active = items[safeIndex]!;
  const displayTitle = title?.trim() || garment?.name || 'Garment photo';
  const displaySubtitle =
    subtitle !== undefined ? subtitle : garment?.brand ?? null;
  const savedPhotoCount = items.filter((it) => Boolean(it.id) && !it.isPending).length;

  const effectiveListingText =
    listingText ??
    (garment
      ? formatGarmentListingText(garment, { customCategories })
      : '');

  const metaText = formatPhotoMeta({
    width: active.width ?? null,
    height: active.height ?? null,
    size_bytes: active.sizeBytes ?? null,
  });
  const lowRes = isLowResPhoto({
    width: active.width ?? null,
    height: active.height ?? null,
  });

  const handleDownloadSingle = async () => {
    if (!garment?.id || !active.id || active.isPending || downloadingSingle) {
      return;
    }
    setDownloadingSingle(true);
    setActionError(null);
    try {
      const { blob, filename } = await api.downloadGarmentPhoto(
        garment.id,
        active.id,
        'jpg'
      );
      triggerBlobDownload(blob, filename);
      onNotify?.(`Downloaded ${filename}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not download photo'
      );
    } finally {
      setDownloadingSingle(false);
    }
  };

  const handleDownloadAll = async () => {
    if (!garment?.id || savedPhotoCount < 1 || downloadingZip) return;
    setDownloadingZip(true);
    setActionError(null);
    try {
      const { blob, filename } = await api.downloadAllGarmentPhotos(
        garment.id,
        'jpg'
      );
      triggerBlobDownload(blob, filename);
      onNotify?.(`Downloaded ${filename}`);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Could not download photo archive'
      );
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleCopyListing = async () => {
    if (!effectiveListingText) return;
    setActionError(null);
    try {
      await navigator.clipboard.writeText(effectiveListingText);
      setCopied(true);
      onNotify?.('Copied listing details to clipboard.');
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      setActionError('Clipboard copy failed — copy from the edit modal instead.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${displayTitle} photos`}
        className="tansu-modal w-full max-w-2xl max-h-[92dvh] overflow-y-auto p-4 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 mb-3.5 soft-divider">
          <div className="min-w-0">
            {displaySubtitle && (
              <p className="text-xs font-medium text-muted m-0 truncate">
                {displaySubtitle}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <h2 className="text-base font-semibold m-0 text-[var(--ink)] truncate">
                {displayTitle}
              </h2>
              <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted tabular-nums">
                {safeIndex + 1} / {items.length}
              </span>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            className="tansu-btn tansu-btn-secondary p-2 shrink-0"
            aria-label="Close photo viewer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Full-resolution Photo Stage */}
        <div className="relative rounded-2xl bg-[var(--bg)] border border-[var(--border)] p-2 sm:p-3 flex items-center justify-center min-h-[240px]">
          {items.length > 1 && (
            <button
              type="button"
              onClick={() =>
                setActiveIndex((prev) => (prev - 1 + items.length) % items.length)
              }
              className="absolute left-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/95 hover:bg-white text-[var(--ink)] border border-black/10 shadow-sm flex items-center justify-center cursor-pointer transition-transform active:scale-95"
              aria-label="Previous photo"
              title="Previous photo"
            >
              <ChevronLeft size={16} />
            </button>
          )}

          <img
            src={active.imageUrl}
            alt={`${displayTitle} — photo ${safeIndex + 1}`}
            className="max-h-[56dvh] w-auto max-w-full rounded-xl object-contain block mx-auto select-none bg-white"
          />

          {items.length > 1 && (
            <button
              type="button"
              onClick={() => setActiveIndex((prev) => (prev + 1) % items.length)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-white/95 hover:bg-white text-[var(--ink)] border border-black/10 shadow-sm flex items-center justify-center cursor-pointer transition-transform active:scale-95"
              aria-label="Next photo"
              title="Next photo"
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>

        {/* Photo Metadata */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs">
          {safeIndex === 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-medium text-[11px]">
              Cover
            </span>
          )}
          {active.isPending && (
            <span className="px-2 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted text-[11px]">
              Not saved yet
            </span>
          )}
          {metaText && (
            <span className="px-2.5 py-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-muted text-[11px] tabular-nums">
              {metaText}
            </span>
          )}
          {lowRes && (
            <span
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium"
              title="Photo is under 800 px on the longest side and may look soft on resale platforms"
            >
              <AlertTriangle size={11} />
              Low res (&lt;800px)
            </span>
          )}
        </div>

        {/* Thumbnail Filmstrip */}
        {items.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto pb-1 mt-3">
            {items.map((item, idx) => {
              const isSelected = idx === safeIndex;
              return (
                <button
                  key={`${item.id ?? item.imageUrl}-${idx}`}
                  type="button"
                  onClick={() => setActiveIndex(idx)}
                  aria-pressed={isSelected}
                  aria-label={`View photo ${idx + 1}`}
                  className={`relative w-14 h-14 shrink-0 rounded-xl overflow-hidden border-2 bg-white p-0 cursor-pointer transition-all ${
                    isSelected
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)] opacity-80 hover:opacity-100'
                  }`}
                >
                  <img
                    src={item.thumbUrl || item.imageUrl}
                    alt={`Thumbnail ${idx + 1}`}
                    className="w-full h-full object-cover block"
                  />
                  {idx === 0 && (
                    <span className="absolute bottom-0.5 left-0.5 right-0.5 text-[9px] font-semibold text-center rounded bg-black/65 text-white leading-tight py-0.5">
                      Cover
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}

        {actionError && (
          <div className="mt-3 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
            {actionError}
          </div>
        )}

        {/* Action Bar */}
        <div className="mt-4 pt-3 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {garment?.id && active.id && !active.isPending && (
              <button
                type="button"
                disabled={downloadingSingle}
                onClick={() => void handleDownloadSingle()}
                className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white"
              >
                {downloadingSingle ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Download size={13} />
                )}
                Download JPG
              </button>
            )}

            {garment?.id && savedPhotoCount > 1 && (
              <button
                type="button"
                disabled={downloadingZip}
                onClick={() => void handleDownloadAll()}
                className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white"
              >
                {downloadingZip ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <FolderDown size={13} />
                )}
                Download all (.zip)
              </button>
            )}

            {effectiveListingText && (
              <button
                type="button"
                onClick={() => void handleCopyListing()}
                className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy listing info'}
              </button>
            )}
          </div>

          {garment && onEdit && (
            <button
              type="button"
              onClick={() => onEdit(garment)}
              className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs ml-auto"
            >
              <Pencil size={13} />
              Edit piece
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
