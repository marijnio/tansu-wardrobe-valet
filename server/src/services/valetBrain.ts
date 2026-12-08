import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AVATAR_STATES,
  MAX_CHAT_ATTACHED_GARMENTS,
  MAX_CHAT_VISION_IMAGES,
  type AppSettings,
  type AvatarState,
  type ChatMessage,
  type DailyPullResponse,
  type Garment,
  type OutfitRecommendation,
  type PackingResponse,
  type PurchaseCheckRequest,
  type PurchaseCheckResponse,
  type WeatherSnapshot,
} from '@tansu/shared';
import {
  LlmError,
  callLlmChat,
  extractJsonObject,
  type LlmImageInput,
} from './llm.js';
import { prepareGarmentVisionImage } from './uploads.js';
import { buildSystemPrompt, getValetById } from './valets.js';

function summarizeInventoryForLlm(garments: Garment[]) {
  return garments.map((g) => ({
    id: g.id,
    name: g.name,
    ...(g.brand ? { brand: g.brand } : {}),
    category: g.category,
    silhouette: g.silhouette,
    fabric: g.fabric,
    warmth: g.warmth,
    weather_sensitive: g.weather_sensitive,
    colors: g.colors,
    size: g.size,
    ...(g.purchase_date ? { purchase_date: g.purchase_date } : {}),
    ...(g.purchase_price !== null ? { purchase_price: g.purchase_price } : {}),
    ...(g.condition ? { condition: g.condition } : {}),
    ...(g.description ? { description: g.description } : {}),
    laundry_status: g.laundry_status,
    wear_count: g.wear_count,
    days_since_worn: g.days_since_worn,
    is_overworn: Boolean(g.is_overworn),
    is_dust_collector: Boolean(g.is_dust_collector),
    notes: g.notes,
  }));
}

const DailyPullLlmSchema = z.object({
  summary_line: z.string(),
  avatar_state: z.enum(AVATAR_STATES).catch('default'),
  outfits: z
    .array(
      z.object({
        title: z.string(),
        garment_ids: z.array(z.string()).min(2),
        briefing: z.string(),
        avatar_state: z.enum(AVATAR_STATES).catch('default'),
      })
    )
    .min(1)
    .max(3),
});

function parseLlmPayload<TSchema extends z.ZodTypeAny>(
  raw: string,
  schema: TSchema,
  context: string
): z.infer<TSchema> {
  const json = extractJsonObject(raw);
  const result = schema.safeParse(json);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const detail = firstIssue
      ? `${firstIssue.path.join('.') || 'root'}: ${firstIssue.message}`
      : 'unexpected structure';
    throw new LlmError(
      `LLM returned an invalid ${context} format (${detail})`,
      502
    );
  }
  return result.data;
}

export async function generateDailyPull(params: {
  valetId: string;
  occasion: string;
  weather: WeatherSnapshot;
  garments: Garment[];
  settings: AppSettings;
  focusGarmentId?: string;
}): Promise<DailyPullResponse> {
  const valet = getValetById(params.valetId);
  const cleanGarments = params.garments.filter(
    (g) => g.laundry_status !== 'needs_wash' && !g.archived
  );
  const cleanById = new Map(cleanGarments.map((g) => [g.id, g]));
  const dateKey = new Date().toISOString().slice(0, 10);

  if (cleanGarments.length < 2) {
    return {
      date_key: dateKey,
      valet_id: valet.id,
      occasion: params.occasion,
      weather: params.weather,
      recommendations: [],
      source: 'none',
      avatar_state:
        params.garments.some((g) => g.laundry_status === 'needs_wash')
          ? 'laundry_alert'
          : 'default',
      summary_line:
        params.garments.length === 0
          ? valet.microcopy.empty_closet
          : valet.microcopy.laundry_alert,
      created_at: new Date().toISOString(),
    };
  }

  const focusNote = params.focusGarmentId
    ? `Prioritize including garment id "${params.focusGarmentId}" in Outfit #1 if weather allows.`
    : '';

  const systemPrompt = buildSystemPrompt(
    valet.id,
    `TASK: Curate 1 to 3 complete outfits from CLEAN_INVENTORY ONLY for today's weather and occasion.
Output strictly valid JSON matching:
{
  "summary_line": "1-2 short in-character sentences summarizing today's weather & rotation status.",
  "avatar_state": "default | weather_rain | laundry_alert | approved | judging",
  "outfits": [
    {
      "title": "Short editorial title (2-4 words)",
      "garment_ids": ["exact-uuid-from-CLEAN_INVENTORY", ...],
      "briefing": "2-3 concise in-character sentences explaining why these pieces suit the weather, silhouette balance, and rotation.",
      "avatar_state": "default | weather_rain | laundry_alert | approved | judging"
    }
  ]
}
Rules:
- Every id in garment_ids MUST come from CLEAN_INVENTORY. Never include needs_wash items or invent IDs.
- Each outfit should include a complete pairing: e.g. an upper-body piece (t-shirt, casual/dress shirt, or sweater) and lower-body piece (pants/shorts) — or a suit — plus jackets, coats, footwear, and accessories when appropriate.
- Respect weather_sensitive items when is_rainy is true.
- Prefer items that are not overworn, and rescue a dust_collector item if appropriate.
${focusNote}`
  );

  const userPayload = JSON.stringify({
    occasion: params.occasion,
    weather: {
      location: params.weather.location_name,
      temp: `${params.weather.temperature}°${params.weather.unit}`,
      range: `${params.weather.temp_min}–${params.weather.temp_max}°${params.weather.unit}`,
      condition: params.weather.condition,
      is_rainy: params.weather.is_rainy,
      is_cold: params.weather.is_cold,
      is_hot: params.weather.is_hot,
    },
    needs_wash_count: params.garments.filter(
      (g) => g.laundry_status === 'needs_wash'
    ).length,
    CLEAN_INVENTORY: summarizeInventoryForLlm(cleanGarments),
  });

  const raw = await callLlmChat({
    systemPrompt,
    messages: [{ role: 'user', content: userPayload }],
    jsonMode: true,
    maxTokens: 1100,
  });

  const parsed = parseLlmPayload(raw, DailyPullLlmSchema, 'daily pull');
  const recommendations: OutfitRecommendation[] = [];

  for (const o of parsed.outfits) {
    const validIds = Array.from(
      new Set(o.garment_ids.filter((id) => cleanById.has(id)))
    );
    if (validIds.length < 2) continue;
    const resolvedGarments = validIds.map((id) => cleanById.get(id)!);
    recommendations.push({
      id: crypto.randomUUID(),
      title: o.title,
      occasion: params.occasion,
      garment_ids: validIds,
      garments: resolvedGarments,
      briefing: o.briefing,
      avatar_state: o.avatar_state,
      includes_dust_collector: resolvedGarments.some(
        (g) => g.is_dust_collector
      ),
    });
  }

  if (recommendations.length === 0) {
    throw new LlmError(
      'LLM did not return any valid outfits from your clean inventory.',
      502
    );
  }

  return {
    date_key: dateKey,
    valet_id: valet.id,
    occasion: params.occasion,
    weather: params.weather,
    recommendations,
    source: 'llm',
    avatar_state: parsed.avatar_state,
    summary_line: parsed.summary_line,
    created_at: new Date().toISOString(),
  };
}

const PackingLlmSchema = z.object({
  briefing: z.string(),
  avatar_state: z.enum(AVATAR_STATES).catch('approved'),
  packing_items: z.array(
    z.object({
      garment_id: z.string(),
      reason: z.string(),
    })
  ),
  day_plans: z.array(
    z.object({
      day: z.number().int(),
      label: z.string(),
      garment_ids: z.array(z.string()),
      notes: z.string(),
    })
  ),
});

export async function generatePackingPlan(params: {
  valetId: string;
  destination: string;
  weather: WeatherSnapshot;
  days: number;
  occasion: string;
  garments: Garment[];
}): Promise<PackingResponse> {
  const valet = getValetById(params.valetId);
  const cleanGarments = params.garments.filter(
    (g) => g.laundry_status !== 'needs_wash' && !g.archived
  );
  if (cleanGarments.length < 2) {
    throw new LlmError(
      'Add at least 2 clean garments to generate a packing plan.',
      400
    );
  }
  const cleanById = new Map(cleanGarments.map((g) => [g.id, g]));

  const weatherSummary =
    params.weather.daily && params.weather.daily.length > 0
      ? `${params.weather.location_name}: ${Math.min(...params.weather.daily.map((d) => d.temp_min))}–${Math.max(...params.weather.daily.map((d) => d.temp_max))}°${params.weather.unit}, ${params.weather.daily.some((d) => d.is_rainy) ? 'rain expected on some days' : 'mostly dry'}`
      : `${params.weather.location_name}: ${params.weather.temperature}°${params.weather.unit}, ${params.weather.condition}`;

  const systemPrompt = buildSystemPrompt(
    valet.id,
    `TASK: Generate a minimal, multi-combination capsule packing list for a ${params.days}-day trip.
Output strictly valid JSON:
{
  "briefing": "2-3 sentences in character introducing the packing strategy.",
  "avatar_state": "approved | weather_rain | default",
  "packing_items": [{ "garment_id": "exact-id", "reason": "short role in capsule" }],
  "day_plans": [{ "day": 1, "label": "Day 1", "garment_ids": ["exact-id"], "notes": "short styling note" }]
}
Only use garment_ids from CLEAN_INVENTORY. Keep packing minimal by repeating bottoms and outerwear.`
  );

  const raw = await callLlmChat({
    systemPrompt,
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          destination: params.destination,
          days: params.days,
          occasion: params.occasion,
          weather_summary: weatherSummary,
          daily_forecast: params.weather.daily?.slice(0, params.days),
          CLEAN_INVENTORY: summarizeInventoryForLlm(cleanGarments),
        }),
      },
    ],
    jsonMode: true,
    maxTokens: 1300,
  });

  const parsed = parseLlmPayload(raw, PackingLlmSchema, 'packing plan');
  const packing_items = parsed.packing_items
    .filter((item) => cleanById.has(item.garment_id))
    .map((item) => ({
      garment: cleanById.get(item.garment_id)!,
      reason: item.reason,
    }));

  if (packing_items.length === 0) {
    throw new LlmError(
      'LLM did not return any valid packing items from your clean inventory.',
      502
    );
  }

  const day_plans = parsed.day_plans.map((dp) => ({
    day: dp.day,
    label: dp.label,
    garment_ids: dp.garment_ids.filter((id) => cleanById.has(id)),
    notes: dp.notes,
  }));

  return {
    valet_id: valet.id,
    destination: params.destination,
    days: params.days,
    weather_summary: weatherSummary,
    briefing: parsed.briefing,
    avatar_state: parsed.avatar_state,
    packing_items,
    day_plans,
    source: 'llm',
  };
}

const PurchaseLlmSchema = z.object({
  verdict: z.enum(['PASS_DUPLICATE', 'CONSIDER', 'GENUINE_GAP']),
  headline: z.string(),
  reasoning: z.string(),
  avatar_state: z.enum(AVATAR_STATES).catch('judging'),
  similar_garment_ids: z.array(z.string()).catch([]),
});

export async function analyzePurchase(params: {
  valetId: string;
  candidate: PurchaseCheckRequest;
  garments: Garment[];
}): Promise<PurchaseCheckResponse> {
  const valet = getValetById(params.valetId);
  const byId = new Map(params.garments.map((g) => [g.id, g]));

  const sameCategory = params.garments.filter(
    (g) => g.category === params.candidate.category
  );

  const systemPrompt = buildSystemPrompt(
    valet.id,
    `TASK: Evaluate whether the user should buy a prospective garment, checking INVENTORY for duplicates or genuine wardrobe gaps.
Output strictly valid JSON:
{
  "verdict": "PASS_DUPLICATE | CONSIDER | GENUINE_GAP",
  "headline": "Short 3-6 word verdict headline",
  "reasoning": "2-4 concise in-character sentences citing exact existing items by name if overlap exists, or explaining the gap.",
  "avatar_state": "judging | approved",
  "similar_garment_ids": ["exact-ids-of-overlapping-closet-items"]
}
Remember: you live on their home NAS—protect their wallet and closet space from redundant buys.`
  );

  const raw = await callLlmChat({
    systemPrompt,
    messages: [
      {
        role: 'user',
        content: JSON.stringify({
          PROSPECTIVE_PURCHASE: params.candidate,
          INVENTORY: summarizeInventoryForLlm(params.garments),
        }),
      },
    ],
    jsonMode: true,
    maxTokens: 650,
  });

  const parsed = parseLlmPayload(raw, PurchaseLlmSchema, 'purchase analysis');
  const similar = parsed.similar_garment_ids
    .map((id) => byId.get(id))
    .filter((g): g is Garment => Boolean(g));

  return {
    valet_id: valet.id,
    verdict: parsed.verdict,
    headline: parsed.headline,
    reasoning: parsed.reasoning,
    avatar_state: parsed.avatar_state,
    similar_garments: similar.length > 0 ? similar : sameCategory.slice(0, 3),
    source: 'llm',
  };
}

const ChatSuggestedOutfitLlmSchema = z.object({
  title: z.string().trim().min(1).max(120),
  occasion: z.string().trim().min(1).max(120).catch('Everyday'),
  garment_ids: z.array(z.string()).min(2),
  briefing: z.string().trim().max(600).optional().catch(undefined),
});

const ChatLlmSchema = z.object({
  reply: z.string(),
  referenced_garment_ids: z.array(z.string()).catch([]),
  suggested_outfit: ChatSuggestedOutfitLlmSchema.nullable().optional().catch(null),
  avatar_state: z.enum(AVATAR_STATES).catch('default'),
  session_title: z.string().optional().catch(undefined),
});

export async function generateChatReply(params: {
  valetId: string;
  history: ChatMessage[];
  userMessage: string;
  garments: Garment[];
  weather: WeatherSnapshot;
  needsTitle?: boolean;
  attachedGarmentIds?: string[];
  focusGarmentIds?: string[];
  fetchImpl?: typeof fetch;
}): Promise<{
  content: string;
  referencedGarmentIds: string[];
  suggestedOutfit: {
    title: string;
    occasion: string;
    garment_ids: string[];
    briefing?: string;
  } | null;
  avatarState: AvatarState;
  sessionTitle?: string;
}> {
  const valet = getValetById(params.valetId);
  const byId = new Map(params.garments.map((g) => [g.id, g]));

  const activeFocusIds: string[] = [];
  const seenFocus = new Set<string>();
  for (const id of [
    ...(params.attachedGarmentIds ?? []),
    ...(params.focusGarmentIds ?? []),
  ]) {
    if (!id || seenFocus.has(id)) continue;
    const g = byId.get(id);
    if (!g || g.archived) continue;
    seenFocus.add(id);
    activeFocusIds.push(id);
    if (activeFocusIds.length >= MAX_CHAT_ATTACHED_GARMENTS) break;
  }
  const activeFocusGarments = activeFocusIds.map((id) => byId.get(id)!);

  const visionCandidates = activeFocusGarments
    .filter((g) => Boolean(g.thumb_path || g.image_path))
    .slice(0, MAX_CHAT_VISION_IMAGES);
  const visionImages: LlmImageInput[] = (
    await Promise.all(visionCandidates.map((g) => prepareGarmentVisionImage(g)))
  ).filter((img): img is NonNullable<typeof img> => Boolean(img));

  const titleFieldInstruction = params.needsTitle
    ? `,\n  "session_title": "Concise 2-5 word topic title in sentence case summarizing the user's question and incorporating focused piece name(s) concisely when relevant (plain text, no quotes, do not include your own name, e.g. 'Styling Olive Chore Coat' or 'Shoes for Navy Overshirt')"`
    : '';

  const focusedSection =
    activeFocusGarments.length > 0
      ? `\nFOCUSED_GARMENTS (the exact piece(s) the user selected/attached to discuss):\n${JSON.stringify(
          summarizeInventoryForLlm(activeFocusGarments)
        )}`
      : '';

  const focusedRules =
    activeFocusGarments.length > 0
      ? `
- When FOCUSED_GARMENTS has 1 piece: directly answer what the user asks about it (what to wear with it from CURRENT_INVENTORY, layering, footwear, care, formality, rotation/laundry status, or gaps).
- When FOCUSED_GARMENTS has 2+ pieces: evaluate how the combination works together (color harmony, silhouette balance, fabric texture/weight, formality, weather suitability) and answer specific asks (e.g., which shoes or outer layer from CURRENT_INVENTORY complete it).
- If garment photos are attached on the user message, examine visual details (color tone, pattern, cut, collar/hem, drape, shoe profile) alongside the logged metadata.`
      : '';

  const systemPrompt = buildSystemPrompt(
    valet.id,
    `TASK: Have a natural, open, in-character conversation with the user.
Answer whatever they actually asked — whether it's about specific selected garments, their wardrobe, style in general, or a completely unrelated topic:
- If they ask a casual, off-topic, or general question (not about their closet): answer it directly in character without forcing a tie-in to clothing or mentioning items from CURRENT_INVENTORY, leave referenced_garment_ids as [], and set suggested_outfit to null.${focusedRules}
- If they ask what to add, how to expand their wardrobe, or what gaps they have: analyze CURRENT_INVENTORY (categories, silhouettes, fabrics, warmth/season coverage, color palette, formality range) and suggest 2–4 concrete, versatile additions (silhouette, fabric, color) explaining what existing pieces each one pairs with. Mention real overlap honestly, but actually answer the expansion question rather than refusing it.
- If they ask general styling, layering, fabric care, color-pairing, or capsule-planning questions: answer directly and thoughtfully, referencing their actual pieces only when genuinely helpful.
- If they ask what to wear today / for an occasion / in current weather: build outfits exclusively from clean items in CURRENT_INVENTORY and factor in CURRENT_WEATHER.
- Only include IDs in referenced_garment_ids for owned items from CURRENT_INVENTORY that you actually mention by name (leave [] if none are specifically referenced).
- Populate suggested_outfit ONLY when recommending a concrete, wearable outfit of 2 or more owned items from CURRENT_INVENTORY (preferring clean items). Set suggested_outfit to null for care questions, abstract advice, or off-topic chat.

Output strictly valid JSON:
{
  "reply": "In-character response tailored to the question. Keep quick answers brief (2-4 sentences); use concise short paragraphs or simple '-' bullet points when recommending multiple wardrobe additions, styling combinations, gap analyses, or multi-step advice.",
  "referenced_garment_ids": ["exact-uuids-from-CURRENT_INVENTORY-you-mentioned"],
  "suggested_outfit": null,
  "avatar_state": "default | weather_rain | laundry_alert | approved | judging"${titleFieldInstruction}
}
When suggested_outfit is non-null, use: { "title": "Short 2-4 word look title", "occasion": "Everyday or asked occasion", "garment_ids": ["exact-uuid-1", "exact-uuid-2", ...], "briefing": "Optional 1-sentence summary" }.
CURRENT_WEATHER (reference only when relevant): ${params.weather.location_name}, ${params.weather.temperature}°${params.weather.unit}, ${params.weather.condition}, rainy=${params.weather.is_rainy}.${focusedSection}
CURRENT_INVENTORY:
${JSON.stringify(summarizeInventoryForLlm(params.garments))}`
  );

  const recentHistory = params.history.slice(-10).map((m) => {
    if (
      m.role === 'user' &&
      m.attached_garments &&
      m.attached_garments.length > 0
    ) {
      const labels = m.attached_garments
        .map((g) => `${g.name} (id: ${g.id})`)
        .join(', ');
      return {
        role: m.role,
        content: `[Attached pieces: ${labels}]\n${m.content}`,
      };
    }
    return {
      role: m.role,
      content: m.content,
    };
  });

  let raw: string;
  if (visionImages.length > 0) {
    try {
      raw = await callLlmChat({
        systemPrompt,
        messages: [
          ...recentHistory,
          {
            role: 'user',
            content: params.userMessage,
            images: visionImages,
          },
        ],
        jsonMode: true,
        maxTokens: 1200,
        fetchImpl: params.fetchImpl,
      });
    } catch (err) {
      if (err instanceof LlmError && err.status === 503) {
        throw err;
      }
      console.warn(
        '[valetBrain] Multimodal chat request failed; retrying text-only:',
        err instanceof Error ? err.message : err
      );
      raw = await callLlmChat({
        systemPrompt,
        messages: [
          ...recentHistory,
          { role: 'user', content: params.userMessage },
        ],
        jsonMode: true,
        maxTokens: 1200,
        fetchImpl: params.fetchImpl,
      });
    }
  } else {
    raw = await callLlmChat({
      systemPrompt,
      messages: [
        ...recentHistory,
        { role: 'user', content: params.userMessage },
      ],
      jsonMode: true,
      maxTokens: 1200,
      fetchImpl: params.fetchImpl,
    });
  }

  const parsed = parseLlmPayload(raw, ChatLlmSchema, 'chat reply');
  const validRefs = Array.from(
    new Set(
      parsed.referenced_garment_ids.filter((id) => {
        const g = byId.get(id);
        return Boolean(g && !g.archived);
      })
    )
  );

  let suggestedOutfit: {
    title: string;
    occasion: string;
    garment_ids: string[];
    briefing?: string;
  } | null = null;

  if (parsed.suggested_outfit) {
    const validOutfitIds = Array.from(
      new Set(
        parsed.suggested_outfit.garment_ids.filter((id) => {
          const g = byId.get(id);
          return Boolean(g && !g.archived);
        })
      )
    );
    if (validOutfitIds.length >= 2) {
      suggestedOutfit = {
        title: parsed.suggested_outfit.title,
        occasion: parsed.suggested_outfit.occasion || 'Everyday',
        garment_ids: validOutfitIds,
        ...(parsed.suggested_outfit.briefing
          ? { briefing: parsed.suggested_outfit.briefing }
          : {}),
      };
    }
  }

  return {
    content: parsed.reply,
    referencedGarmentIds: validRefs,
    suggestedOutfit,
    avatarState: parsed.avatar_state,
    sessionTitle: parsed.session_title,
  };
}
