import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { migrateGarmentCategories, migrateGarmentColumns } from '../../db/index.js';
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
      price: 220,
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
  assert.equal(draft.brand, 'Kuro');
  assert.equal(draft.purchase_price, 220);
  assert.equal(draft.category, 'jackets');
  assert.equal(draft.silhouette, 'boxy');
  assert.equal(draft.weather_sensitive, true);
  assert.deepEqual(draft.colors, ['Raw Indigo']);
  assert.equal(draft.size, 'L');
  assert.equal(draft.store_url, 'https://shop.example.com/products/selvedge-jacket');
  assert.ok(draft.description.includes('Raw Indigo'));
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
      price: null,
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
  assert.equal(draft.brand, null);
  assert.equal(draft.purchase_price, null);
  assert.equal(draft.category, 'sweaters');
  assert.equal(draft.silhouette, 'relaxed');
  assert.equal(draft.fabric, '100% merino wool');
  assert.deepEqual(draft.colors, ['oatmeal']);
  assert.equal(draft.size, 'M');
  assert.equal(draft.store_url, null);
});

test('migrateGarmentColumns adds size, store_url, description, brand, purchase_date, purchase_price, and condition idempotently without losing legacy rows', () => {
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
  assert.ok(colNames.has('store_url'));
  assert.ok(colNames.has('description'));
  assert.ok(colNames.has('brand'));
  assert.ok(colNames.has('purchase_date'));
  assert.ok(colNames.has('purchase_price'));
  assert.ok(colNames.has('condition'));

  const row = db
    .prepare(
      'SELECT id, name, brand, size, store_url, purchase_date, purchase_price, condition, description FROM garments WHERE id = ?'
    )
    .get('g-1') as Record<string, unknown>;
  assert.equal(row.name, 'Legacy Tee');
  assert.equal(row.brand, null);
  assert.equal(row.size, null);
  assert.equal(row.store_url, null);
  assert.equal(row.purchase_date, null);
  assert.equal(row.purchase_price, null);
  assert.equal(row.condition, null);
  assert.equal(row.description, null);

  db.close();
});

test('migrateGarmentCategories drops legacy CHECK constraint and maps legacy category slugs', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE garments (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('top', 'outerwear', 'bottom', 'footwear', 'accessory')),
      silhouette TEXT NOT NULL CHECK (silhouette IN ('boxy', 'cropped', 'wide', 'tailored', 'relaxed')),
      fabric TEXT NOT NULL,
      warmth TEXT NOT NULL DEFAULT 'mid' CHECK (warmth IN ('light', 'mid', 'heavy')),
      weather_sensitive INTEGER NOT NULL DEFAULT 0,
      colors TEXT NOT NULL DEFAULT '[]',
      size TEXT,
      store_url TEXT,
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
    CREATE TABLE outfit_logs (
      id TEXT PRIMARY KEY,
      worn_at TEXT NOT NULL,
      valet_id TEXT NOT NULL,
      occasion TEXT NOT NULL DEFAULT 'Everyday',
      briefing TEXT,
      weather_snapshot TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE outfit_log_items (
      outfit_log_id TEXT NOT NULL REFERENCES outfit_logs(id) ON DELETE CASCADE,
      garment_id TEXT NOT NULL REFERENCES garments(id) ON DELETE CASCADE,
      PRIMARY KEY (outfit_log_id, garment_id)
    );
    INSERT INTO garments (id, name, category, silhouette, fabric, laundry_status, created_at, updated_at)
    VALUES
      ('g-top', 'Tee', 'top', 'boxy', 'cotton', 'clean', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
      ('g-out', 'Jacket', 'outerwear', 'cropped', 'canvas', 'needs_wash', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
      ('g-bot', 'Chinos', 'bottom', 'wide', 'twill', 'clean', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z'),
      ('g-acc', 'Cap', 'accessory', 'relaxed', 'cotton', 'clean', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z');
    INSERT INTO outfit_logs (id, worn_at, valet_id, created_at)
    VALUES ('log-1', '2026-01-02T00:00:00Z', 'chino', '2026-01-02T00:00:00Z');
    INSERT INTO outfit_log_items (outfit_log_id, garment_id) VALUES ('log-1', 'g-top');
  `);

  migrateGarmentCategories(db);
  // Idempotent on second run
  migrateGarmentCategories(db);

  const cols = db
    .prepare('PRAGMA table_info(garments)')
    .all() as Array<{ name: string }>;
  const colNames = new Set(cols.map((c) => c.name));
  assert.ok(colNames.has('brand'));
  assert.ok(colNames.has('purchase_date'));
  assert.ok(colNames.has('purchase_price'));
  assert.ok(colNames.has('condition'));
  assert.ok(colNames.has('care_status'));
  assert.equal(colNames.has('laundry_status'), false);
  assert.equal(colNames.has('wear_count'), false);
  assert.equal(colNames.has('wears_since_wash'), false);
  assert.equal(colNames.has('max_wears_before_wash'), false);

  const rows = db
    .prepare('SELECT id, category, care_status FROM garments ORDER BY id')
    .all() as Array<{ id: string; category: string; care_status: string }>;
  const map = new Map(rows.map((r) => [r.id, r.category]));
  const careMap = new Map(rows.map((r) => [r.id, r.care_status]));
  assert.equal(map.get('g-top'), 't-shirts');
  assert.equal(map.get('g-out'), 'jackets');
  assert.equal(map.get('g-bot'), 'pants-shorts');
  assert.equal(map.get('g-acc'), 'accessories');
  assert.equal(careMap.get('g-top'), 'ready');
  assert.equal(careMap.get('g-out'), 'in_laundry');

  // Verify custom categories can now be inserted without CHECK failure
  db.prepare(
    `INSERT INTO garments (id, name, category, silhouette, fabric, created_at, updated_at)
     VALUES ('g-custom', 'Linen Robe', 'loungewear', 'relaxed', 'linen', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
  ).run();

  const customRow = db
    .prepare('SELECT category, care_status FROM garments WHERE id = ?')
    .get('g-custom') as { category: string; care_status: string };
  assert.equal(customRow.category, 'loungewear');
  assert.equal(customRow.care_status, 'ready');

  // Verify outfit_log_items foreign key rows survived
  const logItem = db
    .prepare('SELECT garment_id FROM outfit_log_items WHERE outfit_log_id = ?')
    .get('log-1') as { garment_id: string };
  assert.equal(logItem.garment_id, 'g-top');

  db.close();
});

test('processImageBuffer and saveGarmentImageFromBuffer preserve higher-res 2048x2048 full and 640x800 thumb WebP', async () => {
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const sharp = (await import('sharp')).default;
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-uploads-test-'));
  process.env.DATA_DIR = tempDataDir;

  const { processImageBuffer } = await import('../productScraper.js');
  const { saveGarmentImageFromBuffer, resolveUploadPath } = await import(
    '../uploads.js'
  );

  try {
    const portraitPng = await sharp({
      create: {
        width: 2400,
        height: 3200,
        channels: 3,
        background: { r: 230, g: 225, b: 215 },
      },
    })
      .png()
      .toBuffer();

    const fullScrapedPortrait = await processImageBuffer(portraitPng, 'full');
    assert.equal(fullScrapedPortrait.mime, 'image/webp');
    const scrapedPortraitMeta = await sharp(
      Buffer.from(fullScrapedPortrait.data, 'base64')
    ).metadata();
    assert.equal(scrapedPortraitMeta.width, 1536);
    assert.equal(scrapedPortraitMeta.height, 2048);

    const savedPortrait = await saveGarmentImageFromBuffer(portraitPng, 'image/png');
    assert.equal(savedPortrait.width, 1536);
    assert.equal(savedPortrait.height, 2048);
    assert.ok(savedPortrait.size_bytes > 0);
    const portraitMainFile = resolveUploadPath(path.basename(savedPortrait.image_path));
    const portraitThumbFile = resolveUploadPath(path.basename(savedPortrait.thumb_path));
    assert.ok(portraitMainFile);
    assert.ok(portraitThumbFile);

    const portraitMainMeta = await sharp(portraitMainFile).metadata();
    const portraitThumbMeta = await sharp(portraitThumbFile).metadata();
    assert.equal(portraitMainMeta.width, 1536);
    assert.equal(portraitMainMeta.height, 2048);
    assert.equal(portraitThumbMeta.width, 600);
    assert.equal(portraitThumbMeta.height, 800);

    const landscapePng = await sharp({
      create: {
        width: 3200,
        height: 2400,
        channels: 3,
        background: { r: 215, g: 220, b: 225 },
      },
    })
      .png()
      .toBuffer();

    const fullScrapedLandscape = await processImageBuffer(landscapePng, 'full');
    assert.equal(fullScrapedLandscape.mime, 'image/webp');
    const scrapedLandscapeMeta = await sharp(
      Buffer.from(fullScrapedLandscape.data, 'base64')
    ).metadata();
    assert.equal(scrapedLandscapeMeta.width, 2048);
    assert.equal(scrapedLandscapeMeta.height, 1536);

    const savedLandscape = await saveGarmentImageFromBuffer(landscapePng, 'image/png');
    assert.equal(savedLandscape.width, 2048);
    assert.equal(savedLandscape.height, 1536);
    const landscapeMainFile = resolveUploadPath(path.basename(savedLandscape.image_path));
    const landscapeThumbFile = resolveUploadPath(path.basename(savedLandscape.thumb_path));
    assert.ok(landscapeMainFile);
    assert.ok(landscapeThumbFile);

    const landscapeMainMeta = await sharp(landscapeMainFile).metadata();
    const landscapeThumbMeta = await sharp(landscapeThumbFile).metadata();
    assert.equal(landscapeMainMeta.width, 2048);
    assert.equal(landscapeMainMeta.height, 1536);
    assert.equal(landscapeThumbMeta.width, 640);
    assert.equal(landscapeThumbMeta.height, 480);
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
});

test('importGarmentFromUrl skips image processing when skip_images is true', async () => {
  const { importGarmentFromUrl } = await import('../garmentImport.js');
  const res = await importGarmentFromUrl({
    raw_text:
      'Heavyweight Cotton Twill Overshirt — 100% organic cotton twill boxy overshirt in olive.',
    color: 'Olive',
    size: 'L',
    skip_images: true,
  });

  assert.equal(res.image, null);
  assert.deepEqual(res.candidate_images, []);
  assert.equal(res.selected_image_url, null);
  assert.equal(res.draft.size, 'L');
  assert.deepEqual(res.draft.colors, ['Olive']);
});

test('import and description draft schemas accept llm_mode values', async () => {
  const {
    DraftGarmentDescriptionRequestSchema,
    ImportGarmentFromUrlRequestSchema,
  } = await import('@tansu/shared');

  const importNeon = ImportGarmentFromUrlRequestSchema.parse({
    raw_text: 'Boxy wool jacket',
    llm_mode: 'gemini_neon',
  });
  assert.equal(importNeon.llm_mode, 'gemini_neon');

  const importDefault = ImportGarmentFromUrlRequestSchema.parse({
    url: 'https://shop.example.com/item',
    llm_mode: 'default',
  });
  assert.equal(importDefault.llm_mode, 'default');

  const draftNeon = DraftGarmentDescriptionRequestSchema.parse({
    category: 'jackets',
    llm_mode: 'gemini_neon',
  });
  assert.equal(draftNeon.llm_mode, 'gemini_neon');

  const draftDefault = DraftGarmentDescriptionRequestSchema.parse({
    category: 'jackets',
    llm_mode: 'default',
  });
  assert.equal(draftDefault.llm_mode, 'default');
});



