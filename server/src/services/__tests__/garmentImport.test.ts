import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { migrateGarmentColumns } from '../../db/index.js';
import { buildLocalFallbackDraft } from '../garmentImport.js';

test('buildLocalFallbackDraft applies user color & size overrides and garment heuristics', () => {
  const draft = buildLocalFallbackDraft({
    scraped: {
      url: 'https://shop.example.com/products/selvedge-jacket',
      title: '14oz Japanese Selvedge Denim Chore Jacket',
      brand: 'Kuro',
      description: 'Boxy cropped workwear jacket with copper rivets and twin chest pockets.',
      material: null,
      category: null,
      colors: ['black', 'indigo'],
      cleanedText: '100% cotton 14oz raw selvedge denim. Made in Okayama.',
      candidateImages: [],
      shopifyTags: [],
    },
    colorInput: 'Raw Indigo',
    sizeInput: 'L',
    sourceUrl: 'https://shop.example.com/products/selvedge-jacket',
  });

  assert.equal(draft.name, '14oz Japanese Selvedge Denim Chore Jacket');
  assert.equal(draft.category, 'outerwear');
  assert.equal(draft.silhouette, 'boxy');
  assert.equal(draft.weather_sensitive, true);
  assert.deepEqual(draft.colors, ['Raw Indigo']);
  assert.equal(draft.size, 'L');
  assert.equal(draft.source_url, 'https://shop.example.com/products/selvedge-jacket');
  assert.ok(draft.description.includes('Raw Indigo'));
  assert.ok(draft.max_wears_before_wash >= 15);
});

test('buildLocalFallbackDraft works from raw pasted text when no URL was scraped', () => {
  const draft = buildLocalFallbackDraft({
    scraped: {
      url: '',
      title: null,
      brand: null,
      description: null,
      material: null,
      category: null,
      colors: [],
      cleanedText:
        'Merino Wool Ribbed Knit Cardigan — 100% merino wool heavyweight knitwear with horn buttons and relaxed drape.',
      candidateImages: [],
      shopifyTags: [],
    },
    colorInput: 'oatmeal',
    sizeInput: 'M',
    sourceUrl: null,
  });

  assert.equal(draft.name, 'Merino Wool Ribbed Knit Cardigan');
  assert.equal(draft.category, 'outerwear');
  assert.equal(draft.silhouette, 'relaxed');
  assert.equal(draft.fabric, '100% merino wool');
  assert.deepEqual(draft.colors, ['oatmeal']);
  assert.equal(draft.size, 'M');
  assert.equal(draft.source_url, null);
});

test('migrateGarmentColumns adds size, description, and source_url idempotently without losing legacy rows', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE garments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      silhouette TEXT NOT NULL,
      fabric TEXT NOT NULL,
      warmth TEXT NOT NULL DEFAULT 'mid',
      weather_sensitive INTEGER NOT NULL DEFAULT 0,
      colors TEXT NOT NULL DEFAULT '[]',
      image_path TEXT,
      thumb_path TEXT,
      wear_count INTEGER NOT NULL DEFAULT 0,
      wears_since_wash INTEGER NOT NULL DEFAULT 0,
      max_wears_before_wash INTEGER NOT NULL DEFAULT 3,
      laundry_status TEXT NOT NULL DEFAULT 'clean',
      last_worn_at TEXT,
      last_washed_at TEXT,
      notes TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO garments (
      id, name, category, silhouette, fabric, created_at, updated_at
    ) VALUES (
      'g-1', 'Legacy Tee', 'top', 'boxy', 'cotton', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'
    );
  `);

  migrateGarmentColumns(db);
  // Running a second time must be a safe no-op
  migrateGarmentColumns(db);

  const cols = db
    .prepare('PRAGMA table_info(garments)')
    .all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  assert.ok(colNames.has('size'));
  assert.ok(colNames.has('description'));
  assert.ok(colNames.has('source_url'));

  const row = db
    .prepare('SELECT id, name, size, description, source_url FROM garments WHERE id = ?')
    .get('g-1') as Record<string, unknown>;
  assert.equal(row.name, 'Legacy Tee');
  assert.equal(row.size, null);
  assert.equal(row.description, null);
  assert.equal(row.source_url, null);

  db.close();
});
