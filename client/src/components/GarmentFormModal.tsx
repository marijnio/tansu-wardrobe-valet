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
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Copy,
  Download,
  FolderDown,
  Star,
  Images,
} from 'lucide-react';
import {
  GARMENT_CONDITIONS,
  GARMENT_CONDITION_LABELS,
  GARMENT_SILHOUETTES,
  GARMENT_WARMTHS,
  MAX_GARMENT_IMAGE_BYTES,
  MAX_GARMENT_PHOTOS,
  getActiveCategories,
  getCategoryLabel,
  getCategorySizePlaceholder,
  type AiRequestTrace,
  type BackupImage,
  type CreateGarmentInput,
  type Garment,
  type GarmentCareStatus,
  type GarmentCategory,
  type GarmentCondition,
  type GarmentPhoto,
  type GarmentSilhouette,
  type GarmentWarmth,
  type LlmModelMode,
  type ScrapedImageAsset,
} from '@tansu/shared';
import { ApiError, api } from '../api/client';
import { useValet } from '../context/ValetContext';
import {
  formatGarmentListingText,
  formatPhotoBytes,
  formatPhotoMeta,
  getCurrencySymbol,
  getTodayIsoDate,
  isLowResPhoto,
  triggerBlobDownload,
} from '../utils/garmentDisplay';
import { AiRequestInspector } from './AiRequestInspector';
import {
  GarmentPhotoLightbox,
  type LightboxPhotoItem,
} from './GarmentPhotoLightbox';
import { LlmModelToggle } from './LlmModelToggle';

const MAX_IMAGE_BYTES = MAX_GARMENT_IMAGE_BYTES;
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

function extractClipboardImages(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) {
        files.push(normalizeImageFile(file, 'pasted-image'));
      }
    }
  }
  if (files.length > 0) return files;
  for (const file of Array.from(data.files ?? [])) {
    if (file.type.startsWith('image/')) {
      files.push(normalizeImageFile(file, 'pasted-image'));
    }
  }
  return files;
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

type StagedPhoto =
  | {
      kind: 'existing';
      key: string;
      photoId: string;
      imagePath: string;
      thumbPath: string;
      width: number | null;
      height: number | null;
      sizeBytes: number | null;
      candidateUrl?: string;
    }
  | {
      kind: 'pending';
      key: string;
      file: File;
      previewUrl: string;
      source: 'file' | 'paste' | 'drop' | 'import';
      candidateUrl?: string;
    };

interface GarmentFormModalProps {
  garment?: Garment | null;
  defaultCategory?: GarmentCategory;
  initialImportUrl?: string;
  autoImport?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function GarmentFormModal({
  garment,
  defaultCategory,
  initialImportUrl,
  autoImport = false,
  onClose,
  onSaved,
}: GarmentFormModalProps) {
  const { settings, activeValet, openChatWithGarments, showToast } = useValet();
  const [createdGarment, setCreatedGarment] = useState<Garment | null>(null);
  const activeGarment = garment ?? createdGarment;
  const isEdit = Boolean(activeGarment);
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
  const [storeUrl, setStoreUrl] = useState(
    garment?.store_url ?? initialImportUrl ?? ''
  );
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
  const [careStatus, setCareStatus] = useState<GarmentCareStatus>(
    garment?.care_status ?? 'ready'
  );
  const [weatherSensitive, setWeatherSensitive] = useState(
    garment?.weather_sensitive ?? false
  );
  const [description, setDescription] = useState(garment?.description ?? '');
  const [notes, setNotes] = useState(garment?.notes ?? '');

  const currency = settings?.currency ?? 'EUR';
  const currencySymbol = getCurrencySymbol(currency);

  // Quick URL import state
  const [importOpen, setImportOpen] = useState(!Boolean(garment));
  const [importUrl, setImportUrl] = useState(
    garment?.store_url ?? initialImportUrl ?? ''
  );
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

  // Multi-photo gallery & scraped candidates state
  const [stagedPhotos, setStagedPhotos] = useState<StagedPhoto[]>(() =>
    (garment?.photos ?? []).map((p) => ({
      kind: 'existing',
      key: p.id,
      photoId: p.id,
      imagePath: p.image_path,
      thumbPath: p.thumb_path,
      width: p.width,
      height: p.height,
      sizeBytes: p.size_bytes,
    }))
  );
  const [removedExistingIds, setRemovedExistingIds] = useState<string[]>([]);
  const [dragPhotoIdx, setDragPhotoIdx] = useState<number | null>(null);
  const [dragOverPhotoIdx, setDragOverPhotoIdx] = useState<number | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingPhotoId, setDownloadingPhotoId] = useState<string | null>(
    null
  );
  const [copiedListing, setCopiedListing] = useState(false);

  const [candidateImages, setCandidateImages] = useState<ScrapedImageAsset[]>(
    []
  );
  const [loadingCandidateUrl, setLoadingCandidateUrl] = useState<string | null>(
    null
  );

  // Description drafting state
  const [draftingDescription, setDraftingDescription] = useState(false);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [importTrace, setImportTrace] = useState<AiRequestTrace | null>(null);
  const [draftTrace, setDraftTrace] = useState<AiRequestTrace | null>(null);
  const [llmMode, setLlmMode] = useState<LlmModelMode>(
    settings?.llm_default_mode ?? 'default'
  );

  useEffect(() => {
    if (settings?.llm_default_mode) {
      setLlmMode(settings.llm_default_mode);
    }
  }, [settings?.llm_default_mode]);

  const [justPasted, setJustPasted] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlsRef = useRef<Set<string>>(new Set());
  const pasteHighlightTimerRef = useRef<number | null>(null);
  const copyListingTimerRef = useRef<number | null>(null);
  const didMutateServerRef = useRef(false);
  const stagedPhotosRef = useRef(stagedPhotos);
  stagedPhotosRef.current = stagedPhotos;

  const handleModalClose = useCallback(() => {
    if (didMutateServerRef.current) {
      onSaved();
    } else {
      onClose();
    }
  }, [onClose, onSaved]);

  const appendImageFiles = useCallback(
    (
      rawFiles: Array<File | Blob>,
      source: 'file' | 'paste' | 'drop' | 'import',
      options?: { candidateUrl?: string }
    ) => {
      if (rawFiles.length === 0) return;

      const validFiles: File[] = [];
      let rejectedReason: string | null = null;

      for (const rawFile of rawFiles) {
        if (rawFile.type && !rawFile.type.startsWith('image/')) {
          rejectedReason = 'Only image files can be attached.';
          continue;
        }
        if (rawFile.size === 0) {
          rejectedReason = 'Skipped empty image.';
          continue;
        }
        if (rawFile.size > MAX_IMAGE_BYTES) {
          rejectedReason = 'One or more images exceed the 20 MB limit.';
          continue;
        }
        validFiles.push(
          normalizeImageFile(
            rawFile,
            source === 'paste' ? 'pasted-image' : 'garment-image'
          )
        );
      }

      if (validFiles.length === 0) {
        if (rejectedReason) setPasteNotice(rejectedReason);
        return;
      }

      const current = stagedPhotosRef.current;
      if (
        options?.candidateUrl &&
        current.some((p) => p.candidateUrl === options.candidateUrl)
      ) {
        return;
      }

      const remaining = MAX_GARMENT_PHOTOS - current.length;
      if (remaining <= 0) {
        setPasteNotice(`Maximum ${MAX_GARMENT_PHOTOS} photos per piece reached.`);
        return;
      }

      const toAdd = validFiles.slice(0, remaining);
      let hitLimitNotice: string | null = null;
      if (validFiles.length > remaining) {
        hitLimitNotice = `Added ${toAdd.length} photo${
          toAdd.length === 1 ? '' : 's'
        } (limit is ${MAX_GARMENT_PHOTOS} per piece).`;
      }

      const nextItems: StagedPhoto[] = toAdd.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        objectUrlsRef.current.add(previewUrl);
        return {
          kind: 'pending',
          key: `pending-${crypto.randomUUID()}`,
          file,
          previewUrl,
          source,
          candidateUrl: options?.candidateUrl,
        };
      });

      const nextList = [...current, ...nextItems];
      stagedPhotosRef.current = nextList;
      setStagedPhotos(nextList);

      setPasteNotice(hitLimitNotice || rejectedReason);
      setError(null);

      if (source !== 'file' && fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      if (pasteHighlightTimerRef.current !== null) {
        window.clearTimeout(pasteHighlightTimerRef.current);
        pasteHighlightTimerRef.current = null;
      }
      if (source === 'paste' && nextItems.length > 0) {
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

  const handleRemoveStagedPhoto = useCallback((key: string) => {
    const current = stagedPhotosRef.current;
    const target = current.find((p) => p.key === key);
    if (!target) return;

    if (target.kind === 'pending') {
      URL.revokeObjectURL(target.previewUrl);
      objectUrlsRef.current.delete(target.previewUrl);
    } else {
      setRemovedExistingIds((ids) =>
        ids.includes(target.photoId) ? ids : [...ids, target.photoId]
      );
    }

    const nextList = current.filter((p) => p.key !== key);
    stagedPhotosRef.current = nextList;
    setStagedPhotos(nextList);
    setPasteNotice(null);
  }, []);

  const handleMoveStagedPhoto = useCallback(
    (fromIdx: number, toIdx: number) => {
      const current = stagedPhotosRef.current;
      if (
        fromIdx < 0 ||
        toIdx < 0 ||
        fromIdx >= current.length ||
        toIdx >= current.length ||
        fromIdx === toIdx
      ) {
        return;
      }
      const copy = [...current];
      const [moved] = copy.splice(fromIdx, 1);
      if (!moved) return;
      copy.splice(toIdx, 0, moved);
      stagedPhotosRef.current = copy;
      setStagedPhotos(copy);
    },
    []
  );

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
      if (pasteHighlightTimerRef.current !== null) {
        window.clearTimeout(pasteHighlightTimerRef.current);
      }
      if (copyListingTimerRef.current !== null) {
        window.clearTimeout(copyListingTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const handleWindowPaste = (e: ClipboardEvent) => {
      if (saving || lightboxIndex !== null) return;
      const files = extractClipboardImages(e.clipboardData);
      if (files.length > 0) {
        e.preventDefault();
        appendImageFiles(files, 'paste');
      }
    };
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [appendImageFiles, saving, lightboxIndex]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0) {
      appendImageFiles(files, 'file');
    }
    e.target.value = '';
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
      const blobs: Blob[] = [];
      for (const item of items) {
        const matchedType =
          PREFERRED_IMAGE_MIMES.find((t) => item.types.includes(t)) ??
          item.types.find((t) => t.startsWith('image/'));
        if (matchedType) {
          blobs.push(await item.getType(matchedType));
        }
      }
      if (blobs.length > 0) {
        appendImageFiles(blobs, 'paste');
        return;
      }
      setPasteNotice('No image found in your clipboard.');
    } catch {
      setPasteNotice(
        `Clipboard access was blocked — press ${PASTE_SHORTCUT} anywhere in this modal instead.`
      );
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    if (dragPhotoIdx !== null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (dragPhotoIdx !== null) return;
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (dragPhotoIdx !== null) return;
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (files.length > 0) {
      appendImageFiles(files, 'drop');
    } else {
      setPasteNotice('Drop image files (PNG, JPG, WebP, etc.).');
    }
  };

  const didAutoImportRef = useRef(false);

  const handleImportFromUrl = async (overrideUrl?: string) => {
    const trimmedUrl = (overrideUrl ?? importUrl).trim();
    const trimmedRaw = rawText.trim();
    if ((!trimmedUrl && !trimmedRaw) || importing || saving) return;

    setImporting(true);
    setImportError(null);
    setImportWarnings([]);
    setImportSuccessNote(null);
    setImportTrace(null);
    setDraftNotice(null);

    try {
      const res = await api.importGarmentFromUrl({
        url: trimmedUrl || undefined,
        color: importColor.trim() || undefined,
        size: importSize.trim() || undefined,
        raw_text: trimmedRaw || undefined,
        skip_images: skipImages,
        llm_mode: llmMode,
      });
      setImportTrace(res.ai_trace ?? null);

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
      if (res.image) {
        appendImageFiles([base64ToImageFile(res.image)], 'import', {
          candidateUrl: res.selected_image_url ?? res.image.url,
        });
      }

      setImportWarnings(res.warnings);
      const modelSuffix = res.model ? ` (${res.model})` : '';
      setImportSuccessNote(
        res.source === 'llm'
          ? `Autofilled from product page & AI summary${modelSuffix}.`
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

  useEffect(() => {
    if (
      !autoImport ||
      isEdit ||
      didAutoImportRef.current ||
      !initialImportUrl?.trim()
    ) {
      return;
    }
    didAutoImportRef.current = true;
    void handleImportFromUrl(initialImportUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoImport, isEdit, initialImportUrl]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (saving || importing || lightboxIndex !== null) return;
      e.preventDefault();
      handleModalClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, importing, lightboxIndex, handleModalClose]);

  const handleToggleCandidateImage = async (candidate: ScrapedImageAsset) => {
    if (loadingCandidateUrl || saving) return;

    const existingMatch = stagedPhotos.find(
      (p) => p.candidateUrl === candidate.url
    );
    if (existingMatch) {
      handleRemoveStagedPhoto(existingMatch.key);
      return;
    }

    if (stagedPhotos.length >= MAX_GARMENT_PHOTOS) {
      setPasteNotice(
        `Maximum ${MAX_GARMENT_PHOTOS} photos per piece reached.`
      );
      return;
    }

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
      appendImageFiles([base64ToImageFile(res.image)], 'import', {
        candidateUrl: candidate.url,
      });
    } catch (err) {
      setPasteNotice(
        err instanceof Error ? err.message : 'Could not load selected photo.'
      );
    } finally {
      setLoadingCandidateUrl(null);
    }
  };

  const buildLiveListingText = () => {
    const colors = colorsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return formatGarmentListingText(
      {
        name: name.trim(),
        brand: brand.trim() ? brand.trim() : null,
        category,
        silhouette,
        fabric: fabric.trim(),
        colors,
        size: size.trim() ? size.trim() : null,
        condition: condition || null,
        description: description.trim() ? description.trim() : null,
        notes: notes.trim() ? notes.trim() : null,
      },
      { customCategories: settings?.custom_categories }
    );
  };

  const handleCopyListingDetails = async () => {
    const text = buildLiveListingText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedListing(true);
      showToast('Copied listing details to clipboard.');
      if (copyListingTimerRef.current !== null) {
        window.clearTimeout(copyListingTimerRef.current);
      }
      copyListingTimerRef.current = window.setTimeout(() => {
        setCopiedListing(false);
        copyListingTimerRef.current = null;
      }, 2000);
    } catch {
      setPasteNotice('Clipboard access was blocked by your browser.');
    }
  };

  const handleDownloadSingleSavedPhoto = async (photoId: string) => {
    if (!activeGarment || downloadingPhotoId) return;
    setDownloadingPhotoId(photoId);
    try {
      const { blob, filename } = await api.downloadGarmentPhoto(
        activeGarment.id,
        photoId,
        'jpg'
      );
      triggerBlobDownload(blob, filename);
      showToast(`Downloaded ${filename}`);
    } catch (err) {
      setPasteNotice(
        err instanceof Error ? err.message : 'Could not download photo'
      );
    } finally {
      setDownloadingPhotoId(null);
    }
  };

  const handleDownloadAllSavedPhotos = async () => {
    if (!activeGarment || downloadingZip) return;
    setDownloadingZip(true);
    try {
      const { blob, filename } = await api.downloadAllGarmentPhotos(
        activeGarment.id,
        'jpg'
      );
      triggerBlobDownload(blob, filename);
      showToast(`Downloaded ${filename}`);
    } catch (err) {
      setPasteNotice(
        err instanceof Error ? err.message : 'Could not download photo archive'
      );
    } finally {
      setDownloadingZip(false);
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
      const pendingFiles = stagedPhotos
        .filter(
          (p): p is Extract<StagedPhoto, { kind: 'pending' }> =>
            p.kind === 'pending'
        )
        .slice(0, 3);
      const pendingImages = (
        await Promise.all(
          pendingFiles.map((p) => fileToBackupImage(p.file).catch(() => null))
        )
      ).filter((img): img is BackupImage => Boolean(img));
      const normalizedStoreUrl = normalizeStoreUrl(storeUrl).value;

      const res = await api.draftGarmentDescription({
        garment_id: activeGarment?.id,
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
        images: pendingImages.length > 0 ? pendingImages : undefined,
        llm_mode: llmMode,
      });

      setDescription(res.description);
      setDraftTrace(res.ai_trace ?? null);
      const modelSuffix = res.model ? ` (${res.model})` : '';
      setDraftNotice(
        res.source === 'llm'
          ? res.used_image
            ? `Drafted from photo(s) & garment details${modelSuffix}.`
            : `Drafted from garment details${modelSuffix}.`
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

    setSaving(true);
    setUploadStatus(null);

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
      care_status: careStatus,
      description: description.trim() ? description.trim() : null,
      notes: notes.trim() ? notes.trim() : null,
    };

    try {
      let targetId: string;
      let latestGarment: Garment;
      if (activeGarment) {
        const res = await api.updateGarment(activeGarment.id, payload);
        targetId = activeGarment.id;
        latestGarment = res.garment;
        didMutateServerRef.current = true;
      } else {
        const res = await api.createGarment(payload);
        targetId = res.garment.id;
        latestGarment = res.garment;
        setCreatedGarment(res.garment);
        didMutateServerRef.current = true;
      }

      // 1. Delete removed existing photos first so swapping at the 20-photo cap succeeds
      if (removedExistingIds.length > 0) {
        for (const photoId of [...removedExistingIds]) {
          const delRes = await api.deleteGarmentPhoto(targetId, photoId);
          latestGarment = delRes.garment;
          setRemovedExistingIds((prev) => prev.filter((id) => id !== photoId));
        }
      }

      // 2. Upload pending photos sequentially (1 per request) to stay NAS & proxy-friendly
      const workingList = [...stagedPhotos];
      const totalPending = workingList.filter(
        (p) => p.kind === 'pending'
      ).length;
      let uploadedCount = 0;

      for (let idx = 0; idx < workingList.length; idx++) {
        const item = workingList[idx]!;
        if (item.kind !== 'pending') continue;

        uploadedCount += 1;
        setUploadStatus(
          totalPending === 1
            ? 'Uploading photo...'
            : `Uploading photo ${uploadedCount} of ${totalPending}...`
        );

        const addRes = await api.addGarmentPhotos(targetId, [item.file]);
        latestGarment = addRes.garment;
        const addedPhoto: GarmentPhoto | undefined = addRes.added_photos[0];

        if (addedPhoto) {
          URL.revokeObjectURL(item.previewUrl);
          objectUrlsRef.current.delete(item.previewUrl);
          workingList[idx] = {
            kind: 'existing',
            key: addedPhoto.id,
            photoId: addedPhoto.id,
            imagePath: addedPhoto.image_path,
            thumbPath: addedPhoto.thumb_path,
            width: addedPhoto.width,
            height: addedPhoto.height,
            sizeBytes: addedPhoto.size_bytes,
            candidateUrl: item.candidateUrl,
          };
          setStagedPhotos([...workingList]);
        }
      }

      // 3. Persist exact photo order (and cover photo) if > 1 photo or order changed
      const finalPhotoIds = workingList
        .filter(
          (p): p is Extract<StagedPhoto, { kind: 'existing' }> =>
            p.kind === 'existing'
        )
        .map((p) => p.photoId);
      const serverPhotoIds = latestGarment.photos.map((p) => p.id);
      const orderDiffers =
        finalPhotoIds.length === serverPhotoIds.length &&
        finalPhotoIds.some((id, i) => id !== serverPhotoIds[i]);

      if (finalPhotoIds.length > 0 && orderDiffers) {
        setUploadStatus('Saving photo order...');
        await api.reorderGarmentPhotos(targetId, finalPhotoIds);
      }

      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save garment');
    } finally {
      setSaving(false);
      setUploadStatus(null);
    }
  };

  const handleDelete = async () => {
    if (!activeGarment) return;
    setSaving(true);
    try {
      await api.deleteGarment(activeGarment.id);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
      setSaving(false);
    }
  };

  const savedExistingCount = stagedPhotos.filter(
    (p) => p.kind === 'existing'
  ).length;

  const lightboxItems: LightboxPhotoItem[] = stagedPhotos.map((p) =>
    p.kind === 'existing'
      ? {
          id: p.photoId,
          imageUrl: p.imagePath,
          thumbUrl: p.thumbPath,
          width: p.width,
          height: p.height,
          sizeBytes: p.sizeBytes,
        }
      : {
          imageUrl: p.previewUrl,
          thumbUrl: p.previewUrl,
          sizeBytes: p.file.size,
          isPending: true,
        }
  );

  return (
    <div className="fixed inset-0 z-[60] bg-black/35 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="tansu-modal w-full max-w-lg max-h-[92vh] overflow-y-auto p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 soft-divider">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted m-0">Wardrobe</p>
            <h2 className="text-lg font-semibold m-0">
              {isEdit ? 'Edit piece' : 'Add a piece'}
            </h2>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {isEdit && activeGarment && (
              <button
                type="button"
                onClick={() => {
                  handleModalClose();
                  openChatWithGarments([activeGarment]);
                }}
                className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white"
              >
                <Sparkles size={13} />
                <span>Ask {activeValet?.name ?? 'valet'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleModalClose}
              disabled={saving}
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

                  <div className="flex flex-wrap items-center gap-2.5">
                    <LlmModelToggle
                      value={llmMode}
                      onChange={setLlmMode}
                      disabled={importing || draftingDescription || saving}
                      size="xs"
                    />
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

                {!settings?.llm_configured && !settings?.gemini_neon_available && (
                  <p className="text-[11px] text-muted m-0">
                    Tip: Configure an LLM key in your environment for AI-written garment descriptions and visual color matching.
                  </p>
                )}

                {(settings?.llm_configured || settings?.gemini_neon_available) && (
                  <p className="text-[11px] text-muted m-0">
                    Will send:{' '}
                    {rawTextOpen
                      ? 'pasted product text'
                      : 'scraped page text'}
                    {skipImages
                      ? ' · no photos'
                      : ' + up to 4 candidate product photos'}
                    {importColor.trim() || importSize.trim()
                      ? ' · color/size overrides'
                      : ''}
                  </p>
                )}

                {importError && (
                  <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    <span>{importError}</span>
                  </div>
                )}

                {importSuccessNote && (
                  <div className="px-3 py-2 rounded-xl bg-white border border-[var(--border)] text-xs text-[var(--ink)] space-y-1.5">
                    <p className="m-0 font-medium">{importSuccessNote}</p>
                    {importWarnings.length > 0 && (
                      <ul className="m-0 pl-4 text-muted space-y-0.5">
                        {importWarnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                    {importTrace && <AiRequestInspector trace={importTrace} />}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Multi-photo gallery & upload */}
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`p-3.5 rounded-2xl border transition-colors ${
              isDragging
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                : justPasted
                ? 'border-[var(--accent)] bg-[var(--bg)]'
                : 'bg-[var(--bg)] border-[var(--border)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Images size={14} className="text-[var(--accent)]" />
                <span className="text-xs font-semibold text-[var(--ink)]">
                  Photos
                </span>
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white border border-[var(--border)] text-muted tabular-nums">
                  {stagedPhotos.length} / {MAX_GARMENT_PHOTOS}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving || stagedPhotos.length >= MAX_GARMENT_PHOTOS}
                  className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-full border border-[var(--border-strong)] bg-white text-xs font-medium text-[var(--ink)] cursor-pointer hover:bg-[var(--surface)] transition-colors disabled:opacity-50"
                >
                  <Upload size={13} /> Add photos
                </button>
                <button
                  type="button"
                  onClick={() => void handlePasteButtonClick()}
                  disabled={saving || stagedPhotos.length >= MAX_GARMENT_PHOTOS}
                  title={`Paste image from clipboard (${PASTE_SHORTCUT})`}
                  className={`inline-flex items-center gap-1.5 py-1.5 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                    justPasted
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border-strong)] bg-white text-[var(--ink)] hover:bg-[var(--surface)]'
                  }`}
                >
                  {justPasted ? <Check size={13} /> : <Clipboard size={13} />}
                  {justPasted ? 'Pasted' : 'Paste'}
                </button>
              </div>
            </div>

            {stagedPhotos.length > 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 mt-3">
                {stagedPhotos.map((photo, idx) => {
                  const isCover = idx === 0;
                  const thumbSrc =
                    photo.kind === 'existing'
                      ? photo.thumbPath
                      : photo.previewUrl;
                  const metaText =
                    photo.kind === 'existing'
                      ? formatPhotoMeta({
                          width: photo.width,
                          height: photo.height,
                          size_bytes: photo.sizeBytes,
                        })
                      : formatPhotoBytes(photo.file.size);
                  const lowRes =
                    photo.kind === 'existing' &&
                    isLowResPhoto({
                      width: photo.width,
                      height: photo.height,
                    });
                  const isDownloadingThis =
                    photo.kind === 'existing' &&
                    downloadingPhotoId === photo.photoId;

                  return (
                    <div
                      key={photo.key}
                      draggable={!saving}
                      onDragStart={() => setDragPhotoIdx(idx)}
                      onDragEnd={() => {
                        setDragPhotoIdx(null);
                        setDragOverPhotoIdx(null);
                      }}
                      onDragOver={(e) => {
                        if (dragPhotoIdx === null) return;
                        e.preventDefault();
                        e.stopPropagation();
                        if (dragOverPhotoIdx !== idx) {
                          setDragOverPhotoIdx(idx);
                        }
                      }}
                      onDrop={(e) => {
                        if (dragPhotoIdx === null) return;
                        e.preventDefault();
                        e.stopPropagation();
                        handleMoveStagedPhoto(dragPhotoIdx, idx);
                        setDragPhotoIdx(null);
                        setDragOverPhotoIdx(null);
                      }}
                      className={`rounded-xl border bg-white overflow-hidden flex flex-col transition-all ${
                        dragOverPhotoIdx === idx && dragPhotoIdx !== idx
                          ? 'ring-2 ring-[var(--accent)] border-[var(--accent)]'
                          : isCover
                          ? 'border-[var(--accent)]/60'
                          : 'border-[var(--border)]'
                      }`}
                    >
                      <div className="relative aspect-square bg-[var(--surface)] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setLightboxIndex(idx)}
                          aria-label={`Zoom photo ${idx + 1}`}
                          className="w-full h-full block p-0 border-0 bg-transparent cursor-zoom-in"
                        >
                          <img
                            src={thumbSrc}
                            alt={`Photo ${idx + 1}`}
                            className="w-full h-full object-cover block"
                          />
                        </button>

                        {isCover ? (
                          <span className="pointer-events-none absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-[var(--accent)] text-[var(--accent-ink)] text-[10px] font-semibold leading-tight shadow-xs">
                            Cover
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleMoveStagedPhoto(idx, 0)}
                            title="Set as cover photo"
                            aria-label={`Set photo ${idx + 1} as cover`}
                            className="absolute top-1.5 left-1.5 w-6 h-6 rounded-full bg-white/95 border border-[var(--border)] text-muted hover:text-[var(--accent)] hover:border-[var(--accent)] flex items-center justify-center cursor-pointer shadow-xs"
                          >
                            <Star size={11} />
                          </button>
                        )}

                        {lowRes && (
                          <span
                            title="Low resolution (<800px)"
                            className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100/95 border border-amber-300 text-amber-900 text-[10px] font-medium leading-tight"
                          >
                            <AlertTriangle size={10} />
                            Low res
                          </span>
                        )}

                        {photo.kind === 'pending' && (
                          <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-black/65 text-white text-[10px] font-medium leading-tight">
                            New
                          </span>
                        )}
                      </div>

                      {metaText && (
                        <div className="px-1.5 pt-1 text-[10px] text-muted truncate tabular-nums">
                          {metaText}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-0.5 px-1 py-1">
                        <div className="flex items-center gap-0.5">
                          {stagedPhotos.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={saving || idx === 0}
                                onClick={() => handleMoveStagedPhoto(idx, idx - 1)}
                                title="Move left"
                                aria-label={`Move photo ${idx + 1} left`}
                                className="w-6 h-6 rounded-md bg-transparent border-0 text-muted hover:text-[var(--ink)] hover:bg-[var(--bg)] flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-default"
                              >
                                <ArrowLeft size={11} />
                              </button>
                              <button
                                type="button"
                                disabled={
                                  saving || idx === stagedPhotos.length - 1
                                }
                                onClick={() => handleMoveStagedPhoto(idx, idx + 1)}
                                title="Move right"
                                aria-label={`Move photo ${idx + 1} right`}
                                className="w-6 h-6 rounded-md bg-transparent border-0 text-muted hover:text-[var(--ink)] hover:bg-[var(--bg)] flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-default"
                              >
                                <ArrowRight size={11} />
                              </button>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5">
                          {photo.kind === 'existing' && activeGarment && (
                            <button
                              type="button"
                              disabled={saving || Boolean(downloadingPhotoId)}
                              onClick={() =>
                                void handleDownloadSingleSavedPhoto(
                                  photo.photoId
                                )
                              }
                              title="Download as JPG"
                              aria-label={`Download photo ${idx + 1} as JPG`}
                              className="w-6 h-6 rounded-md bg-transparent border-0 text-muted hover:text-[var(--ink)] hover:bg-[var(--bg)] flex items-center justify-center cursor-pointer disabled:opacity-40"
                            >
                              {isDownloadingThis ? (
                                <Loader2 size={11} className="animate-spin" />
                              ) : (
                                <Download size={11} />
                              )}
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleRemoveStagedPhoto(photo.key)}
                            title="Remove photo"
                            aria-label={`Remove photo ${idx + 1}`}
                            className="w-6 h-6 rounded-md bg-transparent border-0 text-muted hover:text-red-700 hover:bg-red-50 flex items-center justify-center cursor-pointer disabled:opacity-40"
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-muted mt-2 mb-0">
                Press {PASTE_SHORTCUT} anywhere to paste, drop photos here, or pick files (up to {MAX_GARMENT_PHOTOS} per piece, saved up to 2048px WebP).
              </p>
            )}

            {pasteNotice ? (
              <p className="text-xs text-amber-700 mt-2 mb-0">{pasteNotice}</p>
            ) : justPasted ? (
              <p className="text-xs text-[var(--accent)] font-medium mt-2 mb-0">
                Pasted from clipboard — click Save to keep changes.
              </p>
            ) : null}

            {/* Vinted / Resale Export Bar */}
            {(savedExistingCount > 0 || name.trim().length > 0) && (
              <div className="mt-3 pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
                {activeGarment && savedExistingCount > 0 && (
                  <button
                    type="button"
                    disabled={saving || downloadingZip}
                    onClick={() => void handleDownloadAllSavedPhotos()}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-full border border-[var(--border-strong)] bg-white text-xs font-medium text-[var(--ink)] cursor-pointer hover:bg-[var(--surface)] transition-colors disabled:opacity-50"
                  >
                    {downloadingZip ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <FolderDown size={12} />
                    )}
                    Download all as JPG (.zip)
                  </button>
                )}
                {name.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleCopyListingDetails()}
                    className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-full border border-[var(--border-strong)] bg-white text-xs font-medium text-[var(--ink)] cursor-pointer hover:bg-[var(--surface)] transition-colors"
                  >
                    {copiedListing ? <Check size={12} /> : <Copy size={12} />}
                    {copiedListing ? 'Copied listing info' : 'Copy listing info'}
                  </button>
                )}
              </div>
            )}
          </div>

          {candidateImages.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted m-0">
                Scraped product photos ({candidateImages.length}) — click to add or remove
              </p>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {candidateImages.map((cand) => {
                  const isAdded = stagedPhotos.some(
                    (p) => p.candidateUrl === cand.url
                  );
                  const isLoading = cand.url === loadingCandidateUrl;
                  return (
                    <button
                      key={cand.url}
                      type="button"
                      onClick={() => void handleToggleCandidateImage(cand)}
                      disabled={Boolean(loadingCandidateUrl) || saving}
                      title={
                        isAdded
                          ? 'Click to remove from photos'
                          : cand.alt || 'Click to add photo'
                      }
                      className={`relative w-14 h-16 shrink-0 rounded-xl overflow-hidden border-2 bg-white cursor-pointer p-0 transition-all ${
                        isAdded
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                          : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      <img
                        src={`data:${cand.mime};base64,${cand.data}`}
                        alt={cand.alt || 'Candidate'}
                        className="w-full h-full object-cover block"
                      />
                      {isAdded && !isLoading && (
                        <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] flex items-center justify-center shadow-xs">
                          <Check size={10} strokeWidth={2.5} />
                        </span>
                      )}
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
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                  Care status
                </label>
                <select
                  value={careStatus}
                  onChange={(e) =>
                    setCareStatus(e.target.value as GarmentCareStatus)
                  }
                  className="tansu-input px-2.5 py-2 text-sm"
                >
                  <option value="ready">Ready to wear</option>
                  <option value="needs_refresh">
                    Needs refreshing (steam / air out)
                  </option>
                  <option value="in_laundry">
                    In laundry (unavailable)
                  </option>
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
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-muted m-0">
                  Description (for valet AI)
                </label>
                <div className="flex flex-wrap items-center gap-2.5">
                  <LlmModelToggle
                    value={llmMode}
                    onChange={setLlmMode}
                    disabled={importing || draftingDescription || saving}
                    size="xs"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDraftDescription()}
                    disabled={draftingDescription || saving}
                    title={`Sends logged garment fields${
                      stagedPhotos.length > 0
                        ? ` + up to ${Math.min(3, stagedPhotos.length)} photo${
                            Math.min(3, stagedPhotos.length) === 1 ? '' : 's'
                          }`
                        : ' (no photos)'
                    } to AI`}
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
              {draftTrace && (
                <AiRequestInspector trace={draftTrace} className="mt-1" />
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
                  disabled={saving}
                  onClick={handleModalClose}
                  className="tansu-btn tansu-btn-secondary px-4 py-2 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="tansu-btn tansu-btn-primary px-5 py-2 text-xs"
                >
                  {saving
                    ? uploadStatus || 'Saving...'
                    : isEdit
                    ? 'Save changes'
                    : 'Add piece'}
                </button>
              </div>
            </div>
        </form>
      </div>

      {lightboxIndex !== null && lightboxItems.length > 0 && (
        <GarmentPhotoLightbox
          garment={activeGarment}
          photos={lightboxItems}
          title={name.trim() || activeGarment?.name || 'Garment photos'}
          subtitle={brand.trim() ? brand.trim() : null}
          initialIndex={lightboxIndex}
          listingText={buildLiveListingText()}
          customCategories={settings?.custom_categories}
          onClose={() => setLightboxIndex(null)}
          onNotify={(msg) => showToast(msg)}
        />
      )}
    </div>
  );
}
