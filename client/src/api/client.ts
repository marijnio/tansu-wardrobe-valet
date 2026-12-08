import type {
  AppSettings,
  AuthStatus,
  BulkDeleteGarmentsResponse,
  BulkUpdateGarmentsRequest,
  BulkUpdateGarmentsResponse,
  CareSummary,
  ChatMessage,
  ChatSession,
  CreateGarmentInput,
  DailyPullResponse,
  DraftGarmentDescriptionRequest,
  DraftGarmentDescriptionResponse,
  FetchRemoteImageRequest,
  Garment,
  GeocodingResult,
  ImportGarmentFromUrlRequest,
  ImportGarmentFromUrlResponse,
  OutfitLog,
  PackingRequest,
  PackingResponse,
  PurchaseCheckRequest,
  PurchaseCheckResponse,
  ScrapedImageAsset,
  UpdateGarmentInput,
  UpdateSettingsInput,
  UpdateValetPreferenceInput,
  ValetPreference,
  ValetPreferenceDetail,
  ValetPublicConfig,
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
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
        msg = 'Bad gateway (502) — check reverse proxy or retry';
      } else if (res.status === 504) {
        msg = 'Gateway timeout (504) — request took too long, retry';
      }
    }
    throw new ApiError(msg, res.status, { code, canPasteText });
  }

  return res.json() as Promise<T>;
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
  testLlm: () =>
    request<{ ok: boolean; provider: string; model: string; message: string }>(
      '/api/settings/test-llm',
      { method: 'POST' }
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

  createGarment: (input: CreateGarmentInput, imageFile?: File | null) => {
    if (imageFile) {
      const fd = new FormData();
      fd.set('data', JSON.stringify(input));
      fd.set('image', imageFile);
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
    const res = await fetch(
      `/api/wardrobe/export?photos=${includePhotos ? 'true' : 'false'}`,
      {
        credentials: 'same-origin',
      }
    );
    if (!res.ok) {
      let msg = `Export failed (${res.status})`;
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
    const filename =
      match?.[1] ||
      `tansu-wardrobe-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = await res.blob();
    return { blob, filename };
  },

  importWardrobe: (body: WardrobeImportRequest) =>
    request<WardrobeImportResult>('/api/wardrobe/import', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getDailyPull: (params?: { valetId?: string; occasion?: string }) => {
    const sp = new URLSearchParams();
    if (params?.valetId) sp.set('valetId', params.valetId);
    if (params?.occasion) sp.set('occasion', params.occasion);
    const qs = sp.toString();
    return request<DailyPullResponse>(
      `/api/daily-pull${qs ? `?${qs}` : ''}`
    );
  },

  generateDailyPull: (body: {
    valetId?: string;
    occasion?: string;
    focusGarmentId?: string;
  }) =>
    request<DailyPullResponse>('/api/daily-pull/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  wearOutfit: (body: {
    garmentIds: string[];
    valetId?: string;
    occasion: string;
    briefing?: string | null;
  }) =>
    request<{ log: OutfitLog }>('/api/outfits/wear', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  getCareSummary: () => request<CareSummary>('/api/care/summary'),

  washLaundry: (body: { garmentIds?: string[]; all?: boolean }) =>
    request<{ updated_count: number; summary: CareSummary }>(
      '/api/care/laundry/wash',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    ),

  listChatSessions: (valetId?: string) => {
    const qs = valetId ? `?valet_id=${encodeURIComponent(valetId)}` : '';
    return request<{ sessions: ChatSession[] }>(`/api/chat/sessions${qs}`);
  },

  createChatSession: (body: {
    valet_id?: string;
    mode?: 'chat' | 'packing' | 'purchase_check';
    title?: string;
    focus_garment_ids?: string[];
  }) =>
    request<{ session: ChatSession }>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateChatSession: (
    id: string,
    patch: { title?: string; focus_garment_ids?: string[] }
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
    attachedGarmentIds?: string[]
  ) =>
    request<{
      session?: ChatSession;
      user_message: ChatMessage;
      assistant_message: ChatMessage;
    }>(`/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        valet_id: valetId,
        ...(attachedGarmentIds && attachedGarmentIds.length > 0
          ? { attached_garment_ids: attachedGarmentIds }
          : {}),
      }),
    }),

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
