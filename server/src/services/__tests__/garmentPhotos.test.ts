import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import sharp from 'sharp';
import { MAX_GARMENT_PHOTOS, WARDROBE_BACKUP_FORMAT } from '@tansu/shared';

const tempDataDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'tansu-garment-photos-test-')
);
process.env.DATA_DIR = tempDataDir;

const { getDb, migrateGarmentPhotos } = await import('../../db/index.js');
const { getGarmentById } = await import('../../db/repositories.js');
const { garmentRoutes } = await import('../../routes/garments.js');
const {
  renderPhotoForDownload,
  resolveUploadPath,
  saveGarmentImageFromBuffer,
} = await import('../uploads.js');
const { createZipStream, openZipFile } = await import('../zip.js');

// Initialize SQLite schema & data directories in tempDataDir once
getDb();

test.after(() => {
  try {
    getDb().close();
  } catch {
    // Ignore if already closed
  }
  fs.rmSync(tempDataDir, { recursive: true, force: true });
});

async function makePng(
  width: number,
  height: number,
  color: { r: number; g: number; b: number; alpha?: number }
): Promise<Buffer> {
  const channels = color.alpha !== undefined ? 4 : 3;
  return sharp({
    create: {
      width,
      height,
      channels,
      background: color,
    },
  })
    .png()
    .toBuffer();
}

async function readStreamToBuffer(
  stream: ReadableStream<Uint8Array>
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  const reader = stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

test('migrateGarmentPhotos creates garment_photos table and idempotently backfills legacy single-photo rows', async () => {
  const legacyPng = await makePng(600, 800, { r: 120, g: 140, b: 160 });
  const saved = await saveGarmentImageFromBuffer(legacyPng, 'image/png');

  const memDb = new DatabaseSync(':memory:');
  try {
    memDb.exec(`
      CREATE TABLE garments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        image_path TEXT,
        thumb_path TEXT,
        created_at TEXT NOT NULL
      );
    `);

    const now = '2026-01-15T10:00:00.000Z';
    memDb
      .prepare(
        'INSERT INTO garments (id, name, image_path, thumb_path, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run('legacy-1', 'Legacy Jacket', saved.image_path, saved.thumb_path, now);
    memDb
      .prepare(
        'INSERT INTO garments (id, name, image_path, thumb_path, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run('legacy-none', 'No Photo Shirt', null, null, now);

    migrateGarmentPhotos(memDb);
    // Run a second time to verify strict idempotency
    migrateGarmentPhotos(memDb);

    const rows = memDb
      .prepare('SELECT * FROM garment_photos ORDER BY created_at ASC')
      .all() as Array<{
      id: string;
      garment_id: string;
      image_path: string;
      thumb_path: string;
      position: number;
      size_bytes: number | null;
      created_at: string;
    }>;

    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.garment_id, 'legacy-1');
    assert.equal(rows[0]!.image_path, saved.image_path);
    assert.equal(rows[0]!.thumb_path, saved.thumb_path);
    assert.equal(rows[0]!.position, 0);
    assert.equal(rows[0]!.size_bytes, saved.size_bytes);
    assert.equal(rows[0]!.created_at, now);

    const idxRow = memDb
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_garment_photos_garment'"
      )
      .get() as { name?: string } | undefined;
    assert.equal(idxRow?.name, 'idx_garment_photos_garment');
  } finally {
    memDb.close();
  }
});

test('saveGarmentImageFromBuffer resizes portrait/landscape, strips EXIF, and renders JPG/WebP downloads', async () => {
  const exifSource = await sharp({
    create: {
      width: 2400,
      height: 3200,
      channels: 3,
      background: { r: 210, g: 195, b: 180 },
    },
  })
    .jpeg({ quality: 90 })
    .withMetadata({ exif: { IFD0: { Make: 'TestCam', Model: 'V1' } } })
    .toBuffer();

  const exifInputMeta = await sharp(exifSource).metadata();
  assert.ok(exifInputMeta.exif && exifInputMeta.exif.length > 0);

  const portraitSaved = await saveGarmentImageFromBuffer(exifSource, 'image/jpeg');
  assert.equal(portraitSaved.width, 1536);
  assert.equal(portraitSaved.height, 2048);
  assert.ok(portraitSaved.size_bytes > 0);

  const portraitMainPath = resolveUploadPath(path.basename(portraitSaved.image_path));
  const portraitThumbPath = resolveUploadPath(path.basename(portraitSaved.thumb_path));
  assert.ok(portraitMainPath);
  assert.ok(portraitThumbPath);

  const portraitMainMeta = await sharp(portraitMainPath).metadata();
  const portraitThumbMeta = await sharp(portraitThumbPath).metadata();
  assert.equal(portraitMainMeta.format, 'webp');
  assert.equal(portraitMainMeta.width, 1536);
  assert.equal(portraitMainMeta.height, 2048);
  assert.equal(portraitMainMeta.exif, undefined);
  assert.equal(portraitThumbMeta.width, 600);
  assert.equal(portraitThumbMeta.height, 800);
  assert.equal(portraitThumbMeta.exif, undefined);

  const landscapePng = await makePng(3200, 2400, { r: 90, g: 110, b: 130 });
  const landscapeSaved = await saveGarmentImageFromBuffer(landscapePng, 'image/png');
  assert.equal(landscapeSaved.width, 2048);
  assert.equal(landscapeSaved.height, 1536);

  const landscapeThumbPath = resolveUploadPath(
    path.basename(landscapeSaved.thumb_path)
  );
  assert.ok(landscapeThumbPath);
  const landscapeThumbMeta = await sharp(landscapeThumbPath).metadata();
  assert.equal(landscapeThumbMeta.width, 640);
  assert.equal(landscapeThumbMeta.height, 480);

  // Transparent PNG flattened against #ffffff on JPG export
  const transparentPng = await makePng(400, 500, {
    r: 0,
    g: 0,
    b: 0,
    alpha: 0,
  });
  const transparentSaved = await saveGarmentImageFromBuffer(
    transparentPng,
    'image/png'
  );

  const jpgDownload = await renderPhotoForDownload(transparentSaved.image_path, 'jpg');
  assert.ok(jpgDownload);
  assert.equal(jpgDownload.mime, 'image/jpeg');
  assert.equal(jpgDownload.ext, 'jpg');
  const jpgMeta = await sharp(jpgDownload.buffer).metadata();
  assert.equal(jpgMeta.format, 'jpeg');
  assert.equal(jpgMeta.hasAlpha, false);
  const { data: rawPixel } = await sharp(jpgDownload.buffer)
    .raw()
    .toBuffer({ resolveWithObject: true });
  assert.ok(rawPixel[0]! >= 250 && rawPixel[1]! >= 250 && rawPixel[2]! >= 250);

  const webpDownload = await renderPhotoForDownload(transparentSaved.image_path, 'webp');
  assert.ok(webpDownload);
  assert.equal(webpDownload.mime, 'image/webp');
  assert.equal(webpDownload.ext, 'webp');
});

test('zip service round-trips STORE and DEFLATE entries and rejects tampered CRC and Zip-Slip paths', async () => {
  const manifestData = Buffer.from(
    JSON.stringify({
      ok: true,
      items: Array.from({ length: 40 }, (_, i) => ({
        id: i,
        name: 'Selvedge Chore Jacket',
      })),
    })
  );
  const photoData = Buffer.from('binary-photo-payload-'.repeat(64));

  const stream = createZipStream([
    { name: 'manifest.json', data: manifestData, compress: true },
    { name: 'photos/item-1/01.webp', data: photoData, compress: false },
  ]);
  const zipBytes = await readStreamToBuffer(stream);

  const zipPath = path.join(tempDataDir, 'roundtrip.zip');
  fs.writeFileSync(zipPath, zipBytes);

  execFileSync('python3', ['-m', 'zipfile', '-t', zipPath]);

  const reader = openZipFile(zipPath);
  try {
    const entries = reader.listEntries();
    assert.equal(entries.length, 2);
    const manifestEntry = reader.getEntry('manifest.json');
    const photoEntry = reader.getEntry('photos/item-1/01.webp');
    assert.ok(manifestEntry);
    assert.ok(photoEntry);
    assert.equal(manifestEntry.compressionMethod, 8);
    assert.equal(photoEntry.compressionMethod, 0);
    assert.deepEqual(reader.readEntry(manifestEntry, 1024 * 1024), manifestData);
    assert.deepEqual(reader.readEntry(photoEntry, 1024 * 1024), photoData);
  } finally {
    reader.close();
  }

  // Tamper inside the stored entry payload -> CRC-32 check must fail
  const tamperedPath = path.join(tempDataDir, 'tampered.zip');
  const tamperedBytes = Buffer.from(zipBytes);
  const needle = Buffer.from('binary-photo-payload-');
  const payloadIdx = tamperedBytes.indexOf(needle);
  assert.ok(payloadIdx > 0);
  tamperedBytes[payloadIdx] = tamperedBytes[payloadIdx]! ^ 0xff;
  fs.writeFileSync(tamperedPath, tamperedBytes);

  const tamperedReader = openZipFile(tamperedPath);
  try {
    const entry = tamperedReader.getEntry('photos/item-1/01.webp');
    assert.ok(entry);
    assert.throws(() => tamperedReader.readEntry(entry, 1024 * 1024), /CRC-32 mismatch/);
  } finally {
    tamperedReader.close();
  }

  // Zip-Slip rejection on writer
  await assert.rejects(
    async () =>
      readStreamToBuffer(
        createZipStream([{ name: '../escape.txt', data: Buffer.from('bad') }])
      ),
    /Unsafe ZIP entry path traversal/
  );
  await assert.rejects(
    async () =>
      readStreamToBuffer(
        createZipStream([{ name: '/etc/passwd', data: Buffer.from('bad') }])
      ),
    /Invalid absolute ZIP entry path/
  );
  await assert.rejects(
    async () =>
      readStreamToBuffer(
        createZipStream([{ name: 'bad\\path.txt', data: Buffer.from('bad') }])
      ),
    /Invalid ZIP entry path/
  );

  // Zip-Slip rejection on reader when Central Directory filename is patched directly
  const evilZipPath = path.join(tempDataDir, 'evil-traversal.zip');
  const cleanBuf = await readStreamToBuffer(
    createZipStream([{ name: 'safe-123/test.txt', data: Buffer.from('hi') }])
  );
  const traversalBuf = Buffer.from(cleanBuf);
  const firstIdx = traversalBuf.indexOf(Buffer.from('safe-123/test.txt'));
  const secondIdx = traversalBuf.indexOf(
    Buffer.from('safe-123/test.txt'),
    firstIdx + 1
  );
  assert.ok(firstIdx > 0 && secondIdx > firstIdx);
  Buffer.from('../pwned/test.txt').copy(traversalBuf, secondIdx);
  fs.writeFileSync(evilZipPath, traversalBuf);
  assert.throws(() => openZipFile(evilZipPath), /Unsafe ZIP entry path traversal/);
});

test('multi-photo HTTP routes support upload, 20-photo cap, reorder, JPG/ZIP download, single delete, and bulk cleanup', async () => {
  const imgA = await makePng(900, 1200, { r: 220, g: 40, b: 40 });
  const imgB = await makePng(900, 1200, { r: 40, g: 180, b: 60 });
  const imgC = await makePng(900, 1200, { r: 40, g: 80, b: 220 });

  // 1. Create garment with multiple photos via POST /garments
  const createForm = new FormData();
  createForm.append(
    'data',
    JSON.stringify({
      name: 'Pleated Wool Trousers',
      brand: 'Studio Nicholson',
      category: 'pants-shorts',
      fabric: '100% Virgin Wool',
      colors: ['Charcoal'],
      size: 'M',
      condition: 'very_good',
    })
  );
  createForm.append(
    'images',
    new File([new Uint8Array(imgA)], '01-front.png', { type: 'image/png' })
  );
  createForm.append(
    'images',
    new File([new Uint8Array(imgB)], '02-back.png', { type: 'image/png' })
  );

  const createRes = await garmentRoutes.request('/garments', {
    method: 'POST',
    body: createForm,
  });
  assert.equal(createRes.status, 201);
  const createJson = (await createRes.json()) as {
    garment: {
      id: string;
      image_path: string | null;
      thumb_path: string | null;
      photos: Array<{
        id: string;
        image_path: string;
        thumb_path: string;
        position: number;
      }>;
    };
  };
  const garmentId = createJson.garment.id;
  assert.equal(createJson.garment.photos.length, 2);
  assert.equal(
    createJson.garment.image_path,
    createJson.garment.photos[0]!.image_path
  );

  // 2. Append 3rd photo via POST /garments/:id/photos
  const addForm = new FormData();
  addForm.append(
    'images',
    new File([new Uint8Array(imgC)], '03-tag.png', { type: 'image/png' })
  );
  const addRes = await garmentRoutes.request(`/garments/${garmentId}/photos`, {
    method: 'POST',
    body: addForm,
  });
  assert.equal(addRes.status, 201);
  const addJson = (await addRes.json()) as typeof createJson;
  assert.equal(addJson.garment.photos.length, 3);
  const [p1, p2, p3] = addJson.garment.photos;
  assert.equal(p1!.position, 0);
  assert.equal(p2!.position, 1);
  assert.equal(p3!.position, 2);

  // 3. Verify MAX_GARMENT_PHOTOS = 20 limit rejects 21st photo with HTTP 400
  const capForm = new FormData();
  for (let i = 0; i < MAX_GARMENT_PHOTOS - 3; i++) {
    capForm.append(
      'images',
      new File([new Uint8Array(imgA)], `extra-${i}.png`, { type: 'image/png' })
    );
  }
  const fillRes = await garmentRoutes.request(`/garments/${garmentId}/photos`, {
    method: 'POST',
    body: capForm,
  });
  assert.equal(fillRes.status, 201);
  const fillJson = (await fillRes.json()) as typeof createJson;
  assert.equal(fillJson.garment.photos.length, MAX_GARMENT_PHOTOS);

  const overCapForm = new FormData();
  overCapForm.append(
    'images',
    new File([new Uint8Array(imgA)], '21st.png', { type: 'image/png' })
  );
  const overCapRes = await garmentRoutes.request(`/garments/${garmentId}/photos`, {
    method: 'POST',
    body: overCapForm,
  });
  assert.equal(overCapRes.status, 400);

  // Remove the 17 extra filler photos so we have p1, p2, p3 left
  for (const extra of fillJson.garment.photos.slice(3)) {
    const delExtra = await garmentRoutes.request(
      `/garments/${garmentId}/photos/${extra.id}`,
      { method: 'DELETE' }
    );
    assert.equal(delExtra.status, 200);
  }

  // 4. Reject mismatched IDs on reorder
  const badReorderRes = await garmentRoutes.request(
    `/garments/${garmentId}/photos/reorder`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo_ids: [p1!.id, p2!.id] }),
    }
  );
  assert.equal(badReorderRes.status, 400);

  // 5. Reorder [p3, p1, p2] -> p3 becomes cover photo
  const reorderRes = await garmentRoutes.request(
    `/garments/${garmentId}/photos/reorder`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo_ids: [p3!.id, p1!.id, p2!.id] }),
    }
  );
  assert.equal(reorderRes.status, 200);
  const reorderJson = (await reorderRes.json()) as typeof createJson;
  assert.deepEqual(
    reorderJson.garment.photos.map((p) => p.id),
    [p3!.id, p1!.id, p2!.id]
  );
  assert.deepEqual(
    reorderJson.garment.photos.map((p) => p.position),
    [0, 1, 2]
  );
  assert.equal(reorderJson.garment.image_path, p3!.image_path);

  // 6. Single photo JPG download
  const singleDlRes = await garmentRoutes.request(
    `/garments/${garmentId}/photos/${p3!.id}/download?format=jpg`
  );
  assert.equal(singleDlRes.status, 200);
  assert.equal(singleDlRes.headers.get('content-type'), 'image/jpeg');
  assert.match(
    singleDlRes.headers.get('content-disposition') ?? '',
    /studio-nicholson-pleated-wool-trousers-01\.jpg/
  );
  const singleJpgBuf = Buffer.from(await singleDlRes.arrayBuffer());
  const singleMeta = await sharp(singleJpgBuf).metadata();
  assert.equal(singleMeta.format, 'jpeg');

  // 7. Download all photos as ZIP and validate with openZipFile & python zipfile -t
  const zipDlRes = await garmentRoutes.request(
    `/garments/${garmentId}/photos/download-all?format=jpg`
  );
  assert.equal(zipDlRes.status, 200);
  assert.equal(zipDlRes.headers.get('content-type'), 'application/zip');
  const dlZipBuf = Buffer.from(await zipDlRes.arrayBuffer());
  const dlZipPath = path.join(tempDataDir, 'garment-photos.zip');
  fs.writeFileSync(dlZipPath, dlZipBuf);
  execFileSync('python3', ['-m', 'zipfile', '-t', dlZipPath]);

  const zipReader = openZipFile(dlZipPath);
  try {
    const entries = zipReader.listEntries();
    assert.deepEqual(
      entries.map((e) => e.name),
      [
        'studio-nicholson-pleated-wool-trousers-01.jpg',
        'studio-nicholson-pleated-wool-trousers-02.jpg',
        'studio-nicholson-pleated-wool-trousers-03.jpg',
      ]
    );
  } finally {
    zipReader.close();
  }

  // 8. Delete current cover photo p3 -> files unlinked, positions repacked, cover updates to p1
  const p3MainFile = resolveUploadPath(path.basename(p3!.image_path));
  const p3ThumbFile = resolveUploadPath(path.basename(p3!.thumb_path));
  assert.ok(p3MainFile && fs.existsSync(p3MainFile));
  assert.ok(p3ThumbFile && fs.existsSync(p3ThumbFile));

  const delPhotoRes = await garmentRoutes.request(
    `/garments/${garmentId}/photos/${p3!.id}`,
    { method: 'DELETE' }
  );
  assert.equal(delPhotoRes.status, 200);
  const delPhotoJson = (await delPhotoRes.json()) as typeof createJson;
  assert.deepEqual(
    delPhotoJson.garment.photos.map((p) => p.id),
    [p1!.id, p2!.id]
  );
  assert.deepEqual(
    delPhotoJson.garment.photos.map((p) => p.position),
    [0, 1]
  );
  assert.equal(delPhotoJson.garment.image_path, p1!.image_path);
  assert.equal(fs.existsSync(p3MainFile), false);
  assert.equal(fs.existsSync(p3ThumbFile), false);

  // 9. Bulk-delete removes remaining garments and all remaining photo files on disk
  const secondForm = new FormData();
  secondForm.append(
    'data',
    JSON.stringify({
      name: 'Merino Crewneck',
      category: 'sweaters',
      fabric: '100% Merino Wool',
    })
  );
  secondForm.append(
    'images',
    new File([new Uint8Array(imgC)], 'crew.png', { type: 'image/png' })
  );
  const secondRes = await garmentRoutes.request('/garments', {
    method: 'POST',
    body: secondForm,
  });
  assert.equal(secondRes.status, 201);
  const secondJson = (await secondRes.json()) as typeof createJson;

  const firstApiPaths = delPhotoJson.garment.photos.flatMap((p) => [
    p.image_path,
    p.thumb_path,
  ]);
  const secondApiPaths = secondJson.garment.photos.flatMap((p) => [
    p.image_path,
    p.thumb_path,
  ]);
  const firstAbsPaths = firstApiPaths.map((apiPath) =>
    resolveUploadPath(path.basename(apiPath))
  );
  const secondAbsPaths = secondApiPaths.map((apiPath) =>
    resolveUploadPath(path.basename(apiPath))
  );
  for (const absPath of [...firstAbsPaths, ...secondAbsPaths]) {
    assert.ok(absPath && fs.existsSync(absPath));
  }

  // Also test DELETE /garments/:id cleans up a garment directly
  const singleDelRes = await garmentRoutes.request(
    `/garments/${secondJson.garment.id}`,
    { method: 'DELETE' }
  );
  assert.equal(singleDelRes.status, 200);
  for (const absPath of secondAbsPaths) {
    assert.ok(absPath && !fs.existsSync(absPath));
  }
  for (const apiPath of secondApiPaths) {
    assert.equal(resolveUploadPath(path.basename(apiPath)), null);
  }

  const bulkDelRes = await garmentRoutes.request('/garments/bulk-delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [garmentId] }),
  });
  assert.equal(bulkDelRes.status, 200);
  assert.equal(getGarmentById(garmentId), null);
  for (const absPath of firstAbsPaths) {
    assert.ok(absPath && !fs.existsSync(absPath));
  }
  for (const apiPath of firstApiPaths) {
    assert.equal(resolveUploadPath(path.basename(apiPath)), null);
  }
});

test('Wardrobe backup v2 ZIP export/import (merge and replace) and v1 JSON backward compatibility work end-to-end', async () => {
  getDb().exec('DELETE FROM garments');
  const img1 = await makePng(800, 1000, { r: 200, g: 120, b: 80 });
  const img2 = await makePng(800, 1000, { r: 80, g: 120, b: 200 });

  // Seed a 2-photo garment
  const g1Form = new FormData();
  g1Form.append(
    'data',
    JSON.stringify({
      name: 'Backup Trench Coat',
      brand: 'Mackintosh',
      category: 'coats',
      fabric: 'Bonded Cotton',
      colors: ['Beige'],
      size: '38',
      condition: 'good',
    })
  );
  g1Form.append(
    'images',
    new File([new Uint8Array(img1)], 'front.png', { type: 'image/png' })
  );
  g1Form.append(
    'images',
    new File([new Uint8Array(img2)], 'lining.png', { type: 'image/png' })
  );
  const g1Res = await garmentRoutes.request('/garments', {
    method: 'POST',
    body: g1Form,
  });
  assert.equal(g1Res.status, 201);
  const g1 = ((await g1Res.json()) as { garment: { id: string } }).garment;

  // Export streaming v2 ZIP backup
  const exportRes = await garmentRoutes.request('/wardrobe/export');
  assert.equal(exportRes.status, 200);
  assert.equal(exportRes.headers.get('content-type'), 'application/zip');
  const exportZipBuf = Buffer.from(await exportRes.arrayBuffer());
  const exportZipPath = path.join(tempDataDir, 'wardrobe-backup-v2.zip');
  fs.writeFileSync(exportZipPath, exportZipBuf);

  execFileSync('python3', ['-m', 'zipfile', '-t', exportZipPath]);

  const exportReader = openZipFile(exportZipPath);
  try {
    const manifestEntry = exportReader.getEntry('manifest.json');
    assert.ok(manifestEntry);
    const manifest = JSON.parse(
      exportReader.readEntry(manifestEntry, 1024 * 1024).toString('utf8')
    ) as {
      format: string;
      version: number;
      garments: Array<{ id: string; photo_files?: string[] }>;
    };
    assert.equal(manifest.format, WARDROBE_BACKUP_FORMAT);
    assert.equal(manifest.version, 2);
    const exportedG1 = manifest.garments.find((g) => g.id === g1.id);
    assert.ok(exportedG1);
    assert.equal(exportedG1.photo_files?.length, 2);
  } finally {
    exportReader.close();
  }

  // Delete g1, then merge-import ZIP to confirm restoration of garment + both photos
  await garmentRoutes.request(`/garments/${g1.id}`, { method: 'DELETE' });
  assert.equal(getGarmentById(g1.id), null);

  const mergeForm = new FormData();
  mergeForm.append('mode', 'merge');
  mergeForm.append(
    'file',
    new File([exportZipBuf], 'backup.zip', { type: 'application/zip' })
  );
  const mergeRes = await garmentRoutes.request('/wardrobe/import', {
    method: 'POST',
    body: mergeForm,
  });
  assert.equal(mergeRes.status, 200);
  const mergeStats = (await mergeRes.json()) as {
    mode: string;
    imported_garments: number;
    skipped_garments: number;
    restored_photos: number;
    failed_photos: number;
  };
  assert.equal(mergeStats.mode, 'merge');
  assert.equal(mergeStats.imported_garments, 1);
  assert.equal(mergeStats.restored_photos, 2);
  assert.equal(mergeStats.failed_photos, 0);

  const restoredMerge = getGarmentById(g1.id);
  assert.ok(restoredMerge);
  assert.equal(restoredMerge.photos.length, 2);

  // Merge again -> skips duplicate ID cleanly
  const dupMergeForm = new FormData();
  dupMergeForm.append('mode', 'merge');
  dupMergeForm.append(
    'file',
    new File([exportZipBuf], 'backup.zip', { type: 'application/zip' })
  );
  const dupMergeRes = await garmentRoutes.request('/wardrobe/import', {
    method: 'POST',
    body: dupMergeForm,
  });
  assert.equal(dupMergeRes.status, 200);
  const dupStats = (await dupMergeRes.json()) as typeof mergeStats;
  assert.equal(dupStats.imported_garments, 0);
  assert.equal(dupStats.skipped_garments, 1);

  // Import legacy v1 JSON backup via merge mode -> appends alongside existing garment
  const legacyV1Res = await garmentRoutes.request('/wardrobe/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'merge',
      backup: {
        format: WARDROBE_BACKUP_FORMAT,
        version: 1,
        exported_at: '2025-11-01T12:00:00.000Z',
        includes_photos: true,
        garments: [
          {
            id: 'v1-legacy-id',
            name: 'Legacy V1 Shirt',
            category: 'casual-shirts',
            fabric: 'Linen',
            image: {
              mime: 'image/png',
              data: img1.toString('base64'),
            },
          },
        ],
      },
    }),
  });
  assert.equal(legacyV1Res.status, 200);
  const v1Stats = (await legacyV1Res.json()) as typeof mergeStats;
  assert.equal(v1Stats.imported_garments, 1);
  assert.equal(v1Stats.restored_photos, 1);
  const importedV1 = getGarmentById('v1-legacy-id');
  assert.ok(importedV1);
  assert.equal(importedV1.photos.length, 1);
  assert.equal(importedV1.image_path, importedV1.photos[0]!.image_path);

  // Replace-import ZIP -> removes v1-legacy-id and cleanly restores g1 with 2 photos
  const replaceForm = new FormData();
  replaceForm.append('mode', 'replace');
  replaceForm.append(
    'file',
    new File([exportZipBuf], 'backup.zip', { type: 'application/zip' })
  );
  const replaceRes = await garmentRoutes.request('/wardrobe/import', {
    method: 'POST',
    body: replaceForm,
  });
  assert.equal(replaceRes.status, 200);
  const replaceStats = (await replaceRes.json()) as typeof mergeStats & {
    total_garments: number;
  };
  assert.equal(replaceStats.mode, 'replace');
  assert.equal(replaceStats.imported_garments, 1);
  assert.equal(replaceStats.restored_photos, 2);
  assert.equal(replaceStats.total_garments, 1);
  assert.equal(getGarmentById('v1-legacy-id'), null);
  assert.equal(getGarmentById(g1.id)?.photos.length, 2);
});
