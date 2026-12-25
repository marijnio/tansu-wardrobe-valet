import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ChatOutfitContextSchema,
  CreateChatSessionRequestSchema,
  CreateGarmentSchema,
  buildContextualChatPrompts,
  type ChatOutfitContext,
  type WeatherSnapshot,
} from '@tansu/shared';

let sharedTmpDir: string | null = null;
function ensureTestDataDir(): string {
  if (!sharedTmpDir) {
    sharedTmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'tansu-chat-outfit-')
    );
    process.env.DATA_DIR = sharedTmpDir;
  }
  return sharedTmpDir;
}

test.after(() => {
  if (sharedTmpDir) {
    fs.rmSync(sharedTmpDir, { recursive: true, force: true });
    sharedTmpDir = null;
  }
});

test('ChatOutfitContextSchema validates structure and rejects invalid dates', () => {
  const valid = ChatOutfitContextSchema.parse({
    recommendation_id: 'rec-1',
    title: 'Relaxed Utility Layers',
    occasion: 'Office',
    date_key: '2026-12-27',
    briefing: 'Warm wool base under a breathable shell.',
    weather_summary: 'Amsterdam, 6–11°C, Light rain (40% rain)',
    day_window: 'all_day',
    rain_exposure: 'light',
    extra_note: 'Biking 20 min',
    source_valet_id: 'chino',
  });
  assert.equal(valid.title, 'Relaxed Utility Layers');
  assert.equal(valid.date_key, '2026-12-27');

  assert.throws(() =>
    ChatOutfitContextSchema.parse({
      title: 'Bad Date Look',
      occasion: 'Office',
      date_key: '2026-13-45',
    })
  );

  const req = CreateChatSessionRequestSchema.parse({
    valet_id: 'chino',
    focus_garment_ids: ['g-1', 'g-2'],
    outfit_context: valid,
  });
  assert.equal(req.outfit_context?.title, 'Relaxed Utility Layers');
});

test('buildContextualChatPrompts returns warmth, swap, weather, and rationale prompts for outfits', () => {
  const rainyPrompts = buildContextualChatPrompts([], {
    date_key: '2026-12-27',
    rain_exposure: 'light',
  });
  assert.equal(rainyPrompts.length, 4);
  assert.ok(rainyPrompts.some((p) => /warm/i.test(p)));
  assert.ok(rainyPrompts.some((p) => /swap/i.test(p)));
  assert.ok(rainyPrompts.some((p) => /rain|wind/i.test(p)));
  assert.ok(rainyPrompts.some((p) => /why/i.test(p)));

  const dryPrompts = buildContextualChatPrompts([], {
    date_key: '2026-12-27',
    rain_exposure: 'avoid',
  });
  assert.ok(dryPrompts.some((p) => /layer/i.test(p)));
});

test('chatTitles prefers outfit title for generic follow-up questions', async () => {
  const { deriveChatTitleFromMessage, sanitizeSessionTitle } = await import(
    '../chatTitles.js'
  );

  assert.equal(
    deriveChatTitleFromMessage(
      'Is this warm enough for the forecast?',
      48,
      ['Wool Coat', 'Merino Knit', 'Chinos'],
      undefined,
      'Relaxed Utility Layers'
    ),
    'Relaxed Utility Layers'
  );

  assert.equal(
    sanitizeSessionTitle(
      'Wardrobe consult',
      'Can I swap the shoes?',
      ['Wool Coat', 'Boots'],
      undefined,
      'Rainy Commute Uniform'
    ),
    'Rainy Commute Uniform'
  );
});

test('chat sessions persist and preserve outfit_context across PATCH updates', async () => {
  ensureTestDataDir();
  const { createGarment, getChatSession } = await import(
    '../../db/repositories.js'
  );
  const { valetChatRoutes } = await import('../../routes/valetChat.js');

  const coat = createGarment(
    CreateGarmentSchema.parse({
      name: 'Charcoal Wool Coat',
      category: 'coats',
      fabric: 'Wool',
      warmth: 'heavy',
    })
  );
  const knit = createGarment(
    CreateGarmentSchema.parse({
      name: 'Oatmeal Merino Crewneck',
      category: 'sweaters',
      fabric: 'Merino wool',
      warmth: 'mid',
    })
  );

  const outfitContext: ChatOutfitContext = {
    recommendation_id: 'rec-abc',
    title: 'Winter Studio Layers',
    occasion: 'Office',
    date_key: '2026-12-27',
    briefing: 'Built for a brisk commute and warm office interior.',
    weather_summary: 'Amsterdam, 3–7°C, Windy',
    day_window: 'all_day',
    rain_exposure: 'avoid',
    source_valet_id: 'chino',
  };

  const createRes = await valetChatRoutes.request('/chat/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      valet_id: 'chino',
      focus_garment_ids: [coat.id, knit.id],
      outfit_context: outfitContext,
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as {
    session: { id: string; title: string; outfit_context: ChatOutfitContext };
  };
  assert.equal(created.session.title, 'Winter Studio Layers');
  assert.deepEqual(created.session.outfit_context, outfitContext);

  // PATCH title preserves outfit_context
  const patchTitleRes = await valetChatRoutes.request(
    `/chat/sessions/${created.session.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Sunday coat warmth check' }),
    }
  );
  assert.equal(patchTitleRes.status, 200);
  const afterTitle = getChatSession(created.session.id);
  assert.equal(afterTitle?.title, 'Sunday coat warmth check');
  assert.deepEqual(afterTitle?.outfit_context, outfitContext);

  // PATCH focus_garment_ids preserves outfit_context
  const patchFocusRes = await valetChatRoutes.request(
    `/chat/sessions/${created.session.id}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ focus_garment_ids: [coat.id] }),
    }
  );
  assert.equal(patchFocusRes.status, 200);
  const afterFocus = getChatSession(created.session.id);
  assert.deepEqual(afterFocus?.focus_garment_ids, [coat.id]);
  assert.deepEqual(afterFocus?.outfit_context, outfitContext);
});

test('generateChatReply injects SELECTED_OUTFIT and records selected_outfit trace section', async () => {
  ensureTestDataDir();
  const { config } = await import('../../config.js');
  const prevProvider = config.llmProvider;
  const prevKey = config.llmApiKey;
  const prevModel = config.llmModel;
  config.llmProvider = 'openai';
  config.llmApiKey = 'test-key';
  config.llmModel = 'gpt-4o-mini';

  try {
    const { createGarment } = await import('../../db/repositories.js');
    const { generateChatReply } = await import('../valetBrain.js');

    const coat = createGarment(
      CreateGarmentSchema.parse({
        name: 'Navy Waxed Jacket',
        category: 'jackets',
        fabric: 'Waxed cotton',
        warmth: 'mid',
      })
    );
    const pants = createGarment(
      CreateGarmentSchema.parse({
        name: 'Olive Fatigue Pants',
        category: 'pants-shorts',
        fabric: 'Cotton sateen',
        warmth: 'mid',
      })
    );

    const weather: WeatherSnapshot = {
      location_name: 'Amsterdam',
      latitude: 52.37,
      longitude: 4.9,
      unit: 'C',
      date: '2026-12-27',
      is_today: false,
      temperature: 6,
      apparent_temperature: 3,
      temp_min: 4,
      temp_max: 8,
      precipitation_mm: 1.2,
      precipitation_prob: 55,
      wind_speed: 22,
      weather_code: 61,
      condition: 'Light rain',
      is_rainy: true,
      is_cold: true,
      is_hot: false,
      is_windy: true,
      fetched_at: new Date().toISOString(),
    };

    const outfitContext: ChatOutfitContext = {
      recommendation_id: 'rec-xyz',
      title: 'Rainy Canal Walk',
      occasion: 'Everyday',
      date_key: '2026-12-27',
      briefing: 'Waxed cotton sheds drizzle without feeling heavy.',
      weather_summary: 'Amsterdam, 4–8°C, Light rain (55% rain)',
      day_window: 'afternoon',
      rain_exposure: 'light',
      extra_note: 'Biking 15 min',
    };

    let capturedSystemPrompt = '';
    const mockFetch: typeof fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: Array<{ role: string; content: string }>;
      };
      capturedSystemPrompt =
        body.messages?.find((m) => m.role === 'system')?.content ?? '';
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  reply:
                    'Add a knit underneath for 4°C winds, but the waxed jacket handles light rain well.',
                  referenced_garment_ids: [coat.id],
                  suggested_outfit: null,
                  avatar_state: 'weather_rain',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const result = await generateChatReply({
      valetId: 'chino',
      history: [],
      userMessage: 'Is this warm enough for biking?',
      garments: [coat, pants],
      weather,
      attachedGarmentIds: [coat.id, pants.id],
      focusGarmentIds: [coat.id, pants.id],
      outfitContext,
      includePhotos: false,
      fetchImpl: mockFetch,
    });

    assert.ok(capturedSystemPrompt.includes('SELECTED_OUTFIT'));
    assert.ok(capturedSystemPrompt.includes('Rainy Canal Walk'));
    assert.ok(capturedSystemPrompt.includes('Biking 15 min'));
    assert.ok(
      result.meta.ai_trace?.steps[0]?.context_sections.some(
        (s) => s.key === 'selected_outfit'
      )
    );
  } finally {
    config.llmProvider = prevProvider;
    config.llmApiKey = prevKey;
    config.llmModel = prevModel;
  }
});
