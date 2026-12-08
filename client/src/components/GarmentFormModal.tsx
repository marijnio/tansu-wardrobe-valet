import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  X,
  Upload,
  Trash2,
  Clipboard,
  Check,
  Link2,
  Sparkles,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  AlertCircle,
} from 'lucide-react';
import {
  GARMENT_CONDITIONS,
  GARMENT_CONDITION_LABELS,
  GARMENT_SILHOUETTES,
  GARMENT_WARMTHS,
  computeCostPerWear,
  getActiveCategories,
  getCategoryLabel,
  getCategorySizePlaceholder,
  type BackupImage,
  type CreateGarmentInput,
  type Garment,
  type GarmentCategory,
  type GarmentCondition,
  type GarmentSilhouette,
  type GarmentWarmth,
  type LaundryStatus,
  type ScrapedImageAsset,
} from '@tansu/shared';
import { ApiError, api } from '../api/client';
import { useValet } from '../context/ValetContext';
import {
  formatPrice,
  getCurrencySymbol,
  getTodayIsoDate,
} from '../utils/garmentDisplay';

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

function base64ToImageFile(asset: ScrapedImageAsset): File {
  const binary = atob(asset.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new File([bytes], `imported-product.${extFromMime(asset.mime)}`, {
    type: asset.mime,
  });
}

function fileToBackupImage(file: File): Promise<BackupImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : '';
      if (!base64) {
        reject(new Error('Could not read image'));
        return;
      }
      resolve({
        mime: file.type || 'image/webp',
        data: base64,
      });
    };
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.readAsDataURL(file);
  });
}

interface GarmentFormModalProps {
  garment?: Garment | null;
  defaultCategory?: GarmentCategory;
  onClose: () => void;
  onSaved: () => void;
}

export function GarmentFormModal({
  garment,
  defaultCategory,
  onClose,
  onSaved,
}: GarmentFormModalProps) {
  const { settings, activeValet, openChatWithGarments } = useValet();
  const isEdit = Boolean(garment);
  const existingImageUrl = garment?.thumb_path || garment?.image_path || null;
  const activeCategories = getActiveCategories(settings);
  const initialCategory =
    garment?.category ?? defaultCategory ?? activeCategories[0]?.id ?? 't-shirts';
  const categoryOptions = activeCategories.some((c) => c.id === initialCategory)
    ? activeCategories
    : [
        ...activeCategories,
        {
          id: initialCategory,
          label: getCategoryLabel(initialCategory, settings?.custom_categories),
          isCustom: true,
        },
      ];
  const [name, setName] = useState(garment?.name ?? '');
  const [brand, setBrand] = useState(garment?.brand ?? '');
  const [category, setCategory] = useState<GarmentCategory>(initialCategory);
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
  const [purchaseDate, setPurchaseDate] = useState(
    garment?.purchase_date ?? ''
  );
  const [purchasePriceInput, setPurchasePriceInput] = useState(
    garment?.purchase_price !== null && garment?.purchase_price !== undefined
      ? String(garment.purchase_price)
      : ''
  );
  const [condition, setCondition] = useState<GarmentCondition | ''>(
    garment?.condition ?? ''
  );
  const [wearCountInput, setWearCountInput] = useState<string>(
    String(garment?.wear_count ?? 0)
  );
  const [maxWears, setMaxWears] = useState(
    garment?.max_wears_before_wash ?? 3
  );
  const [wearsSinceWashInput, setWearsSinceWashInput] = useState<string>(
    garment?.wears_since_wash !== null &&
      garment?.wears_since_wash !== undefined
      ? String(garment.wears_since_wash)
      : ''
  );
  const [laundryStatus, setLaundryStatus] = useState<LaundryStatus | ''>(
    garment?.laundry_status ?? ''
  );
  const [weatherSensitive, setWeatherSensitive] = useState(
    garment?.weather_sensitive ?? false
  );
  const [description, setDescription] = useState(garment?.description ?? '');
  const [notes, setNotes] = useState(garment?.notes ?? '');

  const currency = settings?.currency ?? 'EUR';
  const currencySymbol = getCurrencySymbol(currency);
  const parsedPricePreview = (() => {
    const trimmed = purchasePriceInput.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 && n <= 1000000 ? n : null;
  })();
  const parsedWearCountPreview = (() => {
    const trimmed = wearCountInput.trim();
    if (!trimmed) return 0;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 0 && n <= 100000 ? n : null;
  })();
  const cpwPreview = (() => {
    if (parsedPricePreview === null) return null;
    if (parsedWearCountPreview !== null && parsedWearCountPreview > 0) {
      const cpw = computeCostPerWear(parsedPricePreview, parsedWearCountPreview);
      if (cpw === null) return null;
      return `Cost per wear: ${formatPrice(cpw, currency)} across ${parsedWearCountPreview} ${
        parsedWearCountPreview === 1 ? 'wear' : 'wears'
      }`;
    }
    return `Paid ${formatPrice(parsedPricePreview, currency)} · Not worn yet`;
  })();

  // Quick URL import state
  const [importOpen, setImportOpen] = useState(!isEdit);
  const [importUrl, setImportUrl] = useState(garment?.store_url ?? '');
  const [importColor, setImportColor] = useState('');
  const [importSize, setImportSize] = useState(garment?.size ?? '');
  const [skipImages, setSkipImages] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('tansu.import.skipImages') === 'true';
    } catch {
      return false;
    }
  });
  const [rawTextOpen, setRawTextOpen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importSuccessNote, setImportSuccessNote] = useState<string | null>(
    null
  );

  // Image & scraped candidates state
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(existingImageUrl);
  const [imageSource, setImageSource] = useState<
    'file' | 'paste' | 'drop' | 'import' | null
  >(null);
  const [candidateImages, setCandidateImages] = useState<ScrapedImageAsset[]>(
    []
  );
  const [selectedCandidateUrl, setSelectedCandidateUrl] = useState<
    string | null
  >(null);
  const [loadingCandidateUrl, setLoadingCandidateUrl] = useState<string | null>(
    null
  );

  // Description drafting state
  const [draftingDescription, setDraftingDescription] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);

  const [justPasted, setJustPasted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const pasteHighlightTimerRef = useRef<number | null>(null);

  const applyImageFile = useCallback(
    (rawFile: File | Blob, source: 'file' | 'paste' | 'drop' | 'import') => {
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

  const handleImportFromUrl = async () => {
    const trimmedUrl = importUrl.trim();
    const trimmedRaw = rawText.trim();
    if ((!trimmedUrl && !trimmedRaw) || importing || saving) return;

    setImporting(true);
    setImportError(null);
    setImportWarnings([]);
    setImportSuccessNote(null);
    setDraftNotice(null);

    try {
      const res = await api.importGarmentFromUrl({
        url: trimmedUrl || undefined,
        color: importColor.trim() || undefined,
        size: importSize.trim() || undefined,
        raw_text: trimmedRaw || undefined,
        skip_images: skipImages,
      });

      const d = res.draft;
      setName(d.name);
      if (d.brand && (!brand.trim() || !isEdit)) {
        setBrand(d.brand);
      }
      setCategory(d.category);
      setSilhouette(d.silhouette);
      setFabric(d.fabric);
      setWarmth(d.warmth);
      setWeatherSensitive(d.weather_sensitive);
      setColorsInput(d.colors.join(', '));
      setMaxWears(d.max_wears_before_wash);
      if (d.size) setSize(d.size);
      if (
        d.purchase_price !== null &&
        d.purchase_price !== undefined &&
        (!purchasePriceInput.trim() || !isEdit)
      ) {
        setPurchasePriceInput(String(d.purchase_price));
      }
      setDescription(d.description);
      if (d.notes && (!notes.trim() || !isEdit)) {
        setNotes(d.notes);
      }
      if (d.store_url) {
        setStoreUrl(d.store_url);
        setImportUrl(d.store_url);
      }

      setCandidateImages(res.candidate_images);
      setSelectedCandidateUrl(res.selected_image_url);
      if (res.image) {
        applyImageFile(base64ToImageFile(res.image), 'import');
      }

      setImportWarnings(res.warnings);
      setImportSuccessNote(
        res.source === 'llm'
          ? 'Autofilled from product page & AI summary.'
          : 'Autofilled from page metadata (configure an LLM key for richer summaries).'
      );
    } catch (err) {
      if (err instanceof ApiError && err.canPasteText) {
        setRawTextOpen(true);
      }
      setImportError(
        err instanceof Error ? err.message : 'Failed to import product URL.'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleSelectCandidateImage = async (candidate: ScrapedImageAsset) => {
    if (loadingCandidateUrl || saving) return;
    setLoadingCandidateUrl(candidate.url);
    setPasteNotice(null);
    try {
      const res = await api.fetchRemoteImage({
        url: candidate.url,
        referer: /^https?:\/\//i.test(storeUrl.trim())
          ? storeUrl.trim()
          : /^https?:\/\//i.test(importUrl.trim())
          ? importUrl.trim()
          : undefined,
      });
      setSelectedCandidateUrl(candidate.url);
      applyImageFile(base64ToImageFile(res.image), 'import');
    } catch (err) {
      setPasteNotice(
        err instanceof Error ? err.message : 'Could not load selected photo.'
      );
    } finally {
      setLoadingCandidateUrl(null);
    }
  };

  const handleDraftDescription = async () => {
    if (draftingDescription || saving) return;
    setDraftingDescription(true);
    setDraftNotice(null);
    setError(null);

    try {
      const colors = colorsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const pendingImage = imageFile
        ? await fileToBackupImage(imageFile).catch(() => null)
        : null;
      const normalizedStoreUrl = normalizeStoreUrl(storeUrl).value;

      const res = await api.draftGarmentDescription({
        garment_id: garment?.id,
        name: name.trim() || undefined,
        brand: brand.trim() || null,
        category,
        silhouette,
        fabric: fabric.trim() || undefined,
        warmth,
        weather_sensitive: weatherSensitive,
        colors,
        size: size.trim() || null,
        notes: notes.trim() || null,
        store_url: normalizedStoreUrl,
        image: pendingImage,
      });

      setDescription(res.description);
      setDraftNotice(
        res.source === 'llm'
          ? res.used_image
            ? 'Drafted from photo & garment details.'
            : 'Drafted from garment details.'
          : 'Drafted local summary from garment details (no LLM configured).'
      );
    } catch (err) {
      setDraftNotice(
        err instanceof Error ? err.message : 'Could not draft description.'
      );
    } finally {
      setDraftingDescription(false);
    }
  };

  const handleImportInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void handleImportFromUrl();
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

    const trimmedPrice = purchasePriceInput.trim();
    let parsedPurchasePrice: number | null = null;
    if (trimmedPrice) {
      const n = Number(trimmedPrice);
      if (!Number.isFinite(n) || n < 0 || n > 1000000) {
        setError('Purchase price must be a valid amount between 0 and 1,000,000.');
        return;
      }
      parsedPurchasePrice = Math.round(n * 100) / 100;
    }

    const trimmedWearCount = wearCountInput.trim();
    let parsedWearCount = 0;
    if (trimmedWearCount !== '') {
      const n = Number(trimmedWearCount);
      if (!Number.isInteger(n) || n < 0 || n > 100000) {
        setError('Total wears must be a whole number (0 or more).');
        return;
      }
      parsedWearCount = n;
    }

    const trimmedWearsSinceWash = wearsSinceWashInput.trim();
    let parsedWearsSinceWash: number | null = null;
    if (trimmedWearsSinceWash !== '') {
      const n = Number(trimmedWearsSinceWash);
      if (!Number.isInteger(n) || n < 0) {
        setError('Times worn since wash must be a whole number (0 or more).');
        return;
      }
      parsedWearsSinceWash = n;
    }

    setSaving(true);

    const colors = colorsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: CreateGarmentInput = {
      name: name.trim(),
      brand: brand.trim() ? brand.trim() : null,
      category,
      silhouette,
      fabric: fabric.trim(),
      warmth,
      weather_sensitive: weatherSensitive,
      colors,
      size: size.trim() ? size.trim() : null,
      store_url: normalizedStoreUrl.value,
      purchase_date: purchaseDate.trim() ? purchaseDate.trim() : null,
      purchase_price: parsedPurchasePrice,
      condition: condition || null,
      wear_count: parsedWearCount,
      wears_since_wash: parsedWearsSinceWash,
      max_wears_before_wash: Number(maxWears) || 3,
      laundry_status: laundryStatus || null,
      description: description.trim() ? description.trim() : null,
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
        <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 soft-divider">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted m-0">Wardrobe</p>
            <h2 className="text-lg font-semibold m-0">
              {isEdit ? 'Edit piece' : 'Add a piece'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isEdit && garment && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openChatWithGarments([garment]);
                }}
                className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white"
              >
                <Sparkles size={13} />
                <span>Ask {activeValet?.name ?? 'valet'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="tansu-btn tansu-btn-secondary p-2"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Quick fill from product URL */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
            <button
              type="button"
              onClick={() => setImportOpen((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 bg-transparent border-0 p-0 cursor-pointer text-left"
            >
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                <Link2 size={14} className="text-[var(--accent)]" />
                Quick fill from product URL
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-muted">
                {importOpen ? (
                  <>
                    Hide <ChevronUp size={14} />
                  </>
                ) : (
                  <>
                    Open <ChevronDown size={14} />
                  </>
                )}
              </span>
            </button>

            {importOpen && (
              <div className="mt-3 space-y-2.5">
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Product URL
                  </label>
                  <input
                    type="url"
                    value={importUrl}
                    onChange={(e) => setImportUrl(e.target.value)}
                    onKeyDown={handleImportInputKeyDown}
                    placeholder="https://store.example.com/products/..."
                    className="tansu-input px-3 py-1.5 text-xs bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">
                      Color bought
                    </label>
                    <input
                      type="text"
                      value={importColor}
                      onChange={(e) => setImportColor(e.target.value)}
                      onKeyDown={handleImportInputKeyDown}
                      placeholder="e.g. Olive, Indigo"
                      className="tansu-input px-3 py-1.5 text-xs bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">
                      Size bought
                    </label>
                    <input
                      type="text"
                      value={importSize}
                      onChange={(e) => setImportSize(e.target.value)}
                      onKeyDown={handleImportInputKeyDown}
                      placeholder="e.g. M, 32x30, US 10"
                      className="tansu-input px-3 py-1.5 text-xs bg-white"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-col gap-1.5">
                    <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={skipImages}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setSkipImages(checked);
                          try {
                            window.localStorage.setItem(
                              'tansu.import.skipImages',
                              String(checked)
                            );
                          } catch {
                            // Ignore storage error
                          }
                        }}
                        className="w-3.5 h-3.5 accent-[var(--accent)] rounded"
                      />
                      <span>Don’t scrape images (paste or upload your own)</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setRawTextOpen((prev) => !prev)}
                      className="text-xs text-muted hover:text-[var(--ink)] underline cursor-pointer bg-transparent border-0 p-0 text-left w-fit"
                    >
                      {rawTextOpen
                        ? 'Hide pasted product text'
                        : 'Site blocked? Paste product text'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleImportFromUrl()}
                    disabled={
                      importing ||
                      saving ||
                      (!importUrl.trim() && !rawText.trim())
                    }
                    className="tansu-btn tansu-btn-primary px-3.5 py-1.5 text-xs"
                  >
                    {importing ? (
                      <>
                        <Loader2 size={13} className="animate-spin" />
                        Reading page...
                      </>
                    ) : (
                      <>
                        <Sparkles size={13} />
                        Scrape &amp; autofill
                      </>
                    )}
                  </button>
                </div>

                {rawTextOpen && (
                  <div>
                    <label className="block text-xs font-medium text-muted mb-1">
                      Pasted product details
                    </label>
                    <textarea
                      rows={3}
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      placeholder="Copy-paste product title, fabric composition, and fit notes from the store page..."
                      className="tansu-input px-3 py-1.5 text-xs bg-white"
                    />
                  </div>
                )}

                {!settings?.llm_configured && (
                  <p className="text-[11px] text-muted m-0">
                    Tip: Configure an LLM key in your environment for AI-written garment descriptions and visual color matching.
                  </p>
                )}

                {importError && (
                  <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    <span>{importError}</span>
                  </div>
                )}

                {importSuccessNote && (
                  <div className="px-3 py-2 rounded-xl bg-white border border-[var(--border)] text-xs text-[var(--ink)]">
                    <p className="m-0 font-medium">{importSuccessNote}</p>
                    {importWarnings.length > 0 && (
                      <ul className="m-0 mt-1 pl-4 text-muted space-y-0.5">
                        {importWarnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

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
                      : imageSource === 'import'
                      ? 'Imported product photo ready (saved as WebP).'
                      : `Ready to upload: ${imageFile.name} (saved as WebP).`}
                  </p>
                ) : (
                  <p className="text-xs text-muted mt-1.5 mb-0">
                    Press {PASTE_SHORTCUT} anywhere to paste, drop an image, or pick a file. Saved locally as WebP.
                  </p>
                )}
              </div>
            </div>

            {candidateImages.length > 1 && (
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-muted m-0">
                  Scraped product photos ({candidateImages.length}) — click to swap
                </p>
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {candidateImages.map((cand) => {
                    const isSelected = cand.url === selectedCandidateUrl;
                    const isLoading = cand.url === loadingCandidateUrl;
                    return (
                      <button
                        key={cand.url}
                        type="button"
                        onClick={() => void handleSelectCandidateImage(cand)}
                        disabled={Boolean(loadingCandidateUrl) || saving}
                        title={cand.alt || 'Select scraped photo'}
                        className={`relative w-14 h-16 shrink-0 rounded-xl overflow-hidden border-2 bg-white cursor-pointer p-0 transition-all ${
                          isSelected
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <img
                          src={`data:${cand.mime};base64,${cand.data}`}
                          alt={cand.alt || 'Candidate'}
                          className="w-full h-full object-cover block"
                        />
                        {isLoading && (
                          <span className="absolute inset-0 bg-black/35 flex items-center justify-center text-white">
                            <Loader2 size={14} className="animate-spin" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <div className="sm:col-span-3">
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
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-muted mb-1">
                  Brand
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g. Carhartt WIP"
                  className="tansu-input px-3.5 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as GarmentCategory)}
                  className="tansu-input px-3 py-2 text-sm"
                >
                  {categoryOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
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
                      placeholder={getCategorySizePlaceholder(category)}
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
                      maxLength={1000}
                      value={storeUrl}
                      onChange={(e) => setStoreUrl(e.target.value)}
                      placeholder="https://store.example.com/product"
                      className="tansu-input px-3.5 py-2 text-sm"
                    />
                  </div>
                </div>
              );
            })()}

            <div className="space-y-1.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="block text-xs font-medium text-muted m-0">
                      Purchase date
                    </label>
                    <div className="flex items-center gap-2">
                      {purchaseDate && (
                        <button
                          type="button"
                          onClick={() => setPurchaseDate('')}
                          className="text-[11px] font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPurchaseDate(getTodayIsoDate())}
                        className="text-[11px] font-medium text-[var(--accent)] hover:underline cursor-pointer bg-transparent border-0 p-0"
                      >
                        Today
                      </button>
                    </div>
                  </div>
                  <input
                    type="date"
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="tansu-input px-3 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Price ({currencySymbol})
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000000}
                    step="0.01"
                    inputMode="decimal"
                    value={purchasePriceInput}
                    onChange={(e) => setPurchasePriceInput(e.target.value)}
                    placeholder="e.g. 85"
                    className="tansu-input px-3.5 py-2 text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted mb-1">
                    Condition
                  </label>
                  <select
                    value={condition}
                    onChange={(e) =>
                      setCondition(e.target.value as GarmentCondition | '')
                    }
                    className="tansu-input px-2.5 py-2 text-sm"
                  >
                    <option value="">Not specified</option>
                    {GARMENT_CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {GARMENT_CONDITION_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              {cpwPreview && (
                <p className="text-[11px] text-muted m-0 tabular-nums">
                  {cpwPreview}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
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
                  Cleanliness
                </label>
                <select
                  value={laundryStatus}
                  onChange={(e) => {
                    const next = e.target.value as LaundryStatus | '';
                    setLaundryStatus(next);
                    if (next === '') {
                      setWearsSinceWashInput('');
                    } else if (next === 'clean' && wearsSinceWashInput === '') {
                      setWearsSinceWashInput('0');
                    }
                  }}
                  className="tansu-input px-2.5 py-2 text-sm"
                >
                  <option value="">Not tracked</option>
                  <option value="clean">Clean</option>
                  <option value="needs_wash">Needs wash</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Wears since wash
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Not tracked"
                  value={wearsSinceWashInput}
                  onChange={(e) => setWearsSinceWashInput(e.target.value)}
                  className="tansu-input px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-muted mb-1">
                  Total wears
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  step={1}
                  value={wearCountInput}
                  onChange={(e) => setWearCountInput(e.target.value)}
                  className="tansu-input px-3 py-2 text-sm tabular-nums"
                />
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
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-muted m-0">
                  Description (for valet AI)
                </label>
                <button
                  type="button"
                  onClick={() => void handleDraftDescription()}
                  disabled={draftingDescription || saving}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:opacity-80 cursor-pointer bg-transparent border-0 p-0 disabled:opacity-50"
                >
                  {draftingDescription ? (
                    <>
                      <Loader2 size={12} className="animate-spin" />
                      Drafting...
                    </>
                  ) : (
                    <>
                      <Sparkles size={12} />
                      Draft with AI
                    </>
                  )}
                </button>
              </div>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Concise summary of cut, collar/pockets, fabric drape, texture, and formality so your valets understand this piece..."
                className="tansu-input px-3.5 py-2 text-sm"
              />
              {draftNotice && (
                <p className="text-[11px] text-muted mt-1 mb-0">{draftNotice}</p>
              )}
            </div>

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
