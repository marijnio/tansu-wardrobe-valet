import sharp from 'sharp';
import { z } from 'zod';
import {
  GARMENT_SILHOUETTES,
  GARMENT_WARMTHS,
  GarmentCategorySchema,
  getActiveCategories,
  getCategoryLabel,
  normalizeGarmentCategory,
  type AiRequestImageTrace,
  type AiRequestTrace,
  type DraftGarmentDescriptionRequest,
  type DraftGarmentDescriptionResponse,
  type GarmentCategory,
  type GarmentSilhouette,
  type GarmentWarmth,
  type ImportGarmentDraft,
  type ImportGarmentFromUrlRequest,
  type ImportGarmentFromUrlResponse,
  type ScrapedImageAsset,
} from '@tansu/shared';
import { getGarmentById, getSettings } from '../db/repositories.js';
import {
  buildAiTrace,
  buildStepTrace,
  estimateBase64Kb,
} from './aiTrace.js';
import {
  callLlmChat,
  extractJsonObject,
  getResolvedLlmSettings,
  isGeminiNeonAvailable,
  isGeminiNeonModel,
  isLlmConfigured,
  resolveEffectiveLlmMode,
  type LlmImageInput,
} from './llm.js';
import {
  fetchRemoteImageAsWebp,
  fetchRemoteImageBuffer,
  processCandidatePreview,
  ProductScrapeError,
  scrapeProductPage,
  type ScrapedProductPage,
} from './productScraper.js';
import { SHARP_UPLOAD_INPUT_OPTIONS } from './sharpConfig.js';
import { readGarmentImageForBackup } from './uploads.js';

const ImportLlmOutputSchema = z.object({
  name: z.string().min(1),
  brand: z.string().nullable().optional(),
  category: GarmentCategorySchema.default('t-shirts'),
  silhouette: z.enum(GARMENT_SILHOUETTES).default('relaxed'),
  fabric: z.string().min(1),
  warmth: z.enum(GARMENT_WARMTHS).default('mid'),
  weather_sensitive: z.boolean().default(false),
  colors: z.array(z.string()).default([]),
  description: z.string().min(1),
  notes: z.string().nullable().optional(),
  selected_image_index: z.number().int().min(0).nullable().optional(),
});

const DraftDescriptionLlmSchema = z.object({
  description: z.string().min(1),
});

interface PreparedCandidate {
  url: string;
  alt: string | null;
  variantColor: string | null;
  thumb: ScrapedImageAsset;
  vision: LlmImageInput;
}

function clampString(val: string, maxLen: number): string {
  const cleaned = val.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen - 1).trimEnd() + '…';
}

function normalizeColorsInput(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
}

function inferCategory(text: string): GarmentCategory {
  const lower = text.toLowerCase();
  if (
    /\b(sneaker|shoe|boot|loafer|moccasin|derby|oxford shoe|runner|sandal|clog|mule|trainer)\b/.test(
      lower
    )
  ) {
    return 'footwear';
  }
  if (
    /\b(suit|tuxedo|blazer|sport coat|suit jacket|tailored suit)\b/.test(lower)
  ) {
    return 'suits';
  }
  if (
    /\b(overcoat|topcoat|trench|parka|raincoat|peacoat|duffle coat|mac coat|wool coat|long coat)\b/.test(
      lower
    )
  ) {
    return 'coats';
  }
  if (
    /\b(jacket|coat|anorak|windbreaker|overshirt|chore|bomber|vest|gilet|puffer|shell|trucker)\b/.test(
      lower
    )
  ) {
    return 'jackets';
  }
  if (
    /\b(sweater|knitwear|cardigan|pullover|sweatshirt|hoodie|crewneck|turtleneck|jumper|fleece)\b/.test(
      lower
    )
  ) {
    return 'sweaters';
  }
  if (
    /\b(dress shirt|formal shirt|tuxedo shirt|poplin dress)\b/.test(lower)
  ) {
    return 'dress-shirts';
  }
  if (
    /\b(oxford shirt|camp shirt|flannel|chambray|linen shirt|button-down|button down|work shirt)\b/.test(
      lower
    )
  ) {
    return 'casual-shirts';
  }
  if (
    /\b(activewear|gym|workout|running|athletic|jogger|track pant|yoga|training)\b/.test(
      lower
    )
  ) {
    return 'activewear';
  }
  if (
    /\b(underwear|boxer|brief|undershirt|sock|socks|base layer)\b/.test(lower)
  ) {
    return 'underwear';
  }
  if (
    /\b(pant|pants|trouser|trousers|jean|jeans|denim|chino|chinos|short|shorts|skirt|cargo|legging|sweatpant)\b/.test(
      lower
    )
  ) {
    return 'pants-shorts';
  }
  if (
    /\b(bag|tote|backpack|sling|cap|hat|beanie|belt|scarf|glove|tie|wallet|watch|sunglass)\b/.test(
      lower
    )
  ) {
    return 'accessories';
  }
  return 't-shirts';
}

function inferSilhouette(text: string): GarmentSilhouette {
  const lower = text.toLowerCase();
  if (/\b(boxy|square fit|drop shoulder)\b/.test(lower)) return 'boxy';
  if (/\b(cropped|short length)\b/.test(lower)) return 'cropped';
  if (/\b(wide|baggy|loose|balloon|full leg|wide-leg)\b/.test(lower)) {
    return 'wide';
  }
  if (/\b(tailored|slim|structured|fitted|pleated trouser|blazer)\b/.test(lower)) {
    return 'tailored';
  }
  return 'relaxed';
}

function inferWarmth(text: string, category: GarmentCategory): GarmentWarmth {
  const lower = text.toLowerCase();
  if (
    /\b(heavyweight|down|insulated|fleece|shearling|melton|wool coat|puffer|parka|chunky knit|cashmere)\b/.test(
      lower
    )
  ) {
    return 'heavy';
  }
  if (
    /\b(linen|poplin|jersey|t-shirt|tee|mesh|lightweight|chambray|seersucker|short sleeve|camp shirt|rayon)\b/.test(
      lower
    )
  ) {
    return 'light';
  }
  return category === 'coats' ? 'heavy' : 'mid';
}

function inferFabric(scraped: ScrapedProductPage): string {
  if (scraped.material) {
    return clampString(scraped.material, 120);
  }
  const combined = `${scraped.title ?? ''} ${scraped.description ?? ''} ${scraped.cleanedText}`;
  const pctMatch =
    /\b\d{1,3}%\s*[a-z]+(?:\s+[a-z]+)?(?:\s*,\s*\d{1,3}%\s*[a-z]+(?:\s+[a-z]+)?){0,2}/i.exec(
      combined
    );
  if (pctMatch) {
    return clampString(pctMatch[0], 120);
  }

  const fabricKeywords = [
    'selvedge denim',
    'raw denim',
    'duck canvas',
    'organic cotton',
    'cotton twill',
    'cotton oxford',
    'cotton jersey',
    'merino wool',
    'tropical wool',
    'ripstop nylon',
    'waxed canvas',
    'suede',
    'leather',
    'linen',
    'corduroy',
    'fleece',
    'cashmere',
    'silk',
    'denim',
    'cotton',
    'wool',
    'nylon',
  ];
  const lower = combined.toLowerCase();
  for (const kw of fabricKeywords) {
    if (lower.includes(kw)) return kw;
  }
  return 'cotton blend';
}

function inferWeatherSensitive(text: string): boolean {
  return /\b(suede|nubuck|leather|raw denim|selvedge|silk|cashmere|velvet)\b/i.test(
    text
  );
}

/** Deterministic local fallback when no LLM is configured or LLM parsing fails. */
export function buildLocalFallbackDraft(params: {
  scraped: ScrapedProductPage;
  colorInput?: string;
  sizeInput?: string;
  sourceUrl: string | null;
}): ImportGarmentDraft {
  const { scraped, colorInput, sizeInput, sourceUrl } = params;
  const combined = [
    scraped.title,
    scraped.category,
    scraped.description,
    scraped.shopifyTags.join(' '),
    scraped.cleanedText.slice(0, 1500),
  ]
    .filter(Boolean)
    .join(' ');

  const rawTitle = scraped.title || scraped.cleanedText.slice(0, 80) || 'New Garment';
  const name = clampString(rawTitle.split(/[|–—]/)[0]?.trim() || rawTitle, 100);
  const category = inferCategory(combined);
  const silhouette = inferSilhouette(combined);
  const fabric = inferFabric(scraped);
  const warmth = inferWarmth(combined, category);
  const weatherSensitive = inferWeatherSensitive(`${name} ${fabric} ${combined}`);

  const userColors = normalizeColorsInput(colorInput);
  const colors =
    userColors.length > 0 ? userColors : scraped.colors.slice(0, 4);

  const colorPhrase = colors.length > 0 ? ` in ${colors.join(' / ')}` : '';
  const cleanSnippet = scraped.description
    ? clampString(scraped.description, 320)
    : clampString(scraped.cleanedText, 240);
  const categoryLabel = getCategoryLabel(category).toLowerCase();

  const description = clampString(
    `${name}${colorPhrase} (${silhouette} ${categoryLabel}, ${fabric}). ${cleanSnippet}`.trim(),
    450
  );

  return {
    name,
    brand: scraped.brand ? clampString(scraped.brand, 80) : null,
    category,
    silhouette,
    fabric,
    warmth,
    weather_sensitive: weatherSensitive,
    colors,
    size: sizeInput?.trim() ? clampString(sizeInput, 40) : null,
    description,
    notes: null,
    store_url: sourceUrl,
    purchase_price: scraped.price ?? null,
  };
}

async function prepareCandidateImages(
  scraped: ScrapedProductPage,
  referer?: string
): Promise<PreparedCandidate[]> {
  const slice = scraped.candidateImages.slice(0, 6);
  if (slice.length === 0) return [];

  const prepared: PreparedCandidate[] = [];
  for (let idx = 0; idx < slice.length; idx++) {
    const candidate = slice[idx]!;
    try {
      const { url: finalUrl, buffer } = await fetchRemoteImageBuffer(
        candidate.url,
        referer
      );
      const { vision, thumb } = await processCandidatePreview(buffer);
      prepared.push({
        url: finalUrl,
        alt: candidate.alt,
        variantColor: candidate.variantColor,
        thumb: {
          url: finalUrl,
          mime: thumb.mime,
          data: thumb.data,
          alt: candidate.alt,
        },
        vision: {
          mime: vision.mime,
          data: vision.data,
          label: `Candidate image ${idx}${
            candidate.variantColor ? ` (variant: ${candidate.variantColor})` : ''
          }${candidate.alt ? ` — ${candidate.alt}` : ''}`,
        },
      });
    } catch {
      // Skip invalid or unreachable candidate image
    }
  }
  return prepared;
}

export async function importGarmentFromUrl(
  input: ImportGarmentFromUrlRequest
): Promise<ImportGarmentFromUrlResponse> {
  const warnings: string[] = [];
  const sourceUrl = input.url?.trim() || null;
  let scraped: ScrapedProductPage;

  if (sourceUrl) {
    try {
      scraped = await scrapeProductPage(sourceUrl, input.color);
    } catch (err) {
      if (!input.raw_text?.trim()) {
        throw err;
      }
      warnings.push(
        err instanceof ProductScrapeError
          ? `${err.message} Used your pasted product text instead.`
          : 'Could not reach product URL; used your pasted product text instead.'
      );
      scraped = {
        url: sourceUrl,
        title: null,
        brand: null,
        description: null,
        material: null,
        category: null,
        price: null,
        colors: [],
        shopifyTags: [],
        cleanedText: input.raw_text.trim().slice(0, 7000),
        candidateImages: [],
      };
    }

    if (input.raw_text?.trim()) {
      scraped.cleanedText = `${input.raw_text.trim()}\n\n${scraped.cleanedText}`.slice(
        0,
        7000
      );
    }
  } else {
    const pasted = input.raw_text?.trim() ?? '';
    scraped = {
      url: '',
      title: null,
      brand: null,
      description: null,
      material: null,
      category: null,
      price: null,
      colors: [],
      shopifyTags: [],
      cleanedText: pasted.slice(0, 7000),
      candidateImages: [],
    };
  }

  const preparedCandidates = input.skip_images
    ? []
    : await prepareCandidateImages(
        scraped,
        scraped.url || sourceUrl || undefined
      );

  let draft: ImportGarmentDraft | null = null;
  let selectedIndex = 0;
  let source: 'llm' | 'local_fallback' = 'local_fallback';
  let modelUsed: string | undefined;
  let importAiTrace: AiRequestTrace | undefined;

  const mightUseLlm =
    input.llm_mode !== undefined
      ? isLlmConfigured({ llmMode: input.llm_mode })
      : isLlmConfigured({ llmMode: 'default' }) || isGeminiNeonAvailable();
  const settings = mightUseLlm ? getSettings() : null;
  const effectiveLlmMode = settings
    ? resolveEffectiveLlmMode(settings, input.llm_mode)
    : input.llm_mode ?? 'default';
  const llm = getResolvedLlmSettings({ llmMode: effectiveLlmMode });
  const isNeon = isGeminiNeonModel(llm.model);
  const llmEnabled = Boolean(settings && llm.configured);

  if (llmEnabled && settings) {
    const activeCats = getActiveCategories(settings);
    const categoryPipeList = activeCats.map((c) => c.id).join(' | ');
    const categoryGuide = activeCats
      .map((c) => `"${c.id}" (${c.label})`)
      .join(', ');

    const systemPrompt = `You are a meticulous wardrobe archivist for a personal capsule closet app (Tansu).
Extract structured garment metadata from a scraped product page (and attached candidate product photos, if any) so the user's wardrobe form is accurately pre-filled, and write a concise, objective description so wardrobe styling chatbots understand the piece deeply without seeing the photo.

Output strictly valid JSON matching:
{
  "name": "Concise piece name without repeating the brand if brand is known (2-6 words, <= 100 chars)",
  "brand": "Brand / maker name (<= 80 chars), or null if unknown",
  "category": "${categoryPipeList}",
  "silhouette": "boxy | cropped | wide | tailored | relaxed",
  "fabric": "Concise material & weight, e.g. '12oz organic duck canvas' or 'heavyweight merino wool' (<= 100 chars)",
  "warmth": "light | mid | heavy",
  "weather_sensitive": false,
  "colors": ["primary color", "optional secondary color"],
  "description": "2-3 concise, factual sentences (<= 450 chars) describing silhouette/fit/drape, construction details (collar/neckline, pockets, closures, cuffs/hem, hardware), fabric texture/weight/finish, pattern if any, and formality/styling role. Zero marketing hype, prices, or store promos.",
  "notes": "Short care, wash, or fit reminder if mentioned on page (<= 200 chars), or null",
  "selected_image_index": 0
}

Rules:
- CATEGORY: Pick the best matching category ID from: ${categoryGuide}.
- COLOR OVERRIDE: If color_bought is provided, the user bought THAT specific colorway (the webpage often shows all variants or defaults to another color). Set "colors" to reflect color_bought, describe the piece in that colorway, and pick "selected_image_index" (0..N-1) matching the attached candidate image that best shows the garment in color_bought (avoid zoomed-in fabric swatches or unrelated lifestyle banners when a clean full-garment shot is available).
- SIZE CONTEXT: If size_bought is provided, keep it in mind for fit notes if relevant, without inventing fit claims not supported by the page.
- WEATHER SENSITIVITY: Set weather_sensitive=true for suede, nubuck, untreated leather, raw/selvedge denim, silk, or delicate cashmere/wool that shouldn't get soaked.
- If no candidate images are attached, set selected_image_index to null.`;

    const userPayload = JSON.stringify({
      color_bought: input.color?.trim() || null,
      size_bought: input.size?.trim() || null,
      scraped_page: {
        url: sourceUrl,
        title: scraped.title,
        brand: scraped.brand,
        product_type: scraped.category,
        material: scraped.material,
        colors_on_page: scraped.colors,
        tags: scraped.shopifyTags,
        meta_description: scraped.description,
        page_text: scraped.cleanedText,
      },
      candidate_images: preparedCandidates.map((c, idx) => ({
        index: idx,
        variant_color: c.variantColor,
        alt: c.alt,
      })),
    });

    const visionImages = preparedCandidates.map((c) => c.vision);
    let rawLlm: string | null = null;
    let importFellBackToText = false;
    const importStepStart = Date.now();

    try {
      rawLlm = await callLlmChat({
        systemPrompt,
        messages: [
          {
            role: 'user',
            content: userPayload,
            images: visionImages.length > 0 ? visionImages : undefined,
          },
        ],
        llmMode: effectiveLlmMode,
        geminiThinkingLevel: settings.gemini_neon_thinking_level,
        jsonMode: true,
        temperature: 0.2,
        maxTokens: 900,
        timeoutMs: isNeon ? 55_000 : 40_000,
      });
    } catch (err) {
      if (visionImages.length > 0) {
        try {
          importFellBackToText = true;
          rawLlm = await callLlmChat({
            systemPrompt,
            messages: [{ role: 'user', content: userPayload }],
            llmMode: effectiveLlmMode,
            geminiThinkingLevel: settings.gemini_neon_thinking_level,
            jsonMode: true,
            temperature: 0.2,
            maxTokens: 900,
            timeoutMs: isNeon ? 45_000 : 30_000,
          });
        } catch (retryErr) {
          console.warn('[garmentImport] LLM extraction failed:', retryErr);
        }
      } else {
        console.warn('[garmentImport] LLM extraction failed:', err);
      }
    }
    const importStepElapsedMs = Date.now() - importStepStart;

    if (rawLlm) {
      const importImageTraces: AiRequestImageTrace[] = importFellBackToText
        ? []
        : preparedCandidates.map((c, idx) => ({
            label:
              c.alt?.trim() ||
              (c.variantColor
                ? `Candidate #${idx + 1} (${c.variantColor})`
                : `Candidate photo #${idx + 1}`),
            source: 'scraped',
            mime: c.vision.mime,
            approx_kb: estimateBase64Kb(c.vision.data),
          }));

      importAiTrace = buildAiTrace({
        feature: 'import_url',
        totalElapsedMs: importStepElapsedMs,
        steps: [
          buildStepTrace({
            step: 1,
            name: importFellBackToText
              ? 'Product extraction (text-only fallback)'
              : 'Product extraction',
            provider: llm.provider,
            model: llm.model,
            elapsedMs: importStepElapsedMs,
            fellBackToText: importFellBackToText,
            images: importImageTraces,
            contextSections: [
              {
                key: 'scraped_page',
                label: sourceUrl ? 'Scraped product page' : 'Pasted product text',
                summary: scraped.title?.trim() || sourceUrl || 'Raw product details',
                char_count: scraped.cleanedText.length,
              },
              ...(input.color?.trim() || input.size?.trim()
                ? [
                    {
                      key: 'user_overrides',
                      label: 'User overrides',
                      summary: [
                        input.color?.trim() ? `Color: ${input.color.trim()}` : null,
                        input.size?.trim() ? `Size: ${input.size.trim()}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    },
                  ]
                : []),
            ],
            systemPrompt,
            userPayload,
          }),
        ],
      });
    }

    if (rawLlm) {
      try {
        const parsed = ImportLlmOutputSchema.parse(extractJsonObject(rawLlm));
        const userColors = normalizeColorsInput(input.color);
        const finalColors =
          userColors.length > 0
            ? userColors
            : parsed.colors
                .map((c) => c.trim())
                .filter(Boolean)
                .slice(0, 8);

        const normalizedCategory = normalizeGarmentCategory(parsed.category);
        const validIds = new Set(activeCats.map((c) => c.id));
        const finalCategory = validIds.has(normalizedCategory)
          ? normalizedCategory
          : validIds.has(parsed.category)
          ? parsed.category
          : inferCategory(`${parsed.name} ${scraped.title ?? ''}`);

        draft = {
          name: clampString(parsed.name, 120),
          brand: parsed.brand?.trim()
            ? clampString(parsed.brand, 80)
            : scraped.brand
            ? clampString(scraped.brand, 80)
            : null,
          category: finalCategory,
          silhouette: parsed.silhouette,
          fabric: clampString(parsed.fabric, 120),
          warmth: parsed.warmth,
          weather_sensitive: parsed.weather_sensitive,
          colors: finalColors,
          size: input.size?.trim() ? clampString(input.size, 40) : null,
          description: clampString(parsed.description, 800),
          notes: parsed.notes?.trim() ? clampString(parsed.notes, 500) : null,
          store_url: sourceUrl,
          purchase_price: scraped.price ?? null,
        };

        if (
          typeof parsed.selected_image_index === 'number' &&
          parsed.selected_image_index >= 0 &&
          parsed.selected_image_index < preparedCandidates.length
        ) {
          selectedIndex = parsed.selected_image_index;
        }
        source = 'llm';
        modelUsed = llm.model;
      } catch (parseErr) {
        console.warn('[garmentImport] Failed to parse LLM JSON:', parseErr);
      }
    }
  } else {
    warnings.push(
      'No LLM API key configured — filled from page metadata using local heuristics.'
    );
  }

  if (!draft) {
    if (llmEnabled) {
      warnings.push(
        'AI extraction encountered an issue — filled from page metadata using local heuristics.'
      );
    }
    draft = buildLocalFallbackDraft({
      scraped,
      colorInput: input.color,
      sizeInput: input.size,
      sourceUrl,
    });
  }

  let primaryImage: ScrapedImageAsset | null = null;
  let selectedImageUrl: string | null = null;

  if (preparedCandidates.length > 0) {
    const orderedCandidates = [
      preparedCandidates[selectedIndex]!,
      ...preparedCandidates.filter((_, i) => i !== selectedIndex),
    ];

    for (const candidate of orderedCandidates) {
      try {
        const fullEncoded = await fetchRemoteImageAsWebp(candidate.url, {
          referer: scraped.url || sourceUrl || undefined,
          variant: 'full',
        });
        primaryImage = {
          url: candidate.url,
          mime: fullEncoded.mime,
          data: fullEncoded.data,
          alt: candidate.alt,
        };
        selectedImageUrl = candidate.url;
        break;
      } catch {
        // Try next candidate
      }
    }

    if (!primaryImage && orderedCandidates[0]) {
      const fallback = orderedCandidates[0];
      primaryImage = {
        url: fallback.url,
        mime: fallback.vision.mime,
        data: fallback.vision.data,
        alt: fallback.alt,
      };
      selectedImageUrl = fallback.url;
    }
  } else if (sourceUrl && !input.skip_images) {
    warnings.push(
      'No product photo could be extracted automatically; you can still paste (⌘V / Ctrl+V) or upload one.'
    );
  }

  return {
    draft,
    image: primaryImage,
    candidate_images: preparedCandidates.map((c) => c.thumb),
    selected_image_url: selectedImageUrl,
    source,
    ...(modelUsed ? { model: modelUsed } : {}),
    warnings,
    ...(importAiTrace ? { ai_trace: importAiTrace } : {}),
  };
}

function buildFallbackDescription(input: DraftGarmentDescriptionRequest): string {
  const parts: string[] = [];
  const colorStr = input.colors?.filter(Boolean).join(' / ');
  const rawName = input.name?.trim() || 'Garment';
  const brand = input.brand?.trim() || '';
  const name =
    brand && !rawName.toLowerCase().includes(brand.toLowerCase())
      ? `${brand} ${rawName}`
      : rawName;
  const category = input.category
    ? getCategoryLabel(input.category).toLowerCase()
    : 'piece';
  const silhouette = input.silhouette ? `${input.silhouette} ` : '';
  const fabric = input.fabric?.trim() || 'woven fabric';

  parts.push(
    `${name} is a ${silhouette}${category} in ${fabric}${
      colorStr ? ` (${colorStr})` : ''
    }.`
  );

  const qualifiers: string[] = [];
  if (input.warmth) qualifiers.push(`${input.warmth} warmth`);
  if (input.weather_sensitive) qualifiers.push('weather-sensitive finish');
  if (input.size?.trim()) qualifiers.push(`size ${input.size.trim()}`);
  if (qualifiers.length > 0) {
    parts.push(`Logged with ${qualifiers.join(', ')}.`);
  }
  if (input.notes?.trim()) {
    parts.push(clampString(input.notes, 180));
  }

  return clampString(parts.join(' '), 450);
}

export async function draftGarmentDescription(
  input: DraftGarmentDescriptionRequest
): Promise<DraftGarmentDescriptionResponse> {
  const imageBuffers: Buffer[] = [];
  const rawInputImages =
    input.images && input.images.length > 0
      ? input.images
      : input.image
      ? [input.image]
      : [];

  for (const img of rawInputImages.slice(0, 3)) {
    if (!img?.data) continue;
    try {
      const buf = Buffer.from(img.data, 'base64');
      if (buf.length > 0) imageBuffers.push(buf);
    } catch {
      // Ignore malformed inline image
    }
  }

  if (imageBuffers.length < 3 && input.garment_id) {
    const existing = getGarmentById(input.garment_id);
    if (existing) {
      if (existing.photos.length > 0) {
        for (const p of existing.photos) {
          if (imageBuffers.length >= 3) break;
          const savedImg = readGarmentImageForBackup(p.image_path, p.thumb_path);
          if (savedImg?.data) {
            const buf = Buffer.from(savedImg.data, 'base64');
            if (buf.length > 0) imageBuffers.push(buf);
          }
        }
      } else if (existing.image_path || existing.thumb_path) {
        const savedImg = readGarmentImageForBackup(
          existing.image_path,
          existing.thumb_path
        );
        if (savedImg?.data) {
          const buf = Buffer.from(savedImg.data, 'base64');
          if (buf.length > 0) imageBuffers.push(buf);
        }
      }
    }
  }

  const visionImages: LlmImageInput[] = [];
  for (let idx = 0; idx < imageBuffers.length; idx++) {
    const imageBuffer = imageBuffers[idx]!;
    try {
      const resized = await sharp(imageBuffer, SHARP_UPLOAD_INPUT_OPTIONS)
        .rotate()
        .resize({ width: 512, height: 640, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      visionImages.push({
        mime: 'image/jpeg',
        data: resized.toString('base64'),
        label:
          imageBuffers.length === 1
            ? 'Garment photo'
            : `Garment photo ${idx + 1}${idx === 0 ? ' (cover)' : ''}`,
      });
    } catch {
      // Skip undecodable photo
    }
  }

  const mightUseLlm =
    input.llm_mode !== undefined
      ? isLlmConfigured({ llmMode: input.llm_mode })
      : isLlmConfigured({ llmMode: 'default' }) || isGeminiNeonAvailable();
  const settings = mightUseLlm ? getSettings() : null;
  const effectiveLlmMode = settings
    ? resolveEffectiveLlmMode(settings, input.llm_mode)
    : input.llm_mode ?? 'default';
  const llm = getResolvedLlmSettings({ llmMode: effectiveLlmMode });
  const isNeon = isGeminiNeonModel(llm.model);

  if (settings && llm.configured) {
    const systemPrompt = `You are a wardrobe archivist writing a concise, factual garment description for a styling AI (Tansu).
Output strictly valid JSON:
{
  "description": "2-3 concise, factual sentences (<= 450 chars) describing silhouette/fit/drape, visual construction details (collar/neckline, pockets, closures, cuffs/hem, stitching/hardware), fabric texture/finish/pattern, and formality/pairing role."
}
Rules:
- Combine any attached garment photo(s) with the logged metadata (respecting logged colors/fabric/size if photo lighting differs).
- Be specific, concrete, and objective. Avoid marketing copy or filler phrases.`;

    const metadataPayload = JSON.stringify({
      name: input.name?.trim() || null,
      brand: input.brand?.trim() || null,
      category: input.category || null,
      silhouette: input.silhouette || null,
      fabric: input.fabric?.trim() || null,
      warmth: input.warmth || null,
      weather_sensitive: input.weather_sensitive ?? null,
      colors: input.colors?.filter(Boolean) ?? [],
      size: input.size?.trim() || null,
      notes: input.notes?.trim() || null,
    });

    const tryDraft = async (withImage: boolean): Promise<string | null> => {
      const raw = await callLlmChat({
        systemPrompt,
        messages: [
          {
            role: 'user',
            content: metadataPayload,
            images:
              withImage && visionImages.length > 0 ? visionImages : undefined,
          },
        ],
        llmMode: effectiveLlmMode,
        geminiThinkingLevel: settings.gemini_neon_thinking_level,
        jsonMode: true,
        temperature: 0.25,
        maxTokens: 450,
        timeoutMs: isNeon ? 55_000 : 30_000,
      });
      const parsed = DraftDescriptionLlmSchema.parse(extractJsonObject(raw));
      return clampString(parsed.description, 800);
    };

    const draftStartedAt = Date.now();
    const buildDraftTrace = (
      usedImage: boolean,
      fellBackToText: boolean
    ): AiRequestTrace => {
      const elapsedMs = Date.now() - draftStartedAt;
      const imageTraces: AiRequestImageTrace[] = usedImage
        ? visionImages.map((img, idx) => ({
            label: img.label || `Garment photo #${idx + 1}`,
            source: input.garment_id ? 'garment_photo' : 'uploaded',
            ...(input.garment_id ? { garment_id: input.garment_id } : {}),
            mime: img.mime,
            approx_kb: estimateBase64Kb(img.data),
          }))
        : [];
      const filledFields = [
        input.name?.trim() ? 'name' : null,
        input.brand?.trim() ? 'brand' : null,
        input.category ? 'category' : null,
        input.silhouette ? 'fit' : null,
        input.fabric?.trim() ? 'fabric' : null,
        input.colors?.filter(Boolean).length ? 'colors' : null,
        input.size?.trim() ? 'size' : null,
        input.notes?.trim() ? 'notes' : null,
      ].filter((f): f is string => Boolean(f));

      return buildAiTrace({
        feature: 'draft_description',
        totalElapsedMs: elapsedMs,
        steps: [
          buildStepTrace({
            step: 1,
            name: fellBackToText
              ? 'Description draft (text-only fallback)'
              : 'Description draft',
            provider: llm.provider,
            model: llm.model,
            elapsedMs,
            fellBackToText,
            images: imageTraces,
            contextSections: [
              {
                key: 'garment_fields',
                label: 'Logged garment fields',
                summary:
                  filledFields.length > 0
                    ? filledFields.join(', ')
                    : 'Basic garment metadata',
                char_count: metadataPayload.length,
              },
            ],
            systemPrompt,
            userPayload: metadataPayload,
          }),
        ],
      });
    };

    try {
      const description = await tryDraft(visionImages.length > 0);
      if (description) {
        return {
          description,
          source: 'llm',
          used_image: visionImages.length > 0,
          model: llm.model,
          ai_trace: buildDraftTrace(visionImages.length > 0, false),
        };
      }
    } catch (err) {
      if (visionImages.length > 0) {
        try {
          const description = await tryDraft(false);
          if (description) {
            return {
              description,
              source: 'llm',
              used_image: false,
              model: llm.model,
              ai_trace: buildDraftTrace(false, true),
            };
          }
        } catch (retryErr) {
          console.warn('[garmentImport] Draft description failed:', retryErr);
        }
      } else {
        console.warn('[garmentImport] Draft description failed:', err);
      }
    }
  }

  return {
    description: buildFallbackDescription(input),
    source: 'local_fallback',
    used_image: false,
  };
}
