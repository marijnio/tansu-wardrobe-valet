import crypto from 'node:crypto';
import {
  GARMENT_CATEGORIES,
  WARDROBE_BACKUP_FORMAT,
  WARDROBE_BACKUP_VERSION,
  getCategoryLabel,
  normalizeGarmentCategory,
  type BackupGarment,
  type WardrobeBackup,
  type WardrobeImportRequest,
  type WardrobeImportResult,
} from '@tansu/shared';
import { getDb } from '../db/index.js';
import {
  getSettings,
  listAllOutfitLogsForBackup,
  listGarments,
  listOutfitLogIds,
  updateSettings,
} from '../db/repositories.js';
import {
  readGarmentImageForBackup,
  removeGarmentImages,
  saveGarmentImageFromBuffer,
} from './uploads.js';

export function exportWardrobeBackup(options?: {
  includePhotos?: boolean;
}): WardrobeBackup {
  const includePhotos = options?.includePhotos ?? true;
  const garments = listGarments({ includeArchived: true });
  const outfitLogs = listAllOutfitLogsForBackup();

  const backupGarments: BackupGarment[] = garments.map((g) => ({
    id: g.id,
    name: g.name,
    brand: g.brand,
    category: g.category,
    silhouette: g.silhouette,
    fabric: g.fabric,
    warmth: g.warmth,
    weather_sensitive: g.weather_sensitive,
    colors: g.colors,
    size: g.size,
    store_url: g.store_url,
    purchase_date: g.purchase_date,
    purchase_price: g.purchase_price,
    condition: g.condition,
    wear_count: g.wear_count,
    wears_since_wash: g.wears_since_wash,
    max_wears_before_wash: g.max_wears_before_wash,
    laundry_status: g.laundry_status,
    last_worn_at: g.last_worn_at,
    last_washed_at: g.last_washed_at,
    notes: g.notes,
    description: g.description,
    archived: g.archived,
    created_at: g.created_at,
    updated_at: g.updated_at,
    image: includePhotos
      ? readGarmentImageForBackup(g.image_path, g.thumb_path)
      : null,
  }));

  return {
    format: WARDROBE_BACKUP_FORMAT,
    version: WARDROBE_BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    includes_photos: includePhotos,
    garments: backupGarments,
    outfit_logs: outfitLogs,
  };
}

interface PreparedGarment {
  id: string;
  name: string;
  brand: string | null;
  category: BackupGarment['category'];
  silhouette: BackupGarment['silhouette'];
  fabric: string;
  warmth: BackupGarment['warmth'];
  weather_sensitive: boolean;
  colors: string[];
  size: string | null;
  store_url: string | null;
  purchase_date: string | null;
  purchase_price: number | null;
  condition: BackupGarment['condition'];
  image_path: string | null;
  thumb_path: string | null;
  wear_count: number;
  wears_since_wash: number | null;
  max_wears_before_wash: number;
  laundry_status: BackupGarment['laundry_status'];
  last_worn_at: string | null;
  last_washed_at: string | null;
  notes: string | null;
  description: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export async function importWardrobeBackup(
  request: WardrobeImportRequest
): Promise<WardrobeImportResult> {
  const mode = request.mode;
  const isFullBackup = !Array.isArray(request.backup);
  const incomingGarments = isFullBackup
    ? (request.backup as WardrobeBackup).garments
    : (request.backup as BackupGarment[]);
  const incomingLogs = isFullBackup
    ? (request.backup as WardrobeBackup).outfit_logs
    : [];

  const existingGarments = listGarments({ includeArchived: true });
  const existingGarmentIds = new Set(existingGarments.map((g) => g.id));
  const existingLogIds = listOutfitLogIds();

  const seenIncomingGarmentIds = new Set<string>();
  let skippedGarments = 0;
  let restoredPhotos = 0;
  let failedPhotos = 0;

  const preparedGarments: PreparedGarment[] = [];
  const newlyWrittenImages: Array<{ image_path: string; thumb_path: string }> =
    [];
  const now = new Date().toISOString();

  for (const g of incomingGarments) {
    if (g.id) {
      if (seenIncomingGarmentIds.has(g.id)) {
        skippedGarments += 1;
        continue;
      }
      seenIncomingGarmentIds.add(g.id);

      if (mode === 'merge' && existingGarmentIds.has(g.id)) {
        skippedGarments += 1;
        continue;
      }
    }

    const id = g.id ?? crypto.randomUUID();
    const colors = g.colors
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 8);
    const brand = g.brand?.trim() ? g.brand.trim() : null;
    const size = g.size?.trim() ? g.size.trim() : null;
    const storeUrl = g.store_url?.trim() ? g.store_url.trim() : null;
    const purchaseDate = g.purchase_date ?? null;
    const purchasePrice =
      g.purchase_price !== null && g.purchase_price !== undefined
        ? g.purchase_price
        : null;
    const condition = g.condition ?? null;
    const notes = g.notes?.trim() ? g.notes.trim() : null;
    const description = g.description?.trim() ? g.description.trim() : null;
    const createdAt = g.created_at ?? now;
    const updatedAt = g.updated_at ?? createdAt;

    let imagePath: string | null = null;
    let thumbPath: string | null = null;
    if (g.image?.data) {
      try {
        const buffer = Buffer.from(g.image.data, 'base64');
        const saved = await saveGarmentImageFromBuffer(buffer, g.image.mime);
        imagePath = saved.image_path;
        thumbPath = saved.thumb_path;
        newlyWrittenImages.push(saved);
        restoredPhotos += 1;
      } catch {
        failedPhotos += 1;
      }
    }

    preparedGarments.push({
      id,
      name: g.name,
      brand,
      category: normalizeGarmentCategory(g.category),
      silhouette: g.silhouette,
      fabric: g.fabric,
      warmth: g.warmth,
      weather_sensitive: g.weather_sensitive,
      colors,
      size,
      store_url: storeUrl,
      purchase_date: purchaseDate,
      purchase_price: purchasePrice,
      condition,
      image_path: imagePath,
      thumb_path: thumbPath,
      wear_count: g.wear_count,
      wears_since_wash: g.wears_since_wash,
      max_wears_before_wash: g.max_wears_before_wash,
      laundry_status: g.laundry_status,
      last_worn_at: g.last_worn_at ?? null,
      last_washed_at: g.last_washed_at ?? null,
      notes,
      description,
      archived: g.archived,
      created_at: createdAt,
      updated_at: updatedAt,
    });
  }

  const db = getDb();
  let importedOutfitLogs = 0;
  let skippedOutfitLogs = 0;

  db.exec('BEGIN');
  try {
    if (mode === 'replace') {
      db.exec(`
        DELETE FROM outfit_log_items;
        DELETE FROM outfit_logs;
        DELETE FROM garments;
        DELETE FROM daily_pulls;
      `);
    }

    const insertGarmentStmt = db.prepare(
      `INSERT INTO garments (
        id, name, brand, category, silhouette, fabric, warmth, weather_sensitive,
        colors, size, store_url, purchase_date, purchase_price, condition,
        image_path, thumb_path, wear_count, wears_since_wash,
        max_wears_before_wash, laundry_status, last_worn_at, last_washed_at,
        notes, description, archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    for (const g of preparedGarments) {
      insertGarmentStmt.run(
        g.id,
        g.name,
        g.brand,
        g.category,
        g.silhouette,
        g.fabric,
        g.warmth,
        g.weather_sensitive ? 1 : 0,
        JSON.stringify(g.colors),
        g.size,
        g.store_url,
        g.purchase_date,
        g.purchase_price,
        g.condition ?? null,
        g.image_path,
        g.thumb_path,
        g.wear_count,
        g.wears_since_wash,
        g.max_wears_before_wash,
        g.laundry_status,
        g.last_worn_at,
        g.last_washed_at,
        g.notes,
        g.description,
        g.archived ? 1 : 0,
        g.created_at,
        g.updated_at
      );
    }

    const validGarmentIds = new Set<string>(
      mode === 'replace' ? [] : existingGarmentIds
    );
    for (const g of preparedGarments) {
      validGarmentIds.add(g.id);
    }

    const seenIncomingLogIds = new Set<string>();
    const insertLogStmt = db.prepare(
      `INSERT INTO outfit_logs (
        id, worn_at, valet_id, occasion, briefing, weather_snapshot, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    const insertLogItemStmt = db.prepare(
      'INSERT INTO outfit_log_items (outfit_log_id, garment_id) VALUES (?, ?)'
    );

    for (const log of incomingLogs) {
      if (log.id) {
        if (seenIncomingLogIds.has(log.id)) {
          skippedOutfitLogs += 1;
          continue;
        }
        seenIncomingLogIds.add(log.id);

        if (mode === 'merge' && existingLogIds.has(log.id)) {
          skippedOutfitLogs += 1;
          continue;
        }
      }

      const logId = log.id ?? crypto.randomUUID();
      const createdAt = log.created_at ?? log.worn_at ?? now;
      insertLogStmt.run(
        logId,
        log.worn_at,
        log.valet_id,
        log.occasion,
        log.briefing ?? null,
        log.weather_snapshot ? JSON.stringify(log.weather_snapshot) : null,
        createdAt
      );

      const uniqueGarmentIds = Array.from(new Set(log.garment_ids)).filter(
        (gid) => validGarmentIds.has(gid)
      );
      for (const gid of uniqueGarmentIds) {
        insertLogItemStmt.run(logId, gid);
      }
      importedOutfitLogs += 1;
    }

    db.exec('DELETE FROM daily_pulls');
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    for (const img of newlyWrittenImages) {
      removeGarmentImages(img.image_path, img.thumb_path);
    }
    throw err;
  }

  if (mode === 'replace') {
    for (const old of existingGarments) {
      removeGarmentImages(old.image_path, old.thumb_path);
    }
  }

  const builtInSet = new Set<string>(GARMENT_CATEGORIES);
  const currentSettings = getSettings();
  const knownCustom = new Set(
    currentSettings.custom_categories.map((c) => c.id)
  );
  const extraCategories = [...currentSettings.custom_categories];
  let addedCustom = false;
  for (const g of preparedGarments) {
    if (!builtInSet.has(g.category) && !knownCustom.has(g.category)) {
      if (extraCategories.length < 24) {
        knownCustom.add(g.category);
        extraCategories.push({
          id: g.category,
          label: getCategoryLabel(g.category),
        });
        addedCustom = true;
      }
    }
  }
  if (addedCustom) {
    updateSettings({ custom_categories: extraCategories });
  }

  return {
    mode,
    imported_garments: preparedGarments.length,
    skipped_garments: skippedGarments,
    restored_photos: restoredPhotos,
    failed_photos: failedPhotos,
    imported_outfit_logs: importedOutfitLogs,
    skipped_outfit_logs: skippedOutfitLogs,
    total_garments: listGarments().length,
  };
}
