import { Hono } from 'hono';
import { z } from 'zod';
import { UpdateSettingsSchema } from '@tansu/shared';
import { config } from '../config.js';
import {
  clearDailyPullsForToday,
  getSettings,
  updateSettings,
} from '../db/repositories.js';
import {
  clearSessionCookie,
  isRequestAuthenticated,
  setSessionCookie,
  verifyAppPassword,
} from '../middleware/auth.js';
import { callLlmChat, getResolvedLlmSettings } from '../services/llm.js';
import {
  getDefaultValetId,
  hasValetId,
  isValetHidden,
} from '../services/valets.js';
import { getWeather, searchLocations } from '../services/weather.js';

export const systemRoutes = new Hono();

systemRoutes.get('/health', (c) => {
  return c.json({ status: 'ok', service: 'tansu' });
});

systemRoutes.get('/auth/status', (c) => {
  return c.json({
    auth_mode: config.authMode,
    authenticated: isRequestAuthenticated(c),
  });
});

systemRoutes.post('/auth/login', async (c) => {
  if (config.authMode === 'none') {
    return c.json({ auth_mode: 'none', authenticated: true });
  }
  const body = await c.req.json().catch(() => ({}));
  const parsed = z.object({ password: z.string() }).safeParse(body);
  if (!parsed.success || !verifyAppPassword(parsed.data.password)) {
    return c.json({ error: 'Invalid password' }, 401);
  }
  setSessionCookie(c);
  return c.json({ auth_mode: 'password', authenticated: true });
});

systemRoutes.post('/auth/logout', (c) => {
  clearSessionCookie(c);
  return c.json({ auth_mode: config.authMode, authenticated: config.authMode === 'none' });
});

systemRoutes.get('/settings', (c) => {
  const settings = getSettings();
  const llm = getResolvedLlmSettings();
  return c.json({
    ...settings,
    llm_configured: llm.configured,
    llm_provider: llm.provider,
    llm_model: llm.model,
  });
});

systemRoutes.patch('/settings', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid settings payload', details: parsed.error.flatten() },
      400
    );
  }

  if (parsed.data.primary_valet_id) {
    if (!hasValetId(parsed.data.primary_valet_id)) {
      return c.json({ error: 'Unknown valet id' }, 400);
    }
    if (isValetHidden(parsed.data.primary_valet_id)) {
      return c.json({ error: 'Cannot set a hidden valet as primary' }, 400);
    }
  }

  const prev = getSettings();
  const next = updateSettings({
    ...parsed.data,
    primary_valet_id:
      parsed.data.primary_valet_id ??
      prev.primary_valet_id ??
      (parsed.data.onboarding_completed ? getDefaultValetId() : undefined),
  });

  if (
    parsed.data.latitude !== undefined ||
    parsed.data.longitude !== undefined ||
    parsed.data.temp_unit !== undefined
  ) {
    clearDailyPullsForToday();
  }

  const llm = getResolvedLlmSettings();
  return c.json({
    ...next,
    llm_configured: llm.configured,
    llm_provider: llm.provider,
    llm_model: llm.model,
  });
});

systemRoutes.post('/settings/test-llm', async (c) => {
  const llm = getResolvedLlmSettings();
  if (!llm.configured) {
    return c.json({
      ok: false,
      provider: llm.provider,
      model: llm.model,
      message: 'No LLM API key or endpoint configured; running local wardrobe rules.',
    });
  }
  try {
    const reply = await callLlmChat({
      systemPrompt: 'Reply with two words: "Tansu ready."',
      messages: [{ role: 'user', content: 'Ping.' }],
      maxTokens: 128,
      temperature: 0,
    });
    return c.json({
      ok: true,
      provider: llm.provider,
      model: llm.model,
      message: reply.slice(0, 120),
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        provider: llm.provider,
        model: llm.model,
        message: err instanceof Error ? err.message : 'Connection failed',
      },
      502
    );
  }
});

systemRoutes.get('/weather/search', async (c) => {
  const q = c.req.query('q') ?? '';
  try {
    const results = await searchLocations(q);
    return c.json({ results });
  } catch (err) {
    return c.json(
      {
        error: err instanceof Error ? err.message : 'Weather search failed',
      },
      502
    );
  }
});

systemRoutes.get('/weather/current', async (c) => {
  const settings = getSettings();
  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });
  return c.json({ weather });
});
