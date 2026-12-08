import crypto from 'node:crypto';
import {
  CURRENCY_CODES,
  normalizeGarmentCategory,
  type AppSettings,
  type AvatarState,
  type BackupOutfitLog,
  type BulkGarmentPatch,
  type BulkGarmentPerItemUpdate,
  type BulkUpdateGarmentsRequest,
  type ChatMessage,
  type ChatMode,
  type ChatSession,
  type ChatSuggestedOutfit,
  type CreateGarmentInput,
  type CurrencyCode,
  type CustomCategory,
  type DailyPullResponse,
  type Garment,
  type GarmentCondition,
  type OutfitLog,
  type OutfitRecommendation,
  type TempUnit,
  type UpdateGarmentInput,
  type UpdateSettingsInput,
  type ValetPreference,
  type WeatherSnapshot,
} from '@tansu/shared';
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

  return {
    primary_valet_id: (row.primary_valet_id as string | null) ?? null,
    location_name: String(row.location_name ?? 'Tokyo, Japan'),
    latitude: Number(row.latitude ?? 35.6762),
    longitude: Number(row.longitude ?? 139.6503),
    temp_unit: (row.temp_unit === 'F' ? 'F' : 'C') as TempUnit,
    currency,
    overworn_days_window: Number(row.overworn_days_window ?? 7),
    overworn_threshold: Number(row.overworn_threshold ?? 3),
    dust_collector_days: Number(row.dust_collector_days ?? 30),
    onboarding_completed: Number(row.onboarding_completed) === 1,
    custom_occasions: safeJsonParse<string[]>(row.custom_occasions, []),
    custom_categories: safeJsonParse<CustomCategory[]>(row.custom_categories, []),
    hidden_categories: safeJsonParse<string[]>(row.hidden_categories, []),
    updated_at: String(row.updated_at),
  };
}

export function mapGarmentRow(row: Row): Garment {
  const parsedPrice =
    row.purchase_price !== null && row.purchase_price !== undefined
      ? Number(row.purchase_price)
      : null;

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
    image_path: (row.image_path as string | null) ?? null,
    thumb_path: (row.thumb_path as string | null) ?? null,
    wear_count: Number(row.wear_count ?? 0),
    wears_since_wash:
      row.wears_since_wash !== null && row.wears_since_wash !== undefined
        ? Number(row.wears_since_wash)
        : null,
    max_wears_before_wash: Number(row.max_wears_before_wash ?? 3),
    laundry_status: (row.laundry_status as Garment['laundry_status']) ?? null,
    last_worn_at: (row.last_worn_at as string | null) ?? null,
    last_washed_at: (row.last_washed_at as string | null) ?? null,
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
      overworn_days_window = ?,
      overworn_threshold = ?,
      dust_collector_days = ?,
      onboarding_completed = ?,
      custom_occasions = ?,
      custom_categories = ?,
      hidden_categories = ?,
      updated_at = ?
    WHERE id = 1`
  ).run(
    next.primary_valet_id,
    next.location_name,
    next.latitude,
    next.longitude,
    next.temp_unit,
    next.currency,
    next.overworn_days_window,
    next.overworn_threshold,
    next.dust_collector_days,
    next.onboarding_completed ? 1 : 0,
    JSON.stringify(next.custom_occasions ?? []),
    JSON.stringify(next.custom_categories ?? []),
    JSON.stringify(next.hidden_categories ?? []),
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
  return rows.map(mapGarmentRow);
}

export function getGarmentById(id: string): Garment | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM garments WHERE id = ?').get(id) as
    | Row
    | undefined;
  return row ? mapGarmentRow(row) : null;
}

export function getGarmentsByIds(ids: string[]): Garment[] {
  if (ids.length === 0) return [];
  const db = getDb();
  const placeholders = ids.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT * FROM garments WHERE id IN (${placeholders})`)
    .all(...ids) as Row[];
  const byId = new Map(rows.map((r) => [String(r.id), mapGarmentRow(r)]));
  return ids.map((id) => byId.get(id)).filter((g): g is Garment => Boolean(g));
}

export function createGarment(
  input: CreateGarmentInput,
  extra?: {
    id?: string;
    image_path?: string | null;
    thumb_path?: string | null;
    wear_count?: number;
    wears_since_wash?: number | null;
    last_worn_at?: string | null;
    last_washed_at?: string | null;
    created_at?: string;
  }
): Garment {
  const db = getDb();
  const id = extra?.id ?? crypto.randomUUID();
  const now = extra?.created_at ?? new Date().toISOString();
  const laundryStatus = input.laundry_status ?? null;
  const wearsSinceWash =
    extra?.wears_since_wash !== undefined
      ? extra.wears_since_wash
      : input.wears_since_wash !== undefined
      ? input.wears_since_wash
      : laundryStatus === 'clean'
      ? 0
      : null;

  db.prepare(
    `INSERT INTO garments (
      id, name, brand, category, silhouette, fabric, warmth, weather_sensitive,
      colors, size, store_url, purchase_date, purchase_price, condition,
      image_path, thumb_path, wear_count, wears_since_wash,
      max_wears_before_wash, laundry_status, last_worn_at, last_washed_at,
      notes, description, archived, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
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
    extra?.image_path ?? null,
    extra?.thumb_path ?? null,
    extra?.wear_count ?? input.wear_count ?? 0,
    wearsSinceWash,
    input.max_wears_before_wash,
    laundryStatus,
    extra?.last_worn_at ?? null,
    extra?.last_washed_at ?? null,
    input.notes ?? null,
    input.description ?? null,
    now,
    now
  );

  return getGarmentById(id)!;
}

export function updateGarment(
  id: string,
  patch: UpdateGarmentInput & {
    image_path?: string | null;
    thumb_path?: string | null;
    last_worn_at?: string | null;
    last_washed_at?: string | null;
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
    wear_count: patch.wear_count ?? existing.wear_count,
    wears_since_wash:
      patch.wears_since_wash !== undefined
        ? patch.wears_since_wash
        : existing.wears_since_wash,
    max_wears_before_wash:
      patch.max_wears_before_wash ?? existing.max_wears_before_wash,
    laundry_status:
      patch.laundry_status !== undefined
        ? patch.laundry_status
        : existing.laundry_status,
    last_worn_at:
      patch.last_worn_at !== undefined
        ? patch.last_worn_at
        : existing.last_worn_at,
    last_washed_at:
      patch.last_washed_at !== undefined
        ? patch.last_washed_at
        : existing.last_washed_at,
    notes: patch.notes !== undefined ? patch.notes : existing.notes,
    description:
      patch.description !== undefined ? patch.description : existing.description,
    archived: patch.archived !== undefined ? patch.archived : existing.archived,
  };

  if (
    patch.wear_count === 0 &&
    existing.wear_count !== 0 &&
    patch.last_worn_at === undefined
  ) {
    next.last_worn_at = null;
  }

  // If user marks clean manually, reset wears_since_wash (unless explicitly provided) and set last_washed_at (unless explicitly provided)
  if (
    patch.laundry_status === 'clean' &&
    existing.laundry_status !== 'clean'
  ) {
    if (patch.wears_since_wash === undefined) {
      next.wears_since_wash = 0;
    }
    if (patch.last_washed_at === undefined) {
      next.last_washed_at = now;
    }
  } else if (
    patch.laundry_status === null &&
    patch.wears_since_wash === undefined
  ) {
    next.wears_since_wash = null;
  }

  db.prepare(
    `UPDATE garments SET
      name = ?, brand = ?, category = ?, silhouette = ?, fabric = ?, warmth = ?,
      weather_sensitive = ?, colors = ?, size = ?, store_url = ?,
      purchase_date = ?, purchase_price = ?, condition = ?,
      image_path = ?, thumb_path = ?,
      wear_count = ?, wears_since_wash = ?, max_wears_before_wash = ?,
      laundry_status = ?, last_worn_at = ?, last_washed_at = ?, notes = ?,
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
    next.wear_count,
    next.wears_since_wash,
    next.max_wears_before_wash,
    next.laundry_status,
    next.last_worn_at,
    next.last_washed_at,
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
        size = ?, condition = ?, wear_count = ?, wears_since_wash = ?,
        max_wears_before_wash = ?, laundry_status = ?, last_worn_at = ?,
        last_washed_at = ?, updated_at = ?
      WHERE id = ?`
    );

    for (const { id, patch } of entries) {
      const existing = getGarmentById(id);
      if (!existing) continue;

      const undoPatch: BulkGarmentPatch = {};
      if (patch.condition !== undefined) {
        undoPatch.condition = existing.condition;
      }
      if (patch.laundry_status !== undefined) {
        undoPatch.laundry_status = existing.laundry_status;
        undoPatch.wears_since_wash = existing.wears_since_wash;
        undoPatch.last_washed_at = existing.last_washed_at;
      }
      if (patch.wears_since_wash !== undefined) {
        undoPatch.wears_since_wash = existing.wears_since_wash;
      }
      if (patch.max_wears_before_wash !== undefined) {
        undoPatch.max_wears_before_wash = existing.max_wears_before_wash;
      }
      if (patch.wear_count !== undefined || patch.wear_count_delta !== undefined) {
        undoPatch.wear_count = existing.wear_count;
        undoPatch.last_worn_at = existing.last_worn_at;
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
      if (patch.last_worn_at !== undefined) {
        undoPatch.last_worn_at = existing.last_worn_at;
      }
      if (patch.last_washed_at !== undefined) {
        undoPatch.last_washed_at = existing.last_washed_at;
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

      const nextWearCount =
        patch.wear_count !== undefined
          ? patch.wear_count
          : patch.wear_count_delta !== undefined
          ? Math.max(0, existing.wear_count + patch.wear_count_delta)
          : existing.wear_count;

      const nextLastWornAt =
        patch.last_worn_at !== undefined
          ? patch.last_worn_at
          : (patch.wear_count !== undefined ||
              patch.wear_count_delta !== undefined) &&
            nextWearCount === 0
          ? null
          : existing.last_worn_at;

      const nextMaxWears =
        patch.max_wears_before_wash ?? existing.max_wears_before_wash;

      const nextLaundryStatus =
        patch.laundry_status !== undefined
          ? patch.laundry_status
          : existing.laundry_status;

      let nextWearsSinceWash =
        patch.wears_since_wash !== undefined
          ? patch.wears_since_wash
          : existing.wears_since_wash;
      let nextLastWashedAt =
        patch.last_washed_at !== undefined
          ? patch.last_washed_at
          : existing.last_washed_at;

      if (patch.laundry_status === 'clean') {
        if (patch.wears_since_wash === undefined) {
          nextWearsSinceWash = 0;
        }
        if (patch.last_washed_at === undefined) {
          nextLastWashedAt = now;
        }
      } else if (
        patch.laundry_status === null &&
        patch.wears_since_wash === undefined
      ) {
        nextWearsSinceWash = null;
      }

      updateStmt.run(
        nextBrand,
        nextCategory,
        nextSilhouette,
        nextWarmth,
        nextWeatherSensitive ? 1 : 0,
        nextSize,
        nextCondition,
        nextWearCount,
        nextWearsSinceWash,
        nextMaxWears,
        nextLaundryStatus,
        nextLastWornAt,
        nextLastWashedAt,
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

export function washGarments(garmentIds?: string[]): number {
  const db = getDb();
  const now = new Date().toISOString();

  if (!garmentIds || garmentIds.length === 0) {
    const res = db
      .prepare(
        `UPDATE garments SET
          laundry_status = 'clean',
          wears_since_wash = 0,
          last_washed_at = ?,
          updated_at = ?
        WHERE laundry_status = 'needs_wash' AND archived = 0`
      )
      .run(now, now);
    return Number(res.changes);
  }

  const placeholders = garmentIds.map(() => '?').join(', ');
  const res = db
    .prepare(
      `UPDATE garments SET
        laundry_status = 'clean',
        wears_since_wash = 0,
        last_washed_at = ?,
        updated_at = ?
      WHERE id IN (${placeholders})`
    )
    .run(now, now, ...garmentIds);
  return Number(res.changes);
}

export function recordOutfitWear(params: {
  garmentIds: string[];
  valetId: string;
  occasion: string;
  briefing: string | null;
  weatherSnapshot: WeatherSnapshot | null;
  wornAt?: string;
}): OutfitLog {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const wornAt = params.wornAt ?? now;
  const uniqueIds = Array.from(new Set(params.garmentIds));

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO outfit_logs (id, worn_at, valet_id, occasion, briefing, weather_snapshot, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      wornAt,
      params.valetId,
      params.occasion,
      params.briefing,
      params.weatherSnapshot ? JSON.stringify(params.weatherSnapshot) : null,
      now
    );

    const insertItem = db.prepare(
      'INSERT INTO outfit_log_items (outfit_log_id, garment_id) VALUES (?, ?)'
    );
    const selectGarment = db.prepare(
      'SELECT wears_since_wash, max_wears_before_wash, laundry_status, wear_count, last_worn_at FROM garments WHERE id = ?'
    );
    const updateGarmentStats = db.prepare(
      `UPDATE garments SET
        wear_count = ?,
        wears_since_wash = ?,
        laundry_status = ?,
        last_worn_at = ?,
        updated_at = ?
      WHERE id = ?`
    );

    for (const gid of uniqueIds) {
      const gRow = selectGarment.get(gid) as Row | undefined;
      if (!gRow) continue;
      insertItem.run(id, gid);
      const nextWearCount = Number(gRow.wear_count ?? 0) + 1;
      const currentLaundryStatus =
        (gRow.laundry_status as Garment['laundry_status']) ?? null;
      const hasTrackedSinceWash =
        gRow.wears_since_wash !== null && gRow.wears_since_wash !== undefined;
      const maxWears = Number(gRow.max_wears_before_wash ?? 3);

      let nextSinceWash: number | null = null;
      let nextStatus: Garment['laundry_status'] = currentLaundryStatus;
      if (hasTrackedSinceWash) {
        nextSinceWash = Number(gRow.wears_since_wash) + 1;
        nextStatus = nextSinceWash >= maxWears ? 'needs_wash' : 'clean';
      } else if (currentLaundryStatus === 'clean') {
        nextSinceWash = 1;
        nextStatus = nextSinceWash >= maxWears ? 'needs_wash' : 'clean';
      }
      const prevWorn = gRow.last_worn_at as string | null;
      const effectiveLastWorn =
        !prevWorn || wornAt > prevWorn ? wornAt : prevWorn;

      updateGarmentStats.run(
        nextWearCount,
        nextSinceWash,
        nextStatus,
        effectiveLastWorn,
        now,
        gid
      );
    }

    // Invalidate today's cached daily pulls so subsequent views don't recommend items that are now needs_wash
    const todayKey = now.slice(0, 10);
    db.prepare('DELETE FROM daily_pulls WHERE date_key = ?').run(todayKey);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return getOutfitLogById(id)!;
}

export function getOutfitLogById(id: string): OutfitLog | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM outfit_logs WHERE id = ?').get(id) as
    | Row
    | undefined;
  if (!row) return null;

  const itemRows = db
    .prepare('SELECT garment_id FROM outfit_log_items WHERE outfit_log_id = ?')
    .all(id) as Row[];
  const garments = getGarmentsByIds(itemRows.map((r) => String(r.garment_id)));

  return {
    id: String(row.id),
    worn_at: String(row.worn_at),
    valet_id: String(row.valet_id),
    occasion: String(row.occasion),
    briefing: (row.briefing as string | null) ?? null,
    weather_snapshot: safeJsonParse<WeatherSnapshot | null>(
      row.weather_snapshot,
      null
    ),
    garments,
    created_at: String(row.created_at),
  };
}

export function listOutfitLogs(limit = 20): OutfitLog[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM outfit_logs ORDER BY worn_at DESC LIMIT ?')
    .all(limit) as Row[];
  if (rows.length === 0) return [];

  const logIds = rows.map((r) => String(r.id));
  const placeholders = logIds.map(() => '?').join(', ');
  const joinRows = db
    .prepare(
      `SELECT oli.outfit_log_id, g.*
       FROM outfit_log_items oli
       JOIN garments g ON g.id = oli.garment_id
       WHERE oli.outfit_log_id IN (${placeholders})`
    )
    .all(...logIds) as Row[];

  const garmentsByLog = new Map<string, Garment[]>();
  for (const jr of joinRows) {
    const logId = String(jr.outfit_log_id);
    const list = garmentsByLog.get(logId) ?? [];
    list.push(mapGarmentRow(jr));
    garmentsByLog.set(logId, list);
  }

  return rows.map((row) => {
    const logId = String(row.id);
    return {
      id: logId,
      worn_at: String(row.worn_at),
      valet_id: String(row.valet_id),
      occasion: String(row.occasion),
      briefing: (row.briefing as string | null) ?? null,
      weather_snapshot: safeJsonParse<WeatherSnapshot | null>(
        row.weather_snapshot,
        null
      ),
      garments: garmentsByLog.get(logId) ?? [],
      created_at: String(row.created_at),
    };
  });
}

export function getRecentWearEvents(sinceIso: string): Array<{
  garment_id: string;
  worn_at: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT oli.garment_id, ol.worn_at
       FROM outfit_log_items oli
       JOIN outfit_logs ol ON ol.id = oli.outfit_log_id
       WHERE ol.worn_at >= ?
       ORDER BY ol.worn_at DESC`
    )
    .all(sinceIso) as Row[];
  return rows.map((r) => ({
    garment_id: String(r.garment_id),
    worn_at: String(r.worn_at),
  }));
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
      source, avatar_state, summary_line, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date_key, valet_id, occasion) DO UPDATE SET
      weather_snapshot = excluded.weather_snapshot,
      recommendations = excluded.recommendations,
      source = excluded.source,
      avatar_state = excluded.avatar_state,
      summary_line = excluded.summary_line,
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
    pull.created_at
  );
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
  suggested_outfit?: StoredChatSuggestedOutfit | null;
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

  return {
    id: String(r.id),
    valet_id: String(r.valet_id),
    mode: r.mode as ChatMode,
    title: String(r.title),
    metadata,
    focus_garment_ids: focusGarmentIds,
    focus_garments: focusGarments,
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

export function deleteChatSession(id: string): boolean {
  const db = getDb();
  const res = db.prepare('DELETE FROM chat_sessions WHERE id = ?').run(id);
  return Number(res.changes) > 0;
}

function hydrateStructuredChatMessage(
  structured: StoredChatMessageData | null,
  garmentById: Map<string, Garment>
): {
  attached_garment_ids: string[];
  attached_garments: Garment[];
  referenced_garment_ids: string[];
  referenced_garments: Garment[];
  suggested_outfit: ChatSuggestedOutfit | null;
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

  return {
    attached_garment_ids: attachedIds,
    attached_garments: attachedGarments,
    referenced_garment_ids: refIds,
    referenced_garments: referencedGarments,
    suggested_outfit: suggestedOutfit,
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
  suggestedOutfit?: StoredChatSuggestedOutfit | null;
  avatarState?: AvatarState | null;
}): ChatMessage {
  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  const attachedIds = dedupeStringIds(params.attachedGarmentIds);
  const refIds = dedupeStringIds(params.referencedGarmentIds);
  const outfitIds = params.suggestedOutfit
    ? dedupeStringIds(params.suggestedOutfit.garment_ids)
    : [];

  const structuredObj: StoredChatMessageData = {};
  if (attachedIds.length > 0) {
    structuredObj.attached_garment_ids = attachedIds;
  }
  if (refIds.length > 0) {
    structuredObj.referenced_garment_ids = refIds;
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

export function listAllOutfitLogsForBackup(): BackupOutfitLog[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM outfit_logs ORDER BY worn_at DESC')
    .all() as Row[];
  if (rows.length === 0) return [];

  const joinRows = db
    .prepare('SELECT outfit_log_id, garment_id FROM outfit_log_items')
    .all() as Row[];

  const garmentIdsByLog = new Map<string, string[]>();
  for (const jr of joinRows) {
    const logId = String(jr.outfit_log_id);
    const list = garmentIdsByLog.get(logId) ?? [];
    list.push(String(jr.garment_id));
    garmentIdsByLog.set(logId, list);
  }

  return rows.map((row) => {
    const id = String(row.id);
    return {
      id,
      worn_at: String(row.worn_at),
      valet_id: String(row.valet_id),
      occasion: String(row.occasion),
      briefing: (row.briefing as string | null) ?? null,
      weather_snapshot: safeJsonParse<WeatherSnapshot | null>(
        row.weather_snapshot,
        null
      ),
      garment_ids: garmentIdsByLog.get(id) ?? [],
      created_at: String(row.created_at),
    };
  });
}

export function listOutfitLogIds(): Set<string> {
  const db = getDb();
  const rows = db.prepare('SELECT id FROM outfit_logs').all() as Row[];
  return new Set(rows.map((r) => String(r.id)));
}
