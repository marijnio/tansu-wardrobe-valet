import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_OCCASIONS,
  isActiveOccasion,
  summarizeWeatherWindow,
  type Garment,
  type WeatherHourlyPoint,
  type WeatherSnapshot,
} from '@tansu/shared';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-daily-pull-test-'));
process.env.DATA_DIR = tmpDir;
process.env.LLM_PROVIDER = 'openai';
process.env.LLM_API_KEY = 'test-key';
process.env.LLM_MODEL = 'gpt-4o-mini';

const { getDb } = await import('../../db/index.js');
const {
  getCachedDailyPull,
  saveDailyPull,
  setDailyPullSelectedRecommendation,
} = await import('../../db/repositories.js');
const { generateDailyPull } = await import('../valetBrain.js');

getDb();

test.after(() => {
  try {
    getDb().close();
  } catch {
    // ignore
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function makeHourlyDay(
  overrides: Partial<Record<number, Partial<WeatherHourlyPoint>>> = {}
): WeatherHourlyPoint[] {
  return Array.from({ length: 24 }, (_, hour) => {
    const base: WeatherHourlyPoint = {
      time: `2026-12-19T${String(hour).padStart(2, '0')}:00`,
      hour,
      temperature: hour < 12 ? 9 : hour < 18 ? 14 : 7,
      precipitation_mm: 0,
      precipitation_prob: 10,
      weather_code: 2,
    };
    return { ...base, ...(overrides[hour] ?? {}) };
  });
}

function makeWeather(hourly?: WeatherHourlyPoint[]): WeatherSnapshot {
  return {
    location_name: 'Amsterdam',
    latitude: 52.37,
    longitude: 4.89,
    unit: 'C',
    temperature: 11,
    apparent_temperature: 10,
    temp_min: 7,
    temp_max: 14,
    precipitation_mm: 0.4,
    precipitation_prob: 65,
    precipitation_sum_mm: 1.6,
    wind_speed: 14,
    weather_code: 61,
    condition: 'Light rain',
    is_rainy: true,
    is_cold: true,
    is_hot: false,
    is_windy: false,
    fetched_at: '2026-12-19T08:00:00.000Z',
    hourly,
  };
}

const GARMENTS: Garment[] = [
  {
    id: 'g-1',
    name: 'Suede Overshirt',
    brand: 'Auralee',
    category: 'jackets',
    silhouette: 'relaxed',
    fabric: 'Suede',
    warmth: 'mid',
    weather_sensitive: true,
    colors: ['camel'],
    size: 'M',
    store_url: null,
    purchase_date: null,
    purchase_price: null,
    condition: null,
    image_path: null,
    thumb_path: null,
    photos: [],
    care_status: 'ready',
    notes: null,
    description: null,
    archived: false,
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  },
  {
    id: 'g-2',
    name: 'Navy Wool Trousers',
    brand: null,
    category: 'pants-shorts',
    silhouette: 'tailored',
    fabric: 'Wool',
    warmth: 'mid',
    weather_sensitive: false,
    colors: ['navy'],
    size: '32',
    store_url: null,
    purchase_date: null,
    purchase_price: null,
    condition: null,
    image_path: null,
    thumb_path: null,
    photos: [],
    care_status: 'ready',
    notes: null,
    description: null,
    archived: false,
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  },
  {
    id: 'g-3',
    name: 'White Heavyweight Tee',
    brand: null,
    category: 't-shirts',
    silhouette: 'boxy',
    fabric: 'Cotton',
    warmth: 'light',
    weather_sensitive: false,
    colors: ['white'],
    size: 'M',
    store_url: null,
    purchase_date: null,
    purchase_price: null,
    condition: null,
    image_path: null,
    thumb_path: null,
    photos: [],
    care_status: 'ready',
    notes: null,
    description: null,
    archived: false,
    created_at: '2026-12-19T00:00:00.000Z',
    updated_at: '2026-12-19T00:00:00.000Z',
  },
];

function openaiJson(contentObj: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(contentObj) } }],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

test('DEFAULT_OCCASIONS is MECE and only Workout / Gym triggers activewear', () => {
  assert.deepEqual([...DEFAULT_OCCASIONS], [
    'Everyday',
    'Work / Office',
    'Dinner / Date',
    'Formal / Event',
    'Workout / Gym',
    'Travel / Outdoors',
  ]);
  const activeMatches = DEFAULT_OCCASIONS.filter((o) => isActiveOccasion(o));
  assert.deepEqual(activeMatches, ['Workout / Gym']);
});

test('summarizeWeatherWindow isolates morning rain from dry evening and suggests appropriate rain exposure', () => {
  const hourly = makeHourlyDay({
    8: { precipitation_mm: 0.6, precipitation_prob: 65, temperature: 8 },
    9: { precipitation_mm: 1.0, precipitation_prob: 75, temperature: 9 },
  });
  const weather = makeWeather(hourly);

  const morning = summarizeWeatherWindow(weather, 'morning');
  assert.equal(morning.totalMm, 1.6);
  assert.equal(morning.peakMm, 1.0);
  assert.equal(morning.maxProb, 75);
  assert.equal(morning.hasRain, true);
  assert.equal(morning.suggestedExposure, 'light');
  assert.deepEqual(morning.rainyWindows, ['08:00–10:00 (1.6 mm, 75%)']);

  const evening = summarizeWeatherWindow(weather, 'evening');
  assert.equal(evening.totalMm, 0);
  assert.equal(evening.hasRain, false);
  assert.equal(evening.suggestedExposure, 'avoid');
  assert.equal(evening.tempMin, 7);
  assert.equal(evening.tempMax, 7);
  assert.deepEqual(evening.rainyWindows, []);

  const heavyHourly = makeHourlyDay({
    14: { precipitation_mm: 3.2, precipitation_prob: 90, temperature: 11 },
    15: { precipitation_mm: 2.5, precipitation_prob: 85, temperature: 11 },
  });
  const afternoonHeavy = summarizeWeatherWindow(
    makeWeather(heavyHourly),
    'afternoon'
  );
  assert.equal(afternoonHeavy.suggestedExposure, 'heavy');
  assert.equal(afternoonHeavy.totalMm, 5.7);
});

test('generateDailyPull passes outfitCount, rainExposure, dayWindow, and extraNote to LLM and caps outfits', async () => {
  let capturedBody: {
    max_tokens?: number;
    messages?: Array<{ role: string; content: string }>;
  } = {};

  const hourly = makeHourlyDay({
    9: { precipitation_mm: 0.5, precipitation_prob: 60, temperature: 9 },
  });

  const pull = await generateDailyPull({
    valetId: 'chino',
    occasion: 'Work / Office',
    weather: makeWeather(hourly),
    garments: GARMENTS,
    outfitCount: 1,
    rainExposure: 'avoid',
    dayWindow: 'evening',
    extraNote: 'Cold office AC, wearing loafers',
    fetchImpl: async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return openaiJson({
        summary_line: 'Dry evening ahead.',
        avatar_state: 'approved',
        outfits: [
          {
            title: 'Evening Suede',
            garment_ids: ['g-1', 'g-2'],
            briefing: 'Clean suede and wool pairing.',
            avatar_state: 'approved',
          },
          {
            title: 'Extra Outfit Should Be Capped',
            garment_ids: ['g-3', 'g-2'],
            briefing: 'Should be trimmed because outfitCount is 1.',
            avatar_state: 'default',
          },
        ],
      });
    },
  });

  assert.equal(pull.recommendations.length, 1);
  assert.equal(pull.outfit_count, 1);
  assert.equal(pull.rain_exposure, 'avoid');
  assert.equal(pull.day_window, 'evening');
  assert.equal(pull.extra_note, 'Cold office AC, wearing loafers');
  assert.equal(capturedBody.max_tokens, 750);

  const systemMsg = capturedBody.messages?.[0]?.content ?? '';
  const userMsg = JSON.parse(capturedBody.messages?.[1]?.content ?? '{}');
  assert.ok(systemMsg.includes('Curate exactly 1 complete, distinct outfit'));
  assert.ok(systemMsg.includes('Rain exposure is "avoid"'));
  assert.equal(userMsg.requested_outfit_count, 1);
  assert.equal(userMsg.user_rain_exposure, 'avoid');
  assert.equal(userMsg.user_extra_note, 'Cold office AC, wearing loafers');
  assert.equal(userMsg.weather.precipitation_total_mm, 0);

  const traceKeys =
    pull.ai_trace?.steps[0]?.context_sections.map((s) => s.key) ?? [];
  assert.ok(traceKeys.includes('rain_exposure'));
  assert.ok(traceKeys.includes('extra_note'));

  // Verify SQLite persistence of selected_recommendation_id
  saveDailyPull(pull);
  const chosenId = pull.recommendations[0]!.id;
  const updated = setDailyPullSelectedRecommendation(
    pull.date_key,
    'chino',
    'Work / Office',
    chosenId
  );
  assert.equal(updated, true);

  const cached = getCachedDailyPull(pull.date_key, 'chino', 'Work / Office');
  assert.equal(cached?.selected_recommendation_id, chosenId);

  setDailyPullSelectedRecommendation(
    pull.date_key,
    'chino',
    'Work / Office',
    null
  );
  const cleared = getCachedDailyPull(pull.date_key, 'chino', 'Work / Office');
  assert.equal(cleared?.selected_recommendation_id, null);
});
