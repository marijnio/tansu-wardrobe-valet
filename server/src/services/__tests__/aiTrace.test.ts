import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import type { Garment, WeatherSnapshot } from '@tansu/shared';

const tempDataDir = fs.mkdtempSync(
  path.join(os.tmpdir(), 'tansu-ai-trace-test-')
);
process.env.DATA_DIR = tempDataDir;
process.env.LLM_PROVIDER = 'openai';
process.env.LLM_API_KEY = 'sk-test-ai-trace';
process.env.LLM_MODEL = 'gpt-4o-mini';

const { getDb } = await import('../../db/index.js');
const {
  addChatMessage,
  createChatSession,
  createGarment,
  getCachedDailyPull,
  listChatMessages,
  saveDailyPull,
} = await import('../../db/repositories.js');
const {
  buildAiTrace,
  buildStepTrace,
  clampTraceText,
  estimateBase64Kb,
} = await import('../aiTrace.js');
const { saveGarmentImageFromBuffer } = await import('../uploads.js');
const {
  analyzePurchase,
  generateChatReply,
  generateDailyPull,
  generatePackingPlan,
} = await import('../valetBrain.js');

getDb();

test.after(() => {
  try {
    getDb().close();
  } catch {
    // Ignore
  }
  fs.rmSync(tempDataDir, { recursive: true, force: true });
});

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

function openaiJson(obj: unknown): Response {
  return new Response(
    JSON.stringify({
      choices: [
        { message: { content: JSON.stringify(obj) }, finish_reason: 'stop' },
      ],
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

async function makeGarment(
  name: string,
  category: string,
  rgb: { r: number; g: number; b: number }
): Promise<Garment> {
  const png = await sharp({
    create: { width: 320, height: 400, channels: 3, background: rgb },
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

test('aiTrace helpers estimate KB, clamp long text, and aggregate total images cleanly', () => {
  assert.equal(estimateBase64Kb(''), 0);
  const fourKbBase64 = Buffer.alloc(4096).toString('base64');
  assert.equal(estimateBase64Kb(fourKbBase64), 4);

  assert.equal(clampTraceText('short', 100), 'short');
  const clamped = clampTraceText('a'.repeat(120), 50);
  assert.ok(clamped.startsWith('a'.repeat(50)));
  assert.match(clamped, /truncated 70 chars/);

  const step1 = buildStepTrace({
    step: 1,
    name: 'Primary',
    provider: 'openai',
    model: 'gpt-4o-mini',
    elapsedMs: 250,
    images: [
      {
        label: 'Coat',
        source: 'garment_photo',
        mime: 'image/jpeg',
        approx_kb: 42,
      },
    ],
    contextSections: [
      { key: 'inventory', label: 'Closet', summary: '5 items', char_count: 500 },
    ],
    systemPrompt: 'sys',
    userPayload: 'usr',
  });
  const step2 = buildStepTrace({
    step: 2,
    name: 'Fallback',
    provider: 'openai',
    model: 'gpt-4o-mini',
    elapsedMs: 100,
    fellBackToText: true,
    images: [],
    contextSections: [],
    systemPrompt: 'sys2',
    userPayload: 'usr2',
  });
  const trace = buildAiTrace({
    feature: 'chat',
    totalElapsedMs: 350,
    steps: [step1, step2],
  });
  assert.equal(trace.total_images, 1);
  assert.equal(trace.steps.length, 2);
});

test('Daily Pull, Packing, Purchase Check, and Chat produce and persist AiRequestTrace cleanly', async () => {
  const g1 = await makeGarment('Indigo Chore Coat', 'jackets', {
    r: 40,
    g: 60,
    b: 100,
  });
  const g2 = await makeGarment('Ecru Fatigue Pants', 'pants-shorts', {
    r: 235,
    g: 228,
    b: 210,
  });
  const garments = [g1, g2];

  // 1. Daily Pull with Step 2 visual check + SQLite persistence round-trip
  let pullCall = 0;
  const pull = await generateDailyPull({
    valetId: 'chino',
    occasion: 'Everyday',
    weather: WEATHER,
    garments,
    visualCheck: true,
    fetchImpl: async () => {
      pullCall += 1;
      return openaiJson({
        summary_line: pullCall === 1 ? 'Draft' : 'Verified',
        avatar_state: 'approved',
        outfits: [
          {
            title: 'Indigo & Ecru',
            garment_ids: [g1.id, g2.id],
            briefing: 'Clean contrast.',
            avatar_state: 'approved',
          },
        ],
      });
    },
  });
  assert.ok(pull.ai_trace);
  assert.equal(pull.ai_trace.feature, 'daily_pull');
  assert.equal(pull.ai_trace.steps.length, 2);
  assert.equal(pull.ai_trace.steps[0]!.images.length, 0);
  assert.equal(pull.ai_trace.steps[1]!.images.length, 2);
  assert.ok(pull.ai_trace.steps[1]!.images[0]!.preview_url?.startsWith('/api/uploads/'));
  assert.ok(pull.ai_trace.steps[0]!.system_prompt?.includes('AVAILABLE_INVENTORY'));

  saveDailyPull(pull);
  const cached = getCachedDailyPull(pull.date_key, 'chino', 'Everyday');
  assert.ok(cached?.ai_trace);
  assert.equal(cached.ai_trace.steps.length, 2);
  assert.equal(cached.ai_trace.total_images, 2);
  assert.equal(cached.visual_check_used, true);

  // 2. Packing plan trace
  const packing = await generatePackingPlan({
    valetId: 'chino',
    destination: 'Kyoto',
    weather: WEATHER,
    days: 3,
    occasion: 'City trip',
    garments,
    fetchImpl: async () =>
      openaiJson({
        briefing: 'Light 3-day capsule.',
        avatar_state: 'approved',
        packing_items: [
          { garment_id: g1.id, reason: 'Outer layer' },
          { garment_id: g2.id, reason: 'Versatile bottoms' },
        ],
        day_plans: [
          { day: 1, label: 'Day 1', garment_ids: [g1.id, g2.id], notes: 'Travel' },
        ],
      }),
  });
  assert.ok(packing.ai_trace);
  assert.equal(packing.ai_trace.feature, 'packing');
  assert.equal(packing.ai_trace.total_images, 0);
  assert.ok(
    packing.ai_trace.steps[0]!.context_sections.some((s) => s.key === 'inventory')
  );

  // 3. Purchase check trace with text-only fallback when vision fails
  const tinyImg = (
    await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 20, b: 20 } },
    })
      .jpeg()
      .toBuffer()
  ).toString('base64');
  let purchaseAttempt = 0;
  const purchase = await analyzePurchase({
    valetId: 'chino',
    candidate: {
      name: 'Black Overshirt',
      category: 'jackets',
      fabric: 'Twill',
      image: { mime: 'image/jpeg', data: tinyImg },
    },
    garments,
    fetchImpl: async () => {
      purchaseAttempt += 1;
      if (purchaseAttempt === 1) {
        return new Response('Vision unsupported', { status: 400 });
      }
      return openaiJson({
        verdict: 'CONSIDER',
        headline: 'Close to your chore coat',
        reasoning: 'Overlaps slightly with Indigo Chore Coat.',
        avatar_state: 'judging',
        similar_garment_ids: [g1.id],
      });
    },
  });
  assert.ok(purchase.ai_trace);
  assert.equal(purchase.ai_trace.feature, 'purchase_check');
  assert.equal(purchase.ai_trace.steps[0]!.fell_back_to_text, true);
  assert.equal(purchase.ai_trace.total_images, 0);

  // 4. Chat reply trace + SQLite persistence round-trip
  let chatCall = 0;
  const chatReply = await generateChatReply({
    valetId: 'chino',
    history: [],
    userMessage: 'What pairs with my coat?',
    garments,
    weather: WEATHER,
    attachedGarmentIds: [g1.id],
    visualCheck: true,
    fetchImpl: async () => {
      chatCall += 1;
      return openaiJson({
        reply: chatCall === 1 ? 'Try Ecru Fatigue Pants.' : 'Visually confirmed.',
        avatar_state: 'approved',
        referenced_garment_ids: [g1.id, g2.id],
        suggested_outfit: {
          title: 'Indigo & Ecru',
          occasion: 'Everyday',
          garment_ids: [g1.id, g2.id],
          briefing: 'Works well.',
        },
      });
    },
  });
  assert.ok(chatReply.meta.ai_trace);
  assert.equal(chatReply.meta.ai_trace.feature, 'chat');
  assert.equal(chatReply.meta.ai_trace.steps.length, 2);
  assert.equal(chatReply.meta.ai_trace.total_images, 2);

  const session = createChatSession({ valet_id: 'chino', title: 'Trace test' });
  addChatMessage({
    sessionId: session.id,
    role: 'assistant',
    content: chatReply.content,
    referencedGarmentIds: chatReply.referencedGarmentIds,
    suggestedOutfit: chatReply.suggestedOutfit,
    model: chatReply.meta.model,
    aiTrace: chatReply.meta.ai_trace,
  });
  const storedMsgs = listChatMessages(session.id);
  assert.equal(storedMsgs.length, 1);
  assert.ok(storedMsgs[0]!.ai_trace);
  assert.equal(storedMsgs[0]!.ai_trace.steps.length, 2);
  assert.equal(storedMsgs[0]!.ai_trace.total_images, 2);
});
