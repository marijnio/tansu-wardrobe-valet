import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_GARMENT_CATEGORIES,
  getActiveCategories,
  getCategoryLabel,
  normalizeGarmentCategory,
  slugifyCategoryLabel,
} from '@tansu/shared';

test('normalizeGarmentCategory maps legacy 5-category slugs to expanded Notion-aligned categories', () => {
  assert.equal(normalizeGarmentCategory('top'), 't-shirts');
  assert.equal(normalizeGarmentCategory('outerwear'), 'jackets');
  assert.equal(normalizeGarmentCategory('bottom'), 'pants-shorts');
  assert.equal(normalizeGarmentCategory('footwear'), 'footwear');
  assert.equal(normalizeGarmentCategory('accessory'), 'accessories');
  assert.equal(normalizeGarmentCategory('Casual Shirts'), 'casual-shirts');
  assert.equal(normalizeGarmentCategory('loungewear'), 'loungewear');
});

test('getActiveCategories respects hidden built-in categories and appends custom categories', () => {
  const defaults = getActiveCategories(null);
  assert.equal(defaults.length, DEFAULT_GARMENT_CATEGORIES.length);

  const filtered = getActiveCategories({
    hidden_categories: ['underwear', 'suits'],
    custom_categories: [{ id: 'loungewear', label: 'Loungewear' }],
  });

  const ids = filtered.map((c) => c.id);
  assert.ok(!ids.includes('underwear'));
  assert.ok(!ids.includes('suits'));
  assert.ok(ids.includes('loungewear'));
  assert.equal(
    getCategoryLabel('loungewear', [{ id: 'loungewear', label: 'Loungewear' }]),
    'Loungewear'
  );
  assert.equal(getCategoryLabel('dress-shirts'), 'Dress Shirts');
});

test('slugifyCategoryLabel generates clean unique-friendly slugs', () => {
  assert.equal(slugifyCategoryLabel('Heavy Knitwear & Fleece'), 'heavy-knitwear-fleece');
  assert.equal(slugifyCategoryLabel('  Bags  '), 'bags');
});
