import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  BulkDeleteGarmentsRequestSchema,
  BulkGarmentPatchSchema,
  BulkUpdateGarmentsRequestSchema,
  CreateGarmentSchema,
} from '@tansu/shared';

test('Bulk schemas validate allowed patches, deltas, extra fields, and reject invalid payloads', () => {
  const validPatch = BulkGarmentPatchSchema.parse({
    condition: 'very_good',
    laundry_status: 'clean',
    wears_since_wash: 0,
    max_wears_before_wash: 5,
    wear_count_delta: -2,
    category: 'sweaters',
    silhouette: 'boxy',
    warmth: 'heavy',
    weather_sensitive: true,
    brand: '  Auralee  ',
    size: '4',
  });
  assert.equal(validPatch.condition, 'very_good');
  assert.equal(validPatch.brand, 'Auralee');
  assert.equal(validPatch.wear_count_delta, -2);

  const validClearPatch = BulkGarmentPatchSchema.parse({
    condition: null,
    laundry_status: null,
    wears_since_wash: null,
    brand: '',
    size: '',
  });
  assert.equal(validClearPatch.condition, null);
  assert.equal(validClearPatch.laundry_status, null);
  assert.equal(validClearPatch.wears_since_wash, null);
  assert.equal(validClearPatch.brand, null);
  assert.equal(validClearPatch.size, null);

  // Reject empty patch
  assert.throws(() => BulkGarmentPatchSchema.parse({}));

  // Reject setting both wear_count and wear_count_delta
  assert.throws(() =>
    BulkGarmentPatchSchema.parse({
      wear_count: 5,
      wear_count_delta: 1,
    })
  );

  // Reject unknown keys (.strict())
  assert.throws(() =>
    BulkGarmentPatchSchema.parse({
      condition: 'good',
      unknown_field: 123,
    })
  );

  // Reject out-of-range values
  assert.throws(() =>
    BulkGarmentPatchSchema.parse({ max_wears_before_wash: 0 })
  );
  assert.throws(() =>
    BulkGarmentPatchSchema.parse({ max_wears_before_wash: 61 })
  );
  assert.throws(() => BulkGarmentPatchSchema.parse({ wear_count: -1 }));

  // Request schemas
  assert.ok(
    BulkUpdateGarmentsRequestSchema.parse({
      ids: ['g-1', 'g-2'],
      patch: { condition: 'good' },
    })
  );
  assert.ok(
    BulkUpdateGarmentsRequestSchema.parse({
      updates: [
        { id: 'g-1', patch: { wear_count: 3 } },
        { id: 'g-2', patch: { laundry_status: null } },
      ],
    })
  );
  assert.throws(() =>
    BulkUpdateGarmentsRequestSchema.parse({
      ids: [],
      patch: { condition: 'good' },
    })
  );
  assert.throws(() =>
    BulkUpdateGarmentsRequestSchema.parse({
      updates: [],
    })
  );

  assert.ok(BulkDeleteGarmentsRequestSchema.parse({ ids: ['g-1'] }));
  assert.throws(() => BulkDeleteGarmentsRequestSchema.parse({ ids: [] }));
});

test('Bulk repository operations, undo round-trip, and HTTP routes work end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-bulk-'));
  process.env.DATA_DIR = tmpDir;

  try {
    const { getDb } = await import('../../db/index.js');
    const {
      bulkDeleteGarments,
      bulkUpdateGarments,
      createGarment,
      getGarmentById,
    } = await import('../../db/repositories.js');
    const { garmentRoutes } = await import('../../routes/garments.js');

    // Initialize schema
    getDb();

    const g1 = createGarment(
      CreateGarmentSchema.parse({
        name: 'Loopwheel Sweatshirt',
        brand: 'Warehouse',
        category: 'sweaters',
        silhouette: 'boxy',
        fabric: '100% cotton fleece',
        warmth: 'mid',
        size: 'L',
        condition: 'good',
        wear_count: 5,
        wears_since_wash: 2,
        max_wears_before_wash: 4,
        laundry_status: 'clean',
      }),
      {
        last_worn_at: '2026-01-10T12:00:00.000Z',
        last_washed_at: '2026-01-02T09:00:00.000Z',
      }
    );

    const g2 = createGarment(
      CreateGarmentSchema.parse({
        name: 'Oxford Button-Down',
        brand: 'Kamakura',
        category: 'casual-shirts',
        silhouette: 'tailored',
        fabric: 'cotton oxford',
        warmth: 'light',
        size: 'M',
        condition: null,
        wear_count: 1,
        wears_since_wash: 3,
        max_wears_before_wash: 2,
        laundry_status: 'needs_wash',
      }),
      {
        last_worn_at: '2026-01-12T08:00:00.000Z',
        last_washed_at: '2026-01-01T08:00:00.000Z',
      }
    );

    const g3 = createGarment(
      CreateGarmentSchema.parse({
        name: 'Selvedge Denim Jacket',
        brand: 'OrSlow',
        category: 'jackets',
        silhouette: 'relaxed',
        fabric: '13.5oz denim',
        warmth: 'mid',
        size: '2',
        condition: 'very_good',
        wear_count: 0,
        laundry_status: null,
      })
    );

    assert.equal(g1.wear_count, 5);
    assert.equal(g3.wears_since_wash, null);

    // 1. Uniform condition update + clear
    const condSet = bulkUpdateGarments({
      ids: [g1.id, g2.id],
      patch: { condition: 'very_good' },
    });
    assert.equal(condSet.updated.length, 2);
    assert.equal(getGarmentById(g1.id)!.condition, 'very_good');
    assert.equal(getGarmentById(g2.id)!.condition, 'very_good');

    const condClear = bulkUpdateGarments({
      ids: [g2.id],
      patch: { condition: null },
    });
    assert.equal(condClear.updated.length, 1);
    assert.equal(getGarmentById(g2.id)!.condition, null);

    // Restore g1.condition back to 'good' before comprehensive undo test
    bulkUpdateGarments({ ids: [g1.id], patch: { condition: 'good' } });

    // 2. Cleanliness rules:
    // - 'clean' resets wears_since_wash even when g1 was already 'clean' with wears_since_wash: 2
    // - 'needs_wash' preserves wears_since_wash
    // - null clears wears_since_wash
    const cleanRes = bulkUpdateGarments({
      ids: [g1.id, g2.id],
      patch: { laundry_status: 'clean' },
    });
    assert.equal(getGarmentById(g1.id)!.laundry_status, 'clean');
    assert.equal(getGarmentById(g1.id)!.wears_since_wash, 0);
    assert.notEqual(
      getGarmentById(g1.id)!.last_washed_at,
      '2026-01-02T09:00:00.000Z'
    );
    assert.equal(getGarmentById(g2.id)!.laundry_status, 'clean');
    assert.equal(getGarmentById(g2.id)!.wears_since_wash, 0);

    // Undo cleanliness update and verify exact restoration!
    bulkUpdateGarments({ updates: cleanRes.undoUpdates });
    assert.equal(getGarmentById(g1.id)!.laundry_status, 'clean');
    assert.equal(getGarmentById(g1.id)!.wears_since_wash, 2);
    assert.equal(
      getGarmentById(g1.id)!.last_washed_at,
      '2026-01-02T09:00:00.000Z'
    );
    assert.equal(getGarmentById(g2.id)!.laundry_status, 'needs_wash');
    assert.equal(getGarmentById(g2.id)!.wears_since_wash, 3);
    assert.equal(
      getGarmentById(g2.id)!.last_washed_at,
      '2026-01-01T08:00:00.000Z'
    );

    // Setting needs_wash on g1 preserves wears_since_wash: 2
    const needsWashRes = bulkUpdateGarments({
      ids: [g1.id],
      patch: { laundry_status: 'needs_wash' },
    });
    assert.equal(getGarmentById(g1.id)!.laundry_status, 'needs_wash');
    assert.equal(getGarmentById(g1.id)!.wears_since_wash, 2);
    bulkUpdateGarments({ updates: needsWashRes.undoUpdates });
    assert.equal(getGarmentById(g1.id)!.laundry_status, 'clean');
    assert.equal(getGarmentById(g1.id)!.wears_since_wash, 2);

    // Setting null clears wears_since_wash
    const untrackRes = bulkUpdateGarments({
      ids: [g2.id],
      patch: { laundry_status: null },
    });
    assert.equal(getGarmentById(g2.id)!.laundry_status, null);
    assert.equal(getGarmentById(g2.id)!.wears_since_wash, null);
    bulkUpdateGarments({ updates: untrackRes.undoUpdates });
    assert.equal(getGarmentById(g2.id)!.laundry_status, 'needs_wash');
    assert.equal(getGarmentById(g2.id)!.wears_since_wash, 3);

    // 3. Duplicate ID deduplication and wear_count_delta clamping at 0
    bulkUpdateGarments({
      ids: [g1.id, g1.id],
      patch: { wear_count_delta: 2 },
    });
    assert.equal(getGarmentById(g1.id)!.wear_count, 7);

    const clampDeltaRes = bulkUpdateGarments({
      ids: [g1.id, g2.id],
      patch: { wear_count_delta: -10 },
    });
    assert.equal(getGarmentById(g1.id)!.wear_count, 0);
    assert.equal(getGarmentById(g1.id)!.last_worn_at, null);
    assert.equal(getGarmentById(g2.id)!.wear_count, 0);
    assert.equal(getGarmentById(g2.id)!.last_worn_at, null);

    // Undo delta restores wear_count and last_worn_at!
    bulkUpdateGarments({ updates: clampDeltaRes.undoUpdates });
    assert.equal(getGarmentById(g1.id)!.wear_count, 7);
    assert.equal(
      getGarmentById(g1.id)!.last_worn_at,
      '2026-01-10T12:00:00.000Z'
    );
    assert.equal(getGarmentById(g2.id)!.wear_count, 1);
    assert.equal(
      getGarmentById(g2.id)!.last_worn_at,
      '2026-01-12T08:00:00.000Z'
    );
    // Reset g1 wear_count back to 5
    bulkUpdateGarments({ ids: [g1.id], patch: { wear_count: 5 } });

    // 4. Comprehensive heterogeneous multi-field bulk update + exact Undo round-trip
    const multiRes = bulkUpdateGarments({
      ids: [g1.id, g2.id, g3.id],
      patch: {
        condition: 'satisfactory',
        laundry_status: 'clean',
        max_wears_before_wash: 8,
        wear_count: 0,
        category: 'coats',
        silhouette: 'wide',
        warmth: 'heavy',
        weather_sensitive: true,
        brand: null,
        size: 'XL',
      },
    });
    assert.equal(multiRes.updated.length, 3);
    for (const id of [g1.id, g2.id, g3.id]) {
      const updated = getGarmentById(id)!;
      assert.equal(updated.condition, 'satisfactory');
      assert.equal(updated.laundry_status, 'clean');
      assert.equal(updated.wears_since_wash, 0);
      assert.equal(updated.max_wears_before_wash, 8);
      assert.equal(updated.wear_count, 0);
      assert.equal(updated.last_worn_at, null);
      assert.equal(updated.category, 'coats');
      assert.equal(updated.silhouette, 'wide');
      assert.equal(updated.warmth, 'heavy');
      assert.equal(updated.weather_sensitive, true);
      assert.equal(updated.brand, null);
      assert.equal(updated.size, 'XL');
    }

    // Undo all 3 heterogeneous garments back to original states
    bulkUpdateGarments({ updates: multiRes.undoUpdates });
    const g1After = getGarmentById(g1.id)!;
    const g2After = getGarmentById(g2.id)!;
    const g3After = getGarmentById(g3.id)!;

    assert.equal(g1After.condition, 'good');
    assert.equal(g1After.laundry_status, 'clean');
    assert.equal(g1After.wears_since_wash, 2);
    assert.equal(g1After.max_wears_before_wash, 4);
    assert.equal(g1After.wear_count, 5);
    assert.equal(g1After.last_worn_at, '2026-01-10T12:00:00.000Z');
    assert.equal(g1After.last_washed_at, '2026-01-02T09:00:00.000Z');
    assert.equal(g1After.category, 'sweaters');
    assert.equal(g1After.silhouette, 'boxy');
    assert.equal(g1After.warmth, 'mid');
    assert.equal(g1After.weather_sensitive, false);
    assert.equal(g1After.brand, 'Warehouse');
    assert.equal(g1After.size, 'L');

    assert.equal(g2After.condition, null);
    assert.equal(g2After.laundry_status, 'needs_wash');
    assert.equal(g2After.wears_since_wash, 3);
    assert.equal(g2After.max_wears_before_wash, 2);
    assert.equal(g2After.wear_count, 1);
    assert.equal(g2After.last_worn_at, '2026-01-12T08:00:00.000Z');
    assert.equal(g2After.last_washed_at, '2026-01-01T08:00:00.000Z');
    assert.equal(g2After.category, 'casual-shirts');
    assert.equal(g2After.silhouette, 'tailored');
    assert.equal(g2After.warmth, 'light');
    assert.equal(g2After.brand, 'Kamakura');
    assert.equal(g2After.size, 'M');

    assert.equal(g3After.condition, 'very_good');
    assert.equal(g3After.laundry_status, null);
    assert.equal(g3After.wears_since_wash, null);
    assert.equal(g3After.wear_count, 0);
    assert.equal(g3After.last_worn_at, null);
    assert.equal(g3After.last_washed_at, null);
    assert.equal(g3After.category, 'jackets');
    assert.equal(g3After.brand, 'OrSlow');
    assert.equal(g3After.size, '2');

    // 5. HTTP Route tests via Hono request()
    // Ensure PATCH /garments/bulk is NOT shadowed by /garments/:id
    const bulkPatchRes = await garmentRoutes.request('/garments/bulk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: [g1.id, g3.id],
        patch: { wears_since_wash: 4 },
      }),
    });
    assert.equal(bulkPatchRes.status, 200);
    const bulkPatchJson = (await bulkPatchRes.json()) as {
      updated_count: number;
      garments: Array<{ id: string; wears_since_wash: number | null }>;
      undo_updates: unknown[];
    };
    assert.equal(bulkPatchJson.updated_count, 2);
    assert.equal(bulkPatchJson.undo_updates.length, 2);
    assert.equal(getGarmentById(g1.id)!.wears_since_wash, 4);
    assert.equal(getGarmentById(g3.id)!.wears_since_wash, 4);

    // Invalid bulk payload returns 400
    const badBulkRes = await garmentRoutes.request('/garments/bulk', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: [g1.id],
        patch: {},
      }),
    });
    assert.equal(badBulkRes.status, 400);

    // GET /garments?condition=unspecified and ?condition=very_good
    const unspecRes = await garmentRoutes.request(
      '/garments?condition=unspecified'
    );
    assert.equal(unspecRes.status, 200);
    const unspecJson = (await unspecRes.json()) as {
      garments: Array<{ id: string }>;
    };
    assert.deepEqual(
      unspecJson.garments.map((g) => g.id),
      [g2.id]
    );

    const vgRes = await garmentRoutes.request('/garments?condition=very_good');
    assert.equal(vgRes.status, 200);
    const vgJson = (await vgRes.json()) as {
      garments: Array<{ id: string }>;
    };
    assert.deepEqual(
      vgJson.garments.map((g) => g.id),
      [g3.id]
    );

    // POST /garments accepts optional wear_count (JSON)
    const createJsonRes = await garmentRoutes.request('/garments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Vintage Tee',
        category: 't-shirts',
        fabric: 'cotton jersey',
        wear_count: 14,
      }),
    });
    assert.equal(createJsonRes.status, 201);
    const createdJson = (await createJsonRes.json()) as {
      garment: { id: string; wear_count: number };
    };
    assert.equal(createdJson.garment.wear_count, 14);

    // POST /garments accepts optional wear_count (FormData)
    const fd = new FormData();
    fd.set('name', 'FormData Jeans');
    fd.set('category', 'pants-shorts');
    fd.set('fabric', 'denim');
    fd.set('wear_count', '9');
    const createFormRes = await garmentRoutes.request('/garments', {
      method: 'POST',
      body: fd,
    });
    assert.equal(createFormRes.status, 201);
    const createdForm = (await createFormRes.json()) as {
      garment: { id: string; wear_count: number };
    };
    assert.equal(createdForm.garment.wear_count, 9);

    // POST /garments/bulk-delete deletes atomically and leaves others intact
    const bulkDelRes = await garmentRoutes.request('/garments/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids: [createdJson.garment.id, createdForm.garment.id],
      }),
    });
    assert.equal(bulkDelRes.status, 200);
    const bulkDelJson = (await bulkDelRes.json()) as {
      deleted_count: number;
      deleted_ids: string[];
    };
    assert.equal(bulkDelJson.deleted_count, 2);
    assert.equal(getGarmentById(createdJson.garment.id), null);
    assert.equal(getGarmentById(createdForm.garment.id), null);
    assert.ok(getGarmentById(g1.id));

    // Direct repository bulkDeleteGarments check
    const deletedDirect = bulkDeleteGarments([g2.id, g3.id, 'nonexistent-id']);
    assert.equal(deletedDirect.length, 2);
    assert.equal(getGarmentById(g2.id), null);
    assert.equal(getGarmentById(g3.id), null);
    assert.ok(getGarmentById(g1.id));

    getDb().close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
