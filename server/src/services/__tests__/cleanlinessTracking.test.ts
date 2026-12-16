import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import {
  BackupGarmentSchema,
  CreateGarmentSchema,
  UpdateGarmentSchema,
  isGarmentWearable,
  normalizeCareStatus,
  type WardrobeImportRequest,
} from '@tansu/shared';

test('CreateGarmentSchema, UpdateGarmentSchema, and BackupGarmentSchema use 3-state care_status with ready default', () => {
  const created = CreateGarmentSchema.parse({
    name: 'Merino Crewneck',
    category: 'sweaters',
    fabric: '100% merino wool',
  });
  assert.equal(created.care_status, 'ready');

  const backup = BackupGarmentSchema.parse({
    name: 'Wool Trousers',
    category: 'pants-shorts',
    fabric: '100% flannel wool',
  });
  assert.equal(backup.care_status, undefined);
  assert.equal(
    normalizeCareStatus(backup.care_status, backup.laundry_status),
    'ready'
  );

  const legacyBackup = BackupGarmentSchema.parse({
    name: 'Work Chino',
    category: 'pants-shorts',
    fabric: 'cotton twill',
    laundry_status: 'needs_wash',
  });
  assert.equal(legacyBackup.care_status, undefined);
  assert.equal(legacyBackup.laundry_status, 'needs_wash');
  assert.equal(
    normalizeCareStatus(legacyBackup.care_status, legacyBackup.laundry_status),
    'in_laundry'
  );

  const refreshed = UpdateGarmentSchema.parse({
    care_status: 'needs_refresh',
  });
  assert.equal(refreshed.care_status, 'needs_refresh');

  assert.throws(() =>
    UpdateGarmentSchema.parse({
      care_status: 'clean',
    })
  );
  assert.throws(() =>
    UpdateGarmentSchema.parse({
      care_status: null,
    })
  );
});

test('isGarmentWearable treats ready and needs_refresh as wearable and in_laundry or archived as unavailable', () => {
  assert.equal(isGarmentWearable({ care_status: 'ready', archived: false }), true);
  assert.equal(isGarmentWearable({ care_status: 'needs_refresh', archived: false }), true);
  assert.equal(isGarmentWearable({ care_status: 'in_laundry', archived: false }), false);
  assert.equal(isGarmentWearable({ care_status: 'ready', archived: true }), false);
});

test('Legacy DB migration, care summary, POST /care/status route, and legacy backup import work end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-care-'));
  const dbPath = path.join(tmpDir, 'tansu.db');

  // Create a legacy database with laundry_status, wear_count, wears_since_wash, and max_wears_before_wash
  const legacyDb = new DatabaseSync(dbPath);
  legacyDb.exec(`
    CREATE TABLE garments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand TEXT,
      category TEXT NOT NULL CHECK (length(trim(category)) > 0),
      silhouette TEXT NOT NULL CHECK (silhouette IN ('boxy', 'cropped', 'wide', 'tailored', 'relaxed')),
      fabric TEXT NOT NULL,
      warmth TEXT NOT NULL DEFAULT 'mid' CHECK (warmth IN ('light', 'mid', 'heavy')),
      weather_sensitive INTEGER NOT NULL DEFAULT 0,
      colors TEXT NOT NULL DEFAULT '[]',
      size TEXT,
      store_url TEXT,
      purchase_date TEXT,
      purchase_price REAL,
      condition TEXT CHECK (condition IS NULL OR condition IN ('new_with_tags', 'new_without_tags', 'very_good', 'good', 'satisfactory')),
      image_path TEXT,
      thumb_path TEXT,
      wear_count INTEGER NOT NULL DEFAULT 0,
      wears_since_wash INTEGER,
      max_wears_before_wash INTEGER NOT NULL DEFAULT 3,
      laundry_status TEXT CHECK (laundry_status IS NULL OR laundry_status IN ('clean', 'needs_wash')),
      last_worn_at TEXT,
      last_washed_at TEXT,
      notes TEXT,
      description TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO garments (
      id, name, category, silhouette, fabric, wear_count, wears_since_wash,
      max_wears_before_wash, laundry_status, created_at, updated_at
    ) VALUES
      ('legacy-clean', 'Legacy Oxford', 'casual-shirts', 'relaxed', 'cotton', 2, 1, 3, 'clean', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'),
      ('legacy-dirty', 'Legacy Heavy Tee', 't-shirts', 'boxy', 'cotton', 4, 2, 2, 'needs_wash', '2025-01-02T00:00:00.000Z', '2025-01-02T00:00:00.000Z'),
      ('legacy-null', 'Legacy Wool Knit', 'sweaters', 'relaxed', 'wool', 1, NULL, 5, NULL, '2025-01-03T00:00:00.000Z', '2025-01-03T00:00:00.000Z');
  `);
  legacyDb.close();

  process.env.DATA_DIR = tmpDir;

  try {
    const { getDb } = await import('../../db/index.js');
    const {
      createGarment,
      getGarmentById,
      updateGarment,
    } = await import('../../db/repositories.js');
    const { getCareSummary } = await import('../rotation.js');
    const { outfitRoutes } = await import('../../routes/outfits.js');
    const { exportWardrobeBackup, importWardrobeBackup } = await import(
      '../backup.js'
    );

    const db = getDb();

    // Legacy rows are migrated accurately and legacy care/wear columns dropped
    const cols = db
      .prepare('PRAGMA table_info(garments)')
      .all() as Array<{ name: string }>;
    const colNames = new Set(cols.map((c) => c.name));
    assert.ok(colNames.has('care_status'));
    for (const obsolete of [
      'laundry_status',
      'wear_count',
      'wears_since_wash',
      'max_wears_before_wash',
      'last_worn_at',
      'last_washed_at',
    ]) {
      assert.equal(colNames.has(obsolete), false);
    }

    assert.equal(getGarmentById('legacy-clean')!.care_status, 'ready');
    assert.equal(getGarmentById('legacy-dirty')!.care_status, 'in_laundry');
    assert.equal(getGarmentById('legacy-null')!.care_status, 'ready');

    // New garment defaults to care_status: 'ready'
    const woolSweater = createGarment(
      CreateGarmentSchema.parse({
        name: 'Shetland Wool Crewneck',
        category: 'sweaters',
        fabric: '100% Shetland wool',
      })
    );
    assert.equal(woolSweater.care_status, 'ready');

    // Mark legacy-null as needs_refresh
    const refreshed = updateGarment('legacy-null', {
      care_status: 'needs_refresh',
    })!;
    assert.equal(refreshed.care_status, 'needs_refresh');

    const summary1 = getCareSummary();
    assert.deepEqual(
      summary1.in_laundry.map((g) => g.id),
      ['legacy-dirty']
    );
    assert.deepEqual(
      summary1.needs_refresh.map((g) => g.id),
      ['legacy-null']
    );
    assert.equal(summary1.ready_count, 2);
    assert.equal(summary1.available_count, 3);
    assert.equal(summary1.total_count, 4);

    // POST /care/status updates specific garmentIds
    const markRefreshRes = await outfitRoutes.request('/care/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        garmentIds: [woolSweater.id],
        toStatus: 'needs_refresh',
      }),
    });
    assert.equal(markRefreshRes.status, 200);
    const markRefreshBody = (await markRefreshRes.json()) as {
      updated_count: number;
      summary: ReturnType<typeof getCareSummary>;
    };
    assert.equal(markRefreshBody.updated_count, 1);
    assert.equal(markRefreshBody.summary.needs_refresh.length, 2);
    assert.equal(markRefreshBody.summary.ready_count, 1);
    assert.equal(markRefreshBody.summary.available_count, 3);

    // POST /care/status supports bulk fromStatus -> toStatus transition
    const washAllRes = await outfitRoutes.request('/care/status', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromStatus: 'in_laundry',
        toStatus: 'ready',
      }),
    });
    assert.equal(washAllRes.status, 200);
    const washAllBody = (await washAllRes.json()) as {
      updated_count: number;
      summary: ReturnType<typeof getCareSummary>;
    };
    assert.equal(washAllBody.updated_count, 1);
    assert.equal(washAllBody.summary.in_laundry.length, 0);
    assert.equal(washAllBody.summary.ready_count, 2);
    assert.equal(washAllBody.summary.available_count, 4);
    assert.equal(getGarmentById('legacy-dirty')!.care_status, 'ready');

    // Legacy v1 JSON backup import maps laundry_status & ignores legacy outfit_logs
    const baseBackup = exportWardrobeBackup({ includePhotos: false });
    const legacyBackup = {
      ...baseBackup,
      outfit_logs: [{ id: 'old-log-1', worn_at: '2025-12-01T00:00:00.000Z' }],
      garments: [
        {
          id: 'imp-dirty',
          name: 'Imported Dirty Tee',
          category: 't-shirts',
          silhouette: 'boxy',
          fabric: 'cotton',
          warmth: 'light',
          weather_sensitive: false,
          colors: ['black'],
          laundry_status: 'needs_wash',
          wear_count: 11,
        },
        {
          id: 'imp-clean',
          name: 'Imported Clean Chinos',
          category: 'pants-shorts',
          silhouette: 'wide',
          fabric: 'cotton twill',
          warmth: 'mid',
          weather_sensitive: false,
          colors: ['khaki'],
          laundry_status: 'clean',
        },
        {
          id: 'imp-null',
          name: 'Imported Untracked Coat',
          category: 'coats',
          silhouette: 'relaxed',
          fabric: 'wool',
          warmth: 'heavy',
          weather_sensitive: false,
          colors: ['charcoal'],
          laundry_status: null,
        },
        {
          id: 'imp-refresh',
          name: 'Imported Refresh Shirt',
          category: 'casual-shirts',
          silhouette: 'relaxed',
          fabric: 'linen',
          warmth: 'light',
          weather_sensitive: false,
          colors: ['ecru'],
          care_status: 'needs_refresh',
        },
      ],
    } as unknown as WardrobeImportRequest['backup'];

    const importRes = await importWardrobeBackup({
      mode: 'replace',
      backup: legacyBackup,
    });
    assert.equal(importRes.imported_garments, 4);
    assert.equal(getGarmentById('imp-dirty')!.care_status, 'in_laundry');
    assert.equal(getGarmentById('imp-clean')!.care_status, 'ready');
    assert.equal(getGarmentById('imp-null')!.care_status, 'ready');
    assert.equal(getGarmentById('imp-refresh')!.care_status, 'needs_refresh');

    getDb().close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
