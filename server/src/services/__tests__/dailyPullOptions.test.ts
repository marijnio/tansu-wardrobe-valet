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
const { resolveWeatherForDate } = await import('../weather.js');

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

test('DEFAULT_OCCASIONS has the 12 occasions and Lounge, Gym, Outdoors trigger activewear', () => {
  assert.deepEqual([...DEFAULT_OCCASIONS], [
    'Everyday',
    'Lounge',
    'Gym',
    'Outdoors',
    'Traveling',
    'Casual',
    'Smart Casual',
    'Office',
    'Business Formal',
    'Date Night',
    'Cocktail',
    'Formal',
  ]);
  const activeMatches = DEFAULT_OCCASIONS.filter((o) => isActiveOccasion(o));
  assert.deepEqual(activeMatches, ['Lounge', 'Gym', 'Outdoors']);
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
    occasion: 'Office',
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
  assert.equal(userMsg.occasion_guidance, 'Business casual & everyday workwear');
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
    'Office',
    chosenId
  );
  assert.equal(updated, true);

  const cached = getCachedDailyPull(pull.date_key, 'chino', 'Office');
  assert.equal(cached?.selected_recommendation_id, chosenId);

  setDailyPullSelectedRecommendation(
    pull.date_key,
    'chino',
    'Office',
    null
  );
  const cleared = getCachedDailyPull(pull.date_key, 'chino', 'Office');
  assert.equal(cleared?.selected_recommendation_id, null);
});

test('resolveWeatherForDate projects future days and returns null out of range', () => {
  const todayHourly = makeHourlyDay();
  const tomorrowHourly: WeatherHourlyPoint[] = Array.from(
    { length: 24 },
    (_, hour) => ({
      time: `2026-12-20T${String(hour).padStart(2, '0')}:00`,
      hour,
      temperature: hour === 13 ? 11 : 6,
      precipitation_mm: hour === 15 ? 1.2 : 0,
      precipitation_prob: hour === 15 ? 70 : 10,
      weather_code: hour === 15 ? 61 : 2,
    })
  );

  const baseSnapshot: WeatherSnapshot = {
    ...makeWeather(todayHourly),
    date: '2026-12-19',
    is_today: true,
    daily: [
      {
        date: '2026-12-19',
        temp_max: 14,
        temp_min: 7,
        precipitation_prob: 65,
        precipitation_sum_mm: 1.6,
        wind_speed_max: 18,
        weather_code: 61,
        condition: 'Light rain',
        is_rainy: true,
      },
      {
        date: '2026-12-20',
        temp_max: 12,
        temp_min: 4,
        precipitation_prob: 70,
        precipitation_sum_mm: 1.2,
        wind_speed_max: 28,
        weather_code: 80,
        condition: 'Light showers',
        is_rainy: true,
      },
    ],
  };

  const hourlyByDate = {
    '2026-12-19': todayHourly,
    '2026-12-20': tomorrowHourly,
  };

  const today = resolveWeatherForDate(baseSnapshot, hourlyByDate);
  assert.equal(today?.date, '2026-12-19');
  assert.equal(today?.is_today, true);
  assert.equal(today?.temperature, 11);

  const tomorrow = resolveWeatherForDate(baseSnapshot, hourlyByDate, '2026-12-20');
  assert.ok(tomorrow);
  assert.equal(tomorrow.date, '2026-12-20');
  assert.equal(tomorrow.is_today, false);
  assert.equal(tomorrow.temp_min, 4);
  assert.equal(tomorrow.temp_max, 12);
  assert.equal(tomorrow.temperature, 11); // midday 13:00 estimate
  assert.equal(tomorrow.precipitation_mm, 1.2);
  assert.equal(tomorrow.wind_speed, 28);
  assert.equal(tomorrow.is_windy, true);
  assert.equal(tomorrow.hourly?.length, 24);
  assert.equal(tomorrow.hourly?.[15]?.precipitation_mm, 1.2);

  const outOfRange = resolveWeatherForDate(baseSnapshot, hourlyByDate, '2026-12-30');
  assert.equal(outOfRange, null);
});

test('generateDailyPull supports future dates and caches separately from today', async () => {
  let capturedBody: {
    messages?: Array<{ role: string; content: string }>;
  } = {};

  const tomorrowWeather: WeatherSnapshot = {
    ...makeWeather(makeHourlyDay()),
    date: '2026-12-20',
    is_today: false,
    daily: [
      {
        date: '2026-12-19',
        temp_max: 14,
        temp_min: 7,
        precipitation_prob: 10,
        weather_code: 2,
        condition: 'Partly cloudy',
        is_rainy: false,
      },
      {
        date: '2026-12-20',
        temp_max: 12,
        temp_min: 4,
        precipitation_prob: 15,
        weather_code: 1,
        condition: 'Mainly clear',
        is_rainy: false,
      },
    ],
  };

  const tomorrowPull = await generateDailyPull({
    valetId: 'chino',
    occasion: 'Everyday',
    dateKey: '2026-12-20',
    weather: tomorrowWeather,
    garments: GARMENTS,
    fetchImpl: async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body ?? '{}'));
      return openaiJson({
        summary_line: 'Cool and clear tomorrow.',
        avatar_state: 'default',
        outfits: [
          {
            title: 'Tomorrow Layers',
            garment_ids: ['g-1', 'g-2'],
            briefing: 'Good for crisp weather.',
            avatar_state: 'approved',
          },
        ],
      });
    },
  });

  assert.equal(tomorrowPull.date_key, '2026-12-20');
  const systemMsg = capturedBody.messages?.[0]?.content ?? '';
  const userMsg = JSON.parse(capturedBody.messages?.[1]?.content ?? '{}');
  assert.ok(systemMsg.includes('tomorrow'));
  assert.equal(userMsg.target_date, '2026-12-20');
  assert.equal(userMsg.weather.current_temp, undefined);

  const weatherSection = tomorrowPull.ai_trace?.steps[0]?.context_sections.find(
    (s) => s.key === 'weather'
  );
  assert.ok(weatherSection?.label.startsWith('Forecast ('));

  saveDailyPull(tomorrowPull);
  const cachedTomorrow = getCachedDailyPull('2026-12-20', 'chino', 'Everyday');
  assert.equal(cachedTomorrow?.date_key, '2026-12-20');
  assert.equal(cachedTomorrow?.recommendations[0]?.title, 'Tomorrow Layers');

  const cachedToday = getCachedDailyPull('2026-12-19', 'chino', 'Everyday');
  assert.equal(cachedToday, null);
});
