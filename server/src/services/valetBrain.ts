import crypto from 'node:crypto';
import { z } from 'zod';
import {
  AVATAR_STATES,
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
import { callLlmChat, extractJsonObject, isLlmConfigured } from './llm.js';
import { buildSystemPrompt, getValetById } from './valets.js';

function summarizeInventoryForLlm(garments: Garment[]) {
  return garments.map((g) => ({
    id: g.id,
    name: g.name,
    category: g.category,
    silhouette: g.silhouette,
    fabric: g.fabric,
    warmth: g.warmth,
    weather_sensitive: g.weather_sensitive,
    colors: g.colors,
    ...(g.size ? { size: g.size } : {}),
    ...(g.description ? { description: g.description } : {}),
    laundry_status: g.laundry_status,
    wear_count: g.wear_count,
    days_since_worn: g.days_since_worn,
    is_overworn: Boolean(g.is_overworn),
    is_dust_collector: Boolean(g.is_dust_collector),
    notes: g.notes,
  }));
}

function resolveDefaultAvatarState(
  weather: WeatherSnapshot,
  allGarments: Garment[]
): AvatarState {
  if (weather.is_rainy) return 'weather_rain';
  const washCount = allGarments.filter(
    (g) => g.laundry_status === 'needs_wash'
  ).length;
  if (washCount >= 3) return 'laundry_alert';
  return 'default';
}

const DailyPullLlmSchema = z.object({
  summary_line: z.string(),
  avatar_state: z.enum(AVATAR_STATES).default('default'),
  outfits: z
    .array(
      z.object({
        title: z.string(),
        garment_ids: z.array(z.string()).min(2),
        briefing: z.string(),
        avatar_state: z.enum(AVATAR_STATES).default('default'),
      })
    )
    .min(1)
    .max(3),
});

export async function generateDailyPull(params: {
  valetId: string;
  occasion: string;
  weather: WeatherSnapshot;
  garments: Garment[];
  settings: AppSettings;
  focusGarmentId?: string;
  mode?: 'llm' | 'local';
}): Promise<DailyPullResponse> {
  const valet = getValetById(params.valetId);
  const cleanGarments = params.garments.filter(
    (g) => g.laundry_status === 'clean' && !g.archived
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
      source: 'local_fallback',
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

  if (isLlmConfigured() && params.mode !== 'local') {
    try {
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
- Each outfit should include at least a top and bottom (plus footwear/outerwear/accessory when appropriate).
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

      const parsed = DailyPullLlmSchema.parse(extractJsonObject(raw));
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

      if (recommendations.length > 0) {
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
    } catch (err) {
      console.warn('[valetBrain] Daily Pull LLM fallback triggered:', err);
    }
  }

  return buildLocalDailyPull({
    valetId: valet.id,
    occasion: params.occasion,
    weather: params.weather,
    allGarments: params.garments,
    cleanGarments,
    focusGarmentId: params.focusGarmentId,
  });
}

function scoreGarmentForWeather(
  g: Garment,
  weather: WeatherSnapshot,
  occasion: string
): number {
  let score = 0;

  if (weather.is_rainy) {
    score += g.weather_sensitive ? -40 : 12;
  }
  if (weather.is_cold) {
    if (g.warmth === 'heavy') score += 16;
    else if (g.warmth === 'mid') score += 10;
    else score -= 4;
  } else if (weather.is_hot) {
    if (g.warmth === 'light') score += 16;
    else if (g.warmth === 'mid') score += 4;
    else score -= 18;
  } else {
    score += g.warmth === 'mid' ? 10 : 6;
  }

  if (g.is_dust_collector) score += 14;
  if (g.is_overworn) score -= 22;

  const occ = occasion.toLowerCase();
  if (occ.includes('dinner') || occ.includes('formal') || occ.includes('meeting')) {
    if (g.silhouette === 'tailored' || g.silhouette === 'relaxed') score += 10;
    if (/wool|oxford|blazer|chino|suede|shirt/i.test(`${g.name} ${g.fabric}`)) {
      score += 8;
    }
  } else if (occ.includes('errand') || occ.includes('gym') || occ.includes('sport')) {
    if (/nylon|runner|track|tee|ripstop|canvas/i.test(`${g.name} ${g.fabric}`)) {
      score += 8;
    }
  }

  return score;
}

function buildLocalDailyPull(params: {
  valetId: string;
  occasion: string;
  weather: WeatherSnapshot;
  allGarments: Garment[];
  cleanGarments: Garment[];
  focusGarmentId?: string;
}): DailyPullResponse {
  const valet = getValetById(params.valetId);
  const { weather, cleanGarments, allGarments, occasion } = params;
  const dateKey = new Date().toISOString().slice(0, 10);

  const byCategory = (cat: Garment['category']) =>
    cleanGarments
      .filter((g) => g.category === cat)
      .sort(
        (a, b) =>
          scoreGarmentForWeather(b, weather, occasion) -
          scoreGarmentForWeather(a, weather, occasion)
      );

  const tops = byCategory('top');
  const bottoms = byCategory('bottom');
  const outers = byCategory('outerwear');
  const shoes = byCategory('footwear');
  const accessories = byCategory('accessory');

  const focusItem = params.focusGarmentId
    ? cleanGarments.find((g) => g.id === params.focusGarmentId)
    : undefined;

  const recommendations: OutfitRecommendation[] = [];
  const maxOutfits = Math.min(3, Math.max(1, Math.min(tops.length, bottoms.length)));

  for (let i = 0; i < (tops.length > 0 && bottoms.length > 0 ? maxOutfits : 1); i++) {
    const picked: Garment[] = [];

    const top =
      i === 0 && focusItem?.category === 'top'
        ? focusItem
        : tops[i % Math.max(1, tops.length)];
    const bottom =
      i === 0 && focusItem?.category === 'bottom'
        ? focusItem
        : bottoms[i % Math.max(1, bottoms.length)];

    if (top) picked.push(top);
    if (bottom) picked.push(bottom);

    const needsOuter =
      weather.is_cold || weather.is_rainy || weather.temp_min < (weather.unit === 'F' ? 62 : 17);
    if (i === 0 && focusItem?.category === 'outerwear') {
      picked.push(focusItem);
    } else if (outers.length > 0 && (needsOuter || i === 0)) {
      picked.push(outers[i % outers.length]!);
    }

    if (i === 0 && focusItem?.category === 'footwear') {
      picked.push(focusItem);
    } else if (shoes.length > 0) {
      picked.push(shoes[i % shoes.length]!);
    }

    if (i === 0 && focusItem?.category === 'accessory') {
      picked.push(focusItem);
    } else if (accessories.length > 0 && i === 0) {
      picked.push(accessories[0]!);
    }

    // Fallback if closet lacks top+bottom pair
    if (picked.length < 2) {
      for (const g of cleanGarments) {
        if (!picked.some((p) => p.id === g.id)) picked.push(g);
        if (picked.length >= 2) break;
      }
    }

    if (picked.length < 2) continue;

    const deduped = Array.from(new Map(picked.map((g) => [g.id, g])).values());
    const hasDust = deduped.some((g) => g.is_dust_collector);
    const hasSensitiveInRain =
      weather.is_rainy && deduped.some((g) => g.weather_sensitive);

    const weatherClause = weather.is_rainy
      ? hasSensitiveInRain
        ? `Rain is in the forecast (${weather.condition}); tread carefully around delicate textures.`
        : `Built to handle ${weather.condition.toLowerCase()} at ${weather.temperature}°${weather.unit} without risking delicate fabrics.`
      : `Calibrated for ${weather.temperature}°${weather.unit} (${weather.condition.toLowerCase()}) and ${occasion.toLowerCase()}.`;

    const rotationClause = hasDust
      ? valet.microcopy.dust_collector
      : `${deduped[0]!.silhouette} and ${deduped[1]?.silhouette ?? 'balanced'} lines keep the rotation fresh.`;

    const title =
      i === 0
        ? hasDust
          ? 'Rotation Rescue'
          : `${occasion} Primary`
        : i === 1
        ? 'Alternate Layering'
        : 'Off-Duty Option';

    const avatarState: AvatarState = weather.is_rainy
      ? 'weather_rain'
      : hasDust
      ? 'approved'
      : 'default';

    recommendations.push({
      id: crypto.randomUUID(),
      title,
      occasion,
      garment_ids: deduped.map((g) => g.id),
      garments: deduped,
      briefing: `${weatherClause} ${rotationClause}`,
      avatar_state: avatarState,
      includes_dust_collector: hasDust,
    });
  }

  const avatarState = resolveDefaultAvatarState(weather, allGarments);
  const washCount = allGarments.filter(
    (g) => g.laundry_status === 'needs_wash'
  ).length;
  const summaryLine =
    washCount >= 3
      ? `${weather.temperature}°${weather.unit} ${weather.condition}. ${valet.microcopy.laundry_alert}`
      : `${weather.temperature}°${weather.unit} (${weather.condition}) in ${weather.location_name}. ${recommendations.length} clean pull${recommendations.length === 1 ? '' : 's'} ready from ${cleanGarments.length} available pieces.`;

  return {
    date_key: dateKey,
    valet_id: valet.id,
    occasion,
    weather,
    recommendations,
    source: 'local_fallback',
    avatar_state: avatarState,
    summary_line: summaryLine,
    created_at: new Date().toISOString(),
  };
}

const PackingLlmSchema = z.object({
  briefing: z.string(),
  avatar_state: z.enum(AVATAR_STATES).default('approved'),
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
    (g) => g.laundry_status === 'clean' && !g.archived
  );
  const cleanById = new Map(cleanGarments.map((g) => [g.id, g]));

  const weatherSummary =
    params.weather.daily && params.weather.daily.length > 0
      ? `${params.weather.location_name}: ${Math.min(...params.weather.daily.map((d) => d.temp_min))}–${Math.max(...params.weather.daily.map((d) => d.temp_max))}°${params.weather.unit}, ${params.weather.daily.some((d) => d.is_rainy) ? 'rain expected on some days' : 'mostly dry'}`
      : `${params.weather.location_name}: ${params.weather.temperature}°${params.weather.unit}, ${params.weather.condition}`;

  if (isLlmConfigured() && cleanGarments.length >= 2) {
    try {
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

      const parsed = PackingLlmSchema.parse(extractJsonObject(raw));
      const packing_items = parsed.packing_items
        .filter((item) => cleanById.has(item.garment_id))
        .map((item) => ({
          garment: cleanById.get(item.garment_id)!,
          reason: item.reason,
        }));

      const day_plans = parsed.day_plans.map((dp) => ({
        day: dp.day,
        label: dp.label,
        garment_ids: dp.garment_ids.filter((id) => cleanById.has(id)),
        notes: dp.notes,
      }));

      if (packing_items.length > 0) {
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
    } catch (err) {
      console.warn('[valetBrain] Packing LLM fallback triggered:', err);
    }
  }

  // Deterministic capsule packing fallback
  const tops = cleanGarments.filter((g) => g.category === 'top').slice(0, Math.min(3, params.days));
  const bottoms = cleanGarments.filter((g) => g.category === 'bottom').slice(0, 2);
  const outers = cleanGarments.filter((g) => g.category === 'outerwear').slice(0, 1);
  const shoes = cleanGarments.filter((g) => g.category === 'footwear').slice(0, 1);
  const accs = cleanGarments.filter((g) => g.category === 'accessory').slice(0, 1);

  const selected = [...tops, ...bottoms, ...outers, ...shoes, ...accs];
  const packing_items = selected.map((g) => ({
    garment: g,
    reason:
      g.category === 'bottom' || g.category === 'outerwear'
        ? `Repeatable ${g.silhouette} anchor across multiple days`
        : `${g.fabric} layer for ${params.occasion.toLowerCase()}`,
  }));

  const day_plans = Array.from({ length: Math.min(params.days, 7) }, (_, idx) => {
    const day = idx + 1;
    const t = tops[idx % Math.max(1, tops.length)];
    const b = bottoms[idx % Math.max(1, bottoms.length)];
    const ids = [t?.id, b?.id, outers[0]?.id, shoes[0]?.id].filter(
      (id): id is string => Boolean(id)
    );
    return {
      day,
      label: `Day ${day}`,
      garment_ids: ids,
      notes: `${t?.name ?? 'Top'} paired with ${b?.name ?? 'bottom'}.`,
    };
  });

  return {
    valet_id: valet.id,
    destination: params.destination,
    days: params.days,
    weather_summary: weatherSummary,
    briefing: `${valet.microcopy.packing_intro} Forecast for ${weatherSummary}.`,
    avatar_state: params.weather.is_rainy ? 'weather_rain' : 'approved',
    packing_items,
    day_plans,
    source: 'local_fallback',
  };
}

const PurchaseLlmSchema = z.object({
  verdict: z.enum(['PASS_DUPLICATE', 'CONSIDER', 'GENUINE_GAP']),
  headline: z.string(),
  reasoning: z.string(),
  avatar_state: z.enum(AVATAR_STATES).default('judging'),
  similar_garment_ids: z.array(z.string()).default([]),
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

  if (isLlmConfigured()) {
    try {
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

      const parsed = PurchaseLlmSchema.parse(extractJsonObject(raw));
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
    } catch (err) {
      console.warn('[valetBrain] Purchase Check LLM fallback triggered:', err);
    }
  }

  // Deterministic overlap check fallback
  const colorTarget = params.candidate.color?.toLowerCase().trim() ?? '';
  const exactOverlap = sameCategory.filter((g) => {
    const silhouetteMatch =
      !params.candidate.silhouette || g.silhouette === params.candidate.silhouette;
    const colorMatch =
      !colorTarget ||
      g.colors.some((c) => c.toLowerCase().includes(colorTarget));
    return silhouetteMatch && colorMatch;
  });

  if (exactOverlap.length > 0) {
    return {
      valet_id: valet.id,
      verdict: 'PASS_DUPLICATE',
      headline: 'Redundant to existing rotation',
      reasoning: `You already own ${exactOverlap.map((g) => g.name).join(' and ')} in the same ${params.candidate.category} lane. Save the rack space and wear what you have.`,
      avatar_state: 'judging',
      similar_garments: exactOverlap.slice(0, 4),
      source: 'local_fallback',
    };
  }

  if (sameCategory.length >= 4) {
    return {
      valet_id: valet.id,
      verdict: 'CONSIDER',
      headline: 'Crowded category — verify the fabric',
      reasoning: `You already have ${sameCategory.length} ${params.candidate.category} pieces logged. Only add "${params.candidate.name}" if its fabric or weather utility replaces something unworn.`,
      avatar_state: 'judging',
      similar_garments: sameCategory.slice(0, 3),
      source: 'local_fallback',
    };
  }

  return {
    valet_id: valet.id,
    verdict: 'GENUINE_GAP',
    headline: 'Fills an open wardrobe slot',
    reasoning: `You only have ${sameCategory.length} ${params.candidate.category} item${sameCategory.length === 1 ? '' : 's'} logged, and none share this exact lane. "${params.candidate.name}" adds real rotation flexibility.`,
    avatar_state: 'approved',
    similar_garments: sameCategory.slice(0, 3),
    source: 'local_fallback',
  };
}

const ChatLlmSchema = z.object({
  reply: z.string(),
  referenced_garment_ids: z.array(z.string()).default([]),
  avatar_state: z.enum(AVATAR_STATES).default('default'),
});

export async function generateChatReply(params: {
  valetId: string;
  history: ChatMessage[];
  userMessage: string;
  garments: Garment[];
  weather: WeatherSnapshot;
}): Promise<{
  content: string;
  referencedGarmentIds: string[];
  avatarState: AvatarState;
}> {
  const valet = getValetById(params.valetId);
  const byId = new Map(params.garments.map((g) => [g.id, g]));

  if (isLlmConfigured()) {
    try {
      const systemPrompt = buildSystemPrompt(
        valet.id,
        `TASK: Have a natural, helpful, in-character wardrobe consultation with the user.
Answer the actual question they asked — do NOT default to pitching today's outfit or reciting today's weather unless they asked what to wear or weather is directly relevant.
- If they ask what to add, how to expand their wardrobe, or what gaps they have: analyze CURRENT_INVENTORY (categories, silhouettes, fabrics, warmth/season coverage, color palette, formality range) and suggest 2–4 concrete, versatile additions (silhouette, fabric, color) explaining what existing pieces each one pairs with. Mention real overlap honestly, but actually answer the expansion question rather than refusing it.
- If they ask general styling, layering, fabric care, color-pairing, or capsule-planning questions: answer directly and thoughtfully, referencing their actual pieces where helpful.
- If they ask what to wear today / for an occasion / in current weather: build outfits exclusively from clean items in CURRENT_INVENTORY and factor in CURRENT_WEATHER.
- Only include IDs in referenced_garment_ids for owned items from CURRENT_INVENTORY that you actually mention by name (leave [] if none are specifically referenced).

Output strictly valid JSON:
{
  "reply": "In-character response tailored to the question. Keep quick answers brief (2-4 sentences); use concise short paragraphs or simple '-' bullet points when recommending multiple wardrobe additions, gap analyses, or multi-step styling advice.",
  "referenced_garment_ids": ["exact-uuids-from-CURRENT_INVENTORY-you-mentioned"],
  "avatar_state": "default | weather_rain | laundry_alert | approved | judging"
}
CURRENT_WEATHER (reference only when relevant): ${params.weather.location_name}, ${params.weather.temperature}°${params.weather.unit}, ${params.weather.condition}, rainy=${params.weather.is_rainy}.
CURRENT_INVENTORY:
${JSON.stringify(summarizeInventoryForLlm(params.garments))}`
      );

      const recentHistory = params.history.slice(-10).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const raw = await callLlmChat({
        systemPrompt,
        messages: [
          ...recentHistory,
          { role: 'user', content: params.userMessage },
        ],
        jsonMode: true,
        maxTokens: 1200,
      });

      const parsed = ChatLlmSchema.parse(extractJsonObject(raw));
      const validRefs = Array.from(
        new Set(parsed.referenced_garment_ids.filter((id) => byId.has(id)))
      );

      return {
        content: parsed.reply,
        referencedGarmentIds: validRefs,
        avatarState: parsed.avatar_state,
      };
    } catch (err) {
      console.warn('[valetBrain] Chat LLM fallback triggered:', err);
    }
  }

  // Deterministic grounded chat fallback when no LLM API key is configured
  const clean = params.garments.filter((g) => g.laundry_status === 'clean');
  const needsWash = params.garments.filter(
    (g) => g.laundry_status === 'needs_wash'
  );
  const dust = params.garments.filter((g) => g.is_dust_collector);
  const q = params.userMessage.toLowerCase();

  if (params.garments.length === 0) {
    return {
      content: `${valet.microcopy.empty_closet} (Note: configure an LLM API key in environment variables for full conversational styling.)`,
      referencedGarmentIds: [],
      avatarState: 'default',
    };
  }

  if (q.includes('wash') || q.includes('laundry')) {
    const names = needsWash.map((g) => g.name).join(', ');
    return {
      content:
        needsWash.length > 0
          ? `${valet.microcopy.laundry_alert} Currently waiting: ${names}.`
          : `All ${clean.length} logged pieces are clean and ready on the rack.`,
      referencedGarmentIds: needsWash.slice(0, 4).map((g) => g.id),
      avatarState: needsWash.length > 0 ? 'laundry_alert' : 'approved',
    };
  }

  if (q.includes('dust') || q.includes('unworn') || q.includes('unused')) {
    return {
      content:
        dust.length > 0
          ? `${valet.microcopy.dust_collector} Look at ${dust.slice(0, 3).map((g) => g.name).join(', ')}.`
          : `Nothing is sitting idle right now—your rotation is moving evenly across ${clean.length} clean pieces.`,
      referencedGarmentIds: dust.slice(0, 3).map((g) => g.id),
      avatarState: dust.length > 0 ? 'judging' : 'approved',
    };
  }

  const sampleRefs = clean.slice(0, 3);
  return {
    content: `Right now it's ${params.weather.temperature}°${params.weather.unit} (${params.weather.condition}) with ${clean.length} clean pieces available. Try anchoring today around ${sampleRefs.map((g) => g.name).join(' + ')}. (Connect an LLM provider in your container env for open-ended conversation.)`,
    referencedGarmentIds: sampleRefs.map((g) => g.id),
    avatarState: params.weather.is_rainy ? 'weather_rain' : 'default',
  };
}
