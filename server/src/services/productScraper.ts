import dns from 'node:dns/promises';
import net from 'node:net';
import * as cheerio from 'cheerio';
import sharp from 'sharp';
import {
  MAX_GARMENT_IMAGE_BYTES,
  type ScrapedImageAsset,
} from '@tansu/shared';
import { config } from '../config.js';
import { SHARP_SCRAPE_INPUT_OPTIONS } from './sharpConfig.js';

export type ProductScrapeErrorCode =
  | 'INVALID_URL'
  | 'BLOCKED'
  | 'TIMEOUT'
  | 'UNREACHABLE'
  | 'INVALID_IMAGE'
  | 'UNSUPPORTED_CONTENT'
  | 'EMPTY_CONTENT';

export class ProductScrapeError extends Error {
  code: ProductScrapeErrorCode;
  status?: number;

  constructor(code: ProductScrapeErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ProductScrapeError';
    this.code = code;
    this.status = status;
  }
}

export interface ScrapeProductOptions {
  colorHint?: string;
  timeoutMs?: number;
  shopifyTimeoutMs?: number;
}

export interface ScrapedCandidateImage {
  url: string;
  alt: string | null;
  variantColor: string | null;
  source: 'variant' | 'jsonld' | 'shopify' | 'og' | 'gallery';
}

export interface ScrapedProductPage {
  url: string;
  title: string | null;
  brand: string | null;
  description: string | null;
  material: string | null;
  category: string | null;
  price?: number | null;
  currency?: string | null;
  colors: string[];
  cleanedText: string;
  candidateImages: ScrapedCandidateImage[];
  shopifyTags: string[];
}

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36';

const MAX_REDIRECTS = 5;
const MAX_HTML_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = MAX_GARMENT_IMAGE_BYTES;

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const n = ipv4ToInt(ip);
  if (n === null) return true;

  const ranges: Array<[number, number]> = [
    [0x00000000, 0x00ffffff], // 0.0.0.0/8
    [0x0a000000, 0x0affffff], // 10.0.0.0/8
    [0x64400000, 0x647fffff], // 100.64.0.0/10 (CGNAT)
    [0x7f000000, 0x7fffffff], // 127.0.0.0/8 (loopback)
    [0xa9fe0000, 0xa9feffff], // 169.254.0.0/16 (link-local)
    [0xac100000, 0xac1fffff], // 172.16.0.0/12
    [0xc0000000, 0xc00000ff], // 192.0.0.0/24
    [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16
    [0xc6120000, 0xc613ffff], // 198.18.0.0/15
    [0xe0000000, 0xefffffff], // 224.0.0.0/4 (multicast)
    [0xf0000000, 0xffffffff], // 240.0.0.0/4 (reserved)
  ];

  return ranges.some(([start, end]) => n >= start && n <= end);
}

function expandIpv6(ip: string): number[] | null {
  const cleaned = ip.toLowerCase().split('%')[0] ?? '';
  if (!cleaned) return null;

  // Handle embedded IPv4 suffix like ::ffff:127.0.0.1
  const lastColon = cleaned.lastIndexOf(':');
  let working = cleaned;
  let v4Groups: number[] = [];
  if (lastColon !== -1 && cleaned.slice(lastColon + 1).includes('.')) {
    const v4Part = cleaned.slice(lastColon + 1);
    const v4Int = ipv4ToInt(v4Part);
    if (v4Int === null) return null;
    v4Groups = [(v4Int >>> 16) & 0xffff, v4Int & 0xffff];
    working = cleaned.slice(0, lastColon);
    if (working === ':') working = '::';
  }

  const sides = working.split('::');
  if (sides.length > 2) return null;

  const parseGroups = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(':');
    const out: number[] = [];
    for (const t of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
      out.push(parseInt(t, 16));
    }
    return out;
  };

  const left = parseGroups(sides[0] ?? '');
  const right = sides.length === 2 ? parseGroups(sides[1] ?? '') : [];
  if (!left || !right) return null;

  const totalProvided = left.length + right.length + v4Groups.length;
  if (sides.length === 1) {
    if (totalProvided !== 8) return null;
    return [...left, ...v4Groups];
  }

  const missing = 8 - totalProvided;
  if (missing < 0) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right, ...v4Groups];
}

/** Checks whether an IPv4 or IPv6 address belongs to a private, loopback, or reserved block. */
export function isPrivateOrReservedIp(ip: string): boolean {
  const trimmed = ip.trim().replace(/^\[|\]$/g, '');
  const version = net.isIP(trimmed);
  if (version === 4) {
    return isPrivateIpv4(trimmed);
  }
  if (version === 6) {
    const groups = expandIpv6(trimmed);
    if (!groups) return true;

    const isAllZero = groups.every((g) => g === 0);
    const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
    if (isAllZero || isLoopback) return true;

    // IPv4-mapped IPv6 ::ffff:0:0/96
    const isV4Mapped =
      groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
    if (isV4Mapped) {
      const v4 = `${(groups[6]! >>> 8) & 0xff}.${groups[6]! & 0xff}.${(groups[7]! >>> 8) & 0xff}.${groups[7]! & 0xff}`;
      return isPrivateIpv4(v4);
    }

    const first = groups[0]!;
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 (ULA)
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
    return false;
  }
  return true;
}

/** Validates that a URL uses public HTTP(S) and does not resolve to local or private network space. */
export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new ProductScrapeError('INVALID_URL', 'Please enter a valid URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ProductScrapeError(
      'INVALID_URL',
      'Only http:// and https:// URLs are supported.'
    );
  }

  if (parsed.username || parsed.password) {
    throw new ProductScrapeError(
      'INVALID_URL',
      'URLs containing credentials are not allowed.'
    );
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new ProductScrapeError(
      'INVALID_URL',
      'Local or private network URLs are not allowed.'
    );
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new ProductScrapeError(
        'INVALID_URL',
        'Private or reserved IP addresses are not allowed.'
      );
    }
    return parsed;
  }

  let records: Array<{ address: string }>;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new ProductScrapeError(
      'UNREACHABLE',
      `Could not resolve host "${host}".`
    );
  }

  if (records.length === 0) {
    throw new ProductScrapeError(
      'UNREACHABLE',
      `Could not resolve host "${host}".`
    );
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new ProductScrapeError(
        'INVALID_URL',
        'Blocked private or local network address.'
      );
    }
  }

  return parsed;
}

async function readStreamWithLimit(
  res: Response,
  maxBytes: number
): Promise<Buffer> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new ProductScrapeError(
        'UNREACHABLE',
        'Remote response exceeds maximum allowed size.'
      );
    }
  }

  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new ProductScrapeError(
        'UNREACHABLE',
        'Remote response exceeds maximum allowed size.'
      );
    }
    return Buffer.from(ab);
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new ProductScrapeError(
          'UNREACHABLE',
          'Remote response exceeds maximum allowed size.'
        );
      }
      chunks.push(Buffer.from(value));
    }
  }

  return Buffer.concat(chunks, total);
}

/** Performs an SSRF-safe HTTP(S) GET with manual redirect re-validation and streaming byte limits. */
export async function safeFetch(
  rawUrl: string,
  opts: {
    accept: string;
    referer?: string;
    timeoutMs?: number;
    maxBytes?: number;
  }
): Promise<{
  url: string;
  status: number;
  contentType: string;
  buffer: Buffer;
}> {
  let currentUrl = (await validatePublicHttpUrl(rawUrl)).toString();
  const timeoutMs = opts.timeoutMs ?? 12000;
  const maxBytes = opts.maxBytes ?? MAX_HTML_BYTES;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const headers: Record<string, string> = {
      'user-agent': DEFAULT_USER_AGENT,
      accept: opts.accept,
      'accept-language': 'en-US,en;q=0.9',
      'cache-control': 'no-cache',
    };
    if (opts.referer) {
      headers.referer = opts.referer;
    }

    let res: Response;
    try {
      res = await fetch(currentUrl, {
        method: 'GET',
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (
        err instanceof Error &&
        (err.name === 'TimeoutError' || err.name === 'AbortError')
      ) {
        throw new ProductScrapeError(
          'TIMEOUT',
          'The product page took too long to respond.'
        );
      }
      throw new ProductScrapeError(
        'UNREACHABLE',
        'Could not connect to the product page.'
      );
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!location) {
        throw new ProductScrapeError(
          'UNREACHABLE',
          'Product page returned an incomplete redirect.'
        );
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, currentUrl).toString();
      } catch {
        throw new ProductScrapeError(
          'INVALID_URL',
          'Redirect pointed to an invalid URL.'
        );
      }
      currentUrl = (await validatePublicHttpUrl(nextUrl)).toString();
      continue;
    }

    const buffer = await readStreamWithLimit(res, maxBytes);
    return {
      url: currentUrl,
      status: res.status,
      contentType: (res.headers.get('content-type') || '').toLowerCase(),
      buffer,
    };
  }

  throw new ProductScrapeError(
    'UNREACHABLE',
    'Too many redirects while fetching product page.'
  );
}

const BOT_BLOCK_PATTERNS = [
  /cf-browser-verification/i,
  /challenge-platform/i,
  /attention required!\s*\|\s*cloudflare/i,
  /just a moment\.\.\./i,
  /px-captcha/i,
  /perimeterx/i,
  /datadome/i,
  /enable javascript and cookies to continue/i,
  /verify you are human/i,
];

/** Detects HTTP/challenge responses indicating bot protection blocked automated scraping. */
export function detectBotBlock(
  status: number,
  html: string,
  cleanedTextLength: number
): boolean {
  if (status === 401 || status === 403 || status === 429) {
    return true;
  }
  const hasChallengeMarker = BOT_BLOCK_PATTERNS.some((re) => re.test(html));
  if (status === 503 && hasChallengeMarker) {
    return true;
  }
  if (status === 200 && cleanedTextLength < 220 && hasChallengeMarker) {
    return true;
  }
  return false;
}

function resolveAbsoluteHttpUrl(
  raw: string | undefined | null,
  baseUrl: string
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

const NON_PRODUCT_IMAGE_RE =
  /(\.svg($|\?)|favicon|sprite|spacer|pixel|1x1|logo|badge|payment|visa|mastercard|amex|paypal|klarna|afterpay|apple-pay|google-pay|spinner|loader|avatar|icon[-_.])/i;

function isLikelyProductImageUrl(url: string): boolean {
  return !NON_PRODUCT_IMAGE_RE.test(url);
}

export function pickBestSrcsetUrl(
  srcset: string,
  targetWidth = config.imageMaxEdge
): string | null {
  const wEntries: Array<{ url: string; width: number }> = [];
  const xEntries: Array<{ url: string; density: number }> = [];

  for (const entry of srcset.split(',')) {
    const parts = entry.trim().split(/\s+/);
    const candidate = parts[0];
    if (!candidate) continue;
    const descriptor = parts[1] ?? '';

    if (descriptor.endsWith('w')) {
      const width = parseFloat(descriptor.slice(0, -1));
      if (Number.isFinite(width) && width > 0) {
        wEntries.push({ url: candidate, width });
      }
    } else if (descriptor.endsWith('x')) {
      const density = parseFloat(descriptor.slice(0, -1));
      if (Number.isFinite(density) && density > 0) {
        xEntries.push({ url: candidate, density });
      }
    } else {
      xEntries.push({ url: candidate, density: 1 });
    }
  }

  if (wEntries.length > 0) {
    const largeEnough = wEntries.filter((e) => e.width >= targetWidth);
    if (largeEnough.length > 0) {
      return largeEnough.reduce((best, cur) =>
        cur.width < best.width ? cur : best
      ).url;
    }
    return wEntries.reduce((best, cur) =>
      cur.width > best.width ? cur : best
    ).url;
  }

  if (xEntries.length > 0) {
    const highEnough = xEntries.filter((e) => e.density >= 2);
    if (highEnough.length > 0) {
      return highEnough.reduce((best, cur) =>
        cur.density < best.density ? cur : best
      ).url;
    }
    return xEntries.reduce((best, cur) =>
      cur.density > best.density ? cur : best
    ).url;
  }

  return null;
}

function normalizeText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function stripHtmlTags(raw: string): string {
  const $ = cheerio.load(raw);
  return normalizeText($.text());
}

function tokenizeColor(colorHint?: string): string[] {
  if (!colorHint) return [];
  return colorHint
    .toLowerCase()
    .split(/[\s,\/-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);
}

function scoreColorMatch(
  candidate: ScrapedCandidateImage,
  colorTokens: string[]
): number {
  if (colorTokens.length === 0) return 0;
  const haystack = `${candidate.variantColor ?? ''} ${candidate.alt ?? ''} ${candidate.url}`.toLowerCase();
  let score = 0;
  for (const token of colorTokens) {
    if (candidate.variantColor?.toLowerCase().includes(token)) score += 6;
    else if (candidate.alt?.toLowerCase().includes(token)) score += 4;
    else if (haystack.includes(token)) score += 2;
  }
  return score;
}

function dedupeAndRankImages(
  rawCandidates: ScrapedCandidateImage[],
  colorHint?: string
): ScrapedCandidateImage[] {
  const byUrl = new Map<string, ScrapedCandidateImage>();
  const sourceOrder: Record<ScrapedCandidateImage['source'], number> = {
    shopify: 5,
    variant: 4,
    jsonld: 3,
    og: 2,
    gallery: 1,
  };

  for (const c of rawCandidates) {
    if (!isLikelyProductImageUrl(c.url)) continue;
    const existing = byUrl.get(c.url);
    if (!existing) {
      byUrl.set(c.url, c);
    } else {
      byUrl.set(c.url, {
        url: c.url,
        alt: existing.alt || c.alt,
        variantColor: existing.variantColor || c.variantColor,
        source:
          sourceOrder[c.source] > sourceOrder[existing.source]
            ? c.source
            : existing.source,
      });
    }
  }

  const colorTokens = tokenizeColor(colorHint);
  return Array.from(byUrl.values())
    .sort((a, b) => {
      const colorDiff =
        scoreColorMatch(b, colorTokens) - scoreColorMatch(a, colorTokens);
      if (colorDiff !== 0) return colorDiff;
      return sourceOrder[b.source] - sourceOrder[a.source];
    })
    .slice(0, 12);
}

function extractImageUrlsFromJsonLdValue(
  val: unknown,
  baseUrl: string
): Array<{ url: string; alt: string | null }> {
  const results: Array<{ url: string; alt: string | null }> = [];
  const pushUrl = (raw: unknown, alt: string | null = null) => {
    if (typeof raw === 'string') {
      const resolved = resolveAbsoluteHttpUrl(raw, baseUrl);
      if (resolved) results.push({ url: resolved, alt });
    }
  };

  if (typeof val === 'string') {
    pushUrl(val);
  } else if (Array.isArray(val)) {
    for (const item of val) {
      results.push(...extractImageUrlsFromJsonLdValue(item, baseUrl));
    }
  } else if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const alt =
      typeof obj.caption === 'string'
        ? obj.caption
        : typeof obj.name === 'string'
        ? obj.name
        : null;
    pushUrl(obj.url, alt);
    pushUrl(obj.contentUrl, alt);
  }
  return results;
}

function collectJsonLdNodes(node: unknown, out: Array<Record<string, unknown>>): void {
  if (!node) return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdNodes(item, out);
    return;
  }
  if (typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    out.push(obj);
    if (Array.isArray(obj['@graph'])) {
      collectJsonLdNodes(obj['@graph'], out);
    }
    if (obj.mainEntity) {
      collectJsonLdNodes(obj.mainEntity, out);
    }
  }
}

function isProductType(rawType: unknown): boolean {
  const types = Array.isArray(rawType) ? rawType : [rawType];
  return types.some(
    (t) =>
      typeof t === 'string' &&
      /(^|:)(Product|ProductGroup|IndividualProduct)$/i.test(t)
  );
}

function parseScrapedPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 && raw <= 1000000
      ? Math.round(raw * 100) / 100
      : null;
  }
  if (typeof raw !== 'string') return null;

  const cleaned = raw
    .trim()
    .replace(/^[€$£¥₩₹\s]+|[€$£¥₩₹\s]+$/g, '');
  if (!cleaned) return null;

  let normalizedNum: number | null = null;
  if (/^\d+(?:\.\d{1,2})?$/.test(cleaned)) {
    normalizedNum = Number(cleaned);
  } else if (/^\d+,\d{1,2}$/.test(cleaned)) {
    normalizedNum = Number(cleaned.replace(',', '.'));
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(cleaned)) {
    normalizedNum = Number(cleaned.replace(/,/g, ''));
  } else if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(cleaned)) {
    normalizedNum = Number(cleaned.replace(/\./g, '').replace(',', '.'));
  }

  if (
    normalizedNum !== null &&
    Number.isFinite(normalizedNum) &&
    normalizedNum > 0 &&
    normalizedNum <= 1000000
  ) {
    return Math.round(normalizedNum * 100) / 100;
  }
  return null;
}

function extractPriceFromJsonLdOffers(offers: unknown): number | null {
  if (!offers) return null;
  if (Array.isArray(offers)) {
    for (const item of offers) {
      const found = extractPriceFromJsonLdOffers(item);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof offers === 'object') {
    const obj = offers as Record<string, unknown>;
    const direct =
      parseScrapedPrice(obj.price) ?? parseScrapedPrice(obj.lowPrice);
    if (direct !== null) return direct;
    if (obj.priceSpecification) {
      const specPrice = extractPriceFromJsonLdOffers(obj.priceSpecification);
      if (specPrice !== null) return specPrice;
    }
    if (obj.offers) {
      const nested = extractPriceFromJsonLdOffers(obj.offers);
      if (nested !== null) return nested;
    }
  }
  return null;
}

function normalizeCurrency(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  if (!cleaned || cleaned.length > 12) return null;
  return cleaned;
}

function extractCurrencyFromJsonLdOffers(offers: unknown): string | null {
  if (!offers) return null;
  if (Array.isArray(offers)) {
    for (const item of offers) {
      const found = extractCurrencyFromJsonLdOffers(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof offers === 'object') {
    const obj = offers as Record<string, unknown>;
    const direct = normalizeCurrency(obj.priceCurrency);
    if (direct) return direct;
    if (obj.priceSpecification) {
      const specCurrency = extractCurrencyFromJsonLdOffers(
        obj.priceSpecification
      );
      if (specCurrency) return specCurrency;
    }
    if (obj.offers) {
      const nested = extractCurrencyFromJsonLdOffers(obj.offers);
      if (nested) return nested;
    }
  }
  return null;
}

/** Extracts structured JSON-LD, OpenGraph, candidate product images, and clean text from HTML. */
export function extractProductFromHtml(
  html: string,
  pageUrl: string,
  colorHint?: string
): ScrapedProductPage {
  const $ = cheerio.load(html);
  const candidates: ScrapedCandidateImage[] = [];

  let title: string | null = null;
  let brand: string | null = null;
  let description: string | null = null;
  let material: string | null = null;
  let category: string | null = null;
  let price: number | null = null;
  let currency: string | null = null;
  const colorSet = new Set<string>();

  // 1. JSON-LD blocks
  $('script[type="application/ld+json"]').each((_, el) => {
    const rawJson = $(el).html();
    if (!rawJson) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return;
    }

    const nodes: Array<Record<string, unknown>> = [];
    collectJsonLdNodes(parsed, nodes);

    for (const node of nodes) {
      if (!isProductType(node['@type'])) continue;

      if (!title && typeof node.name === 'string') {
        title = normalizeText(node.name);
      }
      if (!description && typeof node.description === 'string') {
        description = stripHtmlTags(node.description);
      }
      if (!material && typeof node.material === 'string') {
        material = normalizeText(node.material);
      }
      if (!category && typeof node.category === 'string') {
        category = normalizeText(node.category);
      }
      if (price === null) {
        price = extractPriceFromJsonLdOffers(node.offers);
      }
      if (!currency) {
        currency = extractCurrencyFromJsonLdOffers(node.offers);
      }
      if (!brand) {
        if (typeof node.brand === 'string') {
          brand = normalizeText(node.brand);
        } else if (
          node.brand &&
          typeof node.brand === 'object' &&
          typeof (node.brand as Record<string, unknown>).name === 'string'
        ) {
          brand = normalizeText(
            String((node.brand as Record<string, unknown>).name)
          );
        }
      }

      const nodeColor =
        typeof node.color === 'string' ? normalizeText(node.color) : null;
      if (nodeColor) colorSet.add(nodeColor);

      for (const img of extractImageUrlsFromJsonLdValue(node.image, pageUrl)) {
        candidates.push({
          url: img.url,
          alt: img.alt,
          variantColor: nodeColor,
          source: 'jsonld',
        });
      }

      const variants = Array.isArray(node.hasVariant) ? node.hasVariant : [];
      for (const variant of variants) {
        if (!variant || typeof variant !== 'object') continue;
        const vObj = variant as Record<string, unknown>;
        if (price === null && vObj.offers) {
          price = extractPriceFromJsonLdOffers(vObj.offers);
        }
        if (!currency && vObj.offers) {
          currency = extractCurrencyFromJsonLdOffers(vObj.offers);
        }
        const vColor =
          typeof vObj.color === 'string'
            ? normalizeText(vObj.color)
            : typeof vObj.name === 'string'
            ? normalizeText(vObj.name)
            : null;
        if (typeof vObj.color === 'string') {
          colorSet.add(normalizeText(vObj.color));
        }
        for (const img of extractImageUrlsFromJsonLdValue(vObj.image, pageUrl)) {
          candidates.push({
            url: img.url,
            alt: img.alt || vColor,
            variantColor: vColor,
            source: 'variant',
          });
        }
      }
    }
  });

  // 2. OpenGraph & meta tags
  const ogTitle = $('meta[property="og:title"]').attr('content');
  const ogDesc = $('meta[property="og:description"]').attr('content');
  const ogSite = $('meta[property="og:site_name"]').attr('content');
  const metaDesc = $('meta[name="description"]').attr('content');
  const metaPrice =
    $('meta[property="product:price:amount"]').attr('content') ||
    $('meta[property="og:price:amount"]').attr('content');
  const metaCurrency =
    $('meta[property="product:price:currency"]').attr('content') ||
    $('meta[property="og:price:currency"]').attr('content');
  const h1Text = normalizeText($('h1').first().text());
  const docTitle = normalizeText($('title').first().text());

  if (!title) {
    title = normalizeText(ogTitle || h1Text || docTitle) || null;
  }
  if (!brand && ogSite) {
    brand = normalizeText(ogSite) || null;
  }
  if (!description) {
    const rawDesc = ogDesc || metaDesc || '';
    description = rawDesc ? normalizeText(rawDesc) : null;
  }
  if (price === null && metaPrice) {
    price = parseScrapedPrice(metaPrice);
  }
  if (!currency && metaCurrency) {
    currency = normalizeCurrency(metaCurrency);
  }

  for (const selector of [
    'meta[property="og:image"]',
    'meta[property="og:image:secure_url"]',
    'meta[name="twitter:image"]',
    'meta[property="twitter:image"]',
  ]) {
    $(selector).each((_, el) => {
      const resolved = resolveAbsoluteHttpUrl($(el).attr('content'), pageUrl);
      if (resolved) {
        candidates.push({
          url: resolved,
          alt: title,
          variantColor: null,
          source: 'og',
        });
      }
    });
  }

  // 3. Gallery <img> elements
  $('img').each((_, el) => {
    const $el = $(el);
    const widthAttr = Number($el.attr('width'));
    const heightAttr = Number($el.attr('height'));
    if (
      (Number.isFinite(widthAttr) && widthAttr > 0 && widthAttr < 120) ||
      (Number.isFinite(heightAttr) && heightAttr > 0 && heightAttr < 120)
    ) {
      return;
    }

    const srcset = $el.attr('srcset') || $el.attr('data-srcset');
    const rawUrl =
      (srcset ? pickBestSrcsetUrl(srcset) : null) ||
      $el.attr('data-src') ||
      $el.attr('data-original') ||
      $el.attr('data-lazy-src') ||
      $el.attr('src');

    const resolved = resolveAbsoluteHttpUrl(rawUrl, pageUrl);
    if (!resolved) return;

    const alt = normalizeText($el.attr('alt') || '') || null;
    candidates.push({
      url: resolved,
      alt,
      variantColor: null,
      source: 'gallery',
    });
  });

  // 4. Clean visible text (safe to mutate $('body') directly since step 4 is final)
  const $body = $('body');
  $body
    .find(
      'script, style, noscript, svg, iframe, nav, footer, header, [aria-hidden="true"]'
    )
    .remove();
  const cleanedText = normalizeText($body.text()).slice(0, 7000);

  return {
    url: pageUrl,
    title,
    brand,
    description,
    material,
    category,
    price,
    currency,
    colors: Array.from(colorSet).slice(0, 12),
    cleanedText,
    candidateImages: dedupeAndRankImages(candidates, colorHint),
    shopifyTags: [],
  };
}

interface ShopifyProductJson {
  title?: string;
  vendor?: string;
  type?: string;
  description?: string;
  tags?: string[];
  price?: number | string;
  price_min?: number | string;
  images?: string[];
  options?: Array<{ name?: string; position?: number; values?: string[] }>;
  variants?: Array<{
    title?: string;
    price?: number | string;
    option1?: string | null;
    option2?: string | null;
    option3?: string | null;
    featured_image?: { src?: string; alt?: string | null } | null;
  }>;
}

function parseShopifyPrice(raw: unknown): number | null {
  if (typeof raw === 'number') {
    if (Number.isInteger(raw) && raw > 0 && raw <= 100000000) {
      return Math.round(raw) / 100;
    }
    return parseScrapedPrice(raw);
  }
  if (typeof raw === 'string') {
    return parseScrapedPrice(raw);
  }
  return null;
}

async function tryFetchShopifyProductJson(
  pageUrl: string,
  looksShopifyHint: boolean,
  timeoutMs = 5000
): Promise<{
  title: string | null;
  brand: string | null;
  description: string | null;
  category: string | null;
  price: number | null;
  tags: string[];
  colors: string[];
  images: ScrapedCandidateImage[];
} | null> {
  let parsed: URL;
  try {
    parsed = new URL(pageUrl);
  } catch {
    return null;
  }

  const match = /\/products\/([^/?#]+)/i.exec(parsed.pathname);
  if (!match?.[1]) return null;

  const looksShopify =
    looksShopifyHint || parsed.pathname.includes('/products/');
  if (!looksShopify) return null;

  const jsonUrl = `${parsed.origin}/products/${match[1].replace(/\.js(on)?$/i, '')}.js`;
  try {
    const res = await safeFetch(jsonUrl, {
      accept: 'application/json,text/plain,*/*',
      referer: pageUrl,
      timeoutMs,
      maxBytes: 1024 * 1024,
    });
    if (res.status !== 200) return null;
    const data = JSON.parse(res.buffer.toString('utf8')) as ShopifyProductJson;

    const colorOptionIdx = (data.options ?? []).findIndex((o) =>
      /colou?r|finish|shade/i.test(o.name ?? '')
    );
    const colors = new Set<string>();
    const images: ScrapedCandidateImage[] = [];

    for (const v of data.variants ?? []) {
      const optVals = [v.option1, v.option2, v.option3];
      const vColor =
        colorOptionIdx >= 0
          ? optVals[colorOptionIdx] ?? v.title ?? null
          : v.title ?? null;
      if (colorOptionIdx >= 0 && optVals[colorOptionIdx]) {
        colors.add(optVals[colorOptionIdx]!);
      }
      const imgUrl = resolveAbsoluteHttpUrl(v.featured_image?.src, pageUrl);
      if (imgUrl) {
        images.push({
          url: imgUrl,
          alt: v.featured_image?.alt || vColor,
          variantColor: vColor,
          source: 'shopify',
        });
      }
    }

    for (const rawImg of data.images ?? []) {
      const imgUrl = resolveAbsoluteHttpUrl(rawImg, pageUrl);
      if (imgUrl) {
        images.push({
          url: imgUrl,
          alt: data.title ?? null,
          variantColor: null,
          source: 'shopify',
        });
      }
    }

    const shopifyPrice =
      parseShopifyPrice(data.price) ??
      parseShopifyPrice(data.price_min) ??
      parseShopifyPrice(data.variants?.[0]?.price);

    return {
      title: data.title ? normalizeText(data.title) : null,
      brand: data.vendor ? normalizeText(data.vendor) : null,
      description: data.description ? stripHtmlTags(data.description) : null,
      category: data.type ? normalizeText(data.type) : null,
      price: shopifyPrice,
      tags: Array.isArray(data.tags) ? data.tags.slice(0, 15) : [],
      colors: Array.from(colors).slice(0, 12),
      images,
    };
  } catch {
    return null;
  }
}

async function fetchAndExtractProductHtml(
  url: string,
  options?: { colorHint?: string; timeoutMs?: number }
): Promise<{
  finalUrl: string;
  extracted: ScrapedProductPage;
  looksShopifyHint: boolean;
}> {
  const res = await safeFetch(url, {
    accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    timeoutMs: options?.timeoutMs ?? 12000,
    maxBytes: MAX_HTML_BYTES,
  });

  const mimeType = (res.contentType.split(';')[0] ?? '').trim();

  if (res.status >= 400) {
    const looksTextual =
      !mimeType ||
      /text\/|html|xml|json|javascript/i.test(mimeType);
    const errHtml = looksTextual ? res.buffer.toString('utf8') : '';
    const errTextLen = looksTextual
      ? normalizeText(cheerio.load(errHtml)('body').text()).length
      : 0;
    if (detectBotBlock(res.status, errHtml, errTextLen)) {
      throw new ProductScrapeError(
        'BLOCKED',
        'This store blocked automated page fetching. Paste the product details below instead.',
        res.status
      );
    }
    throw new ProductScrapeError(
      'UNREACHABLE',
      `Product page returned HTTP ${res.status}.`,
      res.status
    );
  }

  if (mimeType.startsWith('image/')) {
    throw new ProductScrapeError(
      'UNSUPPORTED_CONTENT',
      'URL points directly to an image.',
      res.status
    );
  }

  if (
    mimeType &&
    !/^(text\/html|application\/xhtml\+xml|application\/xml|text\/xml|text\/plain)$/i.test(
      mimeType
    )
  ) {
    throw new ProductScrapeError(
      'UNSUPPORTED_CONTENT',
      'This URL points to a non-webpage file that cannot be read as a product page.',
      res.status
    );
  }

  const html = res.buffer.toString('utf8');
  const extracted = extractProductFromHtml(html, res.url, options?.colorHint);

  if (detectBotBlock(res.status, html, extracted.cleanedText.length)) {
    throw new ProductScrapeError(
      'BLOCKED',
      'This store blocked automated page fetching. Paste the product details below instead.',
      res.status
    );
  }

  if (
    res.status === 200 &&
    !extracted.title &&
    !extracted.brand &&
    !extracted.description &&
    extracted.candidateImages.length === 0 &&
    extracted.cleanedText.length < 80
  ) {
    throw new ProductScrapeError(
      'EMPTY_CONTENT',
      'This page appears to require JavaScript to display product details.',
      res.status
    );
  }

  const looksShopifyHint =
    /cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html);

  return {
    finalUrl: res.url,
    extracted,
    looksShopifyHint,
  };
}

/** Fetches and parses a product page URL, throwing ProductScrapeError on blocks or network issues. */
export async function scrapeProductPage(
  url: string,
  colorHintOrOptions?: string | ScrapeProductOptions
): Promise<ScrapedProductPage> {
  const opts: ScrapeProductOptions =
    typeof colorHintOrOptions === 'string'
      ? { colorHint: colorHintOrOptions }
      : colorHintOrOptions ?? {};

  const { finalUrl, extracted, looksShopifyHint } =
    await fetchAndExtractProductHtml(url, {
      colorHint: opts.colorHint,
      timeoutMs: opts.timeoutMs,
    });

  const shopify = await tryFetchShopifyProductJson(
    finalUrl,
    looksShopifyHint,
    opts.shopifyTimeoutMs
  );
  if (shopify) {
    return {
      url: finalUrl,
      title: shopify.title || extracted.title,
      brand: shopify.brand || extracted.brand,
      description: shopify.description || extracted.description,
      material: extracted.material,
      category: shopify.category || extracted.category,
      price: extracted.price ?? shopify.price ?? null,
      currency: extracted.currency ?? null,
      colors: Array.from(new Set([...shopify.colors, ...extracted.colors])).slice(
        0,
        12
      ),
      cleanedText: extracted.cleanedText,
      candidateImages: dedupeAndRankImages(
        [...shopify.images, ...extracted.candidateImages],
        opts.colorHint
      ),
      shopifyTags: shopify.tags,
    };
  }

  return extracted;
}

/** Downloads a remote image safely and verifies it is a valid raster image of usable size. */
export async function fetchRemoteImageBuffer(
  imageUrl: string,
  referer?: string,
  timeoutMs = 12000
): Promise<{ url: string; buffer: Buffer }> {
  const res = await safeFetch(imageUrl, {
    accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
    referer,
    timeoutMs,
    maxBytes: MAX_IMAGE_BYTES,
  });

  if (res.status >= 400) {
    throw new ProductScrapeError(
      'INVALID_IMAGE',
      `Image request failed (HTTP ${res.status}).`,
      res.status
    );
  }

  try {
    const meta = await sharp(res.buffer, SHARP_SCRAPE_INPUT_OPTIONS).metadata();
    if (!meta.width || !meta.height || meta.width < 60 || meta.height < 60) {
      throw new ProductScrapeError(
        'INVALID_IMAGE',
        'Image is too small to be a product photo.'
      );
    }
  } catch (err) {
    if (err instanceof ProductScrapeError) throw err;
    throw new ProductScrapeError(
      'INVALID_IMAGE',
      'Remote file is not a supported raster image.'
    );
  }

  return { url: res.url, buffer: res.buffer };
}

/** Decodes a candidate buffer once into a vision JPEG and derives a small WebP thumbnail from it. */
export async function processCandidatePreview(buffer: Buffer): Promise<{
  vision: { mime: string; data: string };
  thumb: { mime: string; data: string };
}> {
  const visionBuffer = await sharp(buffer, SHARP_SCRAPE_INPUT_OPTIONS)
    .rotate()
    .resize({
      width: 512,
      height: 640,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality: 82 })
    .toBuffer();

  const thumbBuffer = await sharp(visionBuffer, SHARP_SCRAPE_INPUT_OPTIONS)
    .resize({
      width: 240,
      height: 300,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: 80 })
    .toBuffer();

  return {
    vision: { mime: 'image/jpeg', data: visionBuffer.toString('base64') },
    thumb: { mime: 'image/webp', data: thumbBuffer.toString('base64') },
  };
}

/** Converts an image buffer into a resized WebP (for UI/upload) or JPEG (for LLM vision). */
export async function processImageBuffer(
  buffer: Buffer,
  variant: 'full' | 'thumb' | 'vision'
): Promise<{ mime: string; data: string }> {
  const pipeline = sharp(buffer, SHARP_SCRAPE_INPUT_OPTIONS).rotate();
  if (variant === 'full') {
    const out = await pipeline
      .resize({
        width: config.imageMaxEdge,
        height: config.imageMaxEdge,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: config.imageQuality })
      .toBuffer();
    return { mime: 'image/webp', data: out.toString('base64') };
  }
  if (variant === 'thumb') {
    const out = await pipeline
      .resize({
        width: 240,
        height: 300,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: 80 })
      .toBuffer();
    return { mime: 'image/webp', data: out.toString('base64') };
  }
  const out = await pipeline
    .resize({
      width: 512,
      height: 640,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .jpeg({ quality: 82 })
    .toBuffer();
  return { mime: 'image/jpeg', data: out.toString('base64') };
}

/** Downloads a remote product image and converts it into a WebP or vision-ready asset. */
export async function fetchRemoteImageAsWebp(
  imageUrl: string,
  options: { referer?: string; variant: 'full' | 'thumb' | 'vision' }
): Promise<ScrapedImageAsset> {
  const { url, buffer } = await fetchRemoteImageBuffer(
    imageUrl,
    options.referer
  );
  const processed = await processImageBuffer(buffer, options.variant);
  return {
    url,
    mime: processed.mime,
    data: processed.data,
    alt: null,
  };
}
