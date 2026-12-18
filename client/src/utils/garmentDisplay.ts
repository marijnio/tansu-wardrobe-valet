import {
  CURRENCY_OPTIONS,
  LOW_RES_PHOTO_THRESHOLD_PX,
  getCategoryLabel,
  getConditionLabel,
  type CurrencyCode,
  type CustomCategory,
  type Garment,
  type GarmentPhoto,
} from '@tansu/shared';

export const COLOR_MAP: Record<string, string> = {
  black: '#1A1A1A',
  'faded black': '#3A3A3A',
  charcoal: '#424549',
  ecru: '#EFECE2',
  'off-white': '#F7F5EE',
  'off white': '#F7F5EE',
  ivory: '#FFFFF0',
  white: '#FFFFFF',
  bone: '#E6E1D3',
  oatmeal: '#D8CFC0',
  stone: '#C8C2B4',
  taupe: '#9C8F80',
  khaki: '#B6A789',
  sand: '#D4C3A3',
  tan: '#C9A87C',
  camel: '#C19A6B',
  olive: '#5A6345',
  moss: '#48523A',
  sage: '#8FA38B',
  mint: '#98D8B8',
  emerald: '#1F7A54',
  green: '#2E6F40',
  'dark green': '#1E4620',
  'light green': '#7BB661',
  forest: '#2E4736',
  teal: '#1F7A7A',
  turquoise: '#30B5B5',
  cyan: '#22A7C9',
  blue: '#2B5EA8',
  'light blue': '#7BA7D9',
  'sky blue': '#6CB4EE',
  'baby blue': '#89CFF0',
  'royal blue': '#2554C7',
  'dark blue': '#1B365D',
  'navy blue': '#1F2D4A',
  denim: '#3B5D8F',
  indigo: '#283A5E',
  cobalt: '#2563EB',
  slate: '#5D6B7A',
  navy: '#1F2D4A',
  red: '#C0392B',
  crimson: '#9E1B32',
  burgundy: '#6E2632',
  maroon: '#641E2B',
  wine: '#722F37',
  rust: '#B7410E',
  terracotta: '#C85A3F',
  orange: '#D96B27',
  coral: '#E06D53',
  peach: '#F2B896',
  tobacco: '#8D5B34',
  brown: '#6B4423',
  chocolate: '#4A2C18',
  espresso: '#3B2314',
  mustard: '#D4A017',
  ochre: '#C68B2C',
  yellow: '#E6B800',
  gold: '#D4AF37',
  pink: '#E2859E',
  blush: '#EBC3C8',
  rose: '#C96A7A',
  magenta: '#B8337A',
  purple: '#6B3FA0',
  plum: '#5D2E46',
  lavender: '#A794C8',
  lilac: '#B8A1D9',
  violet: '#7B42BC',
  silver: '#B8C0C8',
  cream: '#F5F0E1',
  beige: '#D9CEB8',
  gray: '#8B8E93',
  grey: '#8B8E93',
  'light gray': '#C4C6CA',
  'light grey': '#C4C6CA',
  'dark gray': '#55585C',
  'dark grey': '#55585C',
};

const SORTED_COLOR_KEYS = Object.keys(COLOR_MAP).sort(
  (a, b) => b.length - a.length
);

function isValidCssColor(value: string): boolean {
  return (
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    CSS.supports('color', value)
  );
}

export function swatchHex(name: string): string {
  const key = name.trim().toLowerCase();
  if (!key) return '#9E9B93';

  if (COLOR_MAP[key]) return COLOR_MAP[key];

  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(key)) {
    return key;
  }

  for (const candidate of SORTED_COLOR_KEYS) {
    const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`(^|\\b)${escaped}(\\b|$)`).test(key)) {
      const hex = COLOR_MAP[candidate];
      if (hex) return hex;
    }
  }

  if (isValidCssColor(key)) return key;

  const words = key.split(/[\s/-]+/).filter(Boolean);
  for (let i = words.length - 1; i >= 0; i--) {
    const word = words[i];
    if (word && isValidCssColor(word)) return word;
  }

  return '#9E9B93';
}

export function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function parseSafeStoreLink(
  raw: string | null | undefined
): { href: string; label: string } | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const label = parsed.hostname.replace(/^www\./i, '') || 'Store';
    return { href: parsed.href, label };
  } catch {
    return null;
  }
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalIsoDate(
  iso: string | null | undefined
): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [yStr, mStr, dStr] = iso.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

export function formatPurchaseDateShort(
  iso: string | null | undefined
): string | null {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return null;
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    year: 'numeric',
  });
}

export function formatPurchaseDateFull(
  iso: string | null | undefined
): string | null {
  const dt = parseLocalIsoDate(iso);
  if (!dt) return null;
  return dt.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function getCurrencySymbol(
  currency: CurrencyCode | null | undefined
): string {
  const found = CURRENCY_OPTIONS.find((opt) => opt.code === currency);
  return found?.symbol ?? '€';
}

export function formatPrice(
  amount: number,
  currency?: CurrencyCode | null
): string {
  const code: CurrencyCode = currency ?? 'EUR';
  const isWhole = code === 'JPY' || Number.isInteger(amount);
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: isWhole ? 0 : 2,
      maximumFractionDigits: code === 'JPY' ? 0 : 2,
    }).format(amount);
  } catch {
    const sym = getCurrencySymbol(code);
    return `${sym}${isWhole ? Math.round(amount) : amount.toFixed(2)}`;
  }
}

export function formatPhotoBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatPhotoMeta(
  photo: Pick<GarmentPhoto, 'width' | 'height' | 'size_bytes'>
): string | null {
  const parts: string[] = [];
  if (photo.width && photo.height) {
    parts.push(`${photo.width} × ${photo.height}`);
  }
  if (photo.size_bytes !== null && photo.size_bytes !== undefined) {
    parts.push(formatPhotoBytes(photo.size_bytes));
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function isLowResPhoto(
  photo: Pick<GarmentPhoto, 'width' | 'height'>
): boolean {
  if (!photo.width || !photo.height) return false;
  return Math.max(photo.width, photo.height) < LOW_RES_PHOTO_THRESHOLD_PX;
}

export function formatGarmentListingText(
  garment: Pick<
    Garment,
    | 'name'
    | 'brand'
    | 'category'
    | 'silhouette'
    | 'fabric'
    | 'colors'
    | 'size'
    | 'condition'
    | 'description'
    | 'notes'
  >,
  options?: { customCategories?: CustomCategory[] }
): string {
  const cleanName = garment.name.trim();
  const cleanBrand = garment.brand?.trim() || '';
  const headline =
    cleanBrand && !cleanName.toLowerCase().includes(cleanBrand.toLowerCase())
      ? `${cleanBrand} ${cleanName}`
      : cleanName;

  const lines: string[] = [];
  if (headline) lines.push(headline);

  const specs: string[] = [];
  if (cleanBrand) specs.push(`Brand: ${cleanBrand}`);
  if (garment.size?.trim()) specs.push(`Size: ${garment.size.trim()}`);
  const conditionLabel = getConditionLabel(garment.condition);
  if (conditionLabel) specs.push(`Condition: ${conditionLabel}`);
  if (garment.fabric.trim()) specs.push(`Material: ${garment.fabric.trim()}`);
  const cleanColors = garment.colors.map((c) => c.trim()).filter(Boolean);
  if (cleanColors.length > 0) specs.push(`Color: ${cleanColors.join(', ')}`);
  if (garment.category.trim()) {
    specs.push(
      `Category: ${getCategoryLabel(garment.category, options?.customCategories)}`
    );
  }
  if (garment.silhouette) {
    specs.push(`Fit: ${capitalize(garment.silhouette)}`);
  }

  if (specs.length > 0) {
    if (lines.length > 0) lines.push('');
    lines.push(...specs);
  }

  if (garment.description?.trim()) {
    if (lines.length > 0) lines.push('');
    lines.push(garment.description.trim());
  }

  return lines.join('\n');
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
