import { Hono } from 'hono';
import {
  CreateChatSessionRequestSchema,
  MAX_CHAT_ATTACHED_GARMENTS,
  PackingRequestSchema,
  PurchaseCheckRequestSchema,
  SendChatMessageRequestSchema,
  UpdateChatSessionSchema,
  type Garment,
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

function filterActiveGarmentIds(
  rawIds: readonly string[] | undefined,
  activeById: Map<string, Garment>
): string[] {
  if (!rawIds || rawIds.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of rawIds) {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    if (!activeById.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= MAX_CHAT_ATTACHED_GARMENTS) break;
  }
  return out;
}

function mergeSessionMetadataWithFocus(
  existingMetadata: Record<string, unknown> | null,
  focusIds: string[]
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...(existingMetadata ?? {}) };
  if (focusIds.length > 0) {
    next.focus_garment_ids = focusIds;
  } else {
    delete next.focus_garment_ids;
  }
  return Object.keys(next).length > 0 ? next : null;
}

function sameIdSequence(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

valetChatRoutes.get('/chat/sessions', (c) => {
  const valetId = c.req.query('valet_id')?.trim();
  return c.json({ sessions: listChatSessions(100, valetId || undefined) });
});

valetChatRoutes.post('/chat/sessions', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = CreateChatSessionRequestSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid session payload' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valet_id && hasValetId(parsed.data.valet_id)
      ? parsed.data.valet_id
      : settings.primary_valet_id ?? getDefaultValetId();

  let metadata: Record<string, unknown> | null = null;
  if (parsed.data.focus_garment_ids && parsed.data.focus_garment_ids.length > 0) {
    const activeById = new Map(listGarments().map((g) => [g.id, g]));
    const validFocusIds = filterActiveGarmentIds(
      parsed.data.focus_garment_ids,
      activeById
    );
    if (validFocusIds.length > 0) {
      metadata = { focus_garment_ids: validFocusIds };
    }
  }

  const session = createChatSession({
    valet_id: valetId,
    mode: parsed.data.mode,
    title: parsed.data.title ?? 'New chat',
    metadata,
  });
  return c.json({ session }, 201);
});

valetChatRoutes.patch('/chat/sessions/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateChatSessionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Provide a non-empty title or focus_garment_ids to update' },
      400
    );
  }

  const existing = getChatSession(c.req.param('id'));
  if (!existing) return c.json({ error: 'Session not found' }, 404);

  const patch: { title?: string; metadata?: Record<string, unknown> | null } =
    {};
  if (parsed.data.title !== undefined) {
    patch.title = parsed.data.title;
  }
  if (parsed.data.focus_garment_ids !== undefined) {
    const activeById = new Map(listGarments().map((g) => [g.id, g]));
    const validFocusIds = filterActiveGarmentIds(
      parsed.data.focus_garment_ids,
      activeById
    );
    patch.metadata = mergeSessionMetadataWithFocus(
      existing.metadata,
      validFocusIds
    );
  }

  const session = updateChatSession(existing.id, patch);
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
  const parsed = SendChatMessageRequestSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid message payload' }, 400);
  }

  const settings = getSettings();
  const valetId =
    parsed.data.valet_id && hasValetId(parsed.data.valet_id)
      ? parsed.data.valet_id
      : session.valet_id;

  const garments = enrichGarmentsWithRotation(listGarments(), settings);
  const activeById = new Map(garments.map((g) => [g.id, g]));

  const attachedGarmentIds = filterActiveGarmentIds(
    parsed.data.attached_garment_ids,
    activeById
  );
  const existingFocusIds = filterActiveGarmentIds(
    session.focus_garment_ids,
    activeById
  );
  const nextFocusIds =
    attachedGarmentIds.length > 0
      ? filterActiveGarmentIds(
          [...attachedGarmentIds, ...existingFocusIds],
          activeById
        )
      : existingFocusIds;

  if (!sameIdSequence(nextFocusIds, session.focus_garment_ids ?? [])) {
    updateChatSession(session.id, {
      metadata: mergeSessionMetadataWithFocus(session.metadata, nextFocusIds),
    });
  }

  const focusedGarmentNames = nextFocusIds
    .map((id) => activeById.get(id)?.name)
    .filter((name): name is string => Boolean(name));

  const history = listChatMessages(session.id);
  const shouldAutoTitle =
    history.length === 0 || isGenericConsultTitle(session.title);

  if (shouldAutoTitle && isGenericConsultTitle(session.title)) {
    updateChatSession(session.id, {
      title: deriveChatTitleFromMessage(
        parsed.data.content,
        48,
        focusedGarmentNames
      ),
    });
  }

  const userMsg = addChatMessage({
    sessionId: session.id,
    role: 'user',
    content: parsed.data.content,
    attachedGarmentIds,
  });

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
    attachedGarmentIds,
    focusGarmentIds: nextFocusIds,
  });

  if (shouldAutoTitle) {
    const nextTitle = sanitizeSessionTitle(
      reply.sessionTitle,
      parsed.data.content,
      focusedGarmentNames
    );
    updateChatSession(session.id, { title: nextTitle });
  }

  const assistantMsg = addChatMessage({
    sessionId: session.id,
    role: 'assistant',
    content: reply.content,
    referencedGarmentIds: reply.referencedGarmentIds,
    suggestedOutfit: reply.suggestedOutfit,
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
