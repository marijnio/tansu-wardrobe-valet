import { Hono } from 'hono';
import { z } from 'zod';
import {
  clearDailyPullsForToday,
  getCachedDailyPull,
  getGarmentsByIds,
  getSettings,
  listCachedDailyPullOccasions,
  listGarments,
  listOutfitLogs,
  recordOutfitWear,
  saveDailyPull,
  washGarments,
} from '../db/repositories.js';
import {
  enrichGarmentsWithRotation,
  getCareSummary,
} from '../services/rotation.js';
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
    includes_dust_collector?: boolean;
  }>,
  allEnrichedMap: Map<string, ReturnType<typeof enrichGarmentsWithRotation>[number]>
) {
  return recommendations
    .map((rec) => {
      const garments = rec.garment_ids
        .map((id) => allEnrichedMap.get(id))
        .filter((g): g is NonNullable<typeof g> => Boolean(g && g.laundry_status === 'clean'));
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

  const enriched = enrichGarmentsWithRotation(listGarments(), settings);
  const byId = new Map(enriched.map((g) => [g.id, g]));
  const activeGarments = enriched.filter((g) => !g.archived);
  const totalCount = activeGarments.length;
  const cleanCount = activeGarments.filter(
    (g) => g.laundry_status === 'clean'
  ).length;
  const washCount = activeGarments.filter(
    (g) => g.laundry_status === 'needs_wash'
  ).length;
  const cachedOccasions = listCachedDailyPullOccasions(dateKey, valetId);

  const cached = getCachedDailyPull(dateKey, valetId, occasion);
  if (cached) {
    const hydrated = hydrateRecommendations(cached.recommendations, byId);
    if (hydrated.length > 0) {
      return c.json({
        ...cached,
        recommendations: hydrated,
        needs_generation: false,
        clean_count: cleanCount,
        total_count: totalCount,
        cached_occasions: cachedOccasions,
      });
    }
  }

  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });

  const valet = getValetById(valetId);
  const avatarState =
    totalCount > 0 && cleanCount < 2
      ? 'laundry_alert'
      : weather.is_rainy
      ? 'weather_rain'
      : washCount >= 3
      ? 'laundry_alert'
      : 'default';

  const summaryLine =
    totalCount === 0
      ? valet.microcopy.empty_closet
      : cleanCount < 2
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
    needs_generation: true,
    clean_count: cleanCount,
    total_count: totalCount,
    cached_occasions: cachedOccasions,
  });
});

outfitRoutes.post('/daily-pull/generate', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      valetId: z.string().optional(),
      occasion: z.string().trim().min(1).max(80).default('Everyday'),
      focusGarmentId: z.string().optional(),
      mode: z.enum(['llm', 'local']).optional(),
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

  const enriched = enrichGarmentsWithRotation(listGarments(), settings);
  const activeGarments = enriched.filter((g) => !g.archived);
  const totalCount = activeGarments.length;
  const cleanCount = activeGarments.filter(
    (g) => g.laundry_status === 'clean'
  ).length;
  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });

  const pull = await generateDailyPull({
    valetId,
    occasion: parsed.data.occasion,
    weather,
    garments: enriched,
    settings,
    focusGarmentId: parsed.data.focusGarmentId,
    mode: parsed.data.mode,
  });

  if (pull.recommendations.length > 0) {
    saveDailyPull(pull);
  }
  const cachedOccasions = listCachedDailyPullOccasions(pull.date_key, valetId);
  return c.json({
    ...pull,
    needs_generation: false,
    clean_count: cleanCount,
    total_count: totalCount,
    cached_occasions: cachedOccasions,
  });
});

outfitRoutes.post('/outfits/wear', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      garmentIds: z.array(z.string()).min(1),
      valetId: z.string().optional(),
      occasion: z.string().trim().min(1).max(80).default('Everyday'),
      briefing: z.string().max(600).nullable().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid wear payload' }, 400);
  }

  const existing = getGarmentsByIds(parsed.data.garmentIds);
  if (existing.length === 0) {
    return c.json({ error: 'No valid garments provided' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valetId && hasValetId(parsed.data.valetId)
      ? parsed.data.valetId
      : settings.primary_valet_id ?? getDefaultValetId();

  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });

  const log = recordOutfitWear({
    garmentIds: existing.map((g) => g.id),
    valetId,
    occasion: parsed.data.occasion,
    briefing: parsed.data.briefing ?? null,
    weatherSnapshot: weather,
  });

  return c.json({ log }, 201);
});

outfitRoutes.get('/outfits', (c) => {
  const limit = Math.min(Math.max(Number(c.req.query('limit') || 25), 1), 100);
  return c.json({ logs: listOutfitLogs(limit) });
});

outfitRoutes.get('/care/summary', (c) => {
  const settings = getSettings();
  return c.json(getCareSummary(settings));
});

outfitRoutes.post('/care/laundry/wash', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      garmentIds: z.array(z.string()).optional(),
      all: z.boolean().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid wash payload' }, 400);
  }

  const updatedCount = washGarments(
    parsed.data.all ? undefined : parsed.data.garmentIds
  );
  clearDailyPullsForToday();
  return c.json({
    updated_count: updatedCount,
    summary: getCareSummary(getSettings()),
  });
});
