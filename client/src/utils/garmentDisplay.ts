import { CURRENCY_OPTIONS, type CurrencyCode } from '@tansu/shared';

export const COLOR_MAP: Record<string, string> = {
  black: '#1A1A1A',
  'faded black': '#3A3A3A',
  charcoal: '#424549',
  ecru: '#EFECE2',
  'off-white': '#F7F5EE',
  white: '#FFFFFF',
  bone: '#E6E1D3',
  stone: '#C8C2B4',
  khaki: '#B6A789',
  sand: '#D4C3A3',
  olive: '#5A6345',
  moss: '#48523A',
  indigo: '#283A5E',
  cobalt: '#2563EB',
  slate: '#5D6B7A',
  terracotta: '#C85A3F',
  tobacco: '#8D5B34',
  brown: '#6B4423',
  mustard: '#D4A017',
  ochre: '#C68B2C',
  silver: '#B8C0C8',
  navy: '#1F2D4A',
  cream: '#F5F0E1',
  beige: '#D9CEB8',
  gray: '#8B8E93',
  grey: '#8B8E93',
  burgundy: '#6E2632',
  forest: '#2E4736',
};

export function swatchHex(name: string): string {
  const key = name.trim().toLowerCase();
  return COLOR_MAP[key] || '#9E9B93';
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

