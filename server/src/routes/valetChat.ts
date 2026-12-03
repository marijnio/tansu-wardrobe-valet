import { Hono } from 'hono';
import { z } from 'zod';
import {
  CHAT_MODES,
  PackingRequestSchema,
  PurchaseCheckRequestSchema,
  UpdateChatSessionSchema,
} from '@tansu/shared';
import {
  addChatMessage,
  createChatSession,
  deleteChatSession,
  getChatSession,
  getSettings,
  listChatMessages,
  listChatSessions,
  listGarments,
  updateChatSession,
} from '../db/repositories.js';
import {
  deriveChatTitleFromMessage,
  isGenericConsultTitle,
  sanitizeSessionTitle,
} from '../services/chatTitles.js';
import { enrichGarmentsWithRotation } from '../services/rotation.js';
import {
  analyzePurchase,
  generateChatReply,
  generatePackingPlan,
} from '../services/valetBrain.js';
import { getDefaultValetId, hasValetId } from '../services/valets.js';
import { getWeather, searchLocations } from '../services/weather.js';

export const valetChatRoutes = new Hono();

valetChatRoutes.get('/chat/sessions', (c) => {
  const valetId = c.req.query('valet_id')?.trim();
  return c.json({ sessions: listChatSessions(100, valetId || undefined) });
});

valetChatRoutes.post('/chat/sessions', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      valet_id: z.string().optional(),
      mode: z.enum(CHAT_MODES).default('chat'),
      title: z.string().trim().min(1).max(120).optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid session payload' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valet_id && hasValetId(parsed.data.valet_id)
      ? parsed.data.valet_id
      : settings.primary_valet_id ?? getDefaultValetId();

  const session = createChatSession({
    valet_id: valetId,
    mode: parsed.data.mode,
    title: parsed.data.title ?? 'New chat',
  });
  return c.json({ session }, 201);
});

valetChatRoutes.patch('/chat/sessions/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateChatSessionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'A non-empty title (max 120 chars) is required' },
      400
    );
  }

  const session = updateChatSession(c.req.param('id'), {
    title: parsed.data.title,
  });
  if (!session) return c.json({ error: 'Session not found' }, 404);
  return c.json({ session });
});

valetChatRoutes.delete('/chat/sessions/:id', (c) => {
  const deleted = deleteChatSession(c.req.param('id'));
  if (!deleted) return c.json({ error: 'Session not found' }, 404);
  return c.json({ deleted: true });
});

valetChatRoutes.get('/chat/sessions/:id/messages', (c) => {
  const session = getChatSession(c.req.param('id'));
  if (!session) return c.json({ error: 'Session not found' }, 404);
  const messages = listChatMessages(session.id);
  return c.json({ session, messages });
});

valetChatRoutes.post('/chat/sessions/:id/messages', async (c) => {
  const session = getChatSession(c.req.param('id'));
  if (!session) return c.json({ error: 'Session not found' }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      content: z.string().trim().min(1).max(2000),
      valet_id: z.string().optional(),
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Message content is required' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valet_id && hasValetId(parsed.data.valet_id)
      ? parsed.data.valet_id
      : session.valet_id;

  const history = listChatMessages(session.id);
  const shouldAutoTitle =
    history.length === 0 || isGenericConsultTitle(session.title);

  if (shouldAutoTitle && isGenericConsultTitle(session.title)) {
    updateChatSession(session.id, {
      title: deriveChatTitleFromMessage(parsed.data.content),
    });
  }

  const userMsg = addChatMessage({
    sessionId: session.id,
    role: 'user',
    content: parsed.data.content,
  });

  const garments = enrichGarmentsWithRotation(listGarments(), settings);
  const weather = await getWeather({
    locationName: settings.location_name,
    latitude: settings.latitude,
    longitude: settings.longitude,
    unit: settings.temp_unit,
  });

  const reply = await generateChatReply({
    valetId,
    history,
    userMessage: parsed.data.content,
    garments,
    weather,
    needsTitle: shouldAutoTitle,
  });

  if (shouldAutoTitle) {
    const nextTitle = sanitizeSessionTitle(
      reply.sessionTitle,
      parsed.data.content
    );
    updateChatSession(session.id, { title: nextTitle });
  }

  const assistantMsg = addChatMessage({
    sessionId: session.id,
    role: 'assistant',
    content: reply.content,
    referencedGarmentIds: reply.referencedGarmentIds,
    avatarState: reply.avatarState,
  });

  const updatedSession = getChatSession(session.id);

  return c.json({
    session: updatedSession,
    user_message: userMsg,
    assistant_message: assistantMsg,
  });
});

valetChatRoutes.post('/valet/packing', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = PackingRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid packing request', details: parsed.error.flatten() },
      400
    );
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valet_id && hasValetId(parsed.data.valet_id)
      ? parsed.data.valet_id
      : settings.primary_valet_id ?? getDefaultValetId();

  let lat = parsed.data.latitude;
  let lon = parsed.data.longitude;
  let locLabel = parsed.data.destination;

  if (lat === undefined || lon === undefined) {
    try {
      const matches = await searchLocations(parsed.data.destination);
      if (matches[0]) {
        lat = matches[0].latitude;
        lon = matches[0].longitude;
        locLabel = matches[0].label;
      }
    } catch {
      // Fall back to user's home coordinates if geocoding fails offline
    }
  }

  const weather = await getWeather({
    locationName: locLabel,
    latitude: lat ?? settings.latitude,
    longitude: lon ?? settings.longitude,
    unit: settings.temp_unit,
    forecastDays: Math.min(Math.max(parsed.data.days, 1), 14),
  });

  const garments = enrichGarmentsWithRotation(listGarments(), settings);
  const result = await generatePackingPlan({
    valetId,
    destination: locLabel,
    weather,
    days: parsed.data.days,
    occasion: parsed.data.occasion,
    garments,
  });

  return c.json(result);
});

valetChatRoutes.post('/valet/purchase-check', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = PurchaseCheckRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid purchase check payload', details: parsed.error.flatten() },
      400
    );
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valet_id && hasValetId(parsed.data.valet_id)
      ? parsed.data.valet_id
      : settings.primary_valet_id ?? getDefaultValetId();

  const garments = enrichGarmentsWithRotation(listGarments(), settings);
  const result = await analyzePurchase({
    valetId,
    candidate: parsed.data,
    garments,
  });

  return c.json(result);
});
