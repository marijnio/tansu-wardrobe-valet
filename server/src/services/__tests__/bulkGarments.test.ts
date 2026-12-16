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

test('Bulk schemas validate allowed patches, extra fields, and reject invalid payloads', () => {
  const validPatch = BulkGarmentPatchSchema.parse({
    condition: 'very_good',
    care_status: 'needs_refresh',
    category: 'sweaters',
    silhouette: 'boxy',
    warmth: 'heavy',
    weather_sensitive: true,
    brand: '  Auralee  ',
    size: '4',
  });
  assert.equal(validPatch.condition, 'very_good');
  assert.equal(validPatch.care_status, 'needs_refresh');
  assert.equal(validPatch.brand, 'Auralee');

  const validClearPatch = BulkGarmentPatchSchema.parse({
    condition: null,
    brand: '',
    size: '',
  });
  assert.equal(validClearPatch.condition, null);
  assert.equal(validClearPatch.brand, null);
  assert.equal(validClearPatch.size, null);

  // Reject empty patch
  assert.throws(() => BulkGarmentPatchSchema.parse({}));

  // Reject unknown keys (.strict())
  assert.throws(() =>
    BulkGarmentPatchSchema.parse({
      condition: 'good',
      unknown_field: 123,
    })
  );

  // Reject invalid care_status values
  assert.throws(() =>
    BulkGarmentPatchSchema.parse({ care_status: 'clean' })
  );
  assert.throws(() => BulkGarmentPatchSchema.parse({ care_status: null }));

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
        { id: 'g-1', patch: { care_status: 'in_laundry' } },
        { id: 'g-2', patch: { care_status: 'ready' } },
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
        care_status: 'ready',
      })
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
        care_status: 'in_laundry',
      })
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
        care_status: 'needs_refresh',
      })
    );

    assert.equal(g1.care_status, 'ready');
    assert.equal(g2.care_status, 'in_laundry');
    assert.equal(g3.care_status, 'needs_refresh');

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

    // 2. Care status bulk updates + undo round-trip
    const refreshRes = bulkUpdateGarments({
      ids: [g1.id, g2.id],
      patch: { care_status: 'needs_refresh' },
    });
    assert.equal(getGarmentById(g1.id)!.care_status, 'needs_refresh');
    assert.equal(getGarmentById(g2.id)!.care_status, 'needs_refresh');

    bulkUpdateGarments({ updates: refreshRes.undoUpdates });
    assert.equal(getGarmentById(g1.id)!.care_status, 'ready');
    assert.equal(getGarmentById(g2.id)!.care_status, 'in_laundry');

    // 3. Duplicate ID deduplication
    const dedupRes = bulkUpdateGarments({
      ids: [g1.id, g1.id],
      patch: { care_status: 'in_laundry' },
    });
    assert.equal(dedupRes.updated.length, 1);
    assert.equal(getGarmentById(g1.id)!.care_status, 'in_laundry');
    bulkUpdateGarments({ updates: dedupRes.undoUpdates });
    assert.equal(getGarmentById(g1.id)!.care_status, 'ready');

    // 4. Comprehensive heterogeneous multi-field bulk update + exact Undo round-trip
    const multiRes = bulkUpdateGarments({
      ids: [g1.id, g2.id, g3.id],
      patch: {
        condition: 'satisfactory',
        care_status: 'in_laundry',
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
      assert.equal(updated.care_status, 'in_laundry');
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
    assert.equal(g1After.care_status, 'ready');
    assert.equal(g1After.category, 'sweaters');
    assert.equal(g1After.silhouette, 'boxy');
    assert.equal(g1After.warmth, 'mid');
    assert.equal(g1After.weather_sensitive, false);
    assert.equal(g1After.brand, 'Warehouse');
    assert.equal(g1After.size, 'L');

    assert.equal(g2After.condition, null);
    assert.equal(g2After.care_status, 'in_laundry');
    assert.equal(g2After.category, 'casual-shirts');
    assert.equal(g2After.silhouette, 'tailored');
    assert.equal(g2After.warmth, 'light');
    assert.equal(g2After.brand, 'Kamakura');
    assert.equal(g2After.size, 'M');

    assert.equal(g3After.condition, 'very_good');
    assert.equal(g3After.care_status, 'needs_refresh');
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
        patch: { care_status: 'in_laundry' },
      }),
    });
    assert.equal(bulkPatchRes.status, 200);
    const bulkPatchJson = (await bulkPatchRes.json()) as {
      updated_count: number;
      garments: Array<{ id: string; care_status: string }>;
      undo_updates: unknown[];
    };
    assert.equal(bulkPatchJson.updated_count, 2);
    assert.equal(bulkPatchJson.undo_updates.length, 2);
    assert.equal(getGarmentById(g1.id)!.care_status, 'in_laundry');
    assert.equal(getGarmentById(g3.id)!.care_status, 'in_laundry');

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

    // POST /garments accepts optional care_status (JSON)
    const createJsonRes = await garmentRoutes.request('/garments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Vintage Tee',
        category: 't-shirts',
        fabric: 'cotton jersey',
        care_status: 'needs_refresh',
      }),
    });
    assert.equal(createJsonRes.status, 201);
    const createdJson = (await createJsonRes.json()) as {
      garment: { id: string; care_status: string };
    };
    assert.equal(createdJson.garment.care_status, 'needs_refresh');

    // POST /garments accepts optional care_status (FormData)
    const fd = new FormData();
    fd.set('name', 'FormData Jeans');
    fd.set('category', 'pants-shorts');
    fd.set('fabric', 'denim');
    fd.set('care_status', 'in_laundry');
    const createFormRes = await garmentRoutes.request('/garments', {
      method: 'POST',
      body: fd,
    });
    assert.equal(createFormRes.status, 201);
    const createdForm = (await createFormRes.json()) as {
      garment: { id: string; care_status: string };
    };
    assert.equal(createdForm.garment.care_status, 'in_laundry');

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
