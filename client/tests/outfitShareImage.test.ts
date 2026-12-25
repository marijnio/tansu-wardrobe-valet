import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOutfitShareFilename,
  computeOutfitGridLayout,
  formatGarmentTileSubtitle,
} from '../src/utils/outfitShareImage.ts';

test('buildOutfitShareFilename slugifies titles, appends valid dates, and handles fallbacks', () => {
  assert.equal(
    buildOutfitShareFilename('Relaxed Utility Layers', '2026-12-27'),
    'tansu-relaxed-utility-layers-2026-12-27.png'
  );
  assert.equal(
    buildOutfitShareFilename('Café Rain Walk!'),
    'tansu-cafe-rain-walk.png'
  );
  assert.equal(
    buildOutfitShareFilename('   ***   ', '2026-13-99'),
    'tansu-outfit.png'
  );

  const longTitle = 'A'.repeat(80);
  const longFilename = buildOutfitShareFilename(longTitle, '2026-12-25');
  assert.equal(longFilename, `tansu-${'a'.repeat(48)}-2026-12-25.png`);
});

test('computeOutfitGridLayout selects clean column and row counts', () => {
  assert.deepEqual(computeOutfitGridLayout(0), { columns: 1, rows: 1 });
  assert.deepEqual(computeOutfitGridLayout(1), { columns: 1, rows: 1 });
  assert.deepEqual(computeOutfitGridLayout(2), { columns: 2, rows: 1 });
  assert.deepEqual(computeOutfitGridLayout(3), { columns: 2, rows: 2 });
  assert.deepEqual(computeOutfitGridLayout(4), { columns: 2, rows: 2 });
  assert.deepEqual(computeOutfitGridLayout(5), { columns: 3, rows: 2 });
  assert.deepEqual(computeOutfitGridLayout(6), { columns: 3, rows: 2 });
  assert.deepEqual(computeOutfitGridLayout(7), { columns: 3, rows: 3 });
  assert.deepEqual(computeOutfitGridLayout(9), { columns: 3, rows: 3 });
});

test('formatGarmentTileSubtitle prioritizes brand and fabric and falls back to silhouette', () => {
  assert.equal(
    formatGarmentTileSubtitle({
      brand: 'OrSlow',
      silhouette: 'boxy',
      fabric: 'Cotton ripstop',
    }),
    'OrSlow · Cotton ripstop'
  );
  assert.equal(
    formatGarmentTileSubtitle({
      brand: '  Merino Co  ',
      silhouette: 'tailored',
      fabric: 'merino co',
    }),
    'Merino Co'
  );
  assert.equal(
    formatGarmentTileSubtitle({
      brand: null,
      silhouette: 'relaxed',
      fabric: 'Heavy wool',
    }),
    'Relaxed · Heavy wool'
  );
  assert.equal(
    formatGarmentTileSubtitle({
      brand: '',
      silhouette: 'cropped',
      fabric: '   ',
    }),
    'Cropped'
  );
});
