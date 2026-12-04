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
  ImportGarmentFromUrlRequestSchema,
  UpdateGarmentSchema,
  WardrobeImportRequestSchema,
  getConditionLabel,
  normalizeGarmentCategory,
} from '@tansu/shared';
import {
  bulkDeleteGarments,
  bulkUpdateGarments,
  clearDailyPullsForToday,
  createGarment,
  deleteGarment,
  getGarmentById,
  getSettings,
  listGarments,
  reassignGarmentCategory,
  updateGarment,
} from '../db/repositories.js';
import {
  exportWardrobeBackup,
  importWardrobeBackup,
} from '../services/backup.js';
import {
  draftGarmentDescription,
  importGarmentFromUrl,
} from '../services/garmentImport.js';
import {
  fetchRemoteImageAsWebp,
  ProductScrapeError,
} from '../services/productScraper.js';
import { enrichGarmentsWithRotation } from '../services/rotation.js';
import { seedSampleWardrobe } from '../services/sampleSeed.js';
import {
  removeGarmentImages,
  resolveUploadPath,
  saveGarmentImage,
} from '../services/uploads.js';
import { getDefaultValetId } from '../services/valets.js';

export const garmentRoutes = new Hono();

garmentRoutes.get('/garments', (c) => {
  const settings = getSettings();
  let garments = enrichGarmentsWithRotation(listGarments(), settings);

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
  if (status === 'untracked') {
    garments = garments.filter((g) => g.laundry_status === null);
  } else if (status && status !== 'all') {
    garments = garments.filter((g) => g.laundry_status === status);
  }
  if (condition === 'unspecified') {
    garments = garments.filter((g) => g.condition === null);
  } else if (condition && condition !== 'all') {
    garments = garments.filter((g) => g.condition === condition);
  }
  if (silhouette && silhouette !== 'all') {
    garments = garments.filter((g) => g.silhouette === silhouette);
  }
  if (flag === 'overworn') {
    garments = garments.filter((g) => g.is_overworn);
  } else if (flag === 'dust_collector') {
    garments = garments.filter((g) => g.is_dust_collector);
  } else if (flag === 'weather_sensitive') {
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
  const settings = getSettings();
  const valetId = settings.primary_valet_id ?? getDefaultValetId();
  const result = seedSampleWardrobe(valetId);
  clearDailyPullsForToday();
  const garments = enrichGarmentsWithRotation(listGarments(), settings);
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
  const enriched = enrichGarmentsWithRotation(updated, getSettings());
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
    removeGarmentImages(g.image_path, g.thumb_path);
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
  let imageFile: File | null = null;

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

      const rawWearCount = formData.get('wear_count');
      const wearCountStr =
        typeof rawWearCount === 'string' ? rawWearCount.trim() : '';
      const rawWearsSinceWash = formData.get('wears_since_wash');
      const wearsSinceWashStr =
        typeof rawWearsSinceWash === 'string' ? rawWearsSinceWash.trim() : '';
      const rawLaundryStatus = formData.get('laundry_status');
      const laundryStatusStr =
        typeof rawLaundryStatus === 'string' ? rawLaundryStatus.trim() : '';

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
        wear_count: wearCountStr !== '' ? Number(wearCountStr) : undefined,
        wears_since_wash:
          wearsSinceWashStr !== '' ? Number(wearsSinceWashStr) : null,
        max_wears_before_wash: Number(
          formData.get('max_wears_before_wash') || 3
        ),
        laundry_status: laundryStatusStr ? laundryStatusStr : null,
        notes: formData.get('notes') ? String(formData.get('notes')) : null,
        description: formData.get('description')
          ? String(formData.get('description'))
          : null,
      };
    }

    const fileEntry = formData.get('image');
    if (fileEntry && typeof fileEntry !== 'string' && fileEntry.size > 0) {
      imageFile = fileEntry;
    }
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

  let imagePaths: { image_path: string; thumb_path: string } | undefined;
  if (imageFile) {
    try {
      imagePaths = await saveGarmentImage(imageFile);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : 'Image upload failed' },
        400
      );
    }
  }

  const garment = createGarment(parsed.data, imagePaths);
  clearDailyPullsForToday();
  const [enriched] = enrichGarmentsWithRotation([garment], getSettings());
  return c.json({ garment: enriched }, 201);
});

garmentRoutes.get('/wardrobe/export', (c) => {
  const includePhotos = c.req.query('photos') !== 'false';
  const backup = exportWardrobeBackup({ includePhotos });
  const filename = `tansu-wardrobe-backup-${new Date()
    .toISOString()
    .slice(0, 10)}.json`;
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
            err.code === 'UNREACHABLE',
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
  const [enriched] = enrichGarmentsWithRotation([garment], getSettings());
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
  const [enriched] = enrichGarmentsWithRotation([updated], getSettings());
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
    removeGarmentImages(existing.image_path, existing.thumb_path);
    const updated = updateGarment(id, saved);
    const [enriched] = enrichGarmentsWithRotation([updated!], getSettings());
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
  removeGarmentImages(deleted.image_path, deleted.thumb_path);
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
