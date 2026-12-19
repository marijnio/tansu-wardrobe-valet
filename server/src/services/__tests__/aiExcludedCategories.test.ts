import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_AI_EXCLUDED_CATEGORIES,
  filterGarmentsForAi,
  isActiveOccasion,
  type Garment,
  type WeatherSnapshot,
} from '@tansu/shared';

const tempDataDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'tansu-ai-excluded-test-')
);
process.env.DATA_DIR = tempDataDir;
process.env.LLM_PROVIDER = 'openai';
process.env.LLM_API_KEY = 'sk-test-ai-excluded';
process.env.LLM_MODEL = 'gpt-4o-mini';

const { getDb } = await import('../../db/index.js');
const { getSettings, updateSettings } = await import('../../db/repositories.js');
const { generateDailyPull } = await import('../valetBrain.js');

getDb();

test.after(() => {
  try {
    getDb().close();
  } catch {
    // Ignore
  }
  fs.rmSync(tempDataDir, { recursive: true, force: true });
});

function makeGarment(id: string, category: string, name: string): Garment {
  return {
    id,
    name,
    brand: null,
    category,
    silhouette: 'relaxed',
    fabric: 'cotton',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['black'],
    size: null,
    store_url: null,
    purchase_date: null,
    purchase_price: null,
    condition: 'very_good',
    image_path: null,
    thumb_path: null,
    photos: [],
    care_status: 'ready',
    notes: null,
    description: null,
    archived: false,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
}

const SAMPLE_CLOSET: Garment[] = [
  makeGarment('g-jacket', 'jackets', 'Charcoal Chore Jacket'),
  makeGarment('g-tee', 't-shirts', 'Heavyweight White Tee'),
  makeGarment('g-pants', 'pants-shorts', 'Olive Chinos'),
  makeGarment('g-sport', 'activewear', 'Merino Running Tee'),
  makeGarment('g-shorts', 'activewear', 'Split Running Shorts'),
  makeGarment('g-base', 'underwear', 'Cotton Boxer Briefs'),
];

const WEATHER: WeatherSnapshot = {
  location_name: 'Amsterdam, NL',
  latitude: 52.3676,
  longitude: 4.9041,
  temperature: 14,
  apparent_temperature: 13,
  temp_min: 10,
  temp_max: 16,
  unit: 'C',
  condition: 'Overcast',
  weather_code: 3,
  wind_speed: 12,
  is_rainy: false,
  is_windy: false,
  is_cold: false,
  is_hot: false,
  precipitation_mm: 0,
  precipitation_prob: 10,
  fetched_at: '2026-12-19T08:00:00.000Z',
};

test('DEFAULT_AI_EXCLUDED_CATEGORIES defaults to activewear and underwear', () => {
  assert.deepEqual([...DEFAULT_AI_EXCLUDED_CATEGORIES], [
    'activewear',
    'underwear',
  ]);
});

test('isActiveOccasion detects sporty, outdoors, and lounge occasions accurately', () => {
  for (const occ of [
    'Gym',
    'Outdoors',
    'Lounge',
    'Workout / Gym',
    'Gym / Errands',
    'Morning run',
    'Hiking trip',
    'Yoga class',
    'Cycling commute',
    'Strength training',
    'Evening workout',
  ]) {
    assert.equal(isActiveOccasion(occ), true, `Expected active for: ${occ}`);
  }

  for (const occ of [
    'Everyday',
    'Traveling',
    'Casual',
    'Smart Casual',
    'Office',
    'Business Formal',
    'Date Night',
    'Cocktail',
    'Formal',
    'Meeting / Office',
    'City walking & dinners',
    'Rainy Commute',
    '',
    undefined,
  ]) {
    assert.equal(
      isActiveOccasion(occ),
      false,
      `Expected non-active for: ${String(occ)}`
    );
  }
});

test('filterGarmentsForAi excludes activewear and underwear by default', () => {
  const res = filterGarmentsForAi(SAMPLE_CLOSET, {
    excludedCategories: [...DEFAULT_AI_EXCLUDED_CATEGORIES],
    occasion: 'Everyday',
  });

  assert.deepEqual(
    res.included.map((g) => g.id),
    ['g-jacket', 'g-tee', 'g-pants']
  );
  assert.equal(res.excludedCount, 3);
  assert.deepEqual(res.excludedCategoriesUsed, ['activewear', 'underwear']);
});

test('filterGarmentsForAi auto-includes activewear for sporty occasions while keeping underwear excluded', () => {
  const res = filterGarmentsForAi(SAMPLE_CLOSET, {
    excludedCategories: [...DEFAULT_AI_EXCLUDED_CATEGORIES],
    occasion: 'Gym / Errands',
  });

  assert.deepEqual(
    res.included.map((g) => g.id),
    ['g-jacket', 'g-tee', 'g-pants', 'g-sport', 'g-shorts']
  );
  assert.equal(res.excludedCount, 1);
  assert.deepEqual(res.excludedCategoriesUsed, ['underwear']);
});

test('filterGarmentsForAi honors alwaysIncludeIds, matchCategory, and includeExcluded', () => {
  const attached = filterGarmentsForAi(SAMPLE_CLOSET, {
    excludedCategories: [...DEFAULT_AI_EXCLUDED_CATEGORIES],
    occasion: 'Everyday',
    alwaysIncludeIds: new Set(['g-sport']),
  });
  assert.ok(attached.included.some((g) => g.id === 'g-sport'));
  assert.ok(!attached.included.some((g) => g.id === 'g-shorts'));
  assert.equal(attached.excludedCount, 2);

  const matching = filterGarmentsForAi(SAMPLE_CLOSET, {
    excludedCategories: [...DEFAULT_AI_EXCLUDED_CATEGORIES],
    matchCategory: 'activewear',
  });
  assert.ok(matching.included.some((g) => g.id === 'g-sport'));
  assert.ok(matching.included.some((g) => g.id === 'g-shorts'));
  assert.ok(!matching.included.some((g) => g.id === 'g-base'));
  assert.equal(matching.excludedCount, 1);
  assert.deepEqual(matching.excludedCategoriesUsed, ['underwear']);

  const allIn = filterGarmentsForAi(SAMPLE_CLOSET, {
    excludedCategories: [...DEFAULT_AI_EXCLUDED_CATEGORIES],
    includeExcluded: true,
  });
  assert.equal(allIn.included.length, SAMPLE_CLOSET.length);
  assert.equal(allIn.excludedCount, 0);
  assert.deepEqual(allIn.excludedCategoriesUsed, []);

  const emptyExcluded = filterGarmentsForAi(SAMPLE_CLOSET, {
    excludedCategories: [],
    occasion: 'Everyday',
  });
  assert.equal(emptyExcluded.included.length, SAMPLE_CLOSET.length);
  assert.equal(emptyExcluded.excludedCount, 0);
});

test('settings.ai_excluded_categories persists defaults and updates in SQLite', () => {
  const initial = getSettings();
  assert.deepEqual(initial.ai_excluded_categories, ['activewear', 'underwear']);

  const updated = updateSettings({ ai_excluded_categories: ['underwear'] });
  assert.deepEqual(updated.ai_excluded_categories, ['underwear']);

  const reloaded = getSettings();
  assert.deepEqual(reloaded.ai_excluded_categories, ['underwear']);

  const cleared = updateSettings({ ai_excluded_categories: [] });
  assert.deepEqual(cleared.ai_excluded_categories, []);
});

test('generateDailyPull surfaces excludedSummary in ai_trace inventory section', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary_line: 'Clean layers for an overcast Amsterdam day.',
                avatar_state: 'approved',
                outfits: [
                  {
                    title: 'Easy Layered Look',
                    garment_ids: ['g-jacket', 'g-tee', 'g-pants'],
                    briefing: 'Works for 14°C overcast.',
                    avatar_state: 'approved',
                  },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const result = await generateDailyPull({
      valetId: 'kenji',
      occasion: 'Everyday',
      weather: WEATHER,
      garments: SAMPLE_CLOSET.slice(0, 3),
      excludedSummary: 'excluded 3 items (activewear, underwear)',
    });

    const inv = result.ai_trace?.steps[0]?.context_sections.find(
      (s) => s.key === 'inventory'
    );
    assert.ok(inv, 'Expected inventory context section in ai_trace');
    assert.ok(
      inv.summary.includes('excluded 3 items (activewear, underwear)'),
      `Expected excludedSummary in "${inv.summary}"`
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
