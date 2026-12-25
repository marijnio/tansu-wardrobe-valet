import type {
  AppSettings,
  AuthStatus,
  BulkDeleteGarmentsResponse,
  BulkUpdateGarmentsRequest,
  BulkUpdateGarmentsResponse,
  CareSummary,
  ChatMessage,
  ChatOutfitContext,
  ChatProgressEvent,
  ChatReplyMeta,
  ChatSession,
  ChatStreamDonePayload,
  ChatStreamErrorPayload,
  CreateGarmentInput,
  DailyPullResponse,
  DayWindow,
  DraftGarmentDescriptionRequest,
  DraftGarmentDescriptionResponse,
  FetchRemoteImageRequest,
  Garment,
  GarmentCareStatus,
  GarmentPhoto,
  GeocodingResult,
  ImportGarmentFromUrlRequest,
  ImportGarmentFromUrlResponse,
  LlmModelMode,
  OutfitCount,
  PackingRequest,
  PackingResponse,
  PurchaseCheckRequest,
  PurchaseCheckResponse,
  RainExposureLevel,
  ScrapedImageAsset,
  UpdateGarmentInput,
  UpdateSettingsInput,
  UpdateValetPreferenceInput,
  ValetPreference,
  ValetPreferenceDetail,
  ValetPublicConfig,
  WardrobeImportMode,
  WardrobeImportRequest,
  WardrobeImportResult,
  WeatherSnapshot,
} from '@tansu/shared';

export class ApiError extends Error {
  status: number;
  code?: string;
  canPasteText?: boolean;
  constructor(
    message: string,
    status: number,
    extra?: { code?: string; canPasteText?: boolean }
  ) {
    super(message);
    this.status = status;
    this.code = extra?.code;
    this.canPasteText = extra?.canPasteText;
  }
}

export class ChatStreamError extends ApiError {
  stage?: string;
  elapsedMs?: number;
  provider?: string;
  model?: string;
  usedImages?: boolean;
  userMessage?: ChatMessage;
  isProxyTimeout?: boolean;

  constructor(
    message: string,
    status: number,
    extra?: {
      stage?: string;
      elapsedMs?: number;
      provider?: string;
      model?: string;
      usedImages?: boolean;
      userMessage?: ChatMessage;
      isProxyTimeout?: boolean;
    }
  ) {
    super(message, status);
    this.stage = extra?.stage;
    this.elapsedMs = extra?.elapsedMs;
    this.provider = extra?.provider;
    this.model = extra?.model;
    this.usedImages = extra?.usedImages;
    this.userMessage = extra?.userMessage;
    this.isProxyTimeout = extra?.isProxyTimeout;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const startedAt = Date.now();
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { 'Content-Type': 'application/json' }),
      ...init?.headers,
    },
  });

  if (!res.ok) {
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    let msg = `Request failed (${res.status})`;
    let code: string | undefined;
    let canPasteText: boolean | undefined;
    const rawBody = await res.text().catch(() => '');
    let parsedJson = false;
    if (rawBody) {
      try {
        const errBody = JSON.parse(rawBody) as {
          error?: string;
          message?: string;
          code?: string;
          can_paste_text?: boolean;
        };
        parsedJson = true;
        msg = errBody.error || errBody.message || msg;
        code = errBody.code;
        canPasteText = errBody.can_paste_text;
      } catch {
        // Non-JSON response (e.g. reverse proxy error page)
      }
    }
    if (!parsedJson) {
      if (res.status === 502) {
        msg = `Bad gateway (502) after ${elapsedSec}s — check reverse proxy or retry`;
      } else if (res.status === 504) {
        msg = `Gateway timeout (504) after ${elapsedSec}s — reverse proxy closed the connection before the server finished. Retry or check server logs.`;
      }
    }
    throw new ApiError(msg, res.status, { code, canPasteText });
  }

  return res.json() as Promise<T>;
}

async function downloadBinary(
  path: string,
  fallbackFilename: string
): Promise<{ blob: Blob; filename: string }> {
  const res = await fetch(path, { credentials: 'same-origin' });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const errBody = (await res.json()) as {
        error?: string;
        message?: string;
      };
      msg = errBody.error || errBody.message || msg;
    } catch {
      // Ignore parse error
    }
    throw new ApiError(msg, res.status);
  }

  const disposition = res.headers.get('content-disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] || fallbackFilename;
  const blob = await res.blob();
  return { blob, filename };
}

export const api = {
  getAuthStatus: () => request<AuthStatus>('/api/auth/status'),
  login: (password: string) =>
    request<AuthStatus>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
  logout: () =>
    request<AuthStatus>('/api/auth/logout', {
      method: 'POST',
    }),

  getValets: () => request<{ valets: ValetPublicConfig[] }>('/api/valets'),
  getValetPreferences: (id: string) =>
    request<ValetPreferenceDetail>(
      `/api/valets/${encodeURIComponent(id)}/preferences`
    ),
  updateValetPreferences: (id: string, patch: UpdateValetPreferenceInput) =>
    request<{
      valet: ValetPublicConfig;
      preference: ValetPreference;
      primary_valet_id: string | null;
      primary_reassigned: boolean;
    }>(`/api/valets/${encodeURIComponent(id)}/preferences`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  resetValetPreferences: (id: string) =>
    request<{ valet: ValetPublicConfig; preference: ValetPreference }>(
      `/api/valets/${encodeURIComponent(id)}/preferences`,
      {
        method: 'DELETE',
      }
    ),

  getSettings: () => request<AppSettings>('/api/settings'),
  updateSettings: (patch: UpdateSettingsInput) =>
    request<AppSettings>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  testLlm: (llmMode?: LlmModelMode, llmModel?: string) =>
    request<{ ok: boolean; provider: string; model: string; message: string }>(
      '/api/settings/test-llm',
      {
        method: 'POST',
        ...(llmMode || llmModel
          ? {
              body: JSON.stringify({
                ...(llmMode ? { llm_mode: llmMode } : {}),
                ...(llmModel ? { llm_model: llmModel } : {}),
              }),
            }
          : {}),
      }
    ),

  searchLocations: (q: string) =>
    request<{ results: GeocodingResult[] }>(
      `/api/weather/search?q=${encodeURIComponent(q)}`
    ),
  getCurrentWeather: () =>
    request<{ weather: WeatherSnapshot }>('/api/weather/current'),

  listGarments: (params?: {
    category?: string;
    status?: string;
    condition?: string;
    silhouette?: string;
    flag?: string;
    q?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.category) sp.set('category', params.category);
    if (params?.status) sp.set('status', params.status);
    if (params?.condition) sp.set('condition', params.condition);
    if (params?.silhouette) sp.set('silhouette', params.silhouette);
    if (params?.flag) sp.set('flag', params.flag);
    if (params?.q) sp.set('q', params.q);
    const qs = sp.toString();
    return request<{ garments: Garment[] }>(
      `/api/garments${qs ? `?${qs}` : ''}`
    );
  },

  createGarment: (
    input: CreateGarmentInput,
    imageFiles?: File | File[] | null
  ) => {
    const files = Array.isArray(imageFiles)
      ? imageFiles
      : imageFiles
      ? [imageFiles]
      : [];
    if (files.length > 0) {
      const fd = new FormData();
      fd.set('data', JSON.stringify(input));
      for (const file of files) {
        fd.append('images', file);
      }
      return request<{ garment: Garment }>('/api/garments', {
        method: 'POST',
        body: fd,
      });
    }
    return request<{ garment: Garment }>('/api/garments', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateGarment: (id: string, patch: UpdateGarmentInput) =>
    request<{ garment: Garment }>(`/api/garments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  bulkUpdateGarments: (body: BulkUpdateGarmentsRequest) =>
    request<BulkUpdateGarmentsResponse>('/api/garments/bulk', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  uploadGarmentImage: (id: string, imageFile: File) => {
    const fd = new FormData();
    fd.set('image', imageFile);
    return request<{ garment: Garment }>(`/api/garments/${id}/image`, {
      method: 'POST',
      body: fd,
    });
  },

  addGarmentPhotos: (id: string, files: File[]) => {
    const fd = new FormData();
    for (const file of files) {
      fd.append('images', file);
    }
    return request<{ garment: Garment; added_photos: GarmentPhoto[] }>(
      `/api/garments/${encodeURIComponent(id)}/photos`,
      {
        method: 'POST',
        body: fd,
      }
    );
  },

  reorderGarmentPhotos: (id: string, photoIds: string[]) =>
    request<{ garment: Garment }>(
      `/api/garments/${encodeURIComponent(id)}/photos/reorder`,
      {
        method: 'PATCH',
        body: JSON.stringify({ photo_ids: photoIds }),
      }
    ),

  deleteGarmentPhoto: (id: string, photoId: string) =>
    request<{ garment: Garment }>(
      `/api/garments/${encodeURIComponent(id)}/photos/${encodeURIComponent(
        photoId
      )}`,
      {
        method: 'DELETE',
      }
    ),

  downloadGarmentPhoto: (
    id: string,
    photoId: string,
    format: 'jpg' | 'webp' = 'jpg'
  ) =>
    downloadBinary(
      `/api/garments/${encodeURIComponent(id)}/photos/${encodeURIComponent(
        photoId
      )}/download?format=${format}`,
      `garment-photo.${format}`
    ),

  downloadAllGarmentPhotos: (id: string, format: 'jpg' | 'webp' = 'jpg') =>
    downloadBinary(
      `/api/garments/${encodeURIComponent(id)}/photos/download-all?format=${format}`,
      'garment-photos.zip'
    ),

  deleteGarment: (id: string) =>
    request<{ deleted: boolean; id: string }>(`/api/garments/${id}`, {
      method: 'DELETE',
    }),

  bulkDeleteGarments: (ids: string[]) =>
    request<BulkDeleteGarmentsResponse>('/api/garments/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),

  importGarmentFromUrl: (body: ImportGarmentFromUrlRequest) =>
    request<ImportGarmentFromUrlResponse>('/api/garments/import-url', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  fetchRemoteImage: (body: FetchRemoteImageRequest) =>
    request<{ image: ScrapedImageAsset }>('/api/garments/fetch-image', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  draftGarmentDescription: (body: DraftGarmentDescriptionRequest) =>
    request<DraftGarmentDescriptionResponse>('/api/garments/draft-description', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  seedSampleWardrobe: () =>
    request<{ skipped: boolean; count: number; garments: Garment[] }>(
      '/api/garments/seed-sample',
      { method: 'POST' }
    ),

  reassignGarmentCategory: (from: string, to: string) =>
    request<{ updated_count: number }>('/api/garments/reassign-category', {
      method: 'POST',
      body: JSON.stringify({ from, to }),
    }),

  exportWardrobe: async (options?: {
    includePhotos?: boolean;
  }): Promise<{ blob: Blob; filename: string }> => {
    const includePhotos = options?.includePhotos ?? true;
    const ext = includePhotos ? 'zip' : 'json';
    return downloadBinary(
      `/api/wardrobe/export?photos=${includePhotos ? 'true' : 'false'}`,
      `tansu-wardrobe-backup-${new Date().toISOString().slice(0, 10)}.${ext}`
    );
  },

  importWardrobe: (body: WardrobeImportRequest) =>
    request<WardrobeImportResult>('/api/wardrobe/import', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  importWardrobeZip: (file: File, mode: WardrobeImportMode) => {
    const fd = new FormData();
    fd.set('mode', mode);
    fd.set('file', file);
    return request<WardrobeImportResult>('/api/wardrobe/import', {
      method: 'POST',
      body: fd,
    });
  },

  getDailyPull: (params?: {
    valetId?: string;
    occasion?: string;
    date?: string;
  }) => {
    const sp = new URLSearchParams();
    if (params?.valetId) sp.set('valetId', params.valetId);
    if (params?.occasion) sp.set('occasion', params.occasion);
    if (params?.date) sp.set('date', params.date);
    const qs = sp.toString();
    return request<DailyPullResponse>(
      `/api/daily-pull${qs ? `?${qs}` : ''}`
    );
  },

  generateDailyPull: (body: {
    valetId?: string;
    occasion?: string;
    date?: string;
    focusGarmentId?: string;
    llm_mode?: LlmModelMode;
    outfit_count?: OutfitCount;
    rain_exposure?: RainExposureLevel;
    day_window?: DayWindow;
    extra_note?: string;
  }) =>
    request<DailyPullResponse>('/api/daily-pull/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  selectDailyPullLook: (body: {
    valetId?: string;
    occasion: string;
    date?: string;
    recommendationId: string | null;
  }) =>
    request<{ selected_recommendation_id: string | null }>(
      '/api/daily-pull/select',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  getCareSummary: () => request<CareSummary>('/api/care/summary'),

  updateCareStatus: (body: {
    garmentIds?: string[];
    fromStatus?: GarmentCareStatus;
    toStatus: GarmentCareStatus;
  }) =>
    request<{ updated_count: number; summary: CareSummary }>('/api/care/status', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listChatSessions: (valetId?: string) => {
    const qs = valetId ? `?valet_id=${encodeURIComponent(valetId)}` : '';
    return request<{ sessions: ChatSession[] }>(`/api/chat/sessions${qs}`);
  },

  createChatSession: (body: {
    valet_id?: string;
    mode?: 'chat' | 'packing' | 'purchase_check';
    title?: string;
    llm_mode?: LlmModelMode;
    focus_garment_ids?: string[];
    outfit_context?: ChatOutfitContext;
  }) =>
    request<{ session: ChatSession }>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateChatSession: (
    id: string,
    patch: {
      title?: string;
      llm_mode?: LlmModelMode | null;
      focus_garment_ids?: string[];
    }
  ) =>
    request<{ session: ChatSession }>(`/api/chat/sessions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteChatSession: (id: string) =>
    request<{ deleted: boolean }>(`/api/chat/sessions/${id}`, {
      method: 'DELETE',
    }),

  getChatMessages: (sessionId: string) =>
    request<{ session: ChatSession; messages: ChatMessage[] }>(
      `/api/chat/sessions/${sessionId}/messages`
    ),

  sendChatMessage: (
    sessionId: string,
    content: string,
    valetId?: string,
    attachedGarmentIds?: string[],
    llmMode?: LlmModelMode,
    ignoredUrls?: string[]
  ) =>
    request<{
      session?: ChatSession;
      user_message: ChatMessage;
      assistant_message: ChatMessage;
      meta?: ChatReplyMeta;
    }>(`/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        valet_id: valetId,
        ...(llmMode ? { llm_mode: llmMode } : {}),
        ...(attachedGarmentIds && attachedGarmentIds.length > 0
          ? { attached_garment_ids: attachedGarmentIds }
          : {}),
        ...(ignoredUrls && ignoredUrls.length > 0
          ? { ignored_urls: ignoredUrls }
          : {}),
      }),
    }),

  sendChatMessageStream: async (
    sessionId: string,
    body: {
      content: string;
      valetId?: string;
      llmMode?: LlmModelMode;
      attachedGarmentIds?: string[];
      ignoredUrls?: string[];
      includePhotos?: boolean;
      reuseUserMessageId?: string;
    },
    options?: {
      signal?: AbortSignal;
      onStatus?: (event: ChatProgressEvent) => void;
      onPing?: (event: { elapsed_ms: number }) => void;
    }
  ): Promise<ChatStreamDonePayload> => {
    const startedAt = Date.now();
    const res = await fetch(`/api/chat/sessions/${sessionId}/messages/stream`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        content: body.content,
        valet_id: body.valetId,
        ...(body.llmMode ? { llm_mode: body.llmMode } : {}),
        ...(body.attachedGarmentIds && body.attachedGarmentIds.length > 0
          ? { attached_garment_ids: body.attachedGarmentIds }
          : {}),
        ...(body.ignoredUrls && body.ignoredUrls.length > 0
          ? { ignored_urls: body.ignoredUrls }
          : {}),
        ...(body.includePhotos !== undefined
          ? { include_photos: body.includePhotos }
          : {}),
        ...(body.reuseUserMessageId
          ? { reuse_user_message_id: body.reuseUserMessageId }
          : {}),
      }),
      signal: options?.signal,
    });

    if (!res.ok) {
      const elapsedMs = Date.now() - startedAt;
      const elapsedSec = Math.max(1, Math.round(elapsedMs / 1000));
      let msg = `Request failed (${res.status})`;
      const rawBody = await res.text().catch(() => '');
      let parsedJson = false;
      if (rawBody) {
        try {
          const errBody = JSON.parse(rawBody) as {
            error?: string;
            message?: string;
          };
          parsedJson = true;
          msg = errBody.error || errBody.message || msg;
        } catch {
          // Non-JSON proxy error page
        }
      }
      if (!parsedJson) {
        if (res.status === 502) {
          msg = `Bad gateway (502) after ${elapsedSec}s — check reverse proxy or retry`;
        } else if (res.status === 504) {
          msg = `Gateway timeout (504) after ${elapsedSec}s — reverse proxy closed the connection before the server finished.`;
        }
      }
      throw new ChatStreamError(msg, res.status, {
        elapsedMs,
        isProxyTimeout: res.status === 504,
      });
    }

    if (!res.body) {
      throw new ChatStreamError('Streaming response body unavailable', 502, {
        elapsedMs: Date.now() - startedAt,
      });
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let donePayload: ChatStreamDonePayload | null = null;

    const processEventBlock = (block: string) => {
      const lines = block.split('\n');
      let eventName = 'message';
      const dataLines: string[] = [];

      for (const line of lines) {
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }

      if (dataLines.length === 0) return;
      const rawData = dataLines.join('\n');

      let parsed: unknown;
      try {
        parsed = JSON.parse(rawData);
      } catch {
        return;
      }

      if (eventName === 'status') {
        options?.onStatus?.(parsed as ChatProgressEvent);
      } else if (eventName === 'ping') {
        options?.onPing?.(parsed as { elapsed_ms: number });
      } else if (eventName === 'done') {
        donePayload = parsed as ChatStreamDonePayload;
      } else if (eventName === 'error') {
        const errData = parsed as ChatStreamErrorPayload;
        throw new ChatStreamError(
          errData.error || 'Failed to generate reply',
          errData.status || 500,
          {
            stage: errData.stage,
            elapsedMs: errData.elapsed_ms,
            provider: errData.provider,
            model: errData.model,
            usedImages: errData.used_images,
            userMessage: errData.user_message,
            isProxyTimeout: errData.status === 504,
          }
        );
      }
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          buffer += decoder.decode();
          break;
        }
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');

        let sepIndex = buffer.indexOf('\n\n');
        while (sepIndex !== -1) {
          const block = buffer.slice(0, sepIndex);
          buffer = buffer.slice(sepIndex + 2);
          processEventBlock(block);
          sepIndex = buffer.indexOf('\n\n');
        }
      }

      const trailing = buffer.replace(/\r\n/g, '\n').trim();
      if (trailing) {
        processEventBlock(trailing);
      }
    } finally {
      reader.releaseLock();
    }

    if (!donePayload) {
      const elapsedMs = Date.now() - startedAt;
      throw new ChatStreamError(
        `Connection closed after ${Math.max(
          1,
          Math.round(elapsedMs / 1000)
        )}s before receiving a reply.`,
        504,
        {
          elapsedMs,
          isProxyTimeout: elapsedMs >= 15_000,
        }
      );
    }

    return donePayload;
  },

  generatePacking: (body: PackingRequest) =>
    request<PackingResponse>('/api/valet/packing', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  checkPurchase: (body: PurchaseCheckRequest) =>
    request<PurchaseCheckResponse>('/api/valet/purchase-check', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
};
