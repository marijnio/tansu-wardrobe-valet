import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BackupGarmentSchema,
  CreateGarmentSchema,
  OptionalConditionSchema,
  OptionalPurchaseDateSchema,
  OptionalPurchasePriceSchema,
  UpdateGarmentSchema,
  computeCostPerWear,
  sortGarments,
} from '@tansu/shared';

test('OptionalPurchaseDateSchema validates calendar dates and normalizes empty strings', () => {
  assert.equal(OptionalPurchaseDateSchema.parse('2025-10-14'), '2025-10-14');
  assert.equal(OptionalPurchaseDateSchema.parse(' 2024-02-29 '), '2024-02-29');
  assert.equal(OptionalPurchaseDateSchema.parse(''), null);
  assert.equal(OptionalPurchaseDateSchema.parse('   '), null);
  assert.equal(OptionalPurchaseDateSchema.parse(null), null);
  assert.equal(OptionalPurchaseDateSchema.parse(undefined), undefined);

  assert.throws(() => OptionalPurchaseDateSchema.parse('2025-02-31'));
  assert.throws(() => OptionalPurchaseDateSchema.parse('2025-02-29'));
  assert.throws(() => OptionalPurchaseDateSchema.parse('2025-13-01'));
  assert.throws(() => OptionalPurchaseDateSchema.parse('2025/10/14'));
  assert.throws(() => OptionalPurchaseDateSchema.parse('not-a-date'));
});

test('OptionalPurchasePriceSchema rounds to 2 decimals and rejects invalid amounts', () => {
  assert.equal(OptionalPurchasePriceSchema.parse(0), 0);
  assert.equal(OptionalPurchasePriceSchema.parse(125), 125);
  assert.equal(OptionalPurchasePriceSchema.parse(12.345), 12.35);
  assert.equal(OptionalPurchasePriceSchema.parse(null), null);

  assert.throws(() => OptionalPurchasePriceSchema.parse(-1));
  assert.throws(() => OptionalPurchasePriceSchema.parse(Number.NaN));
  assert.throws(() => OptionalPurchasePriceSchema.parse(Number.POSITIVE_INFINITY));
  assert.throws(() => OptionalPurchasePriceSchema.parse(1000001));
});

test('OptionalConditionSchema accepts Vinted condition tiers and rejects unknown values', () => {
  assert.equal(OptionalConditionSchema.parse('new_with_tags'), 'new_with_tags');
  assert.equal(
    OptionalConditionSchema.parse('new_without_tags'),
    'new_without_tags'
  );
  assert.equal(OptionalConditionSchema.parse('very_good'), 'very_good');
  assert.equal(OptionalConditionSchema.parse('good'), 'good');
  assert.equal(OptionalConditionSchema.parse('satisfactory'), 'satisfactory');
  assert.equal(OptionalConditionSchema.parse(null), null);

  assert.throws(() => OptionalConditionSchema.parse('mint'));
});

test('CreateGarmentSchema, UpdateGarmentSchema, and BackupGarmentSchema preserve backward compatibility', () => {
  const legacyBackup = BackupGarmentSchema.parse({
    name: 'Legacy Chore Coat',
    category: 'jackets',
    fabric: '12oz canvas',
  });
  assert.equal(legacyBackup.name, 'Legacy Chore Coat');
  assert.equal(legacyBackup.brand, undefined);
  assert.equal(legacyBackup.purchase_date, undefined);

  const created = CreateGarmentSchema.parse({
    name: 'Selvedge Denim',
    brand: '  Nudie Jeans  ',
    category: 'pants-shorts',
    fabric: '14oz raw denim',
    purchase_date: '2025-11-02',
    purchase_price: 179.994,
    condition: 'very_good',
  });
  assert.equal(created.brand, 'Nudie Jeans');
  assert.equal(created.purchase_date, '2025-11-02');
  assert.equal(created.purchase_price, 179.99);
  assert.equal(created.condition, 'very_good');

  const clearedPatch = UpdateGarmentSchema.parse({
    brand: '',
    purchase_date: '',
    purchase_price: null,
    condition: null,
  });
  assert.equal(clearedPatch.brand, null);
  assert.equal(clearedPatch.purchase_date, null);
  assert.equal(clearedPatch.purchase_price, null);
  assert.equal(clearedPatch.condition, null);
});

test('computeCostPerWear computes rounded cost per wear and handles zero/null gracefully', () => {
  assert.equal(computeCostPerWear(null, 5), null);
  assert.equal(computeCostPerWear(undefined, 5), null);
  assert.equal(computeCostPerWear(120, 0), null);
  assert.equal(computeCostPerWear(0, 4), 0);
  assert.equal(computeCostPerWear(100, 3), 33.33);
  assert.equal(computeCostPerWear(120, 8), 15);
});

test('sortGarments handles all 7 sort modes including null-last and 0-wear CPW rules', () => {
  const items = [
    {
      id: 'undated-unpriced',
      created_at: '2026-01-01T00:00:00Z',
      purchase_date: null,
      purchase_price: null,
      wear_count: 10,
    },
    {
      id: 'old-cheap',
      created_at: '2026-01-02T00:00:00Z',
      purchase_date: '2024-03-10',
      purchase_price: 40,
      wear_count: 8, // CPW 5
    },
    {
      id: 'new-unworn-expensive',
      created_at: '2026-01-03T00:00:00Z',
      purchase_date: '2026-05-01',
      purchase_price: 200,
      wear_count: 0, // effective CPW 200 (0 wears)
    },
    {
      id: 'mid-one-wear-same-eff',
      created_at: '2026-01-04T00:00:00Z',
      purchase_date: '2025-07-15',
      purchase_price: 200,
      wear_count: 1, // CPW 200 (1 wear)
    },
    {
      id: 'unworn-moderate',
      created_at: '2026-01-05T00:00:00Z',
      purchase_date: null,
      purchase_price: 80,
      wear_count: 0, // effective CPW 80 (0 wears)
    },
  ];

  assert.deepEqual(
    sortGarments(items, 'created_desc').map((i) => i.id),
    [
      'unworn-moderate',
      'mid-one-wear-same-eff',
      'new-unworn-expensive',
      'old-cheap',
      'undated-unpriced',
    ]
  );

  // Purchase date newest: dated items newest first, undated items last by created_desc
  assert.deepEqual(
    sortGarments(items, 'purchase_date_desc').map((i) => i.id),
    [
      'new-unworn-expensive',
      'mid-one-wear-same-eff',
      'old-cheap',
      'unworn-moderate',
      'undated-unpriced',
    ]
  );

  // Purchase date oldest: dated items oldest first, undated items last by created_desc
  assert.deepEqual(
    sortGarments(items, 'purchase_date_asc').map((i) => i.id),
    [
      'old-cheap',
      'mid-one-wear-same-eff',
      'new-unworn-expensive',
      'unworn-moderate',
      'undated-unpriced',
    ]
  );

  assert.deepEqual(
    sortGarments(items, 'wears_desc').map((i) => i.id),
    [
      'undated-unpriced',
      'old-cheap',
      'mid-one-wear-same-eff',
      'unworn-moderate',
      'new-unworn-expensive',
    ]
  );

  assert.deepEqual(
    sortGarments(items, 'wears_asc').map((i) => i.id),
    [
      'unworn-moderate',
      'new-unworn-expensive',
      'mid-one-wear-same-eff',
      'old-cheap',
      'undated-unpriced',
    ]
  );

  // CPW highest: 0-wear ties rank before >=1-wear ties; unpriced last
  assert.deepEqual(
    sortGarments(items, 'cpw_desc').map((i) => i.id),
    [
      'new-unworn-expensive',
      'mid-one-wear-same-eff',
      'unworn-moderate',
      'old-cheap',
      'undated-unpriced',
    ]
  );

  // CPW lowest: worn items ascending (5 then 200), then unworn priced items ascending (80 then 200), then unpriced
  assert.deepEqual(
    sortGarments(items, 'cpw_asc').map((i) => i.id),
    [
      'old-cheap',
      'mid-one-wear-same-eff',
      'unworn-moderate',
      'new-unworn-expensive',
      'undated-unpriced',
    ]
  );
});

test('SQLite CRUD, clearing fields to null, currency setting, and backup round-trip work end to end', async () => {
  const tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-meta-test-'));
  process.env.DATA_DIR = tempDataDir;

  const { getDb } = await import('../../db/index.js');
  const {
    createGarment,
    getGarmentById,
    getSettings,
    listGarments,
    updateGarment,
    updateSettings,
  } = await import('../../db/repositories.js');
  const { exportWardrobeBackup, importWardrobeBackup } = await import(
    '../backup.js'
  );

  try {
    const initialSettings = getSettings();
    assert.equal(initialSettings.currency, 'EUR');

    const updatedSettings = updateSettings({ currency: 'GBP' });
    assert.equal(updatedSettings.currency, 'GBP');

    const created = createGarment({
      name: 'Duck Canvas Chore Coat',
      brand: 'Carhartt WIP',
      category: 'jackets',
      silhouette: 'cropped',
      fabric: '12oz organic duck canvas',
      warmth: 'mid',
      weather_sensitive: false,
      colors: ['olive'],
      size: 'L',
      store_url: 'https://example.com/chore-coat',
      purchase_date: '2025-09-18',
      purchase_price: 185,
      condition: 'very_good',
      max_wears_before_wash: 12,
      laundry_status: 'clean',
      notes: null,
      description: null,
    });

    assert.equal(created.brand, 'Carhartt WIP');
    assert.equal(created.purchase_date, '2025-09-18');
    assert.equal(created.purchase_price, 185);
    assert.equal(created.condition, 'very_good');

    const freeItem = createGarment({
      name: 'Gift Scarf',
      brand: null,
      category: 'accessories',
      silhouette: 'relaxed',
      fabric: 'merino wool',
      warmth: 'mid',
      weather_sensitive: false,
      colors: ['navy'],
      purchase_price: 0,
      max_wears_before_wash: 20,
      laundry_status: 'clean',
    });
    assert.equal(freeItem.purchase_price, 0);

    // Export backup & verify fields are included
    const backup = exportWardrobeBackup({ includePhotos: false });
    const exportedCoat = backup.garments.find((g) => g.id === created.id);
    assert.ok(exportedCoat);
    assert.equal(exportedCoat.brand, 'Carhartt WIP');
    assert.equal(exportedCoat.purchase_date, '2025-09-18');
    assert.equal(exportedCoat.purchase_price, 185);
    assert.equal(exportedCoat.condition, 'very_good');

    // Clear fields via updateGarment(null)
    const cleared = updateGarment(created.id, {
      brand: null,
      purchase_date: null,
      purchase_price: null,
      condition: null,
    });
    assert.ok(cleared);
    assert.equal(cleared.brand, null);
    assert.equal(cleared.purchase_date, null);
    assert.equal(cleared.purchase_price, null);
    assert.equal(cleared.condition, null);

    // Replace-import from exported backup restores original metadata + supports legacy entries without new fields
    const importRes = await importWardrobeBackup({
      mode: 'replace',
      backup: {
        ...backup,
        garments: [
          ...backup.garments,
          {
            id: 'legacy-backup-item',
            name: 'Legacy Backup Tee',
            category: 't-shirts',
            silhouette: 'boxy',
            fabric: 'cotton',
            warmth: 'light',
            weather_sensitive: false,
            colors: ['white'],
            wear_count: 2,
            wears_since_wash: 0,
            max_wears_before_wash: 2,
            laundry_status: 'clean',
            archived: false,
          },
        ],
      },
    });
    assert.equal(importRes.imported_garments, 3);

    const restoredCoat = getGarmentById(created.id);
    assert.ok(restoredCoat);
    assert.equal(restoredCoat.brand, 'Carhartt WIP');
    assert.equal(restoredCoat.purchase_date, '2025-09-18');
    assert.equal(restoredCoat.purchase_price, 185);
    assert.equal(restoredCoat.condition, 'very_good');

    const restoredLegacy = getGarmentById('legacy-backup-item');
    assert.ok(restoredLegacy);
    assert.equal(restoredLegacy.brand, null);
    assert.equal(restoredLegacy.purchase_date, null);
    assert.equal(restoredLegacy.purchase_price, null);
    assert.equal(restoredLegacy.condition, null);

    assert.equal(listGarments().length, 3);
  } finally {
    try {
      getDb().close();
    } catch {
      // Ignore close error
    }
    fs.rmSync(tempDataDir, { recursive: true, force: true });
  }
});
