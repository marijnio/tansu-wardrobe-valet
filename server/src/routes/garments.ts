import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  BulkDeleteGarmentsRequestSchema,
  BulkUpdateGarmentsRequestSchema,
  CreateGarmentSchema,
  DraftGarmentDescriptionRequestSchema,
  FetchRemoteImageRequestSchema,
  GarmentCategorySchema,
  IMPORT_MODES,
  ImportGarmentFromUrlRequestSchema,
  MAX_GARMENT_PHOTOS,
  ReorderGarmentPhotosRequestSchema,
  UpdateGarmentSchema,
  WardrobeImportRequestSchema,
  getConditionLabel,
  normalizeGarmentCategory,
  type WardrobeImportMode,
} from '@tansu/shared';
import { config, ensureDataDirectories } from '../config.js';
import {
  addGarmentPhotos,
  bulkDeleteGarments,
  bulkUpdateGarments,
  clearDailyPullsForToday,
  createGarment,
  deleteGarment,
  deleteGarmentPhoto,
  getGarmentById,
  listGarments,
  reassignGarmentCategory,
  reorderGarmentPhotos,
  replaceCoverGarmentPhoto,
  updateGarment,
} from '../db/repositories.js';
import {
  BackupImportError,
  createWardrobeZipExportStream,
  exportWardrobeBackup,
  importWardrobeBackup,
  importWardrobeZipFile,
} from '../services/backup.js';
import {
  draftGarmentDescription,
  importGarmentFromUrl,
} from '../services/garmentImport.js';
import {
  fetchRemoteImageAsWebp,
  ProductScrapeError,
} from '../services/productScraper.js';
import { enrichGarmentsWithCare } from '../services/rotation.js';
import { seedSampleWardrobe } from '../services/sampleSeed.js';
import {
  removeAllGarmentPhotoFiles,
  removeGarmentImages,
  renderPhotoForDownload,
  resolveUploadPath,
  saveGarmentImage,
  type SavedGarmentImage,
} from '../services/uploads.js';
import { createZipStream, sanitizeDownloadSlug } from '../services/zip.js';

const MAX_ZIP_IMPORT_BYTES = 1024 * 1024 * 1024; // 1 GB

export const garmentRoutes = new Hono();

function extractImageFiles(formData: FormData): File[] {
  const raw = [...formData.getAll('images'), ...formData.getAll('image')];
  const files: File[] = [];
  for (const entry of raw) {
    if (entry && typeof entry !== 'string' && entry.size > 0) {
      files.push(entry);
    }
  }
  return files;
}

garmentRoutes.get('/garments', (c) => {
  let garments = enrichGarmentsWithCare(listGarments());

  const category = c.req.query('category');
  const status = c.req.query('status');
  const condition = c.req.query('condition');
  const silhouette = c.req.query('silhouette');
  const flag = c.req.query('flag');
  const q = c.req.query('q')?.trim().toLowerCase();

  if (category && category !== 'all') {
    const normalized = normalizeGarmentCategory(category);
    garments = garments.filter(
      (g) => g.category === normalized || g.category === category
    );
  }
  if (status && status !== 'all') {
    garments = garments.filter((g) => g.care_status === status);
  }
  if (condition === 'unspecified') {
    garments = garments.filter((g) => g.condition === null);
  } else if (condition && condition !== 'all') {
    garments = garments.filter((g) => g.condition === condition);
  }
  if (silhouette && silhouette !== 'all') {
    garments = garments.filter((g) => g.silhouette === silhouette);
  }
  if (flag === 'weather_sensitive') {
    garments = garments.filter((g) => g.weather_sensitive);
  }
  if (q) {
    garments = garments.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        (g.brand?.toLowerCase().includes(q) ?? false) ||
        g.fabric.toLowerCase().includes(q) ||
        g.colors.some((col) => col.toLowerCase().includes(q)) ||
        (g.size?.toLowerCase().includes(q) ?? false) ||
        (g.store_url?.toLowerCase().includes(q) ?? false) ||
        (g.purchase_date?.toLowerCase().includes(q) ?? false) ||
        (getConditionLabel(g.condition)?.toLowerCase().includes(q) ?? false) ||
        (g.description?.toLowerCase().includes(q) ?? false) ||
        (g.notes?.toLowerCase().includes(q) ?? false)
    );
  }

  return c.json({ garments });
});

garmentRoutes.post('/garments/seed-sample', (c) => {
  const result = seedSampleWardrobe();
  clearDailyPullsForToday();
  const garments = enrichGarmentsWithCare(listGarments());
  return c.json({
    skipped: result.skipped,
    count: garments.length,
    garments,
  });
});

garmentRoutes.post('/garments/reassign-category', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      from: GarmentCategorySchema,
      to: GarmentCategorySchema,
    })
    .safeParse(body);

  if (!parsed.success) {
    return c.json({ error: 'Invalid category reassignment payload' }, 400);
  }

  const updated = reassignGarmentCategory(parsed.data.from, parsed.data.to);
  clearDailyPullsForToday();
  return c.json({ updated_count: updated });
});

garmentRoutes.patch('/garments/bulk', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = BulkUpdateGarmentsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Invalid bulk garment update payload',
        details: parsed.error.flatten(),
      },
      400
    );
  }

  const { updated, undoUpdates } = bulkUpdateGarments(parsed.data);
  if (updated.length > 0) {
    clearDailyPullsForToday();
  }
  const enriched = enrichGarmentsWithCare(updated);
  return c.json({
    updated_count: enriched.length,
    garments: enriched,
    undo_updates: undoUpdates,
  });
});

garmentRoutes.post('/garments/bulk-delete', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = BulkDeleteGarmentsRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Invalid bulk delete payload',
        details: parsed.error.flatten(),
      },
      400
    );
  }

  const deleted = bulkDeleteGarments(parsed.data.ids);
  for (const g of deleted) {
    removeAllGarmentPhotoFiles(g);
  }
  if (deleted.length > 0) {
    clearDailyPullsForToday();
  }
  return c.json({
    deleted_count: deleted.length,
    deleted_ids: deleted.map((g) => g.id),
  });
});

garmentRoutes.post('/garments', async (c) => {
  const contentType = c.req.header('content-type') ?? '';
  let rawPayload: Record<string, unknown> = {};
  let imageFiles: File[] = [];

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData();
    const maybeData = formData.get('data');
    if (typeof maybeData === 'string') {
      try {
        rawPayload = JSON.parse(maybeData) as Record<string, unknown>;
      } catch {
        return c.json({ error: 'Invalid JSON in form data field' }, 400);
      }
    } else {
      const colorsRaw = formData.get('colors');
      let colors: string[] = [];
      if (typeof colorsRaw === 'string' && colorsRaw.trim()) {
        try {
          const parsedColors = JSON.parse(colorsRaw);
          colors = Array.isArray(parsedColors) ? parsedColors : [];
        } catch {
          colors = colorsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        }
      }
      const rawPurchasePrice = formData.get('purchase_price');
      const purchasePriceStr =
        typeof rawPurchasePrice === 'string' ? rawPurchasePrice.trim() : '';
      const rawCondition = formData.get('condition');
      const conditionStr =
        typeof rawCondition === 'string' ? rawCondition.trim() : '';

      const rawCareStatus = formData.get('care_status');
      const careStatusStr =
        typeof rawCareStatus === 'string' ? rawCareStatus.trim() : '';

      rawPayload = {
        name: formData.get('name'),
        brand: formData.get('brand') ? String(formData.get('brand')) : null,
        category: formData.get('category'),
        silhouette: formData.get('silhouette') || 'relaxed',
        fabric: formData.get('fabric'),
        warmth: formData.get('warmth') || 'mid',
        weather_sensitive: formData.get('weather_sensitive') === 'true',
        colors,
        size: formData.get('size') ? String(formData.get('size')) : null,
        store_url: formData.get('store_url')
          ? String(formData.get('store_url'))
          : null,
        purchase_date: formData.get('purchase_date')
          ? String(formData.get('purchase_date'))
          : null,
        purchase_price: purchasePriceStr ? Number(purchasePriceStr) : null,
        condition: conditionStr ? conditionStr : null,
        care_status: careStatusStr || 'ready',
        notes: formData.get('notes') ? String(formData.get('notes')) : null,
        description: formData.get('description')
          ? String(formData.get('description'))
          : null,
      };
    }

    imageFiles = extractImageFiles(formData);
  } else {
    rawPayload = (await c.req.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
  }

  const parsed = CreateGarmentSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid garment payload', details: parsed.error.flatten() },
      400
    );
  }

  if (imageFiles.length > MAX_GARMENT_PHOTOS) {
    return c.json(
      { error: `Garments can hold at most ${MAX_GARMENT_PHOTOS} photos` },
      400
    );
  }

  const savedPhotos: SavedGarmentImage[] = [];
  if (imageFiles.length > 0) {
    try {
      for (const file of imageFiles) {
        const saved = await saveGarmentImage(file);
        savedPhotos.push(saved);
      }
    } catch (err) {
      for (const saved of savedPhotos) {
        removeGarmentImages(saved.image_path, saved.thumb_path);
      }
      return c.json(
        { error: err instanceof Error ? err.message : 'Image upload failed' },
        400
      );
    }
  }

  let garment;
  try {
    garment = createGarment(
      parsed.data,
      savedPhotos.length > 0 ? { photos: savedPhotos } : undefined
    );
  } catch (err) {
    for (const saved of savedPhotos) {
      removeGarmentImages(saved.image_path, saved.thumb_path);
    }
    throw err;
  }

  clearDailyPullsForToday();
  const [enriched] = enrichGarmentsWithCare([garment]);
  return c.json({ garment: enriched }, 201);
});

garmentRoutes.get('/wardrobe/export', (c) => {
  const includePhotos = c.req.query('photos') !== 'false';
  const format = c.req.query('format');
  const dateStr = new Date().toISOString().slice(0, 10);

  if (includePhotos && format !== 'json') {
    const filename = `tansu-wardrobe-backup-${dateStr}.zip`;
    const stream = createWardrobeZipExportStream();
    return new Response(stream, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const backup = exportWardrobeBackup({ includePhotos });
  const filename = `tansu-wardrobe-backup-${dateStr}.json`;
  return new Response(JSON.stringify(backup, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
});

garmentRoutes.post('/wardrobe/import', async (c) => {
  const contentType = c.req.header('content-type') ?? '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: 'Invalid multipart upload' }, 400);
    }

    const rawMode = formData.get('mode');
    const mode: WardrobeImportMode =
      typeof rawMode === 'string' &&
      (IMPORT_MODES as readonly string[]).includes(rawMode)
        ? (rawMode as WardrobeImportMode)
        : 'merge';

    const fileEntry = formData.get('file');
    if (!fileEntry || typeof fileEntry === 'string' || fileEntry.size === 0) {
      return c.json({ error: 'Missing backup archive file' }, 400);
    }

    ensureDataDirectories();
    const tmpPath = path.join(
      config.dataDir,
      `.tmp-import-${crypto.randomUUID()}.zip`
    );

    try {
      const fh = await fs.promises.open(tmpPath, 'w');
      const reader = fileEntry.stream().getReader();
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          totalBytes += value.byteLength;
          if (totalBytes > MAX_ZIP_IMPORT_BYTES) {
            await reader.cancel().catch(() => undefined);
            return c.json({ error: 'Backup archive exceeds 1 GB limit' }, 413);
          }
          await fh.write(value);
        }
      } finally {
        await fh.close();
      }

      const result = await importWardrobeZipFile(tmpPath, mode);
      return c.json(result);
    } catch (err) {
      if (err instanceof BackupImportError) {
        return c.json({ error: err.message }, err.status as 400);
      }
      throw err;
    } finally {
      await fs.promises.unlink(tmpPath).catch(() => undefined);
    }
  }

  const contentLength = Number(c.req.header('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 100 * 1024 * 1024) {
    return c.json({ error: 'Backup file exceeds 100 MB limit' }, 413);
  }

  const body = await c.req.json().catch(() => null);
  if (body === null) {
    return c.json({ error: 'Invalid JSON backup file' }, 400);
  }

  const parsed = WardrobeImportRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Invalid wardrobe backup format',
        details: parsed.error.flatten(),
      },
      400
    );
  }

  const result = await importWardrobeBackup(parsed.data);
  return c.json(result);
});

garmentRoutes.post('/garments/import-url', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = ImportGarmentFromUrlRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid import request', details: parsed.error.flatten() },
      400
    );
  }

  try {
    const result = await importGarmentFromUrl(parsed.data);
    return c.json(result);
  } catch (err) {
    if (err instanceof ProductScrapeError) {
      const status = err.code === 'INVALID_URL' ? 400 : 422;
      return c.json(
        {
          error: err.message,
          code: err.code,
          can_paste_text:
            err.code === 'BLOCKED' ||
            err.code === 'TIMEOUT' ||
            err.code === 'UNREACHABLE' ||
            err.code === 'EMPTY_CONTENT',
        },
        status
      );
    }
    throw err;
  }
});

garmentRoutes.post('/garments/fetch-image', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = FetchRemoteImageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid image fetch request', details: parsed.error.flatten() },
      400
    );
  }

  try {
    const image = await fetchRemoteImageAsWebp(parsed.data.url, {
      referer: parsed.data.referer,
      variant: 'full',
    });
    return c.json({ image });
  } catch (err) {
    if (err instanceof ProductScrapeError) {
      const status = err.code === 'INVALID_URL' ? 400 : 422;
      return c.json({ error: err.message, code: err.code }, status);
    }
    throw err;
  }
});

garmentRoutes.post('/garments/draft-description', async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = DraftGarmentDescriptionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid draft request', details: parsed.error.flatten() },
      400
    );
  }

  const result = await draftGarmentDescription(parsed.data);
  return c.json(result);
});

garmentRoutes.get('/garments/:id', (c) => {
  const garment = getGarmentById(c.req.param('id'));
  if (!garment) return c.json({ error: 'Garment not found' }, 404);
  const [enriched] = enrichGarmentsWithCare([garment]);
  return c.json({ garment: enriched });
});

garmentRoutes.patch('/garments/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateGarmentSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid garment update', details: parsed.error.flatten() },
      400
    );
  }

  const updated = updateGarment(id, parsed.data);
  if (!updated) return c.json({ error: 'Garment not found' }, 404);
  clearDailyPullsForToday();
  const [enriched] = enrichGarmentsWithCare([updated]);
  return c.json({ garment: enriched });
});

garmentRoutes.post('/garments/:id/photos', async (c) => {
  const id = c.req.param('id');
  const existing = getGarmentById(id);
  if (!existing) return c.json({ error: 'Garment not found' }, 404);

  const formData = await c.req.formData().catch(() => null);
  if (!formData) {
    return c.json({ error: 'Invalid form data' }, 400);
  }

  const files = extractImageFiles(formData);
  if (files.length === 0) {
    return c.json({ error: 'Missing image file' }, 400);
  }
  if (existing.photos.length + files.length > MAX_GARMENT_PHOTOS) {
    return c.json(
      {
        error: `Garments can hold at most ${MAX_GARMENT_PHOTOS} photos (currently ${existing.photos.length})`,
      },
      400
    );
  }

  const savedPhotos: SavedGarmentImage[] = [];
  try {
    for (const file of files) {
      const saved = await saveGarmentImage(file);
      savedPhotos.push(saved);
    }
    const result = addGarmentPhotos(id, savedPhotos);
    if (!result) {
      for (const s of savedPhotos) {
        removeGarmentImages(s.image_path, s.thumb_path);
      }
      return c.json({ error: 'Garment not found' }, 404);
    }
    clearDailyPullsForToday();
    const [enriched] = enrichGarmentsWithCare([result.garment]);
    return c.json(
      { garment: enriched, added_photos: result.added },
      201
    );
  } catch (err) {
    for (const s of savedPhotos) {
      removeGarmentImages(s.image_path, s.thumb_path);
    }
    return c.json(
      { error: err instanceof Error ? err.message : 'Image upload failed' },
      400
    );
  }
});

garmentRoutes.patch('/garments/:id/photos/reorder', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = ReorderGarmentPhotosRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: 'Invalid photo reorder payload', details: parsed.error.flatten() },
      400
    );
  }

  try {
    const updated = reorderGarmentPhotos(id, parsed.data.photo_ids);
    if (!updated) return c.json({ error: 'Garment not found' }, 404);
    clearDailyPullsForToday();
    const [enriched] = enrichGarmentsWithCare([updated]);
    return c.json({ garment: enriched });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Invalid photo order' },
      400
    );
  }
});

garmentRoutes.get('/garments/:id/photos/download-all', async (c) => {
  const id = c.req.param('id');
  const garment = getGarmentById(id);
  if (!garment) return c.json({ error: 'Garment not found' }, 404);

  const photoPaths =
    garment.photos.length > 0
      ? garment.photos.map((p) => p.image_path)
      : garment.image_path
      ? [garment.image_path]
      : [];

  if (photoPaths.length === 0) {
    return c.json({ error: 'Garment has no photos to export' }, 400);
  }

  const resolvable = photoPaths.filter((p) =>
    Boolean(resolveUploadPath(path.basename(p)))
  );
  if (resolvable.length === 0) {
    return c.json({ error: 'Photo files not found on disk' }, 404);
  }

  const format = c.req.query('format') === 'webp' ? 'webp' : 'jpg';
  const slug = sanitizeDownloadSlug([garment.brand, garment.name], 'garment');
  const zipFilename = `${slug}-photos.zip`;

  const stream = createZipStream(
    (async function* () {
      let idx = 0;
      for (const apiPath of resolvable) {
        const rendered = await renderPhotoForDownload(apiPath, format);
        if (!rendered) continue;
        idx += 1;
        const entryName = `${slug}-${String(idx).padStart(2, '0')}.${rendered.ext}`;
        yield {
          name: entryName,
          data: rendered.buffer,
          compress: false,
        };
      }
    })()
  );

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zipFilename}"`,
      'Cache-Control': 'no-store',
    },
  });
});

garmentRoutes.get('/garments/:id/photos/:photoId/download', async (c) => {
  const id = c.req.param('id');
  const photoId = c.req.param('photoId');
  const garment = getGarmentById(id);
  if (!garment) return c.json({ error: 'Garment not found' }, 404);

  const photoIndex = garment.photos.findIndex((p) => p.id === photoId);
  if (photoIndex === -1) {
    return c.json({ error: 'Photo not found' }, 404);
  }

  const photo = garment.photos[photoIndex]!;
  const format = c.req.query('format') === 'webp' ? 'webp' : 'jpg';
  const rendered = await renderPhotoForDownload(photo.image_path, format);
  if (!rendered) {
    return c.json({ error: 'Photo file not found' }, 404);
  }

  const slug = sanitizeDownloadSlug([garment.brand, garment.name], 'garment');
  const filename = `${slug}-${String(photoIndex + 1).padStart(2, '0')}.${rendered.ext}`;

  return new Response(new Uint8Array(rendered.buffer), {
    status: 200,
    headers: {
      'Content-Type': rendered.mime,
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
});

garmentRoutes.delete('/garments/:id/photos/:photoId', (c) => {
  const id = c.req.param('id');
  const photoId = c.req.param('photoId');
  const result = deleteGarmentPhoto(id, photoId);
  if (!result) return c.json({ error: 'Garment not found' }, 404);
  if (!result.deletedPhoto) return c.json({ error: 'Photo not found' }, 404);

  removeGarmentImages(
    result.deletedPhoto.image_path,
    result.deletedPhoto.thumb_path
  );
  clearDailyPullsForToday();
  const [enriched] = enrichGarmentsWithCare([result.garment]);
  return c.json({ garment: enriched });
});

garmentRoutes.post('/garments/:id/image', async (c) => {
  const id = c.req.param('id');
  const existing = getGarmentById(id);
  if (!existing) return c.json({ error: 'Garment not found' }, 404);

  const formData = await c.req.formData().catch(() => null);
  const file = formData?.get('image');
  if (!file || typeof file === 'string') {
    return c.json({ error: 'Missing image file' }, 400);
  }

  try {
    const saved = await saveGarmentImage(file);
    const result = replaceCoverGarmentPhoto(id, saved);
    if (!result) {
      removeGarmentImages(saved.image_path, saved.thumb_path);
      return c.json({ error: 'Garment not found' }, 404);
    }
    if (result.replacedPhoto) {
      removeGarmentImages(
        result.replacedPhoto.image_path,
        result.replacedPhoto.thumb_path
      );
    } else if (existing.image_path || existing.thumb_path) {
      removeGarmentImages(existing.image_path, existing.thumb_path);
    }
    clearDailyPullsForToday();
    const [enriched] = enrichGarmentsWithCare([result.garment]);
    return c.json({ garment: enriched });
  } catch (err) {
    return c.json(
      { error: err instanceof Error ? err.message : 'Image upload failed' },
      400
    );
  }
});

garmentRoutes.delete('/garments/:id', (c) => {
  const deleted = deleteGarment(c.req.param('id'));
  if (!deleted) return c.json({ error: 'Garment not found' }, 404);
  removeAllGarmentPhotoFiles(deleted);
  clearDailyPullsForToday();
  return c.json({ deleted: true, id: deleted.id });
});

garmentRoutes.get('/uploads/:filename', (c) => {
  const filename = c.req.param('filename');
  const resolved = resolveUploadPath(filename);
  if (!resolved) {
    return c.json({ error: 'File not found' }, 404);
  }

  const ext = path.extname(resolved).toLowerCase();
  const mime =
    ext === '.webp'
      ? 'image/webp'
      : ext === '.png'
      ? 'image/png'
      : ext === '.gif'
      ? 'image/gif'
      : 'image/jpeg';

  const bytes = fs.readFileSync(resolved);
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
});
