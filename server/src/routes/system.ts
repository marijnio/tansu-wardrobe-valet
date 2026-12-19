import { Hono } from 'hono';
import { z } from 'zod';
import {
  GEMINI_NEON_MODEL_ID,
  LlmModelIdSchema,
  LlmModelModeSchema,
  UpdateSettingsSchema,
  type AppSettings,
} from '@tansu/shared';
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
import {
  callLlmChat,
  getAvailableLlmModelOptions,
  getResolvedLlmSettings,
  isGeminiNeonAvailable,
  isGeminiNeonModel,
  resolveEffectiveLlmMode,
} from '../services/llm.js';
import {
  getDefaultValetId,
  hasValetId,
  isValetHidden,
} from '../services/valets.js';
import { getWeather, searchLocations } from '../services/weather.js';

export const systemRoutes = new Hono();

function buildSettingsResponse(settings: AppSettings) {
  const envLlm = getResolvedLlmSettings({ llmMode: 'default' });
  const neonAvailable = isGeminiNeonAvailable();
  const modelOptions = getAvailableLlmModelOptions();
  const selectedModel = settings.llm_default_model?.trim() || null;
  const selectedOption = selectedModel
    ? modelOptions.find(
        (opt) => opt.id.toLowerCase() === selectedModel.toLowerCase() && opt.available
      )
    : undefined;
  const effectiveDefaultMode = selectedOption
    ? selectedOption.mode
    : resolveEffectiveLlmMode(settings);
  const activeLlm = selectedOption
    ? getResolvedLlmSettings({ llmModel: selectedOption.id })
    : getResolvedLlmSettings({ llmMode: effectiveDefaultMode });

  return {
    ...settings,
    llm_default_mode: effectiveDefaultMode,
    llm_default_model: selectedOption?.id ?? (activeLlm.configured ? activeLlm.model : null),
    llm_configured: activeLlm.configured,
    llm_provider: activeLlm.provider,
    llm_model: activeLlm.model,
    llm_env_provider: envLlm.provider,
    llm_env_model: envLlm.model,
    llm_env_configured: envLlm.configured,
    llm_model_options: modelOptions,
    gemini_neon_available: neonAvailable,
  };
}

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
  return c.json(buildSettingsResponse(settings));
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

  const modelOptions = getAvailableLlmModelOptions();
  let nextLlmDefaultMode = parsed.data.llm_default_mode;
  let nextLlmDefaultModel = parsed.data.llm_default_model;

  if (parsed.data.llm_default_model !== undefined) {
    if (parsed.data.llm_default_model === null) {
      nextLlmDefaultModel = null;
      if (nextLlmDefaultMode === undefined) {
        nextLlmDefaultMode = 'default';
      }
    } else {
      const requestedId = parsed.data.llm_default_model.trim();
      const matched = modelOptions.find(
        (opt) => opt.id.toLowerCase() === requestedId.toLowerCase()
      );
      if (!matched || !matched.available) {
        return c.json(
          {
            error: `Model "${requestedId}" is not available with the current environment configuration.`,
          },
          400
        );
      }
      nextLlmDefaultModel = matched.id;
      const envLlm = getResolvedLlmSettings({ llmMode: 'default' });
      nextLlmDefaultMode =
        isGeminiNeonModel(matched.id) && !isGeminiNeonModel(envLlm.model)
          ? 'gemini_neon'
          : 'default';
    }
  } else if (parsed.data.llm_default_mode !== undefined) {
    if (
      parsed.data.llm_default_mode === 'gemini_neon' &&
      !isGeminiNeonAvailable()
    ) {
      return c.json(
        {
          error:
            'Gemini 4 Neon requires LLM_PROVIDER=gemini with LLM_API_KEY (or GEMINI_API_KEY) in .env.',
        },
        400
      );
    }
    nextLlmDefaultModel =
      parsed.data.llm_default_mode === 'gemini_neon'
        ? GEMINI_NEON_MODEL_ID
        : null;
  }

  const prev = getSettings();
  const next = updateSettings({
    ...parsed.data,
    ...(nextLlmDefaultMode !== undefined
      ? { llm_default_mode: nextLlmDefaultMode }
      : {}),
    ...(nextLlmDefaultModel !== undefined
      ? { llm_default_model: nextLlmDefaultModel }
      : {}),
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

  return c.json(buildSettingsResponse(next));
});

systemRoutes.post('/settings/test-llm', async (c) => {
  const rawBody = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      llm_mode: LlmModelModeSchema.optional(),
      llm_model: LlmModelIdSchema.optional(),
    })
    .safeParse(rawBody ?? {});
  const requestedMode = parsed.success ? parsed.data.llm_mode : undefined;
  const requestedModel = parsed.success ? parsed.data.llm_model : undefined;

  const settings = getSettings();
  const effectiveMode = resolveEffectiveLlmMode(settings, requestedMode);
  const modelToUse =
    requestedModel ??
    (requestedMode ? undefined : settings.llm_default_model?.trim() || undefined);
  const llm = getResolvedLlmSettings({
    llmMode: effectiveMode,
    llmModel: modelToUse,
  });

  if (!llm.configured) {
    return c.json({
      ok: false,
      provider: llm.provider,
      model: llm.model,
      message:
        effectiveMode === 'gemini_neon'
          ? 'Gemini 4 Neon is not configured; set LLM_PROVIDER=gemini with LLM_API_KEY (or GEMINI_API_KEY) in .env.'
          : 'No LLM API key or endpoint configured; running local wardrobe rules.',
    });
  }
  try {
    const reply = await callLlmChat({
      systemPrompt: 'Reply with two words: "Tansu ready."',
      messages: [{ role: 'user', content: 'Ping.' }],
      maxTokens: 128,
      temperature: 0,
      llmMode: effectiveMode,
      llmModel: modelToUse,
      geminiThinkingLevel: 'low',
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
