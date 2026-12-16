import crypto from 'node:crypto';
import {
  GARMENT_CATEGORIES,
  WARDROBE_BACKUP_FORMAT,
  WARDROBE_BACKUP_VERSION,
  getCategoryLabel,
  normalizeCareStatus,
  normalizeGarmentCategory,
  type BackupGarment,
  type GarmentCareStatus,
  type WardrobeBackup,
  type WardrobeImportRequest,
  type WardrobeImportResult,
} from '@tansu/shared';
import { getDb } from '../db/index.js';
import { getSettings, listGarments, updateSettings } from '../db/repositories.js';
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
    care_status: g.care_status,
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
  care_status: GarmentCareStatus;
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

  const existingGarments = listGarments({ includeArchived: true });
  const existingGarmentIds = new Set(existingGarments.map((g) => g.id));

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
      care_status: normalizeCareStatus(g.care_status, g.laundry_status),
      notes,
      description,
      archived: g.archived,
      created_at: createdAt,
      updated_at: updatedAt,
    });
  }

  const db = getDb();

  db.exec('BEGIN');
  try {
    if (mode === 'replace') {
      const legacyTables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('outfit_log_items', 'outfit_logs')"
        )
        .all() as Array<{ name: string }>;
      const legacySet = new Set(legacyTables.map((t) => t.name));
      if (legacySet.has('outfit_log_items')) {
        db.exec('DELETE FROM outfit_log_items;');
      }
      if (legacySet.has('outfit_logs')) {
        db.exec('DELETE FROM outfit_logs;');
      }
      db.exec(`
        DELETE FROM garments;
        DELETE FROM daily_pulls;
      `);
    }

    const insertGarmentStmt = db.prepare(
      `INSERT INTO garments (
        id, name, brand, category, silhouette, fabric, warmth, weather_sensitive,
        colors, size, store_url, purchase_date, purchase_price, condition,
        image_path, thumb_path, care_status, notes, description, archived,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        g.care_status,
        g.notes,
        g.description,
        g.archived ? 1 : 0,
        g.created_at,
        g.updated_at
      );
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
    total_garments: listGarments().length,
  };
}
