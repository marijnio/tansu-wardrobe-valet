import crypto from 'node:crypto';
import {
  AiRequestTraceSchema,
  CURRENCY_CODES,
  ChatOutfitContextSchema,
  DEFAULT_AI_EXCLUDED_CATEGORIES,
  GEMINI_NEON_THINKING_LEVELS,
  LLM_MODEL_MODES,
  MAX_GARMENT_PHOTOS,
  normalizeCareStatus,
  normalizeGarmentCategory,
  type AiRequestTrace,
  type AppSettings,
  type AvatarState,
  type BulkGarmentPatch,
  type BulkGarmentPerItemUpdate,
  type BulkUpdateGarmentsRequest,
  type ChatLinkedProduct,
  type ChatMessage,
  type ChatMode,
  type ChatSession,
  type ChatSuggestedOutfit,
  type CreateGarmentInput,
  type CurrencyCode,
  type CustomCategory,
  type DailyPullResponse,
  type Garment,
  type GarmentCareStatus,
  type GarmentCondition,
  type GarmentPhoto,
  type GeminiNeonThinkingLevel,
  type LlmModelMode,
  type OutfitRecommendation,
  type TempUnit,
  type UpdateGarmentInput,
  type UpdateSettingsInput,
  type ValetPreference,
  type WeatherSnapshot,
} from '@tansu/shared';
import { removeChatLinkImages } from '../services/uploads.js';
import { getDb } from './index.js';

type Row = Record<string, unknown>;

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapSettingsRow(row: Row): AppSettings {
  const rawCurrency = String(row.currency ?? 'EUR');
  const currency: CurrencyCode = (CURRENCY_CODES as readonly string[]).includes(
    rawCurrency
  )
    ? (rawCurrency as CurrencyCode)
    : 'EUR';

  const rawDefaultMode = String(row.llm_default_mode ?? 'default');
  const llm_default_mode: LlmModelMode = (
    LLM_MODEL_MODES as readonly string[]
  ).includes(rawDefaultMode)
    ? (rawDefaultMode as LlmModelMode)
    : 'default';

  const rawThinkingLevel = String(row.gemini_neon_thinking_level ?? 'medium');
  const gemini_neon_thinking_level: GeminiNeonThinkingLevel = (
    GEMINI_NEON_THINKING_LEVELS as readonly string[]
  ).includes(rawThinkingLevel)
    ? (rawThinkingLevel as GeminiNeonThinkingLevel)
    : 'medium';

  return {
    primary_valet_id: (row.primary_valet_id as string | null) ?? null,
    location_name: String(row.location_name ?? 'Tokyo, Japan'),
    latitude: Number(row.latitude ?? 35.6762),
    longitude: Number(row.longitude ?? 139.6503),
    temp_unit: (row.temp_unit === 'F' ? 'F' : 'C') as TempUnit,
    currency,
    onboarding_completed: Number(row.onboarding_completed) === 1,
    custom_occasions: safeJsonParse<string[]>(row.custom_occasions, []),
    custom_categories: safeJsonParse<CustomCategory[]>(row.custom_categories, []),
    hidden_categories: safeJsonParse<string[]>(row.hidden_categories, []),
    ai_excluded_categories: safeJsonParse<string[]>(
      row.ai_excluded_categories,
      [...DEFAULT_AI_EXCLUDED_CATEGORIES]
    ),
    llm_default_mode,
    llm_default_model: (row.llm_default_model as string | null) ?? null,
    gemini_neon_thinking_level,
    updated_at: String(row.updated_at),
  };
}

export function mapGarmentPhotoRow(row: Row): GarmentPhoto {
  const rawWidth =
    row.width !== null && row.width !== undefined ? Number(row.width) : null;
  const rawHeight =
    row.height !== null && row.height !== undefined ? Number(row.height) : null;
  const rawSize =
    row.size_bytes !== null && row.size_bytes !== undefined
      ? Number(row.size_bytes)
      : null;

  return {
    id: String(row.id),
    garment_id: String(row.garment_id),
    image_path: String(row.image_path),
    thumb_path: String(row.thumb_path),
    position: Number(row.position ?? 0),
    width:
      rawWidth !== null && Number.isFinite(rawWidth) && rawWidth > 0
        ? rawWidth
        : null,
    height:
      rawHeight !== null && Number.isFinite(rawHeight) && rawHeight > 0
        ? rawHeight
        : null,
    size_bytes:
      rawSize !== null && Number.isFinite(rawSize) && rawSize >= 0
        ? rawSize
        : null,
    created_at: String(row.created_at),
  };
}

function getPhotosMapForGarmentIds(
  garmentIds?: string[]
): Map<string, GarmentPhoto[]> {
  const map = new Map<string, GarmentPhoto[]>();
  if (garmentIds && garmentIds.length === 0) return map;

  const db = getDb();
  let rows: Row[];
  if (!garmentIds || garmentIds.length > 500) {
    rows = db
      .prepare(
        'SELECT * FROM garment_photos ORDER BY position ASC, created_at ASC'
      )
      .all() as Row[];
  } else {
    const uniqueIds = Array.from(new Set(garmentIds));
    const placeholders = uniqueIds.map(() => '?').join(', ');
    rows = db
      .prepare(
        `SELECT * FROM garment_photos WHERE garment_id IN (${placeholders}) ORDER BY position ASC, created_at ASC`
      )
      .all(...uniqueIds) as Row[];
  }

  for (const row of rows) {
    const photo = mapGarmentPhotoRow(row);
    const list = map.get(photo.garment_id);
    if (list) {
      list.push(photo);
    } else {
      map.set(photo.garment_id, [photo]);
    }
  }
  return map;
}

function syncGarmentCoverPhoto(
  db: ReturnType<typeof getDb>,
  garmentId: string,
  updatedAt = new Date().toISOString()
): void {
  const cover = db
    .prepare(
      `SELECT image_path, thumb_path
       FROM garment_photos
       WHERE garment_id = ?
       ORDER BY position ASC, created_at ASC
       LIMIT 1`
    )
    .get(garmentId) as
    | { image_path?: string; thumb_path?: string }
    | undefined;

  db.prepare(
    'UPDATE garments SET image_path = ?, thumb_path = ?, updated_at = ? WHERE id = ?'
  ).run(
    cover?.image_path ?? null,
    cover?.thumb_path ?? null,
    updatedAt,
    garmentId
  );
}

export function mapGarmentRow(
  row: Row,
  photos: GarmentPhoto[] = []
): Garment {
  const parsedPrice =
    row.purchase_price !== null && row.purchase_price !== undefined
      ? Number(row.purchase_price)
      : null;
  const cover = photos[0];

  return {
    id: String(row.id),
    name: String(row.name),
    brand: (row.brand as string | null) ?? null,
    category: normalizeGarmentCategory(String(row.category)),
    silhouette: row.silhouette as Garment['silhouette'],
    fabric: String(row.fabric),
    warmth: row.warmth as Garment['warmth'],
    weather_sensitive: Number(row.weather_sensitive) === 1,
    colors: safeJsonParse<string[]>(row.colors, []),
    size: (row.size as string | null) ?? null,
    store_url: (row.store_url as string | null) ?? null,
    purchase_date: (row.purchase_date as string | null) ?? null,
    purchase_price:
      parsedPrice !== null && Number.isFinite(parsedPrice) ? parsedPrice : null,
    condition: (row.condition as GarmentCondition | null) ?? null,
    image_path: cover?.image_path ?? ((row.image_path as string | null) ?? null),
    thumb_path: cover?.thumb_path ?? ((row.thumb_path as string | null) ?? null),
    photos,
    care_status: normalizeCareStatus(
      row.care_status as string | null | undefined,
      row.laundry_status as string | null | undefined
    ),
    notes: (row.notes as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    archived: Number(row.archived) === 1,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function getSettings(): AppSettings {
  const db = getDb();
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Row;
  return mapSettingsRow(row);
}

export function updateSettings(patch: UpdateSettingsInput): AppSettings {
  const db = getDb();
  const current = getSettings();
  const now = new Date().toISOString();

  const next: AppSettings = {
    ...current,
    ...patch,
    updated_at: now,
  };

  db.prepare(
    `UPDATE settings SET
      primary_valet_id = ?,
      location_name = ?,
      latitude = ?,
      longitude = ?,
      temp_unit = ?,
      currency = ?,
      onboarding_completed = ?,
      custom_occasions = ?,
      custom_categories = ?,
      hidden_categories = ?,
      ai_excluded_categories = ?,
      llm_default_mode = ?,
      llm_default_model = ?,
      gemini_neon_thinking_level = ?,
      updated_at = ?
    WHERE id = 1`
  ).run(
    next.primary_valet_id,
    next.location_name,
    next.latitude,
    next.longitude,
    next.temp_unit,
    next.currency,
    next.onboarding_completed ? 1 : 0,
    JSON.stringify(next.custom_occasions ?? []),
    JSON.stringify(next.custom_categories ?? []),
    JSON.stringify(next.hidden_categories ?? []),
    JSON.stringify(
      next.ai_excluded_categories ?? [...DEFAULT_AI_EXCLUDED_CATEGORIES]
    ),
    next.llm_default_mode ?? 'default',
    next.llm_default_model ?? null,
    next.gemini_neon_thinking_level ?? 'medium',
    now
  );

  return getSettings();
}

export function listGarments(options?: { includeArchived?: boolean }): Garment[] {
  const db = getDb();
  const sql = options?.includeArchived
    ? 'SELECT * FROM garments ORDER BY created_at DESC'
    : 'SELECT * FROM garments WHERE archived = 0 ORDER BY created_at DESC';
  const rows = db.prepare(sql).all() as Row[];
  const photosMap = getPhotosMapForGarmentIds();
  return rows.map((row) =>
    mapGarmentRow(row, photosMap.get(String(row.id)) ?? [])
  );
}

export function getGarmentById(id: string): Garment | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM garments WHERE id = ?').get(id) as
    | Row
    | undefined;
  if (!row) return null;
  const photosMap = getPhotosMapForGarmentIds([id]);
  return mapGarmentRow(row, photosMap.get(id) ?? []);
}

export function getGarmentsByIds(ids: string[]): Garment[] {
  if (ids.length === 0) return [];
  const db = getDb();
  const placeholders = ids.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT * FROM garments WHERE id IN (${placeholders})`)
    .all(...ids) as Row[];
  const photosMap = getPhotosMapForGarmentIds(ids);
  const byId = new Map(
    rows.map((r) => [
      String(r.id),
      mapGarmentRow(r, photosMap.get(String(r.id)) ?? []),
    ])
  );
  return ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
}

export interface NewGarmentPhotoInput {
  id?: string;
  image_path: string;
  thumb_path: string;
  width?: number | null;
  height?: number | null;
  size_bytes?: number | null;
  created_at?: string;
}

export function createGarment(
  input: CreateGarmentInput,
  extra?: {
    id?: string;
    image_path?: string | null;
    thumb_path?: string | null;
    width?: number | null;
    height?: number | null;
    size_bytes?: number | null;
    photos?: NewGarmentPhotoInput[];
    created_at?: string;
  }
): Garment {
  const db = getDb();
  const id = extra?.id ?? crypto.randomUUID();
  const now = extra?.created_at ?? new Date().toISOString();
  const careStatus = input.care_status ?? 'ready';

  const photoInputs: NewGarmentPhotoInput[] =
    extra?.photos && extra.photos.length > 0
      ? extra.photos.slice(0, MAX_GARMENT_PHOTOS)
      : extra?.image_path || extra?.thumb_path
      ? [
          {
            image_path: (extra.image_path ?? extra.thumb_path)!,
            thumb_path: (extra.thumb_path ?? extra.image_path)!,
            width: extra.width ?? null,
            height: extra.height ?? null,
            size_bytes: extra.size_bytes ?? null,
          },
        ]
      : [];

  const coverImagePath = photoInputs[0]?.image_path ?? null;
  const coverThumbPath = photoInputs[0]?.thumb_path ?? null;

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO garments (
        id, name, brand, category, silhouette, fabric, warmth, weather_sensitive,
        colors, size, store_url, purchase_date, purchase_price, condition,
        image_path, thumb_path, care_status, notes, description, archived,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      id,
      input.name,
      input.brand ?? null,
      normalizeGarmentCategory(input.category),
      input.silhouette,
      input.fabric,
      input.warmth,
      input.weather_sensitive ? 1 : 0,
      JSON.stringify(input.colors),
      input.size ?? null,
      input.store_url ?? null,
      input.purchase_date ?? null,
      input.purchase_price ?? null,
      input.condition ?? null,
      coverImagePath,
      coverThumbPath,
      careStatus,
      input.notes ?? null,
      input.description ?? null,
      now,
      now
    );

    if (photoInputs.length > 0) {
      const insertPhotoStmt = db.prepare(
        `INSERT INTO garment_photos (
          id, garment_id, image_path, thumb_path, position, width, height, size_bytes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      photoInputs.forEach((p, idx) => {
        insertPhotoStmt.run(
          p.id ?? crypto.randomUUID(),
          id,
          p.image_path,
          p.thumb_path,
          idx,
          p.width ?? null,
          p.height ?? null,
          p.size_bytes ?? null,
          p.created_at ?? now
        );
      });
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getGarmentById(id)!;
}

export function addGarmentPhotos(
  garmentId: string,
  savedPhotos: NewGarmentPhotoInput[]
): { garment: Garment; added: GarmentPhoto[] } | null {
  const existing = getGarmentById(garmentId);
  if (!existing) return null;
  if (savedPhotos.length === 0) {
    return { garment: existing, added: [] };
  }
  if (existing.photos.length + savedPhotos.length > MAX_GARMENT_PHOTOS) {
    throw new Error(`Garments can hold at most ${MAX_GARMENT_PHOTOS} photos`);
  }

  const db = getDb();
  const now = new Date().toISOString();
  const addedIds: string[] = [];

  db.exec('BEGIN');
  try {
    const insertPhotoStmt = db.prepare(
      `INSERT INTO garment_photos (
        id, garment_id, image_path, thumb_path, position, width, height, size_bytes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    savedPhotos.forEach((p, idx) => {
      const photoId = p.id ?? crypto.randomUUID();
      addedIds.push(photoId);
      insertPhotoStmt.run(
        photoId,
        garmentId,
        p.image_path,
        p.thumb_path,
        existing.photos.length + idx,
        p.width ?? null,
        p.height ?? null,
        p.size_bytes ?? null,
        p.created_at ?? now
      );
    });
    syncGarmentCoverPhoto(db, garmentId, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const updated = getGarmentById(garmentId)!;
  const addedSet = new Set(addedIds);
  return {
    garment: updated,
    added: updated.photos.filter((p) => addedSet.has(p.id)),
  };
}

export function replaceCoverGarmentPhoto(
  garmentId: string,
  savedPhoto: NewGarmentPhotoInput
): { garment: Garment; replacedPhoto: GarmentPhoto | null } | null {
  const existing = getGarmentById(garmentId);
  if (!existing) return null;

  const db = getDb();
  const now = new Date().toISOString();
  const replacedPhoto = existing.photos[0] ?? null;

  db.exec('BEGIN');
  try {
    if (replacedPhoto) {
      db.prepare('DELETE FROM garment_photos WHERE id = ?').run(replacedPhoto.id);
    }
    db.prepare(
      `INSERT INTO garment_photos (
        id, garment_id, image_path, thumb_path, position, width, height, size_bytes, created_at
      ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)`
    ).run(
      savedPhoto.id ?? crypto.randomUUID(),
      garmentId,
      savedPhoto.image_path,
      savedPhoto.thumb_path,
      savedPhoto.width ?? null,
      savedPhoto.height ?? null,
      savedPhoto.size_bytes ?? null,
      savedPhoto.created_at ?? now
    );
    syncGarmentCoverPhoto(db, garmentId, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    garment: getGarmentById(garmentId)!,
    replacedPhoto,
  };
}

export function reorderGarmentPhotos(
  garmentId: string,
  photoIds: string[]
): Garment | null {
  const existing = getGarmentById(garmentId);
  if (!existing) return null;

  const existingIds = new Set(existing.photos.map((p) => p.id));
  const uniqueRequested = new Set(photoIds);
  if (
    photoIds.length !== existing.photos.length ||
    uniqueRequested.size !== photoIds.length ||
    photoIds.some((id) => !existingIds.has(id))
  ) {
    throw new Error(
      'Photo order must include every photo on this garment exactly once'
    );
  }

  if (existing.photos.length === 0) {
    return existing;
  }

  const db = getDb();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    const updateStmt = db.prepare(
      'UPDATE garment_photos SET position = ? WHERE id = ? AND garment_id = ?'
    );
    photoIds.forEach((photoId, idx) => {
      updateStmt.run(idx, photoId, garmentId);
    });
    syncGarmentCoverPhoto(db, garmentId, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getGarmentById(garmentId)!;
}

export function deleteGarmentPhoto(
  garmentId: string,
  photoId: string
): { garment: Garment; deletedPhoto: GarmentPhoto | null } | null {
  const existing = getGarmentById(garmentId);
  if (!existing) return null;

  const target = existing.photos.find((p) => p.id === photoId) ?? null;
  if (!target) {
    return { garment: existing, deletedPhoto: null };
  }

  const remaining = existing.photos.filter((p) => p.id !== photoId);
  const db = getDb();
  const now = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM garment_photos WHERE id = ? AND garment_id = ?').run(
      photoId,
      garmentId
    );
    const updatePosStmt = db.prepare(
      'UPDATE garment_photos SET position = ? WHERE id = ? AND garment_id = ?'
    );
    remaining.forEach((p, idx) => {
      updatePosStmt.run(idx, p.id, garmentId);
    });
    syncGarmentCoverPhoto(db, garmentId, now);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    garment: getGarmentById(garmentId)!,
    deletedPhoto: target,
  };
}

export function updateGarment(
  id: string,
  patch: UpdateGarmentInput & {
    image_path?: string | null;
    thumb_path?: string | null;
  }
): Garment | null {
  const db = getDb();
  const existing = getGarmentById(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const next = {
    name: patch.name ?? existing.name,
    brand: patch.brand !== undefined ? patch.brand : existing.brand,
    category:
      patch.category !== undefined
        ? normalizeGarmentCategory(patch.category)
        : existing.category,
    silhouette: patch.silhouette ?? existing.silhouette,
    fabric: patch.fabric ?? existing.fabric,
    warmth: patch.warmth ?? existing.warmth,
    weather_sensitive:
      patch.weather_sensitive !== undefined
        ? patch.weather_sensitive
        : existing.weather_sensitive,
    colors: patch.colors ?? existing.colors,
    size: patch.size !== undefined ? patch.size : existing.size,
    store_url:
      patch.store_url !== undefined ? patch.store_url : existing.store_url,
    purchase_date:
      patch.purchase_date !== undefined
        ? patch.purchase_date
        : existing.purchase_date,
    purchase_price:
      patch.purchase_price !== undefined
        ? patch.purchase_price
        : existing.purchase_price,
    condition:
      patch.condition !== undefined ? patch.condition : existing.condition,
    image_path:
      patch.image_path !== undefined ? patch.image_path : existing.image_path,
    thumb_path:
      patch.thumb_path !== undefined ? patch.thumb_path : existing.thumb_path,
    care_status: patch.care_status ?? existing.care_status,
    notes: patch.notes !== undefined ? patch.notes : existing.notes,
    description:
      patch.description !== undefined ? patch.description : existing.description,
    archived: patch.archived !== undefined ? patch.archived : existing.archived,
  };

  db.prepare(
    `UPDATE garments SET
      name = ?, brand = ?, category = ?, silhouette = ?, fabric = ?, warmth = ?,
      weather_sensitive = ?, colors = ?, size = ?, store_url = ?,
      purchase_date = ?, purchase_price = ?, condition = ?,
      image_path = ?, thumb_path = ?, care_status = ?, notes = ?,
      description = ?, archived = ?, updated_at = ?
    WHERE id = ?`
  ).run(
    next.name,
    next.brand,
    next.category,
    next.silhouette,
    next.fabric,
    next.warmth,
    next.weather_sensitive ? 1 : 0,
    JSON.stringify(next.colors),
    next.size,
    next.store_url,
    next.purchase_date,
    next.purchase_price,
    next.condition,
    next.image_path,
    next.thumb_path,
    next.care_status,
    next.notes,
    next.description,
    next.archived ? 1 : 0,
    now,
    id
  );

  return getGarmentById(id);
}

export function bulkUpdateGarments(
  request: BulkUpdateGarmentsRequest
): { updated: Garment[]; undoUpdates: BulkGarmentPerItemUpdate[] } {
  const db = getDb();
  const now = new Date().toISOString();

  const entries: Array<{ id: string; patch: BulkGarmentPatch }> =
    'updates' in request
      ? request.updates
      : Array.from(new Set(request.ids)).map((id) => ({
          id,
          patch: request.patch,
        }));

  const updated: Garment[] = [];
  const undoUpdates: BulkGarmentPerItemUpdate[] = [];

  db.exec('BEGIN');
  try {
    const updateStmt = db.prepare(
      `UPDATE garments SET
        brand = ?, category = ?, silhouette = ?, warmth = ?, weather_sensitive = ?,
        size = ?, condition = ?, care_status = ?, updated_at = ?
      WHERE id = ?`
    );

    for (const { id, patch } of entries) {
      const existing = getGarmentById(id);
      if (!existing) continue;

      const undoPatch: BulkGarmentPatch = {};
      if (patch.condition !== undefined) {
        undoPatch.condition = existing.condition;
      }
      if (patch.care_status !== undefined) {
        undoPatch.care_status = existing.care_status;
      }
      if (patch.category !== undefined) {
        undoPatch.category = existing.category;
      }
      if (patch.silhouette !== undefined) {
        undoPatch.silhouette = existing.silhouette;
      }
      if (patch.warmth !== undefined) {
        undoPatch.warmth = existing.warmth;
      }
      if (patch.weather_sensitive !== undefined) {
        undoPatch.weather_sensitive = existing.weather_sensitive;
      }
      if (patch.brand !== undefined) {
        undoPatch.brand = existing.brand;
      }
      if (patch.size !== undefined) {
        undoPatch.size = existing.size;
      }

      const nextBrand = patch.brand !== undefined ? patch.brand : existing.brand;
      const nextCategory =
        patch.category !== undefined
          ? normalizeGarmentCategory(patch.category)
          : existing.category;
      const nextSilhouette = patch.silhouette ?? existing.silhouette;
      const nextWarmth = patch.warmth ?? existing.warmth;
      const nextWeatherSensitive =
        patch.weather_sensitive !== undefined
          ? patch.weather_sensitive
          : existing.weather_sensitive;
      const nextSize = patch.size !== undefined ? patch.size : existing.size;
      const nextCondition =
        patch.condition !== undefined ? patch.condition : existing.condition;
      const nextCareStatus = patch.care_status ?? existing.care_status;

      updateStmt.run(
        nextBrand,
        nextCategory,
        nextSilhouette,
        nextWarmth,
        nextWeatherSensitive ? 1 : 0,
        nextSize,
        nextCondition,
        nextCareStatus,
        now,
        id
      );

      const refreshed = getGarmentById(id);
      if (refreshed) {
        updated.push(refreshed);
        undoUpdates.push({ id, patch: undoPatch });
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { updated, undoUpdates };
}

export function reassignGarmentCategory(
  fromCategory: string,
  toCategory: string
): number {
  const db = getDb();
  const now = new Date().toISOString();
  const fromNorm = normalizeGarmentCategory(fromCategory);
  const toNorm = normalizeGarmentCategory(toCategory);
  const res = db
    .prepare(
      'UPDATE garments SET category = ?, updated_at = ? WHERE category = ? OR category = ?'
    )
    .run(toNorm, now, fromCategory, fromNorm);
  return Number(res.changes);
}

export function deleteGarment(id: string): Garment | null {
  const existing = getGarmentById(id);
  if (!existing) return null;
  const db = getDb();
  db.prepare('DELETE FROM garments WHERE id = ?').run(id);
  return existing;
}

export function bulkDeleteGarments(ids: string[]): Garment[] {
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length === 0) return [];
  const db = getDb();

  db.exec('BEGIN');
  try {
    const existing = getGarmentsByIds(uniqueIds);
    if (existing.length > 0) {
      const placeholders = uniqueIds.map(() => '?').join(', ');
      db.prepare(`DELETE FROM garments WHERE id IN (${placeholders})`).run(
        ...uniqueIds
      );
    }
    db.exec('COMMIT');
    return existing;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateGarmentsCareStatus(params: {
  garmentIds?: string[];
  fromStatus?: GarmentCareStatus;
  toStatus: GarmentCareStatus;
}): number {
  const db = getDb();
  const now = new Date().toISOString();

  if (params.garmentIds && params.garmentIds.length > 0) {
    const uniqueIds = Array.from(new Set(params.garmentIds));
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const res = db
      .prepare(
        `UPDATE garments SET
          care_status = ?,
          updated_at = ?
        WHERE id IN (${placeholders}) AND archived = 0`
      )
      .run(params.toStatus, now, ...uniqueIds);
    return Number(res.changes);
  }

  if (params.fromStatus) {
    const res = db
      .prepare(
        `UPDATE garments SET
          care_status = ?,
          updated_at = ?
        WHERE care_status = ? AND archived = 0`
      )
      .run(params.toStatus, now, params.fromStatus);
    return Number(res.changes);
  }

  return 0;
}

export function getCachedDailyPull(
  dateKey: string,
  valetId: string,
  occasion: string
): DailyPullResponse | null {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT * FROM daily_pulls WHERE date_key = ? AND valet_id = ? AND occasion = ?'
    )
    .get(dateKey, valetId, occasion) as Row | undefined;
  if (!row) return null;

  const parsedTraceRaw = safeJsonParse<unknown>(row.ai_trace, null);
  const parsedTrace = parsedTraceRaw
    ? AiRequestTraceSchema.safeParse(parsedTraceRaw)
    : null;
  const aiTrace = parsedTrace?.success ? parsedTrace.data : null;

  return {
    date_key: String(row.date_key),
    valet_id: String(row.valet_id),
    occasion: String(row.occasion),
    weather: safeJsonParse<WeatherSnapshot>(row.weather_snapshot, {} as WeatherSnapshot),
    recommendations: safeJsonParse<OutfitRecommendation[]>(
      row.recommendations,
      []
    ),
    source:
      row.source === 'llm' ? 'llm' : 'local_fallback',
    avatar_state: (row.avatar_state as AvatarState) || 'default',
    summary_line: String(row.summary_line ?? ''),
    llm_model: (row.llm_model as string | null) ?? null,
    ...(aiTrace ? { ai_trace: aiTrace } : {}),
    selected_recommendation_id:
      (row.selected_recommendation_id as string | null) ?? null,
    created_at: String(row.created_at),
  };
}

export function listCachedDailyPullOccasions(
  dateKey: string,
  valetId: string
): string[] {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT occasion FROM daily_pulls WHERE date_key = ? AND valet_id = ?'
    )
    .all(dateKey, valetId) as Row[];
  return rows.map((r) => String(r.occasion));
}

export function saveDailyPull(pull: DailyPullResponse): void {
  const db = getDb();
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO daily_pulls (
      id, date_key, valet_id, occasion, weather_snapshot, recommendations,
      source, avatar_state, summary_line, llm_model, ai_trace, selected_recommendation_id, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date_key, valet_id, occasion) DO UPDATE SET
      weather_snapshot = excluded.weather_snapshot,
      recommendations = excluded.recommendations,
      source = excluded.source,
      avatar_state = excluded.avatar_state,
      summary_line = excluded.summary_line,
      llm_model = excluded.llm_model,
      ai_trace = excluded.ai_trace,
      selected_recommendation_id = excluded.selected_recommendation_id,
      created_at = excluded.created_at`
  ).run(
    id,
    pull.date_key,
    pull.valet_id,
    pull.occasion,
    JSON.stringify(pull.weather),
    JSON.stringify(pull.recommendations),
    pull.source,
    pull.avatar_state,
    pull.summary_line,
    pull.llm_model ?? null,
    pull.ai_trace ? JSON.stringify(pull.ai_trace) : null,
    pull.selected_recommendation_id ?? null,
    pull.created_at
  );
}

export function setDailyPullSelectedRecommendation(
  dateKey: string,
  valetId: string,
  occasion: string,
  recommendationId: string | null
): boolean {
  const db = getDb();
  const res = db
    .prepare(
      `UPDATE daily_pulls
       SET selected_recommendation_id = ?
       WHERE date_key = ? AND valet_id = ? AND occasion = ?`
    )
    .run(recommendationId, dateKey, valetId, occasion);
  return Number(res.changes) > 0;
}

export function clearDailyPullsForToday(): void {
  const db = getDb();
  const todayKey = new Date().toISOString().slice(0, 10);
  db.prepare('DELETE FROM daily_pulls WHERE date_key = ?').run(todayKey);
}

export function clearDailyPullsForValet(valetId: string): void {
  const db = getDb();
  db.prepare('DELETE FROM daily_pulls WHERE valet_id = ?').run(valetId);
}

function mapValetPreferenceRow(row: Row): ValetPreference {
  return {
    valet_id: String(row.valet_id),
    direction_notes: String(row.direction_notes ?? ''),
    hidden: Number(row.hidden) === 1,
    updated_at: (row.updated_at as string | null) ?? null,
  };
}

export function listValetPreferences(): Map<string, ValetPreference> {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM valet_preferences').all() as Row[];
  const map = new Map<string, ValetPreference>();
  for (const row of rows) {
    const pref = mapValetPreferenceRow(row);
    map.set(pref.valet_id, pref);
  }
  return map;
}

export function getValetPreference(valetId: string): ValetPreference | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM valet_preferences WHERE valet_id = ?')
    .get(valetId) as Row | undefined;
  return row ? mapValetPreferenceRow(row) : null;
}

export function upsertValetPreference(
  valetId: string,
  values: { direction_notes: string; hidden: boolean }
): ValetPreference {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO valet_preferences (valet_id, direction_notes, hidden, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(valet_id) DO UPDATE SET
       direction_notes = excluded.direction_notes,
       hidden = excluded.hidden,
       updated_at = excluded.updated_at`
  ).run(valetId, values.direction_notes, values.hidden ? 1 : 0, now);
  return getValetPreference(valetId)!;
}

export function deleteValetPreference(valetId: string): boolean {
  const db = getDb();
  const res = db
    .prepare('DELETE FROM valet_preferences WHERE valet_id = ?')
    .run(valetId);
  return Number(res.changes) > 0;
}

export function pruneUnknownValetPreferences(validValetIds: string[]): number {
  if (validValetIds.length === 0) return 0;
  const db = getDb();
  const placeholders = validValetIds.map(() => '?').join(', ');
  const res = db
    .prepare(
      `DELETE FROM valet_preferences WHERE valet_id NOT IN (${placeholders})`
    )
    .run(...validValetIds);
  return Number(res.changes);
}

const CHAT_SESSION_SELECT = `
  SELECT
    cs.*,
    (SELECT COUNT(*) FROM chat_messages cm WHERE cm.session_id = cs.id) AS message_count,
    (
      SELECT cm.content
      FROM chat_messages cm
      WHERE cm.session_id = cs.id
      ORDER BY cm.created_at DESC
      LIMIT 1
    ) AS last_message_preview
  FROM chat_sessions cs
`;

interface StoredChatSuggestedOutfit {
  title: string;
  occasion: string;
  garment_ids: string[];
  briefing?: string;
}

interface StoredChatMessageData {
  referenced_garment_ids?: string[];
  attached_garment_ids?: string[];
  linked_products?: ChatLinkedProduct[];
  suggested_outfit?: StoredChatSuggestedOutfit | null;
  model?: string | null;
  ai_trace?: AiRequestTrace | null;
}

function dedupeStringIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function extractFocusGarmentIds(
  metadata: Record<string, unknown> | null
): string[] {
  if (!metadata) return [];
  return dedupeStringIds(metadata.focus_garment_ids);
}

function mapChatSessionRow(
  r: Row,
  garmentById: Map<string, Garment>
): ChatSession {
  let preview: string | null = null;
  if (typeof r.last_message_preview === 'string') {
    const collapsed = r.last_message_preview.replace(/\s+/g, ' ').trim();
    if (collapsed.length > 0) {
      preview =
        collapsed.length > 120
          ? `${collapsed.slice(0, 120).trimEnd()}…`
          : collapsed;
    }
  }

  const metadata = safeJsonParse<Record<string, unknown> | null>(
    r.metadata,
    null
  );
  const rawFocusIds = extractFocusGarmentIds(metadata);
  const focusGarments = rawFocusIds
    .map((id) => garmentById.get(id))
    .filter((g): g is Garment => Boolean(g));
  const focusGarmentIds = focusGarments.map((g) => g.id);

  const rawLlmMode = metadata?.llm_mode;
  const llmMode: LlmModelMode | null =
    rawLlmMode === 'gemini_neon' || rawLlmMode === 'default'
      ? rawLlmMode
      : null;

  const parsedOutfitContext = metadata?.outfit_context
    ? ChatOutfitContextSchema.safeParse(metadata.outfit_context)
    : null;
  const outfitContext = parsedOutfitContext?.success
    ? parsedOutfitContext.data
    : null;

  return {
    id: String(r.id),
    valet_id: String(r.valet_id),
    mode: r.mode as ChatMode,
    title: String(r.title),
    metadata,
    llm_mode: llmMode,
    focus_garment_ids: focusGarmentIds,
    focus_garments: focusGarments,
    outfit_context: outfitContext,
    created_at: String(r.created_at),
    updated_at: String(r.updated_at),
    message_count: Number(r.message_count ?? 0),
    last_message_preview: preview,
  };
}

function hydrateChatSessions(rows: Row[]): ChatSession[] {
  if (rows.length === 0) return [];
  const allFocusIds = new Set<string>();
  for (const r of rows) {
    const metadata = safeJsonParse<Record<string, unknown> | null>(
      r.metadata,
      null
    );
    for (const id of extractFocusGarmentIds(metadata)) {
      allFocusIds.add(id);
    }
  }
  const garments =
    allFocusIds.size > 0 ? getGarmentsByIds(Array.from(allFocusIds)) : [];
  const garmentById = new Map(garments.map((g) => [g.id, g]));
  return rows.map((r) => mapChatSessionRow(r, garmentById));
}

export function listChatSessions(limit = 100, valetId?: string): ChatSession[] {
  const db = getDb();
  const rows = valetId
    ? (db
        .prepare(
          `${CHAT_SESSION_SELECT} WHERE cs.valet_id = ? ORDER BY cs.updated_at DESC LIMIT ?`
        )
        .all(valetId, limit) as Row[])
    : (db
        .prepare(`${CHAT_SESSION_SELECT} ORDER BY cs.updated_at DESC LIMIT ?`)
        .all(limit) as Row[]);
  return hydrateChatSessions(rows);
}

export function getChatSession(id: string): ChatSession | null {
  const db = getDb();
  const r = db
    .prepare(`${CHAT_SESSION_SELECT} WHERE cs.id = ?`)
    .get(id) as Row | undefined;
  return r ? hydrateChatSessions([r])[0] ?? null : null;
}

export function createChatSession(params: {
  valet_id: string;
  mode?: ChatMode;
  title?: string;
  metadata?: Record<string, unknown> | null;
}): ChatSession {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const mode = params.mode ?? 'chat';
  const title = params.title ?? 'New chat';

  db.prepare(
    `INSERT INTO chat_sessions (id, valet_id, mode, title, metadata, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.valet_id,
    mode,
    title,
    params.metadata ? JSON.stringify(params.metadata) : null,
    now,
    now
  );

  return getChatSession(id)!;
}

export function updateChatSession(
  id: string,
  patch: { title?: string; metadata?: Record<string, unknown> | null }
): ChatSession | null {
  const db = getDb();
  const setClauses: string[] = [];
  const values: Array<string | null> = [];

  if (patch.title !== undefined) {
    setClauses.push('title = ?');
    values.push(patch.title);
  }
  if (patch.metadata !== undefined) {
    setClauses.push('metadata = ?');
    values.push(patch.metadata ? JSON.stringify(patch.metadata) : null);
  }

  if (setClauses.length === 0) {
    return getChatSession(id);
  }

  values.push(id);
  const res = db
    .prepare(`UPDATE chat_sessions SET ${setClauses.join(', ')} WHERE id = ?`)
    .run(...values);
  if (Number(res.changes) === 0) return null;
  return getChatSession(id);
}

function sanitizeLinkedProducts(raw: unknown): ChatLinkedProduct[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ChatLinkedProduct =>
      Boolean(
        item &&
          typeof item === 'object' &&
          typeof (item as { url?: unknown }).url === 'string' &&
          (item as { url: string }).url.trim().length > 0 &&
          typeof (item as { hostname?: unknown }).hostname === 'string' &&
          ((item as { status?: unknown }).status === 'ok' ||
            (item as { status?: unknown }).status === 'blocked' ||
            (item as { status?: unknown }).status === 'failed')
      )
  );
}

export function deleteChatSession(id: string): boolean {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT structured_data FROM chat_messages WHERE session_id = ? AND structured_data IS NOT NULL'
    )
    .all(id) as Row[];

  const linkImagePaths: Array<string | null | undefined> = [];
  for (const r of rows) {
    const structured = safeJsonParse<StoredChatMessageData | null>(
      r.structured_data,
      null
    );
    if (!structured?.linked_products) continue;
    for (const product of sanitizeLinkedProducts(structured.linked_products)) {
      if (product.image_path) {
        linkImagePaths.push(product.image_path);
      }
    }
  }

  const res = db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(id);
  const deleted = Number(res.changes) > 0;
  if (deleted && linkImagePaths.length > 0) {
    removeChatLinkImages(linkImagePaths);
  }
  return deleted;
}

function hydrateStructuredChatMessage(
  structured: StoredChatMessageData | null,
  garmentById: Map<string, Garment>
): {
  attached_garment_ids: string[];
  attached_garments: Garment[];
  referenced_garment_ids: string[];
  referenced_garments: Garment[];
  linked_products?: ChatLinkedProduct[];
  suggested_outfit: ChatSuggestedOutfit | null;
  model: string | null;
  ai_trace?: AiRequestTrace | null;
} {
  const rawAttachedIds = dedupeStringIds(structured?.attached_garment_ids);
  const attachedGarments = rawAttachedIds
    .map((id) => garmentById.get(id))
    .filter((g): g is Garment => Boolean(g));
  const attachedIds = attachedGarments.map((g) => g.id);

  const rawRefIds = dedupeStringIds(structured?.referenced_garment_ids);
  const referencedGarments = rawRefIds
    .map((id) => garmentById.get(id))
    .filter((g): g is Garment => Boolean(g));
  const refIds = referencedGarments.map((g) => g.id);

  const linkedProducts = sanitizeLinkedProducts(structured?.linked_products);

  let suggestedOutfit: ChatSuggestedOutfit | null = null;
  const rawOutfit = structured?.suggested_outfit;
  if (rawOutfit && typeof rawOutfit === 'object') {
    const outfitIds = dedupeStringIds(rawOutfit.garment_ids);
    const outfitGarments = outfitIds
      .map((id) => garmentById.get(id))
      .filter((g): g is Garment => Boolean(g));
    if (outfitGarments.length >= 2 && typeof rawOutfit.title === 'string' && rawOutfit.title.trim()) {
      suggestedOutfit = {
        title: rawOutfit.title.trim(),
        occasion:
          typeof rawOutfit.occasion === 'string' && rawOutfit.occasion.trim()
            ? rawOutfit.occasion.trim()
            : 'Everyday',
        garment_ids: outfitGarments.map((g) => g.id),
        garments: outfitGarments,
        ...(typeof rawOutfit.briefing === 'string' && rawOutfit.briefing.trim()
          ? { briefing: rawOutfit.briefing.trim() }
          : {}),
      };
    }
  }

  const model =
    typeof structured?.model === 'string' && structured.model.trim()
      ? structured.model.trim()
      : null;

  const parsedTrace = structured?.ai_trace
    ? AiRequestTraceSchema.safeParse(structured.ai_trace)
    : null;
  const aiTrace = parsedTrace?.success ? parsedTrace.data : null;

  return {
    attached_garment_ids: attachedIds,
    attached_garments: attachedGarments,
    referenced_garment_ids: refIds,
    referenced_garments: referencedGarments,
    ...(linkedProducts.length > 0 ? { linked_products: linkedProducts } : {}),
    suggested_outfit: suggestedOutfit,
    model,
    ...(aiTrace ? { ai_trace: aiTrace } : {}),
  };
}

export function listChatMessages(sessionId: string): ChatMessage[] {
  const db = getDb();
  const rows = db
    .prepare(
      'SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC'
    )
    .all(sessionId) as Row[];
  if (rows.length === 0) return [];

  const parsedByRow = rows.map((r) =>
    safeJsonParse<StoredChatMessageData | null>(r.structured_data, null)
  );
  const allIds = new Set<string>();
  for (const s of parsedByRow) {
    if (!s) continue;
    for (const id of dedupeStringIds(s.attached_garment_ids)) allIds.add(id);
    for (const id of dedupeStringIds(s.referenced_garment_ids)) allIds.add(id);
    if (s.suggested_outfit) {
      for (const id of dedupeStringIds(s.suggested_outfit.garment_ids)) {
        allIds.add(id);
      }
    }
  }

  const garments =
    allIds.size > 0 ? getGarmentsByIds(Array.from(allIds)) : [];
  const garmentById = new Map(garments.map((g) => [g.id, g]));

  return rows.map((r, idx) => {
    const hydrated = hydrateStructuredChatMessage(
      parsedByRow[idx] ?? null,
      garmentById
    );
    return {
      id: String(r.id),
      session_id: String(r.session_id),
      role: r.role as 'user' | 'assistant',
      content: String(r.content),
      ...hydrated,
      avatar_state: (r.avatar_state as AvatarState | null) ?? null,
      created_at: String(r.created_at),
    };
  });
}

export function addChatMessage(params: {
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  attachedGarmentIds?: string[];
  referencedGarmentIds?: string[];
  linkedProducts?: ChatLinkedProduct[];
  suggestedOutfit?: StoredChatSuggestedOutfit | null;
  avatarState?: AvatarState | null;
  model?: string | null;
  aiTrace?: AiRequestTrace | null;
}): ChatMessage {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const attachedIds = dedupeStringIds(params.attachedGarmentIds);
  const refIds = dedupeStringIds(params.referencedGarmentIds);
  const outfitIds = params.suggestedOutfit
    ? dedupeStringIds(params.suggestedOutfit.garment_ids)
    : [];
  const linkedProducts = sanitizeLinkedProducts(params.linkedProducts);

  const structuredObj: StoredChatMessageData = {};
  if (attachedIds.length > 0) {
    structuredObj.attached_garment_ids = attachedIds;
  }
  if (refIds.length > 0) {
    structuredObj.referenced_garment_ids = refIds;
  }
  if (linkedProducts.length > 0) {
    structuredObj.linked_products = linkedProducts;
  }
  if (params.suggestedOutfit && outfitIds.length >= 2) {
    structuredObj.suggested_outfit = {
      title: params.suggestedOutfit.title,
      occasion: params.suggestedOutfit.occasion || 'Everyday',
      garment_ids: outfitIds,
      ...(params.suggestedOutfit.briefing
        ? { briefing: params.suggestedOutfit.briefing }
        : {}),
    };
  }
  if (params.model?.trim()) {
    structuredObj.model = params.model.trim();
  }
  if (params.aiTrace) {
    structuredObj.ai_trace = params.aiTrace;
  }

  const structured =
    Object.keys(structuredObj).length > 0 ? JSON.stringify(structuredObj) : null;

  db.prepare(
    `INSERT INTO chat_messages (id, session_id, role, content, structured_data, avatar_state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.sessionId,
    params.role,
    params.content,
    structured,
    params.avatarState ?? null,
    now
  );

  db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(
    now,
    params.sessionId
  );

  const allIds = new Set<string>([...attachedIds, ...refIds, ...outfitIds]);
  const garments =
    allIds.size > 0 ? getGarmentsByIds(Array.from(allIds)) : [];
  const garmentById = new Map(garments.map((g) => [g.id, g]));
  const hydrated = hydrateStructuredChatMessage(
    Object.keys(structuredObj).length > 0 ? structuredObj : null,
    garmentById
  );

  return {
    id,
    session_id: params.sessionId,
    role: params.role,
    content: params.content,
    ...hydrated,
    avatar_state: params.avatarState ?? null,
    created_at: now,
  };
}

export function updateChatMessageLinkedProducts(
  messageId: string,
  linkedProducts: ChatLinkedProduct[]
): ChatMessage | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM chat_messages WHERE id = ?')
    .get(messageId) as Row | undefined;
  if (!row) return null;

  const existingStructured = safeJsonParse<StoredChatMessageData>(
    row.structured_data,
    {}
  );
  const sanitized = sanitizeLinkedProducts(linkedProducts);
  const nextStructured: StoredChatMessageData = { ...existingStructured };
  if (sanitized.length > 0) {
    nextStructured.linked_products = sanitized;
  } else {
    delete nextStructured.linked_products;
  }

  const serialized =
    Object.keys(nextStructured).length > 0
      ? JSON.stringify(nextStructured)
      : null;

  db.prepare('UPDATE chat_messages SET structured_data = ? WHERE id = ?').run(
    serialized,
    messageId
  );

  const allIds = new Set<string>([
    ...dedupeStringIds(nextStructured.attached_garment_ids),
    ...dedupeStringIds(nextStructured.referenced_garment_ids),
    ...dedupeStringIds(nextStructured.suggested_outfit?.garment_ids),
  ]);
  const garments =
    allIds.size > 0 ? getGarmentsByIds(Array.from(allIds)) : [];
  const garmentById = new Map(garments.map((g) => [g.id, g]));
  const hydrated = hydrateStructuredChatMessage(
    Object.keys(nextStructured).length > 0 ? nextStructured : null,
    garmentById
  );

  return {
    id: String(row.id),
    session_id: String(row.session_id),
    role: row.role as 'user' | 'assistant',
    content: String(row.content),
    ...hydrated,
    avatar_state: (row.avatar_state as AvatarState | null) ?? null,
    created_at: String(row.created_at),
  };
}
