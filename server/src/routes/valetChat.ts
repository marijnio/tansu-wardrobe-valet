import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import {
  CreateChatSessionRequestSchema,
  MAX_CHAT_ATTACHED_GARMENTS,
  MAX_CHAT_PRODUCT_URLS,
  PackingRequestSchema,
  PurchaseCheckRequestSchema,
  SendChatMessageRequestSchema,
  UpdateChatSessionSchema,
  extractUrlsFromText,
  filterGarmentsForAi,
  type ChatLinkedProduct,
  type ChatMessage,
  type ChatOutfitContext,
  type ChatProgressEvent,
  type ChatProgressStage,
  type ChatSession,
  type ChatStreamDonePayload,
  type ChatStreamErrorPayload,
  type Garment,
  type LlmModelMode,
  type SendChatMessageRequest,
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
  updateChatMessageLinkedProducts,
  updateChatSession,
} from '../db/repositories.js';
import { resolveChatProductLinks } from '../services/chatProductLinks.js';
import {
  deriveChatTitleFromMessage,
  isGenericConsultTitle,
  sanitizeSessionTitle,
} from '../services/chatTitles.js';
import {
  LlmError,
  getResolvedLlmSettings,
  isGeminiNeonModel,
  resolveEffectiveLlmMode,
} from '../services/llm.js';
import { enrichGarmentsWithCare } from '../services/rotation.js';
import {
  analyzePurchase,
  generateChatReply,
  generatePackingPlan,
} from '../services/valetBrain.js';
import { getDefaultValetId, hasValetId } from '../services/valets.js';
import { getWeather, getWeatherForDate, searchLocations } from '../services/weather.js';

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

function mergeSessionMetadata(
  existingMetadata: Record<string, unknown> | null,
  patch: {
    focusIds?: string[];
    llmMode?: LlmModelMode | null;
    outfitContext?: ChatOutfitContext | null;
  }
): Record<string, unknown> | null {
  const next: Record<string, unknown> = { ...(existingMetadata ?? {}) };
  if (patch.focusIds !== undefined) {
    if (patch.focusIds.length > 0) {
      next.focus_garment_ids = patch.focusIds;
    } else {
      delete next.focus_garment_ids;
    }
  }
  if (patch.llmMode !== undefined) {
    if (patch.llmMode === null) {
      delete next.llm_mode;
    } else {
      next.llm_mode = patch.llmMode;
    }
  }
  if (patch.outfitContext !== undefined) {
    if (patch.outfitContext === null) {
      delete next.outfit_context;
    } else {
      next.outfit_context = patch.outfitContext;
    }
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
      metadata = mergeSessionMetadata(metadata, { focusIds: validFocusIds });
    }
  }
  if (parsed.data.llm_mode) {
    metadata = mergeSessionMetadata(metadata, { llmMode: parsed.data.llm_mode });
  }
  if (parsed.data.outfit_context) {
    metadata = mergeSessionMetadata(metadata, {
      outfitContext: parsed.data.outfit_context,
    });
  }

  const session = createChatSession({
    valet_id: valetId,
    mode: parsed.data.mode,
    title: parsed.data.title ?? parsed.data.outfit_context?.title ?? 'New chat',
    metadata,
  });
  return c.json({ session }, 201);
});

valetChatRoutes.patch('/chat/sessions/:id', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateChatSessionSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Provide a non-empty title, focus_garment_ids, or llm_mode to update' },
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

  let nextMetadata = existing.metadata;
  let metadataChanged = false;
  if (parsed.data.focus_garment_ids !== undefined) {
    const activeById = new Map(listGarments().map((g) => [g.id, g]));
    const validFocusIds = filterActiveGarmentIds(
      parsed.data.focus_garment_ids,
      activeById
    );
    nextMetadata = mergeSessionMetadata(nextMetadata, {
      focusIds: validFocusIds,
    });
    metadataChanged = true;
  }
  if (parsed.data.llm_mode !== undefined) {
    nextMetadata = mergeSessionMetadata(nextMetadata, {
      llmMode: parsed.data.llm_mode,
    });
    metadataChanged = true;
  }
  if (metadataChanged) {
    patch.metadata = nextMetadata;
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

async function runChatTurn(params: {
  session: ChatSession;
  payload: SendChatMessageRequest;
  totalTimeoutMs: number;
  onProgress?: (event: {
    stage: ChatProgressStage;
    message: string;
    detail?: string;
  }) => void;
  onUserMessageSaved?: (msg: ChatMessage) => void;
}): Promise<ChatStreamDonePayload> {
  const { session, payload } = params;
  const settings = getSettings();
  const valetId =
    payload.valet_id && hasValetId(payload.valet_id)
      ? payload.valet_id
      : session.valet_id;

  const effectiveLlmMode = resolveEffectiveLlmMode(
    settings,
    payload.llm_mode ?? session.llm_mode
  );

  const garments = enrichGarmentsWithCare(listGarments());
  const activeById = new Map(garments.map((g) => [g.id, g]));

  const attachedGarmentIds = filterActiveGarmentIds(
    payload.attached_garment_ids,
    activeById
  );
  const existingFocusIds = filterActiveGarmentIds(
    session.focus_garment_ids,
    activeById
  );

  const allHistory = listChatMessages(session.id);
  const lastMsg = allHistory[allHistory.length - 1];
  const isReusingLastUserMsg = Boolean(
    payload.reuse_user_message_id &&
      lastMsg &&
      lastMsg.id === payload.reuse_user_message_id &&
      lastMsg.role === 'user'
  );

  const effectiveAttachedIds =
    attachedGarmentIds.length > 0
      ? attachedGarmentIds
      : isReusingLastUserMsg
      ? filterActiveGarmentIds(lastMsg!.attached_garment_ids, activeById)
      : [];

  const nextFocusIds =
    effectiveAttachedIds.length > 0
      ? filterActiveGarmentIds(
          [...effectiveAttachedIds, ...existingFocusIds],
          activeById
        )
      : existingFocusIds;

  const focusChanged = !sameIdSequence(
    nextFocusIds,
    session.focus_garment_ids ?? []
  );
  const llmModeChanged =
    payload.llm_mode !== undefined && payload.llm_mode !== session.llm_mode;

  if (focusChanged || llmModeChanged) {
    updateChatSession(session.id, {
      metadata: mergeSessionMetadata(session.metadata, {
        ...(focusChanged ? { focusIds: nextFocusIds } : {}),
        ...(llmModeChanged ? { llmMode: payload.llm_mode } : {}),
      }),
    });
  }

  const focusedGarmentNames = nextFocusIds
    .map((id) => activeById.get(id)?.name)
    .filter((name): name is string => Boolean(name));

  const history = isReusingLastUserMsg ? allHistory.slice(0, -1) : allHistory;
  const shouldAutoTitle =
    history.length === 0 || isGenericConsultTitle(session.title);

  const effectiveContent = isReusingLastUserMsg
    ? lastMsg!.content
    : payload.content;

  const ignoredUrlSet = new Set(
    (payload.ignored_urls ?? []).map((u) => u.trim())
  );
  const candidateUrls = extractUrlsFromText(effectiveContent, 10)
    .filter((u) => !ignoredUrlSet.has(u))
    .slice(0, MAX_CHAT_PRODUCT_URLS);

  if (shouldAutoTitle && isGenericConsultTitle(session.title)) {
    updateChatSession(session.id, {
      title: deriveChatTitleFromMessage(
        effectiveContent,
        48,
        focusedGarmentNames,
        undefined,
        session.outfit_context?.title
      ),
    });
  }

  params.onProgress?.({
    stage: 'saving',
    message: isReusingLastUserMsg
      ? 'Resuming message...'
      : 'Preparing conversation...',
  });

  let userMsg = isReusingLastUserMsg
    ? lastMsg!
    : addChatMessage({
        sessionId: session.id,
        role: 'user',
        content: effectiveContent,
        attachedGarmentIds: effectiveAttachedIds,
      });

  params.onUserMessageSaved?.(userMsg);

  let linkedProducts: ChatLinkedProduct[] = [];
  if (
    isReusingLastUserMsg &&
    lastMsg?.linked_products &&
    lastMsg.linked_products.length > 0
  ) {
    linkedProducts = lastMsg.linked_products;
  } else if (candidateUrls.length > 0) {
    const hostnames = candidateUrls.map((u) => {
      try {
        return new URL(u).hostname.replace(/^www\./i, '');
      } catch {
        return 'link';
      }
    });
    params.onProgress?.({
      stage: 'links',
      message:
        candidateUrls.length === 1
          ? 'Reading product page...'
          : `Reading ${candidateUrls.length} product pages...`,
      detail: hostnames.join(', '),
    });

    linkedProducts = await resolveChatProductLinks(candidateUrls, {
      messageText: effectiveContent,
    });

    if (linkedProducts.length > 0) {
      const updatedUserMsg = updateChatMessageLinkedProducts(
        userMsg.id,
        linkedProducts
      );
      if (updatedUserMsg) {
        userMsg = updatedUserMsg;
        params.onUserMessageSaved?.(userMsg);
      }
    }
  }

  params.onProgress?.({
    stage: 'weather',
    message: `Checking weather for ${settings.location_name}...`,
  });

  const weather =
    (session.outfit_context?.date_key
      ? await getWeatherForDate({
          locationName: settings.location_name,
          latitude: settings.latitude,
          longitude: settings.longitude,
          unit: settings.temp_unit,
          date: session.outfit_context.date_key,
        })
      : null) ??
    (await getWeather({
      locationName: settings.location_name,
      latitude: settings.latitude,
      longitude: settings.longitude,
      unit: settings.temp_unit,
    }));

  const alwaysIncludeIds = new Set<string>([
    ...effectiveAttachedIds,
    ...nextFocusIds,
  ]);
  const {
    included: aiGarments,
    excludedCount,
    excludedCategoriesUsed,
  } = filterGarmentsForAi(garments, {
    excludedCategories: settings.ai_excluded_categories,
    alwaysIncludeIds,
  });
  const excludedSummary =
    excludedCount > 0
      ? `${excludedCount} excluded: ${excludedCategoriesUsed.join(', ')}`
      : undefined;

  const reply = await generateChatReply({
    valetId,
    history,
    userMessage: effectiveContent,
    garments: aiGarments,
    weather,
    needsTitle: shouldAutoTitle,
    attachedGarmentIds: effectiveAttachedIds,
    focusGarmentIds: nextFocusIds,
    outfitContext: session.outfit_context ?? undefined,
    linkedProducts,
    includePhotos: payload.include_photos,
    excludedSummary,
    totalTimeoutMs: params.totalTimeoutMs,
    llmMode: effectiveLlmMode,
    geminiThinkingLevel: settings.gemini_neon_thinking_level,
    onProgress: params.onProgress,
  });

  const linkedProductLabels = linkedProducts
    .filter((p) => p.status === 'ok')
    .map((p) => p.title?.trim() || p.hostname)
    .filter(Boolean);

  if (shouldAutoTitle) {
    const nextTitle = sanitizeSessionTitle(
      reply.sessionTitle,
      effectiveContent,
      focusedGarmentNames,
      linkedProductLabels,
      session.outfit_context?.title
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
    model: reply.meta.model,
    aiTrace: reply.meta.ai_trace ?? null,
  });

  const updatedSession = getChatSession(session.id);

  return {
    session: updatedSession,
    user_message: userMsg,
    assistant_message: assistantMsg,
    meta: reply.meta,
  };
}

valetChatRoutes.post('/chat/sessions/:id/messages', async (c) => {
  const session = getChatSession(c.req.param('id'));
  if (!session) return c.json({ error: 'Session not found' }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = SendChatMessageRequestSchema.safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid message payload' }, 400);
  }

  const settings = getSettings();
  const effectiveLlmMode = resolveEffectiveLlmMode(
    settings,
    parsed.data.llm_mode ?? session.llm_mode
  );
  const resolvedLlm = getResolvedLlmSettings({ llmMode: effectiveLlmMode });
  const isNeon = isGeminiNeonModel(resolvedLlm.model);

  const result = await runChatTurn({
    session,
    payload: parsed.data,
    totalTimeoutMs: isNeon ? 55_000 : 52_000,
  });

  return c.json(result);
});

valetChatRoutes.post('/chat/sessions/:id/messages/stream', async (c) => {
  const session = getChatSession(c.req.param('id'));
  if (!session) return c.json({ error: 'Session not found' }, 404);

  const body = await c.req.json().catch(() => null);
  const parsed = SendChatMessageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid message payload' }, 400);
  }

  const settings = getSettings();
  const effectiveLlmMode = resolveEffectiveLlmMode(
    settings,
    parsed.data.llm_mode ?? session.llm_mode
  );
  const resolvedLlm = getResolvedLlmSettings({ llmMode: effectiveLlmMode });
  const isNeon = isGeminiNeonModel(resolvedLlm.model);

  c.header('X-Accel-Buffering', 'no');
  c.header('Cache-Control', 'no-cache, no-transform');

  return streamSSE(c, async (stream) => {
    const startedAt = Date.now();
    let closed = false;
    let lastStage: ChatProgressStage = 'saving';
    let savedUserMsg: ChatMessage | undefined;
    let usedImages = false;

    stream.onAbort(() => {
      closed = true;
    });

    let writeChain: Promise<void> = Promise.resolve();
    const emit = (event: string, data: unknown): Promise<void> => {
      writeChain = writeChain.then(async () => {
        if (closed) return;
        try {
          await stream.writeSSE({
            event,
            data: JSON.stringify(data),
          });
        } catch {
          closed = true;
        }
      });
      return writeChain;
    };

    const pingTimer = setInterval(() => {
      void emit('ping', { elapsed_ms: Date.now() - startedAt });
    }, 4_000);

    try {
      const result = await runChatTurn({
        session,
        payload: parsed.data,
        totalTimeoutMs: isNeon ? 120_000 : 75_000,
        onUserMessageSaved: (msg) => {
          savedUserMsg = msg;
        },
        onProgress: (ev) => {
          lastStage = ev.stage;
          if (ev.stage === 'images') usedImages = true;
          if (ev.stage === 'llm') usedImages = ev.message.includes('photo');
          if (ev.stage === 'fallback') usedImages = false;
          const payload: ChatProgressEvent = {
            stage: ev.stage,
            message: ev.message,
            ...(ev.detail ? { detail: ev.detail } : {}),
            elapsed_ms: Date.now() - startedAt,
          };
          void emit('status', payload);
        },
      });

      clearInterval(pingTimer);
      await emit('done', result);
    } catch (err) {
      const elapsedMs = Date.now() - startedAt;
      const status = err instanceof LlmError ? err.status : 500;
      const message =
        err instanceof Error ? err.message : 'Failed to generate reply';
      const llm = getResolvedLlmSettings({ llmMode: effectiveLlmMode });

      console.error(
        `[tansu-chat] Stream error (${status}) at stage=${lastStage} after ${elapsedMs}ms: ${message}`
      );

      const errPayload: ChatStreamErrorPayload = {
        error: message,
        status,
        stage: lastStage,
        elapsed_ms: elapsedMs,
        provider: llm.provider,
        model: llm.model,
        used_images: usedImages,
        ...(savedUserMsg ? { user_message: savedUserMsg } : {}),
      };
      await emit('error', errPayload);
    } finally {
      clearInterval(pingTimer);
    }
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

  const garments = enrichGarmentsWithCare(listGarments());
  const {
    included: aiGarments,
    excludedCount,
    excludedCategoriesUsed,
  } = filterGarmentsForAi(garments, {
    excludedCategories: settings.ai_excluded_categories,
    occasion: parsed.data.occasion,
  });
  const excludedSummary =
    excludedCount > 0
      ? `${excludedCount} excluded: ${excludedCategoriesUsed.join(', ')}`
      : undefined;
  const effectiveLlmMode = resolveEffectiveLlmMode(
    settings,
    parsed.data.llm_mode
  );
  const result = await generatePackingPlan({
    valetId,
    destination: locLabel,
    weather,
    days: parsed.data.days,
    occasion: parsed.data.occasion,
    garments: aiGarments,
    excludedSummary,
    llmMode: effectiveLlmMode,
    geminiThinkingLevel: settings.gemini_neon_thinking_level,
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

  const garments = enrichGarmentsWithCare(listGarments());
  const {
    included: aiGarments,
    excludedCount,
    excludedCategoriesUsed,
  } = filterGarmentsForAi(garments, {
    excludedCategories: settings.ai_excluded_categories,
    matchCategory: parsed.data.category,
  });
  const excludedSummary =
    excludedCount > 0
      ? `${excludedCount} excluded: ${excludedCategoriesUsed.join(', ')}`
      : undefined;
  const effectiveLlmMode = resolveEffectiveLlmMode(
    settings,
    parsed.data.llm_mode
  );
  const result = await analyzePurchase({
    valetId,
    candidate: parsed.data,
    garments: aiGarments,
    excludedSummary,
    llmMode: effectiveLlmMode,
    geminiThinkingLevel: settings.gemini_neon_thinking_level,
  });

  return c.json(result);
});
