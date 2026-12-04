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
} from '@tansu/shared';

test('CreateGarmentSchema and BackupGarmentSchema default laundry_status and wears_since_wash to null/untracked', () => {
  const created = CreateGarmentSchema.parse({
    name: 'Merino Crewneck',
    category: 'sweaters',
    fabric: '100% merino wool',
  });
  assert.equal(created.laundry_status, null);
  assert.equal(created.wears_since_wash, undefined);

  const backup = BackupGarmentSchema.parse({
    name: 'Wool Trousers',
    category: 'pants-shorts',
    fabric: '100% flannel wool',
  });
  assert.equal(backup.laundry_status, null);
  assert.equal(backup.wears_since_wash, null);

  const cleared = UpdateGarmentSchema.parse({
    laundry_status: null,
    wears_since_wash: null,
  });
  assert.equal(cleared.laundry_status, null);
  assert.equal(cleared.wears_since_wash, null);
});

test('Nullable cleanliness & wears_since_wash lifecycle, outfit wear, and legacy DB migration', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-cleanliness-'));
  const dbPath = path.join(tmpDir, 'tansu.db');

  // Create a legacy database with NOT NULL constraints on wears_since_wash & laundry_status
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
      wears_since_wash INTEGER NOT NULL DEFAULT 0,
      max_wears_before_wash INTEGER NOT NULL DEFAULT 3,
      laundry_status TEXT NOT NULL DEFAULT 'clean' CHECK (laundry_status IN ('clean', 'needs_wash')),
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
    ) VALUES (
      'legacy-1', 'Legacy Oxford', 'casual-shirts', 'relaxed', 'cotton', 2, 1,
      3, 'clean', '2025-01-01T00:00:00.000Z', '2025-01-01T00:00:00.000Z'
    );
  `);
  legacyDb.close();

  process.env.DATA_DIR = tmpDir;

  try {
    const { getDb } = await import('../../db/index.js');
    const {
      createGarment,
      getGarmentById,
      recordOutfitWear,
      updateGarment,
    } = await import('../../db/repositories.js');

    // Legacy row is preserved
    const legacy = getGarmentById('legacy-1');
    assert.ok(legacy);
    assert.equal(legacy.laundry_status, 'clean');
    assert.equal(legacy.wears_since_wash, 1);

    // New garment defaults to null for both laundry_status and wears_since_wash
    const woolSweater = createGarment(
      CreateGarmentSchema.parse({
        name: 'Shetland Wool Crewneck',
        category: 'sweaters',
        fabric: '100% Shetland wool',
        max_wears_before_wash: 5,
      })
    );
    assert.equal(woolSweater.laundry_status, null);
    assert.equal(woolSweater.wears_since_wash, null);

    // Wearing an untracked garment increments wear_count but keeps cleanliness & wears_since_wash null
    recordOutfitWear({
      garmentIds: [woolSweater.id, 'legacy-1'],
      valetId: 'kenji',
      occasion: 'Everyday',
      briefing: null,
      weatherSnapshot: null,
    });

    const woolAfterWear = getGarmentById(woolSweater.id)!;
    assert.equal(woolAfterWear.wear_count, 1);
    assert.equal(woolAfterWear.laundry_status, null);
    assert.equal(woolAfterWear.wears_since_wash, null);

    const legacyAfterWear = getGarmentById('legacy-1')!;
    assert.equal(legacyAfterWear.wear_count, 3);
    assert.equal(legacyAfterWear.wears_since_wash, 2);
    assert.equal(legacyAfterWear.laundry_status, 'clean');

    // Tracking cleanliness on the wool sweater sets wears_since_wash to 0 if not specified
    const trackedWool = updateGarment(woolSweater.id, {
      laundry_status: 'clean',
    })!;
    assert.equal(trackedWool.laundry_status, 'clean');
    assert.equal(trackedWool.wears_since_wash, 0);

    // Clearing cleanliness back to null also clears wears_since_wash
    const untrackedAgain = updateGarment(woolSweater.id, {
      laundry_status: null,
    })!;
    assert.equal(untrackedAgain.laundry_status, null);
    assert.equal(untrackedAgain.wears_since_wash, null);

    getDb().close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
