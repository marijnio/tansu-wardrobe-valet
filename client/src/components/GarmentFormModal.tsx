import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Upload, Trash2, Clipboard, Check, ExternalLink } from 'lucide-react';
import {
  GARMENT_CATEGORIES,
  GARMENT_SILHOUETTES,
  GARMENT_WARMTHS,
  type CreateGarmentInput,
  type Garment,
  type GarmentCategory,
  type GarmentSilhouette,
  type GarmentWarmth,
  type LaundryStatus,
} from '@tansu/shared';
import { api } from '../api/client';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad/i.test(navigator.userAgent);
const PASTE_SHORTCUT = IS_MAC ? '⌘V' : 'Ctrl+V';
const PREFERRED_IMAGE_MIMES = [
  'image/png',
  'image/webp',
  'image/jpeg',
  'image/gif',
  'image/avif',
];

const SIZE_PLACEHOLDERS: Record<GarmentCategory, string> = {
  top: 'e.g. M, L, 48',
  outerwear: 'e.g. M, L, 48',
  bottom: 'e.g. 32x30, M, 48',
  footwear: 'e.g. EU 43, US 10',
  accessory: 'e.g. One size, M',
};

function normalizeStoreUrl(raw: string): { value: string | null; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null };
  }
  const candidate = !/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed)
    ? `https://${trimmed}`
    : trimmed;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.includes('.')
    ) {
      return { value: candidate };
    }
  } catch {
    // Fall through to validation error
  }
  return {
    value: null,
    error: 'Please enter a valid http:// or https:// store URL.',
  };
}

function extFromMime(mime: string): string {
  switch (mime) {
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
      return 'jpg';
    case 'image/gif':
      return 'gif';
    case 'image/avif':
      return 'avif';
    case 'image/heic':
    case 'image/heif':
      return 'heic';
    default:
      return 'png';
  }
}

function normalizeImageFile(file: File | Blob, fallbackBaseName: string): File {
  const mime = file.type || 'image/png';
  if (file instanceof File && file.name && file.type) {
    return file;
  }
  return new File([file], `${fallbackBaseName}.${extFromMime(mime)}`, {
    type: mime,
  });
}

function extractClipboardImage(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        return normalizeImageFile(file, 'pasted-image');
      }
    }
  }
  for (const file of Array.from(data.files ?? [])) {
    if (file.type.startsWith('image/')) {
      return normalizeImageFile(file, 'pasted-image');
    }
  }
  return null;
}

interface GarmentFormModalProps {
  garment?: Garment | null;
  onClose: () => void;
  onSaved: () => void;
}

export function GarmentFormModal({
  garment,
  onClose,
  onSaved,
}: GarmentFormModalProps) {
  const isEdit = Boolean(garment);
  const existingImageUrl = garment?.thumb_path || garment?.image_path || null;
  const [name, setName] = useState(garment?.name ?? '');
  const [category, setCategory] = useState<GarmentCategory>(
    garment?.category ?? 'top'
  );
  const [silhouette, setSilhouette] = useState<GarmentSilhouette>(
    garment?.silhouette ?? 'boxy'
  );
  const [fabric, setFabric] = useState(garment?.fabric ?? '');
  const [warmth, setWarmth] = useState<GarmentWarmth>(
    garment?.warmth ?? 'mid'
  );
  const [colorsInput, setColorsInput] = useState(
    garment?.colors.join(', ') ?? ''
  );
  const [size, setSize] = useState(garment?.size ?? '');
  const [storeUrl, setStoreUrl] = useState(garment?.store_url ?? '');
  const [maxWears, setMaxWears] = useState(
    garment?.max_wears_before_wash ?? 3
  );
  const [laundryStatus, setLaundryStatus] = useState<LaundryStatus>(
    garment?.laundry_status ?? 'clean'
  );
  const [weatherSensitive, setWeatherSensitive] = useState(
    garment?.weather_sensitive ?? false
  );
  const [notes, setNotes] = useState(garment?.notes ?? '');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(existingImageUrl);
  const [imageSource, setImageSource] = useState<
    'file' | 'paste' | 'drop' | null
  >(null);
  const [justPasted, setJustPasted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const pasteHighlightTimerRef = useRef<number | null>(null);

  const applyImageFile = useCallback(
    (rawFile: File | Blob, source: 'file' | 'paste' | 'drop') => {
      if (rawFile.type && !rawFile.type.startsWith('image/')) {
        setPasteNotice('Only image files can be attached.');
        return;
      }
      if (rawFile.size === 0) {
        setPasteNotice('Image is empty.');
        return;
      }
      if (rawFile.size > MAX_IMAGE_BYTES) {
        setPasteNotice('Image exceeds 10 MB limit.');
        return;
      }

      const normalized = normalizeImageFile(
        rawFile,
        source === 'paste' ? 'pasted-image' : 'garment-image'
      );

      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      const nextUrl = URL.createObjectURL(normalized);
      objectUrlRef.current = nextUrl;

      setImageFile(normalized);
      setPreviewUrl(nextUrl);
      setImageSource(source);
      setPasteNotice(null);
      setError(null);

      if (source !== 'file' && fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      if (pasteHighlightTimerRef.current !== null) {
        window.clearTimeout(pasteHighlightTimerRef.current);
        pasteHighlightTimerRef.current = null;
      }
      if (source === 'paste') {
        setJustPasted(true);
        pasteHighlightTimerRef.current = window.setTimeout(() => {
          setJustPasted(false);
          pasteHighlightTimerRef.current = null;
        }, 2000);
      } else {
        setJustPasted(false);
      }
    },
    []
  );

  const handleClearPendingImage = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    if (pasteHighlightTimerRef.current !== null) {
      window.clearTimeout(pasteHighlightTimerRef.current);
      pasteHighlightTimerRef.current = null;
    }
    setImageFile(null);
    setImageSource(null);
    setJustPasted(false);
    setPasteNotice(null);
    setPreviewUrl(existingImageUrl);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
      }
      if (pasteHighlightTimerRef.current !== null) {
        window.clearTimeout(pasteHighlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      if (saving) return;
      const file = extractClipboardImage(e.clipboardData);
      if (file) {
        e.preventDefault();
        applyImageFile(file, 'paste');
      }
    };
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [applyImageFile, saving]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    if (file) {
      applyImageFile(file, 'file');
    }
  };

  const handlePasteButtonClick = async () => {
    if (!navigator.clipboard || typeof navigator.clipboard.read !== 'function') {
      setPasteNotice(
        `Press ${PASTE_SHORTCUT} anywhere in this modal to paste an image.`
      );
      return;
    }

    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const matchedType =
          PREFERRED_IMAGE_MIMES.find((t) => item.types.includes(t)) ??
          item.types.find((t) => t.startsWith('image/'));
        if (matchedType) {
          const blob = await item.getType(matchedType);
          applyImageFile(blob, 'paste');
          return;
        }
      }
      setPasteNotice('No image found in your clipboard.');
    } catch {
      setPasteNotice(
        `Clipboard access was blocked — press ${PASTE_SHORTCUT} anywhere in this modal instead.`
      );
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith('image/')
    );
    if (file) {
      applyImageFile(file, 'drop');
    } else {
      setPasteNotice('Drop an image file (PNG, JPG, WebP, etc.).');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const normalizedStoreUrl = normalizeStoreUrl(storeUrl);
    if (normalizedStoreUrl.error) {
      setError(normalizedStoreUrl.error);
      return;
    }

    setSaving(true);

    const colors = colorsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: CreateGarmentInput = {
      name: name.trim(),
      category,
      silhouette,
      fabric: fabric.trim(),
      warmth,
      weather_sensitive: weatherSensitive,
      colors,
      size: size.trim() ? size.trim() : null,
      store_url: normalizedStoreUrl.value,
      max_wears_before_wash: Number(maxWears) || 3,
      laundry_status: laundryStatus,
      notes: notes.trim() ? notes.trim() : null,
    };

    try {
      if (garment) {
        await api.updateGarment(garment.id, payload);
        if (imageFile) {
          await api.uploadGarmentImage(garment.id, imageFile);
        }
      } else {
        await api.createGarment(payload, imageFile);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save garment');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!garment) return;
    setSaving(true);
    try {
      await api.deleteGarment(garment.id);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="tansu-modal w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-center justify-between pb-3.5 mb-4 soft-divider">
          <div>
            <p className="text-xs font-medium text-muted m-0">Wardrobe</p>
            <h2 className="text-lg font-semibold m-0">
              {isEdit ? 'Edit piece' : 'Add a piece'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="tansu-btn tansu-btn-secondary p-2"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Image upload */}
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={`flex items-center gap-3.5 p-3.5 rounded-2xl border transition-colors ${isDragging
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                  : justPasted
                    ? 'border-[var(--accent)] bg-[var(--bg)]'
                    : 'bg-[var(--bg)] border-[var(--border)]'
                }`}
            >
              <div className="w-20 h-20 rounded-xl shrink-0 border border-[var(--border)] bg-white overflow-hidden flex items-center justify-center">
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Upload size={18} className="text-muted" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="block text-xs font-medium text-muted m-0">
                    Photo (optional)
                  </label>
                  {imageFile && (
                    <button
                      type="button"
                      onClick={handleClearPendingImage}
                      className="text-xs font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-full border border-[var(--border-strong)] bg-white text-xs font-medium text-[var(--ink)] cursor-pointer hover:bg-[var(--surface)] transition-colors disabled:opacity-50"
                  >
                    <Upload size={13} /> Choose file
                  </button>
                  <button
                    type="button"
                    onClick={handlePasteButtonClick}
                    disabled={saving}
                    title={`Paste image from clipboard (${PASTE_SHORTCUT})`}
                    className={`inline-flex items-center gap-1.5 py-1.5 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${justPasted
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border-strong)] bg-white text-[var(--ink)] hover:bg-[var(--surface)]'
                      }`}
                  >
                    {justPasted ? <Check size={13} /> : <Clipboard size={13} />}
                    {justPasted ? 'Pasted' : 'Paste'}
                  </button>
                </div>
                {pasteNotice ? (
                  <p className="text-xs text-amber-700 mt-1.5 mb-0">
                    {pasteNotice}
                  </p>
                ) : justPasted ? (
                  <p className="text-xs text-[var(--accent)] font-medium mt-1.5 mb-0">
                    Pasted from clipboard — ready to save.
                  </p>
                ) : imageFile ? (
                  <p className="text-xs text-muted mt-1.5 mb-0 truncate">
                    {imageSource === 'paste'
                      ? 'Pasted image ready (saved as WebP).'
                      : `Ready to upload: ${imageFile.name} (saved as WebP).`}
                  </p>
                ) : (
                  <p className="text-xs text-muted mt-1.5 mb-0">
                    Press {PASTE_SHORTCUT} anywhere to paste, drop an image, or pick a file. Saved locally as WebP.
                  </p>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Cropped Duck Canvas Chore Coat"
                className="tansu-input px-3.5 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as GarmentCategory)}
                  className="tansu-input px-3 py-2 text-sm capitalize"
                >
                  {GARMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Silhouette
                </label>
                <select
                  value={silhouette}
                  onChange={(e) =>
                    setSilhouette(e.target.value as GarmentSilhouette)
                  }
                  className="tansu-input px-3 py-2 text-sm capitalize"
                >
                  {GARMENT_SILHOUETTES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Fabric & weight *
                </label>
                <input
                  type="text"
                  required
                  value={fabric}
                  onChange={(e) => setFabric(e.target.value)}
                  placeholder="e.g. 14oz raw denim"
                  className="tansu-input px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Colors
                </label>
                <input
                  type="text"
                  value={colorsInput}
                  onChange={(e) => setColorsInput(e.target.value)}
                  placeholder="e.g. indigo, ecru"
                  className="tansu-input px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            {(() => {
              const previewStoreUrl = normalizeStoreUrl(storeUrl).value;
              return (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">
                      Size
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={size}
                      onChange={(e) => setSize(e.target.value)}
                      placeholder={SIZE_PLACEHOLDERS[category]}
                      className="tansu-input px-3.5 py-2 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-medium text-muted m-0">
                        Store URL (optional)
                      </label>
                      {previewStoreUrl && (
                        <a
                          href={previewStoreUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline no-underline"
                        >
                          Open <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                    <input
                      type="text"
                      inputMode="url"
                      maxLength={500}
                      value={storeUrl}
                      onChange={(e) => setStoreUrl(e.target.value)}
                      placeholder="https://store.example.com/product"
                      className="tansu-input px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Warmth
                </label>
                <select
                  value={warmth}
                  onChange={(e) => setWarmth(e.target.value as GarmentWarmth)}
                  className="tansu-input px-2.5 py-2 text-sm capitalize"
                >
                  {GARMENT_WARMTHS.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Wears / wash
                </label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={maxWears}
                  onChange={(e) => setMaxWears(Number(e.target.value))}
                  className="tansu-input px-3 py-2 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Status
                </label>
                <select
                  value={laundryStatus}
                  onChange={(e) =>
                    setLaundryStatus(e.target.value as LaundryStatus)
                  }
                  className="tansu-input px-2.5 py-2 text-sm"
                >
                  <option value="clean">Clean</option>
                  <option value="needs_wash">Needs wash</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={weatherSensitive}
                onChange={(e) => setWeatherSensitive(e.target.checked)}
                className="w-4 h-4 accent-[var(--accent)] rounded"
              />
              <span className="text-xs text-[var(--ink)]">
                Weather-sensitive material (protect suede, leather, or raw denim from rain)
              </span>
            </label>

            <div>
              <label className="block text-xs font-medium text-muted mb-1">
                Care or styling notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Fit notes, break-in state, or pairing reminders..."
                className="tansu-input px-3.5 py-2 text-sm"
              />
            </div>

            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 gap-3">
              {isEdit ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  className="tansu-btn tansu-btn-secondary px-3.5 py-2 text-xs text-red-700"
                >
                  <Trash2 size={14} /> Delete
                </button>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
                >
                  {saving ? 'Saving...' : isEdit ? 'Save changes' : 'Add piece'}
                </button>
              </div>
            </div>
        </form>
      </div>
    </div>
  );
}
