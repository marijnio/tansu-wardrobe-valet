import {
  MAX_CHAT_PRODUCT_URLS,
  type ChatLinkedProduct,
  type ChatLinkedProductErrorCode,
} from '@tansu/shared';
import {
  ProductScrapeError,
  fetchRemoteImageBuffer,
  scrapeProductPage,
  type ProductScrapeErrorCode,
} from './productScraper.js';
import { saveChatLinkImageFromBuffer } from './uploads.js';

const COLOR_QUERY_KEYS = ['color', 'colour', 'shade', 'finish', 'variant'];

const KNOWN_COLOR_PATTERN =
  /\b(?:in|color(?:way)?[:\s]+)\s*((?:light|dark|deep|pale|washed|raw|olive|moss|navy|sage|forest|earth|heather)\s+)?(black|white|ecru|cream|ivory|beige|sand|khaki|tan|camel|brown|espresso|chocolate|olive|sage|moss|forest|green|navy|indigo|cobalt|blue|slate|charcoal|grey|gray|red|burgundy|oxblood|wine|rust|terracotta|orange|amber|ochre|yellow|mustard|pink|plum|purple|taupe|oatmeal|stone|bone)\b/i;

function clampText(
  val: string | null | undefined,
  maxLen: number
): string | null {
  if (!val) return null;
  const cleaned = val.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function getDisplayHostname(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '') || 'link';
  } catch {
    return 'link';
  }
}

function mapErrorCode(code: ProductScrapeErrorCode): ChatLinkedProductErrorCode {
  if (code === 'INVALID_IMAGE') return 'UNSUPPORTED_CONTENT';
  return code;
}

/** Extracts an optional colorway hint from URL query parameters or the user's message text. */
export function extractColorHintFromContext(
  url: string,
  messageText?: string
): string | undefined {
  try {
    const parsed = new URL(url);
    for (const key of COLOR_QUERY_KEYS) {
      const val = parsed.searchParams.get(key)?.trim();
      if (!val || val.length > 48 || /^\d+$/.test(val)) continue;
      return val.replace(/[-_]+/g, ' ').trim();
    }
  } catch {
    // Ignore URL parse error
  }

  if (messageText) {
    const match = KNOWN_COLOR_PATTERN.exec(messageText);
    if (match?.[2]) {
      const prefix = match[1]?.trim() ?? '';
      const combined = `${prefix ? `${prefix} ` : ''}${match[2].trim()}`.trim();
      if (combined.length <= 24) {
        return combined;
      }
    }
  }

  return undefined;
}

/**
 * Resolves up to MAX_CHAT_PRODUCT_URLS product links concurrently using the SSRF-safe scraper,
 * persisting a local WebP preview thumbnail for each readable link and degrading gracefully on errors.
 */
export async function resolveChatProductLinks(
  urls: readonly string[],
  options?: {
    messageText?: string;
    scrapeFn?: typeof scrapeProductPage;
    fetchImageFn?: typeof fetchRemoteImageBuffer;
    saveImageFn?: typeof saveChatLinkImageFromBuffer;
  }
): Promise<ChatLinkedProduct[]> {
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const raw of urls) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    deduped.push(trimmed);
    if (deduped.length >= MAX_CHAT_PRODUCT_URLS) break;
  }

  if (deduped.length === 0) return [];

  const scrapeFn = options?.scrapeFn ?? scrapeProductPage;
  const fetchImageFn = options?.fetchImageFn ?? fetchRemoteImageBuffer;
  const saveImageFn = options?.saveImageFn ?? saveChatLinkImageFromBuffer;

  return Promise.all(
    deduped.map(async (rawUrl): Promise<ChatLinkedProduct> => {
      const hostname = getDisplayHostname(rawUrl);
      const colorHint = extractColorHintFromContext(
        rawUrl,
        options?.messageText
      );
      const scrapedAt = new Date().toISOString();

      try {
        const scraped = await scrapeFn(rawUrl, {
          colorHint,
          timeoutMs: 8000,
          shopifyTimeoutMs: 3000,
        });

        let imagePath: string | null = null;
        let sourceImageUrl: string | null = null;

        for (const candidate of scraped.candidateImages.slice(0, 3)) {
          try {
            const fetched = await fetchImageFn(
              candidate.url,
              scraped.url || rawUrl,
              5000
            );
            imagePath = await saveImageFn(fetched.buffer);
            sourceImageUrl = fetched.url;
            break;
          } catch {
            // Try next candidate image
          }
        }

        return {
          url: rawUrl,
          final_url: scraped.url || rawUrl,
          hostname,
          status: 'ok',
          error_code: null,
          error_message: null,
          title: clampText(scraped.title, 240),
          brand: clampText(scraped.brand, 120),
          price: scraped.price ?? null,
          currency: clampText(scraped.currency, 12),
          category: clampText(scraped.category, 120),
          material: clampText(scraped.material, 200),
          colors: scraped.colors.slice(0, 8),
          description: clampText(scraped.description, 800),
          excerpt: clampText(scraped.cleanedText, 2400),
          image_path: imagePath,
          source_image_url: sourceImageUrl,
          scraped_at: scrapedAt,
        };
      } catch (err) {
        if (
          err instanceof ProductScrapeError &&
          err.code === 'UNSUPPORTED_CONTENT' &&
          err.message.toLowerCase().includes('image')
        ) {
          try {
            const fetched = await fetchImageFn(rawUrl, undefined, 6000);
            const imagePath = await saveImageFn(fetched.buffer);
            return {
              url: rawUrl,
              final_url: fetched.url,
              hostname,
              status: 'ok',
              error_code: null,
              error_message: null,
              title: 'Linked product image',
              brand: null,
              price: null,
              currency: null,
              category: null,
              material: null,
              colors: [],
              description: null,
              excerpt: null,
              image_path: imagePath,
              source_image_url: fetched.url,
              scraped_at: scrapedAt,
            };
          } catch (imgErr) {
            err = imgErr;
          }
        }

        if (err instanceof ProductScrapeError) {
          const isBlocked = err.code === 'BLOCKED';
          return {
            url: rawUrl,
            final_url: null,
            hostname,
            status: isBlocked ? 'blocked' : 'failed',
            error_code: mapErrorCode(err.code),
            error_message: isBlocked
              ? 'This store blocked automated page reading. Paste the product details in a follow-up message instead.'
              : clampText(err.message, 380) ||
                'Could not read this product page.',
            scraped_at: scrapedAt,
          };
        }

        return {
          url: rawUrl,
          final_url: null,
          hostname,
          status: 'failed',
          error_code: 'UNREACHABLE',
          error_message:
            clampText(
              err instanceof Error
                ? err.message
                : 'Could not read this product page.',
              380
            ) || 'Could not read this product page.',
          scraped_at: scrapedAt,
        };
      }
    })
  );
}
