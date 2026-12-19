import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import type { Garment, WeatherSnapshot } from '@tansu/shared';

const tempDataDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'tansu-visual-check-test-')
);
process.env.DATA_DIR = tempDataDir;
process.env.LLM_PROVIDER = 'openai';
process.env.LLM_API_KEY = 'sk-test-visual-check';
process.env.LLM_MODEL = 'gpt-4o-mini';

const { getDb } = await import('../../db/index.js');
const { createGarment } = await import('../../db/repositories.js');
const { saveGarmentImageFromBuffer } = await import('../uploads.js');
const { generateChatReply, generateDailyPull } = await import(
  '../valetBrain.js'
);

getDb();

test.after(() => {
  try {
    getDb().close();
  } catch {
    // Ignore
  }
  fs.rmSync(tempDataDir, { recursive: true, force: true });
});

const SAMPLE_WEATHER: WeatherSnapshot = {
  location_name: 'Amsterdam, NL',
  latitude: 52.3676,
  longitude: 4.9041,
  temperature: 14,
  apparent_temperature: 13,
  temp_min: 10,
  temp_max: 16,
  unit: 'C',
  condition: 'Overcast',
  precipitation_prob: 20,
  precipitation_mm: 0,
  wind_speed: 12,
  is_rainy: false,
  is_windy: false,
  is_cold: false,
  is_hot: false,
  weather_code: 3,
  fetched_at: new Date().toISOString(),
};

async function makeGarmentWithPhoto(
  name: string,
  category: string,
  color: { r: number; g: number; b: number }
): Promise<Garment> {
  const png = await sharp({
    create: { width: 400, height: 500, channels: 3, background: color },
  })
    .png()
    .toBuffer();
  const saved = await saveGarmentImageFromBuffer(png, 'image/png');
  return createGarment(
    {
      name,
      category,
      silhouette: 'relaxed',
      fabric: 'Cotton',
      warmth: 'mid',
      weather_sensitive: false,
      colors: ['Navy'],
      care_status: 'ready',
    },
    { photos: [saved] }
  );
}

function openaiJsonResponse(obj: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: { content: JSON.stringify(obj) },
          finish_reason: 'stop',
        },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function countImagesInRequestBody(rawBody: string): number {
  const parsed = JSON.parse(rawBody) as {
    messages?: Array<{ content?: unknown }>;
  };
  let count = 0;
  for (const msg of parsed.messages ?? []) {
    if (Array.isArray(msg.content)) {
      for (const part of msg.content) {
        if (
          part &&
          typeof part === 'object' &&
          'type' in part &&
          part.type === 'image_url'
        ) {
          count += 1;
        }
      }
    }
  }
  return count;
}

test('generateDailyPull runs Step 2 visual check only when opted in and falls back cleanly on error', async () => {
  const g1 = await makeGarmentWithPhoto('Oxford Shirt', 'casual-shirts', {
    r: 220,
    g: 225,
    b: 235,
  });
  const g2 = await makeGarmentWithPhoto('Navy Chinos', 'pants-shorts', {
    r: 30,
    g: 45,
    b: 75,
  });
  const g3 = await makeGarmentWithPhoto('Olive Chinos', 'pants-shorts', {
    r: 85,
    g: 95,
    b: 65,
  });
  const garments = [g1, g2, g3];

  // 1. Default (visualCheck omitted) -> single text-only LLM call
  const defaultCalls: number[] = [];
  const defaultPull = await generateDailyPull({
    valetId: 'chino',
    occasion: 'Everyday',
    weather: SAMPLE_WEATHER,
    garments,
    fetchImpl: async (_url, init) => {
      defaultCalls.push(countImagesInRequestBody(String(init?.body ?? '')));
      return openaiJsonResponse({
        summary_line: 'Clean everyday pick.',
        avatar_state: 'approved',
        outfits: [
          {
            title: 'Crisp Oxford',
            garment_ids: [g1.id, g2.id],
            briefing: 'Text-only pick.',
            avatar_state: 'approved',
          },
        ],
      });
    },
  });
  assert.deepEqual(defaultCalls, [0]);
  assert.equal(defaultPull.visual_check_used, undefined);

  // 2. Opt-in visualCheck: true -> Step 1 text-only, Step 2 sends candidate photos and refines outfit
  const optInCalls: number[] = [];
  const checkedPull = await generateDailyPull({
    valetId: 'chino',
    occasion: 'Everyday',
    weather: SAMPLE_WEATHER,
    garments,
    visualCheck: true,
    fetchImpl: async (_url, init) => {
      const imgCount = countImagesInRequestBody(String(init?.body ?? ''));
      optInCalls.push(imgCount);
      if (optInCalls.length === 1) {
        return openaiJsonResponse({
          summary_line: 'Draft pick.',
          avatar_state: 'approved',
          outfits: [
            {
              title: 'Draft Combo',
              garment_ids: [g1.id, g2.id],
              briefing: 'Initial pairing.',
              avatar_state: 'approved',
            },
          ],
        });
      }
      return openaiJsonResponse({
        summary_line: 'Visually verified pick.',
        avatar_state: 'approved',
        outfits: [
          {
            title: 'Olive Swap',
            garment_ids: [g1.id, g3.id],
            briefing: 'Swapped to olive chinos for better visual contrast.',
            avatar_state: 'approved',
          },
        ],
      });
    },
  });
  assert.deepEqual(optInCalls, [0, 2]);
  assert.equal(checkedPull.visual_check_used, true);
  assert.equal(checkedPull.visual_check_image_count, 2);
  assert.equal(checkedPull.recommendations[0]?.title, 'Olive Swap');
  assert.deepEqual(checkedPull.recommendations[0]?.garment_ids, [g1.id, g3.id]);

  // 3. Graceful fallback when Step 2 fails
  let attempt = 0;
  const fallbackPull = await generateDailyPull({
    valetId: 'chino',
    occasion: 'Everyday',
    weather: SAMPLE_WEATHER,
    garments,
    visualCheck: true,
    fetchImpl: async () => {
      attempt += 1;
      if (attempt === 1) {
        return openaiJsonResponse({
          summary_line: 'Draft pick.',
          avatar_state: 'approved',
          outfits: [
            {
              title: 'Draft Combo',
              garment_ids: [g1.id, g2.id],
              briefing: 'Initial pairing.',
              avatar_state: 'approved',
            },
          ],
        });
      }
      return new Response('Internal Error', { status: 500 });
    },
  });
  assert.equal(fallbackPull.visual_check_used, false);
  assert.equal(fallbackPull.recommendations[0]?.title, 'Draft Combo');
});

test('generateChatReply runs optional Step 2 visual check on newly proposed candidate garments', async () => {
  const g1 = await makeGarmentWithPhoto('Cream Knit', 'sweaters', {
    r: 240,
    g: 235,
    b: 220,
  });
  const g2 = await makeGarmentWithPhoto('Charcoal Trousers', 'pants-shorts', {
    r: 60,
    g: 62,
    b: 65,
  });
  const g3 = await makeGarmentWithPhoto('Brown Loafers', 'footwear', {
    r: 100,
    g: 65,
    b: 40,
  });
  const garments = [g1, g2, g3];

  const stages: string[] = [];
  const callImageCounts: number[] = [];

  const result = await generateChatReply({
    valetId: 'chino',
    history: [],
    userMessage: 'Build me an outfit for coffee',
    garments,
    weather: SAMPLE_WEATHER,
    attachedGarmentIds: [g1.id],
    visualCheck: true,
    onProgress: (ev) => stages.push(ev.stage),
    fetchImpl: async (_url, init) => {
      const imgCount = countImagesInRequestBody(String(init?.body ?? ''));
      callImageCounts.push(imgCount);
      if (callImageCounts.length === 1) {
        return openaiJsonResponse({
          reply: 'Try the Cream Knit with Charcoal Trousers and Brown Loafers.',
          avatar_state: 'approved',
          referenced_garment_ids: [g1.id, g2.id, g3.id],
          suggested_outfit: {
            title: 'Coffee Uniform',
            occasion: 'Everyday',
            garment_ids: [g1.id, g2.id, g3.id],
            briefing: 'Balanced neutral tones.',
          },
        });
      }
      return openaiJsonResponse({
        reply:
          'Visually checked: the warm cream knit softens the charcoal wool and ties nicely to the brown leather loafers.',
        avatar_state: 'approved',
        referenced_garment_ids: [g1.id, g2.id, g3.id],
        suggested_outfit: {
          title: 'Coffee Uniform',
          occasion: 'Everyday',
          garment_ids: [g1.id, g2.id, g3.id],
          briefing: 'Confirmed color harmony visually.',
        },
      });
    },
  });

  // Step 1 sent 1 focused garment photo (g1); Step 2 sent only the 2 new candidates (g2, g3)
  assert.deepEqual(callImageCounts, [1, 2]);
  assert.ok(stages.includes('visual_check'));
  assert.equal(result.meta.visual_check_used, true);
  assert.equal(result.meta.visual_check_image_count, 2);
  assert.equal(result.meta.image_count, 3);
  assert.match(result.content, /Visually checked/);
});
