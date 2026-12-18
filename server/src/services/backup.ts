import crypto from 'node:crypto';
import path from 'node:path';
import {
  GARMENT_CATEGORIES,
  MAX_GARMENT_IMAGE_BYTES,
  MAX_GARMENT_PHOTOS,
  WARDROBE_BACKUP_FORMAT,
  WARDROBE_BACKUP_VERSION,
  WardrobeBackupSchema,
  getCategoryLabel,
  normalizeCareStatus,
  normalizeGarmentCategory,
  type BackupGarment,
  type BackupImage,
  type GarmentCareStatus,
  type WardrobeBackup,
  type WardrobeImportMode,
  type WardrobeImportRequest,
  type WardrobeImportResult,
} from '@tansu/shared';
import { getDb } from '../db/index.js';
import { getSettings, listGarments, updateSettings } from '../db/repositories.js';
import {
  readGarmentImageForBackup,
  readUploadFileBuffer,
  removeAllGarmentPhotoFiles,
  removeGarmentImages,
  resolveUploadPath,
  saveGarmentImageFromBuffer,
  type SavedGarmentImage,
} from './uploads.js';
import { createZipStream, openZipFile } from './zip.js';

export class BackupImportError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'BackupImportError';
    this.status = status;
  }
}

function mimeFromPhotoPath(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.gif':
      return 'image/gif';
    case '.avif':
      return 'image/avif';
    case '.heic':
    case '.heif':
      return 'image/heic';
    default:
      return 'image/webp';
  }
}

export function exportWardrobeBackup(options?: {
  includePhotos?: boolean;
}): WardrobeBackup {
  const includePhotos = options?.includePhotos ?? true;
  const garments = listGarments({ includeArchived: true });

  const backupGarments: BackupGarment[] = garments.map((g) => {
    let encodedPhotos: BackupImage[] = [];
    if (includePhotos) {
      if (g.photos.length > 0) {
        encodedPhotos = g.photos
          .map((p) => readGarmentImageForBackup(p.image_path, p.thumb_path))
          .filter((img): img is BackupImage => Boolean(img));
      } else if (g.image_path || g.thumb_path) {
        const single = readGarmentImageForBackup(g.image_path, g.thumb_path);
        if (single) encodedPhotos = [single];
      }
    }

    return {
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
      image: encodedPhotos[0] ?? null,
      ...(includePhotos && encodedPhotos.length > 0
        ? { photos: encodedPhotos }
        : {}),
    };
  });

  return {
    format: WARDROBE_BACKUP_FORMAT,
    version: WARDROBE_BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    includes_photos: includePhotos,
    garments: backupGarments,
  };
}

export function createWardrobeZipExportStream(): ReadableStream<Uint8Array> {
  const garments = listGarments({ includeArchived: true });
  const usedZipPaths = new Set<string>();
  const photoEntries: Array<{ zipPath: string; apiPath: string }> = [];

  const manifestGarments: BackupGarment[] = garments.map((g) => {
    const photoSources =
      g.photos.length > 0
        ? g.photos.map((p) => ({
            image_path: p.image_path,
            thumb_path: p.thumb_path,
          }))
        : g.image_path || g.thumb_path
        ? [
            {
              image_path: (g.image_path ?? g.thumb_path)!,
              thumb_path: (g.thumb_path ?? g.image_path)!,
            },
          ]
        : [];

    const safeDir = g.id.replace(/[^a-zA-Z0-9_-]/g, '_') || crypto.randomUUID();
    const photoFiles: string[] = [];

    photoSources.forEach((src, idx) => {
      const candidateApiPath = [src.image_path, src.thumb_path].find((apiPath) =>
        Boolean(apiPath && resolveUploadPath(path.basename(apiPath)))
      );
      if (!candidateApiPath) return;

      const resolved = resolveUploadPath(path.basename(candidateApiPath))!;
      const ext = path.extname(resolved).toLowerCase() || '.webp';
      let zipPath = `photos/${safeDir}/${String(idx + 1).padStart(2, '0')}${ext}`;
      if (usedZipPaths.has(zipPath)) {
        zipPath = `photos/${safeDir}/${String(idx + 1).padStart(2, '0')}-${crypto.randomUUID().slice(0, 6)}${ext}`;
      }
      usedZipPaths.add(zipPath);
      photoFiles.push(zipPath);
      photoEntries.push({ zipPath, apiPath: candidateApiPath });
    });

    return {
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
      image: null,
      ...(photoFiles.length > 0 ? { photo_files: photoFiles } : {}),
    };
  });

  const manifest: WardrobeBackup = {
    format: WARDROBE_BACKUP_FORMAT,
    version: WARDROBE_BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    includes_photos: true,
    garments: manifestGarments,
  };

  return createZipStream(
    (async function* () {
      yield {
        name: 'manifest.json',
        data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'),
        compress: true,
      };
      for (const { zipPath, apiPath } of photoEntries) {
        const buf = readUploadFileBuffer(apiPath);
        if (!buf) continue;
        yield {
          name: zipPath,
          data: buf,
          compress: false,
        };
      }
    })()
  );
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
  photos: SavedGarmentImage[];
  care_status: GarmentCareStatus;
  notes: string | null;
  description: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

function commitPreparedBackupImport(params: {
  mode: WardrobeImportMode;
  existingGarments: ReturnType<typeof listGarments>;
  preparedGarments: PreparedGarment[];
  newlyWrittenImages: SavedGarmentImage[];
  skippedGarments: number;
  restoredPhotos: number;
  failedPhotos: number;
}): WardrobeImportResult {
  const {
    mode,
    existingGarments,
    preparedGarments,
    newlyWrittenImages,
    skippedGarments,
    restoredPhotos,
    failedPhotos,
  } = params;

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
        DELETE FROM garment_photos;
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

    const insertPhotoStmt = db.prepare(
      `INSERT INTO garment_photos (
        id, garment_id, image_path, thumb_path, position, width, height, size_bytes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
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

      g.photos.forEach((p, idx) => {
        insertPhotoStmt.run(
          crypto.randomUUID(),
          g.id,
          p.image_path,
          p.thumb_path,
          idx,
          p.width,
          p.height,
          p.size_bytes,
          g.created_at
        );
      });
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
      removeAllGarmentPhotoFiles(old);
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

function buildPreparedGarmentMeta(
  g: BackupGarment,
  id: string,
  savedPhotos: SavedGarmentImage[],
  now: string
): PreparedGarment {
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

  return {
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
    image_path: savedPhotos[0]?.image_path ?? null,
    thumb_path: savedPhotos[0]?.thumb_path ?? null,
    photos: savedPhotos,
    care_status: normalizeCareStatus(g.care_status, g.laundry_status),
    notes,
    description,
    archived: g.archived,
    created_at: createdAt,
    updated_at: updatedAt,
  };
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
  const newlyWrittenImages: SavedGarmentImage[] = [];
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
    const inlinePhotos: BackupImage[] =
      g.photos && g.photos.length > 0
        ? g.photos.slice(0, MAX_GARMENT_PHOTOS)
        : g.image?.data
        ? [g.image]
        : [];

    const savedPhotos: SavedGarmentImage[] = [];
    for (const img of inlinePhotos) {
      if (!img.data) continue;
      try {
        const buffer = Buffer.from(img.data, 'base64');
        const saved = await saveGarmentImageFromBuffer(buffer, img.mime);
        savedPhotos.push(saved);
        newlyWrittenImages.push(saved);
        restoredPhotos += 1;
      } catch {
        failedPhotos += 1;
      }
    }

    preparedGarments.push(buildPreparedGarmentMeta(g, id, savedPhotos, now));
  }

  return commitPreparedBackupImport({
    mode,
    existingGarments,
    preparedGarments,
    newlyWrittenImages,
    skippedGarments,
    restoredPhotos,
    failedPhotos,
  });
}

export async function importWardrobeZipFile(
  zipPath: string,
  mode: WardrobeImportMode
): Promise<WardrobeImportResult> {
  let zip;
  try {
    zip = openZipFile(zipPath);
  } catch (err) {
    throw new BackupImportError(
      err instanceof Error ? err.message : 'Invalid ZIP backup archive'
    );
  }

  const newlyWrittenImages: SavedGarmentImage[] = [];
  try {
    const manifestEntry = zip.getEntry('manifest.json');
    if (!manifestEntry) {
      throw new BackupImportError('Backup archive is missing manifest.json');
    }

    let rawManifestJson: unknown;
    try {
      const manifestBuf = zip.readEntry(manifestEntry, 25 * 1024 * 1024);
      rawManifestJson = JSON.parse(manifestBuf.toString('utf8')) as unknown;
    } catch (err) {
      throw new BackupImportError(
        err instanceof Error
          ? `Could not read manifest.json: ${err.message}`
          : 'Could not read manifest.json'
      );
    }

    const parsedManifest = WardrobeBackupSchema.safeParse(rawManifestJson);
    if (!parsedManifest.success) {
      throw new BackupImportError('Invalid wardrobe backup manifest format');
    }

    const incomingGarments = parsedManifest.data.garments;
    const existingGarments = listGarments({ includeArchived: true });
    const existingGarmentIds = new Set(existingGarments.map((g) => g.id));

    const seenIncomingGarmentIds = new Set<string>();
    let skippedGarments = 0;
    let restoredPhotos = 0;
    let failedPhotos = 0;
    const preparedGarments: PreparedGarment[] = [];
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
      const savedPhotos: SavedGarmentImage[] = [];

      if (g.photo_files && g.photo_files.length > 0) {
        for (const relPath of g.photo_files.slice(0, MAX_GARMENT_PHOTOS)) {
          const entry = zip.getEntry(relPath);
          if (!entry) {
            failedPhotos += 1;
            continue;
          }
          try {
            const buf = zip.readEntry(entry, MAX_GARMENT_IMAGE_BYTES);
            const saved = await saveGarmentImageFromBuffer(
              buf,
              mimeFromPhotoPath(relPath)
            );
            savedPhotos.push(saved);
            newlyWrittenImages.push(saved);
            restoredPhotos += 1;
          } catch {
            failedPhotos += 1;
          }
        }
      } else {
        const inlinePhotos: BackupImage[] =
          g.photos && g.photos.length > 0
            ? g.photos.slice(0, MAX_GARMENT_PHOTOS)
            : g.image?.data
            ? [g.image]
            : [];

        for (const img of inlinePhotos) {
          if (!img.data) continue;
          try {
            const buffer = Buffer.from(img.data, 'base64');
            const saved = await saveGarmentImageFromBuffer(buffer, img.mime);
            savedPhotos.push(saved);
            newlyWrittenImages.push(saved);
            restoredPhotos += 1;
          } catch {
            failedPhotos += 1;
          }
        }
      }

      preparedGarments.push(buildPreparedGarmentMeta(g, id, savedPhotos, now));
    }

    return commitPreparedBackupImport({
      mode,
      existingGarments,
      preparedGarments,
      newlyWrittenImages,
      skippedGarments,
      restoredPhotos,
      failedPhotos,
    });
  } catch (err) {
    for (const img of newlyWrittenImages) {
      removeGarmentImages(img.image_path, img.thumb_path);
    }
    throw err;
  } finally {
    zip.close();
  }
}
