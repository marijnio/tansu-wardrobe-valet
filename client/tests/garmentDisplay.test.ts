import assert from 'node:assert/strict';
import test from 'node:test';
import { LOW_RES_PHOTO_THRESHOLD_PX, getConditionLabel } from '@tansu/shared';
import {
  formatGarmentListingText,
  formatPhotoBytes,
  formatPhotoMeta,
  isLowResPhoto,
} from '../src/utils/garmentDisplay.ts';

test('formatPhotoBytes formats bytes, kilobytes, and megabytes', () => {
  assert.equal(formatPhotoBytes(512), '512 B');
  assert.equal(formatPhotoBytes(1024), '1 KB');
  assert.equal(formatPhotoBytes(184_320), '180 KB');
  assert.equal(formatPhotoBytes(2 * 1024 * 1024), '2.0 MB');
  assert.equal(formatPhotoBytes(Math.round(1.5 * 1024 * 1024)), '1.5 MB');
});

test('formatPhotoMeta combines available dimensions and file size cleanly', () => {
  assert.equal(
    formatPhotoMeta({ width: 1536, height: 2048, size_bytes: 184_320 }),
    '1536 × 2048 · 180 KB'
  );
  assert.equal(
    formatPhotoMeta({ width: 800, height: 1000, size_bytes: 512 }),
    '800 × 1000 · 512 B'
  );
  assert.equal(
    formatPhotoMeta({ width: 1200, height: 1600, size_bytes: null }),
    '1200 × 1600'
  );
  assert.equal(
    formatPhotoMeta({ width: null, height: null, size_bytes: 2048 }),
    '2 KB'
  );
  assert.equal(
    formatPhotoMeta({ width: null, height: null, size_bytes: null }),
    null
  );
});

test('isLowResPhoto detects sub-800px images and ignores missing dimensions', () => {
  assert.equal(LOW_RES_PHOTO_THRESHOLD_PX, 800);
  assert.equal(isLowResPhoto({ width: null, height: null }), false);
  assert.equal(isLowResPhoto({ width: 600, height: null }), false);
  assert.equal(isLowResPhoto({ width: null, height: 600 }), false);

  assert.equal(isLowResPhoto({ width: 600, height: 799 }), true);
  assert.equal(isLowResPhoto({ width: 799, height: 799 }), true);
  assert.equal(isLowResPhoto({ width: 600, height: 800 }), false);
  assert.equal(isLowResPhoto({ width: 800, height: 600 }), false);
  assert.equal(isLowResPhoto({ width: 1536, height: 2048 }), false);
});

test('formatGarmentListingText builds structured resale listing text without private notes', () => {
  const output = formatGarmentListingText(
    {
      name: 'Selvedge Chore Coat',
      brand: 'OrSlow',
      category: 'chore-coats',
      silhouette: 'relaxed',
      fabric: '100% cotton denim',
      colors: ['Indigo', 'White'],
      size: 'M / 2',
      condition: 'very_good',
      description: 'Worn gently a few times, no fading at elbows.',
      notes: 'Bought on sale; keep hangar tag inside drawer.',
    },
    {
      customCategories: [{ id: 'chore-coats', label: 'Chore Jackets' }],
    }
  );

  const conditionLabel = getConditionLabel('very_good');
  assert.ok(conditionLabel);

  assert.equal(
    output,
    [
      'OrSlow Selvedge Chore Coat',
      '',
      'Brand: OrSlow',
      'Size: M / 2',
      `Condition: ${conditionLabel}`,
      'Material: 100% cotton denim',
      'Color: Indigo, White',
      'Category: Chore Jackets',
      'Fit: Relaxed',
      '',
      'Worn gently a few times, no fading at elbows.',
    ].join('\n')
  );
  assert.equal(output.includes('hangar tag'), false);
});

test('formatGarmentListingText avoids duplicating brand in title and omits empty fields', () => {
  const output = formatGarmentListingText({
    name: 'Auralee Cashmere Knit',
    brand: 'auralee',
    category: 'sweaters',
    silhouette: 'boxy',
    fabric: '100% cashmere',
    colors: [],
    size: null,
    condition: null,
    description: null,
    notes: null,
  });

  assert.equal(
    output,
    [
      'Auralee Cashmere Knit',
      '',
      'Brand: auralee',
      'Material: 100% cashmere',
      'Category: Sweaters & Knitwear',
      'Fit: Boxy',
    ].join('\n')
  );
});
