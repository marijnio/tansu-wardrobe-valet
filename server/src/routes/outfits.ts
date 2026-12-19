import { Hono } from 'hono';
import { z } from 'zod';
import {
  DayWindowSchema,
  GARMENT_CARE_STATUSES,
  LlmModelModeSchema,
  OutfitCountSchema,
  RainExposureLevelSchema,
  filterGarmentsForAi,
  isGarmentWearable,
} from '@tansu/shared';
import {
  clearDailyPullsForToday,
  getCachedDailyPull,
  getSettings,
  listCachedDailyPullOccasions,
  listGarments,
  saveDailyPull,
  setDailyPullSelectedRecommendation,
  updateGarmentsCareStatus,
} from '../db/repositories.js';
import { resolveEffectiveLlmMode } from '../services/llm.js';
import { enrichGarmentsWithCare, getCareSummary } from '../services/rotation.js';
import { generateDailyPull } from '../services/valetBrain.js';
import {
  getDefaultValetId,
  getValetById,
  hasValetId,
} from '../services/valets.js';
import { getWeather } from '../services/weather.js';

export const outfitRoutes = new Hono();

function hydrateRecommendations(
  recommendations: Array<{
    id: string;
    title: string;
    occasion: string;
    garment_ids: string[];
    briefing: string;
    avatar_state: 'default' | 'weather_rain' | 'laundry_alert' | 'approved' | 'judging';
  }>,
  allEnrichedMap: Map<string, ReturnType<typeof enrichGarmentsWithCare>[number]>
) {
  return recommendations
    .map((rec) => {
      const garments = rec.garment_ids
        .map((id) => allEnrichedMap.get(id))
        .filter((g): g is NonNullable<typeof g> =>
          Boolean(g && isGarmentWearable(g))
        );
      return {
        ...rec,
        garment_ids: garments.map((g) => g.id),
        garments,
      };
    })
    .filter((rec) => rec.garments.length >= 2);
}

outfitRoutes.get('/daily-pull', async (c) => {
  const settings = getSettings();
  const reqValet = c.req.query('valetId');
  const valetId =
    reqValet && hasValetId(reqValet)
      ? reqValet
      : settings.primary_valet_id ?? getDefaultValetId();
  const occasion = (c.req.query('occasion') || 'Everyday').trim();
  const dateKey = new Date().toISOString().slice(0, 10);

  const enriched = enrichGarmentsWithCare(listGarments());
  const byId = new Map(enriched.map((g) => [g.id, g]));
  const activeGarments = enriched.filter((g) => !g.archived);
  const totalCount = activeGarments.length;
  const availableCount = activeGarments.filter(isGarmentWearable).length;
  const inLaundryCount = activeGarments.filter(
    (g) => g.care_status === 'in_laundry'
  ).length;
  const cachedOccasions = listCachedDailyPullOccasions(dateKey, valetId);

  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });

  const cached = getCachedDailyPull(dateKey, valetId, occasion);
  if (cached) {
    const hydrated = hydrateRecommendations(cached.recommendations, byId);
    if (hydrated.length > 0) {
      const validSelectedId =
        cached.selected_recommendation_id &&
        hydrated.some((r) => r.id === cached.selected_recommendation_id)
          ? cached.selected_recommendation_id
          : null;
      return c.json({
        ...cached,
        weather,
        recommendations: hydrated,
        selected_recommendation_id: validSelectedId,
        needs_generation: false,
        available_count: availableCount,
        total_count: totalCount,
        cached_occasions: cachedOccasions,
      });
    }
  }

  const valet = getValetById(valetId);
  const avatarState =
    totalCount > 0 && availableCount < 2
      ? 'laundry_alert'
      : weather.is_rainy
      ? 'weather_rain'
      : inLaundryCount >= 3
      ? 'laundry_alert'
      : 'default';

  const summaryLine =
    totalCount === 0
      ? valet.microcopy.empty_closet
      : availableCount < 2
      ? valet.microcopy.laundry_alert
      : `Weather is ${weather.temperature}°${weather.unit} (${weather.condition}). Ready to pull ${occasion} outfits whenever you confirm.`;

  return c.json({
    date_key: dateKey,
    valet_id: valetId,
    occasion,
    weather,
    recommendations: [],
    source: 'none',
    avatar_state: avatarState,
    summary_line: summaryLine,
    created_at: new Date().toISOString(),
    selected_recommendation_id: null,
    needs_generation: true,
    available_count: availableCount,
    total_count: totalCount,
    cached_occasions: cachedOccasions,
  });
});

outfitRoutes.post('/daily-pull/generate', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      valetId: z.string().optional(),
      occasion: z.string().trim().min(1).max(200).default('Everyday'),
      focusGarmentId: z.string().optional(),
      llm_mode: LlmModelModeSchema.optional(),
      outfit_count: OutfitCountSchema.optional(),
      rain_exposure: RainExposureLevelSchema.optional(),
      day_window: DayWindowSchema.optional(),
      extra_note: z.string().trim().max(200).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid generate payload' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valetId && hasValetId(parsed.data.valetId)
      ? parsed.data.valetId
      : settings.primary_valet_id ?? getDefaultValetId();

  const enriched = enrichGarmentsWithCare(listGarments());
  const activeGarments = enriched.filter((g) => !g.archived);
  const totalCount = activeGarments.length;
  const availableCount = activeGarments.filter(isGarmentWearable).length;
  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });

  const effectiveLlmMode = resolveEffectiveLlmMode(
    settings,
    parsed.data.llm_mode
  );

  const {
    included: aiGarments,
    excludedCount,
    excludedCategoriesUsed,
  } = filterGarmentsForAi(enriched, {
    excludedCategories: settings.ai_excluded_categories,
    occasion: parsed.data.occasion,
    alwaysIncludeIds: parsed.data.focusGarmentId
      ? new Set([parsed.data.focusGarmentId])
      : undefined,
  });

  const excludedSummary =
    excludedCount > 0
      ? `${excludedCount} excluded: ${excludedCategoriesUsed.join(', ')}`
      : undefined;

  const pull = await generateDailyPull({
    valetId,
    occasion: parsed.data.occasion,
    weather,
    garments: aiGarments,
    focusGarmentId: parsed.data.focusGarmentId,
    excludedSummary,
    llmMode: effectiveLlmMode,
    geminiThinkingLevel: settings.gemini_neon_thinking_level,
    outfitCount: parsed.data.outfit_count,
    rainExposure: parsed.data.rain_exposure,
    dayWindow: parsed.data.day_window,
    extraNote: parsed.data.extra_note,
  });

  if (pull.recommendations.length > 0) {
    saveDailyPull(pull);
  }
  const cachedOccasions = listCachedDailyPullOccasions(pull.date_key, valetId);
  return c.json({
    ...pull,
    needs_generation: false,
    available_count: availableCount,
    total_count: totalCount,
    cached_occasions: cachedOccasions,
  });
});

outfitRoutes.post('/daily-pull/select', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      valetId: z.string().optional(),
      occasion: z.string().trim().min(1).max(200).default('Everyday'),
      recommendationId: z.string().trim().min(1).nullable(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid select payload' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valetId && hasValetId(parsed.data.valetId)
      ? parsed.data.valetId
      : settings.primary_valet_id ?? getDefaultValetId();
  const dateKey = new Date().toISOString().slice(0, 10);

  const updated = setDailyPullSelectedRecommendation(
    dateKey,
    valetId,
    parsed.data.occasion,
    parsed.data.recommendationId
  );

  if (!updated) {
    return c.json({ error: 'No cached pull found for today' }, 404);
  }

  return c.json({
    selected_recommendation_id: parsed.data.recommendationId,
  });
});

outfitRoutes.get('/care/summary', (c) => {
  return c.json(getCareSummary());
});

outfitRoutes.post('/care/status', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      garmentIds: z.array(z.string().min(1)).optional(),
      fromStatus: z.enum(GARMENT_CARE_STATUSES).optional(),
      toStatus: z.enum(GARMENT_CARE_STATUSES),
    })
    .refine(
      (d) => (d.garmentIds && d.garmentIds.length > 0) || Boolean(d.fromStatus),
      {
        message: 'Provide garmentIds or fromStatus',
      }
    )
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid care status payload' }, 400);
  }

  const updatedCount = updateGarmentsCareStatus(parsed.data);
  clearDailyPullsForToday();
  return c.json({
    updated_count: updatedCount,
    summary: getCareSummary(),
  });
});
