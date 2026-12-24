import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import {
  ChatSuggestedOutfitSchema,
  CreateChatSessionRequestSchema,
  CreateGarmentSchema,
  MAX_CHAT_ATTACHED_GARMENTS,
  SendChatMessageRequestSchema,
  UpdateChatSessionSchema,
  buildContextualChatPrompts,
  type ChatMessage,
  type ChatProgressEvent,
  type ChatStreamDonePayload,
  type ChatStreamErrorPayload,
  type WeatherSnapshot,
} from '@tansu/shared';

let sharedTmpDir: string | null = null;
function ensureTestDataDir(): string {
  if (!sharedTmpDir) {
    sharedTmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'tansu-chat-garments-')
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

test('Chat garment schemas enforce structure and 12-item attachment limit', () => {
  const validIds = Array.from(
    { length: MAX_CHAT_ATTACHED_GARMENTS },
    (_, i) => `garment-${i + 1}`
  );
  const tooManyIds = [...validIds, 'garment-13'];

  const sessionReq = CreateChatSessionRequestSchema.parse({
    valet_id: 'chino',
    focus_garment_ids: validIds,
  });
  assert.equal(sessionReq.focus_garment_ids?.length, MAX_CHAT_ATTACHED_GARMENTS);
  assert.throws(() =>
    CreateChatSessionRequestSchema.parse({ focus_garment_ids: tooManyIds })
  );
  assert.throws(() =>
    CreateChatSessionRequestSchema.parse({ focus_garment_ids: ['   '] })
  );

  const msgReq = SendChatMessageRequestSchema.parse({
    content: 'What shoes go with these?',
    attached_garment_ids: validIds,
  });
  assert.equal(msgReq.attached_garment_ids?.length, MAX_CHAT_ATTACHED_GARMENTS);
  assert.throws(() =>
    SendChatMessageRequestSchema.parse({
      content: 'Hi',
      attached_garment_ids: tooManyIds,
    })
  );
  assert.throws(() =>
    SendChatMessageRequestSchema.parse({ content: '   ' })
  );

  assert.ok(UpdateChatSessionSchema.parse({ title: 'Renamed chat' }));
  assert.ok(UpdateChatSessionSchema.parse({ focus_garment_ids: [] }));
  assert.ok(
    UpdateChatSessionSchema.parse({
      title: 'Updated',
      focus_garment_ids: ['g-1'],
    })
  );
  assert.throws(() => UpdateChatSessionSchema.parse({}));
  assert.throws(() =>
    UpdateChatSessionSchema.parse({ focus_garment_ids: tooManyIds })
  );

  const outfit = ChatSuggestedOutfitSchema.parse({
    title: 'Everyday Uniform',
    garment_ids: ['g-1', 'g-2'],
  });
  assert.equal(outfit.occasion, 'Everyday');
  assert.throws(() =>
    ChatSuggestedOutfitSchema.parse({
      title: 'Too few',
      garment_ids: ['g-1'],
    })
  );
});

test('buildContextualChatPrompts adapts to 0, 1, and 2+ garments and category slots', () => {
  const emptyPrompts = buildContextualChatPrompts([]);
  assert.equal(emptyPrompts.length, 4);
  assert.ok(emptyPrompts.includes('What’s in laundry or needs refreshing?'));

  const shoePrompts = buildContextualChatPrompts([
    {
      id: 'shoe-1',
      name: 'Black Derbies',
      category: 'footwear',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
  ]);
  assert.ok(shoePrompts.includes('What else should I wear with this?'));
  assert.ok(shoePrompts.includes('Build 2 outfits around these shoes'));
  assert.ok(shoePrompts.includes('How does this hold up for today’s weather?'));

  const delicateJacketPrompts = buildContextualChatPrompts([
    {
      id: 'jkt-1',
      name: 'Suede Bomber',
      category: 'jackets',
      warmth: 'mid',
      weather_sensitive: true,
      care_status: 'ready',
    },
  ]);
  assert.ok(delicateJacketPrompts.includes('What should I layer underneath this?'));
  assert.ok(
    delicateJacketPrompts.includes(
      'How should I style and protect this in wet weather?'
    )
  );

  const dirtyPantsPrompts = buildContextualChatPrompts([
    {
      id: 'pant-1',
      name: 'Raw Selvedge Jeans',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'in_laundry',
    },
  ]);
  assert.ok(
    dirtyPantsPrompts.includes('What tops and shoes pair best with this?')
  );
  assert.ok(dirtyPantsPrompts.includes('What shoes work best with this?'));
  assert.ok(
    dirtyPantsPrompts.includes('How should I wash and care for this fabric?')
  );

  const refreshShirtPrompts = buildContextualChatPrompts([
    {
      id: 'shirt-refresh',
      name: 'Open-Collar Linen Shirt',
      category: 'casual-shirts',
      warmth: 'light',
      weather_sensitive: false,
      care_status: 'needs_refresh',
    },
  ]);
  assert.ok(
    refreshShirtPrompts.includes('How should I refresh or steam this fabric?')
  );

  // 2+ items WITHOUT footwear -> asks what shoes to wear
  const shirtAndPants = buildContextualChatPrompts([
    {
      id: 'top-1',
      name: 'Navy Overshirt',
      category: 'casual-shirts',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'bot-1',
      name: 'Ecru Chinos',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
  ]);
  assert.ok(shirtAndPants.includes('Do these work well together?'));
  assert.ok(shirtAndPants.includes('What shoes should I wear with these?'));
  assert.ok(shirtAndPants.includes('Complete this outfit from my closet'));

  // 2+ items WITH footwear -> omits shoe prompt, asks for jacket/layer
  const topBottomShoes = buildContextualChatPrompts([
    {
      id: 'top-1',
      name: 'Navy Overshirt',
      category: 'casual-shirts',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'bot-1',
      name: 'Ecru Chinos',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'shoe-1',
      name: 'White Trainers',
      category: 'footwear',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
  ]);
  assert.ok(!topBottomShoes.includes('What shoes should I wear with these?'));
  assert.ok(topBottomShoes.includes('What jacket or layer finishes this?'));
  assert.ok(
    topBottomShoes.includes('Rate the proportions, colors, and fabrics here')
  );

  // Full outfit including outerwear -> asks about swaps or accessories
  const fullOutfit = buildContextualChatPrompts([
    {
      id: 'top-1',
      name: 'White Heavy Tee',
      category: 't-shirts',
      warmth: 'light',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'jkt-1',
      name: 'Olive Chore Coat',
      category: 'jackets',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'bot-1',
      name: 'Ecru Chinos',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'shoe-1',
      name: 'Brown Boots',
      category: 'footwear',
      warmth: 'mid',
      weather_sensitive: false,
      care_status: 'ready',
    },
  ]);
  assert.ok(fullOutfit.includes('Any swaps or accessories to elevate this?'));

  // 2 items in same category -> comparison prompt
  const twoShirts = buildContextualChatPrompts([
    {
      id: 'top-1',
      name: 'Blue Oxford',
      category: 'casual-shirts',
      warmth: 'light',
      weather_sensitive: false,
      care_status: 'ready',
    },
    {
      id: 'top-2',
      name: 'Chambray Work Shirt',
      category: 'casual-shirts',
      warmth: 'light',
      weather_sensitive: false,
      care_status: 'ready',
    },
  ]);
  assert.ok(twoShirts.includes('Which of these two works better for today?'));
});

test('Chat session focus, message attachments, suggested_outfit hydration, routes, and vision fallback work end-to-end', async () => {
  ensureTestDataDir();
  process.env.LLM_PROVIDER = 'openai';
  process.env.LLM_API_KEY = 'test-key';
  process.env.LLM_MODEL = 'gpt-4o-mini';

  const { getDb } = await import('../../db/index.js');
    const {
      addChatMessage,
      createGarment,
      deleteGarment,
      getChatSession,
      listChatMessages,
      listChatSessions,
    } = await import('../../db/repositories.js');
    const { valetChatRoutes } = await import('../../routes/valetChat.js');
    const { saveGarmentImageFromBuffer } = await import('../uploads.js');
    const { generateChatReply } = await import('../valetBrain.js');
    const { config } = await import('../../config.js');

    getDb();

    // Create a real image on disk for vision fallback verification
    const tinyPng = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 35, g: 65, b: 110 },
      },
    })
      .png()
      .toBuffer();
    const savedImg = await saveGarmentImageFromBuffer(tinyPng, 'image/png');

    const jacket = createGarment(
      CreateGarmentSchema.parse({
        name: 'Indigo Chore Jacket',
        brand: 'Le Laboureur',
        category: 'jackets',
        silhouette: 'boxy',
        fabric: '12oz cotton moleskin',
        warmth: 'mid',
        colors: ['indigo'],
        care_status: 'ready',
      }),
      {
        image_path: savedImg.image_path,
        thumb_path: savedImg.thumb_path,
      }
    );

    const chinos = createGarment(
      CreateGarmentSchema.parse({
        name: 'Ecru Wide Chinos',
        category: 'pants-shorts',
        silhouette: 'wide',
        fabric: 'cotton twill',
        warmth: 'mid',
        colors: ['ecru'],
        care_status: 'ready',
      })
    );

    const sneakers = createGarment(
      CreateGarmentSchema.parse({
        name: 'Canvas Deck Shoes',
        category: 'footwear',
        silhouette: 'relaxed',
        fabric: 'canvas',
        warmth: 'light',
        colors: ['off-white'],
        care_status: 'ready',
      })
    );

    // 1. POST /chat/sessions filters non-existent IDs and hydrates focus_garments
    const createRes = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        valet_id: 'chino',
        title: 'Styling Indigo Chore Jacket',
        focus_garment_ids: [jacket.id, chinos.id, 'missing-id'],
      }),
    });
    assert.equal(createRes.status, 201);
    const createdBody = (await createRes.json()) as {
      session: {
        id: string;
        focus_garment_ids?: string[];
        focus_garments?: Array<{ id: string }>;
      };
    };
    assert.deepEqual(createdBody.session.focus_garment_ids, [
      jacket.id,
      chinos.id,
    ]);
    assert.deepEqual(
      createdBody.session.focus_garments?.map((g) => g.id),
      [jacket.id, chinos.id]
    );

    const fetched = getChatSession(createdBody.session.id);
    assert.ok(fetched);
    assert.deepEqual(fetched.focus_garment_ids, [jacket.id, chinos.id]);

    const listed = listChatSessions(10, 'chino');
    assert.equal(listed[0]?.focus_garments?.length, 2);

    // 2. PATCH /chat/sessions/:id updates title without losing focus, and updates focus cleanly
    const renameRes = await valetChatRoutes.request(
      `/chat/sessions/${createdBody.session.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Indigo Jacket + Chinos' }),
      }
    );
    assert.equal(renameRes.status, 200);
    const renamed = (await renameRes.json()) as {
      session: { title: string; focus_garment_ids?: string[] };
    };
    assert.equal(renamed.session.title, 'Indigo Jacket + Chinos');
    assert.deepEqual(renamed.session.focus_garment_ids, [
      jacket.id,
      chinos.id,
    ]);

    const updateFocusRes = await valetChatRoutes.request(
      `/chat/sessions/${createdBody.session.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          focus_garment_ids: [jacket.id, chinos.id, sneakers.id],
        }),
      }
    );
    assert.equal(updateFocusRes.status, 200);
    const updatedFocus = (await updateFocusRes.json()) as {
      session: { title: string; focus_garment_ids?: string[] };
    };
    assert.equal(updatedFocus.session.title, 'Indigo Jacket + Chinos');
    assert.deepEqual(updatedFocus.session.focus_garment_ids, [
      jacket.id,
      chinos.id,
      sneakers.id,
    ]);

    const badPatchRes = await valetChatRoutes.request(
      `/chat/sessions/${createdBody.session.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }
    );
    assert.equal(badPatchRes.status, 400);

    // 3. Persist user message with attachedGarmentIds + assistant message with suggestedOutfit
    const userMsg = addChatMessage({
      sessionId: createdBody.session.id,
      role: 'user',
      content: 'What shoes should I wear with these?',
      attachedGarmentIds: [jacket.id, chinos.id],
    });
    assert.deepEqual(userMsg.attached_garment_ids, [jacket.id, chinos.id]);
    assert.equal(userMsg.attached_garments?.length, 2);

    const assistantMsg = addChatMessage({
      sessionId: createdBody.session.id,
      role: 'assistant',
      content: 'Pair the Indigo Chore Jacket and Ecru Wide Chinos with your Canvas Deck Shoes.',
      referencedGarmentIds: [jacket.id, chinos.id, sneakers.id],
      suggestedOutfit: {
        title: 'Clean Chore Look',
        occasion: 'Everyday',
        garment_ids: [jacket.id, chinos.id, sneakers.id],
        briefing: 'Cropped boxy outer layer over wide ecru twill.',
      },
      avatarState: 'approved',
    });
    assert.equal(assistantMsg.suggested_outfit?.garments?.length, 3);

    const hydratedMsgs = listChatMessages(createdBody.session.id);
    assert.equal(hydratedMsgs.length, 2);
    assert.deepEqual(hydratedMsgs[0]?.attached_garment_ids, [
      jacket.id,
      chinos.id,
    ]);
    assert.equal(hydratedMsgs[1]?.suggested_outfit?.title, 'Clean Chore Look');

    // 4. generateChatReply: FOCUSED_GARMENTS, historical attachment labels,
    //    suggested_outfit invalid-ID filtering, and automatic vision-to-text fallback
    const prevLlm = {
      llmProvider: config.llmProvider,
      llmApiKey: config.llmApiKey,
      llmModel: config.llmModel,
      llmBaseUrl: config.llmBaseUrl,
    };
    config.llmProvider = 'openai';
    config.llmApiKey = 'test-key';
    config.llmModel = 'gpt-4o-mini';
    config.llmBaseUrl = 'https://example.invalid/v1';

    const weather: WeatherSnapshot = {
      location_name: 'Tokyo, Japan',
      latitude: 35.6762,
      longitude: 139.6503,
      unit: 'C',
      temperature: 17,
      apparent_temperature: 16,
      temp_min: 13,
      temp_max: 20,
      precipitation_mm: 0,
      precipitation_prob: 10,
      wind_speed: 8,
      weather_code: 1,
      condition: 'Clear',
      is_rainy: false,
      is_cold: false,
      is_hot: false,
      is_windy: false,
      fetched_at: new Date().toISOString(),
    };

    try {
      const capturedPayloads: Array<Record<string, unknown>> = [];
      let callCount = 0;

      const visionFallbackFetch: typeof fetch = async (_url, init) => {
        callCount += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        capturedPayloads.push(body);

        if (callCount === 1) {
          return new Response(
            JSON.stringify({
              error: { message: 'Image inputs are not supported by this model' },
            }),
            { status: 400, headers: { 'content-type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    reply:
                      'The Indigo Chore Jacket works cleanly with Ecru Wide Chinos and Canvas Deck Shoes.',
                    referenced_garment_ids: [jacket.id, 'hallucinated-id'],
                    suggested_outfit: {
                      title: 'Moleskin & Twill',
                      occasion: 'Everyday',
                      garment_ids: [
                        jacket.id,
                        chinos.id,
                        sneakers.id,
                        'hallucinated-id',
                      ],
                      briefing: 'Balanced boxy jacket over wide chinos.',
                    },
                    avatar_state: 'approved',
                    session_title: 'Styling Indigo Chore Jacket',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      };

      const historyWithAttachment: ChatMessage[] = [
        {
          id: 'hist-1',
          session_id: createdBody.session.id,
          role: 'user',
          content: 'Do these chinos fit an everyday rotation?',
          attached_garment_ids: [chinos.id],
          attached_garments: [chinos],
          created_at: new Date().toISOString(),
        },
      ];

      const replyResult = await generateChatReply({
        valetId: 'chino',
        history: historyWithAttachment,
        userMessage: 'Complete this look with shoes.',
        garments: [jacket, chinos, sneakers],
        weather,
        needsTitle: true,
        attachedGarmentIds: [jacket.id],
        focusGarmentIds: [jacket.id, chinos.id],
        fetchImpl: visionFallbackFetch,
      });

      assert.equal(callCount, 2);

      // Call 1 must include image_url content blocks
      const firstCallMessages = capturedPayloads[0]?.messages as Array<{
        role: string;
        content: unknown;
      }>;
      const firstLastUser = firstCallMessages[firstCallMessages.length - 1]!;
      assert.ok(Array.isArray(firstLastUser.content));
      const parts = firstLastUser.content as Array<Record<string, unknown>>;
      assert.ok(parts.some((p) => p.type === 'image_url'));

      // Call 2 (automatic text-only fallback) must have plain string content and FOCUSED_GARMENTS
      const secondCallMessages = capturedPayloads[1]?.messages as Array<{
        role: string;
        content: unknown;
      }>;
      const secondSystem = String(secondCallMessages[0]?.content ?? '');
      assert.ok(secondSystem.includes('FOCUSED_GARMENTS'));
      assert.ok(secondSystem.includes('Indigo Chore Jacket'));

      const historyUser = String(secondCallMessages[1]?.content ?? '');
      assert.ok(
        historyUser.startsWith(
          `[Attached pieces: ${chinos.name} (id: ${chinos.id})]`
        )
      );

      const secondLastUser = secondCallMessages[secondCallMessages.length - 1]!;
      assert.equal(typeof secondLastUser.content, 'string');

      assert.deepEqual(replyResult.referencedGarmentIds, [jacket.id]);
      assert.deepEqual(replyResult.suggestedOutfit?.garment_ids, [
        jacket.id,
        chinos.id,
        sneakers.id,
      ]);
      assert.equal(replyResult.sessionTitle, 'Styling Indigo Chore Jacket');

      // Verify suggested_outfit drops to null if < 2 valid IDs remain
      const invalidOutfitFetch: typeof fetch = async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    reply: 'Keep the jacket simple.',
                    referenced_garment_ids: [jacket.id],
                    suggested_outfit: {
                      title: 'Invalid Look',
                      occasion: 'Everyday',
                      garment_ids: [jacket.id, 'fake-only'],
                    },
                    avatar_state: 'default',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );

      const secondReply = await generateChatReply({
        valetId: 'chino',
        history: [],
        userMessage: 'Care tips for this?',
        garments: [jacket, chinos, sneakers],
        weather,
        attachedGarmentIds: [chinos.id],
        fetchImpl: invalidOutfitFetch,
      });
      assert.equal(secondReply.suggestedOutfit, null);
    } finally {
      Object.assign(config, prevLlm);
    }

    // 5. Resilience when garments are later deleted
    deleteGarment(sneakers.id);
    const afterOneDeleted = listChatMessages(createdBody.session.id);
    assert.deepEqual(
      afterOneDeleted[1]?.suggested_outfit?.garment_ids,
      [jacket.id, chinos.id]
    );

    deleteGarment(chinos.id);
    const afterTwoDeleted = listChatMessages(createdBody.session.id);
    assert.equal(afterTwoDeleted[1]?.suggested_outfit, null);
    assert.deepEqual(afterTwoDeleted[0]?.attached_garment_ids, [jacket.id]);
    assert.deepEqual(
      getChatSession(createdBody.session.id)?.focus_garment_ids,
      [jacket.id]
    );
});

test('Chat timeout mitigation, compact inventory, includePhotos: false, and SSE stream with retry reuse', async () => {
  ensureTestDataDir();

  const { getDb } = await import('../../db/index.js');
  const {
    createGarment,
    getChatSession,
    listChatMessages,
  } = await import('../../db/repositories.js');
  const { valetChatRoutes } = await import('../../routes/valetChat.js');
  const { saveGarmentImageFromBuffer } = await import('../uploads.js');
  const { generateChatReply } = await import('../valetBrain.js');
  const { config } = await import('../../config.js');

  getDb();

  const prevLlm = {
    llmProvider: config.llmProvider,
    llmApiKey: config.llmApiKey,
    llmModel: config.llmModel,
    llmBaseUrl: config.llmBaseUrl,
  };
  config.llmProvider = 'openai';
  config.llmApiKey = 'test-key';
  config.llmModel = 'gpt-4o-mini';
  config.llmBaseUrl = 'https://example.invalid/v1';

  const prevFetch = globalThis.fetch;

  try {
    const tinyPng = await sharp({
      create: {
        width: 32,
        height: 32,
        channels: 3,
        background: { r: 24, g: 56, b: 92 },
      },
    })
      .png()
      .toBuffer();
    const savedImg = await saveGarmentImageFromBuffer(tinyPng, 'image/png');

    const longDesc =
      'Japanese heavy herringbone cotton workwear jacket with corozo nut buttons, gusseted cuffs, twin chest pockets, and relaxed boxy drape designed for year-round layering.';
    const longNotes =
      'Avoid high heat tumble drying; spot clean cuffs after wet commutes and brush canvas lightly with a garment brush.';

    const focusedJacket = createGarment(
      CreateGarmentSchema.parse({
        name: 'Benzak BWJ-03 French Workwear Jacket',
        brand: 'Benzak Denim Developers',
        category: 'jackets',
        silhouette: 'boxy',
        fabric: '11oz herringbone cotton',
        warmth: 'mid',
        colors: ['indigo'],
        size: 'M',
        purchase_date: '2025-10-01',
        purchase_price: 265,
        condition: 'very_good',
        description: longDesc,
        notes: longNotes,
        care_status: 'ready',
      }),
      {
        image_path: savedImg.image_path,
        thumb_path: savedImg.thumb_path,
      }
    );

    // Create 22 additional garments (>20 total) to exercise large-closet compaction
    const closetGarments = [focusedJacket];
    for (let i = 0; i < 22; i += 1) {
      closetGarments.push(
        createGarment(
          CreateGarmentSchema.parse({
            name: `Wardrobe Piece ${i + 1}`,
            category: i % 2 === 0 ? 'casual-shirts' : 'pants-shorts',
            silhouette: 'relaxed',
            fabric: 'cotton twill',
            warmth: 'mid',
            colors: [],
            size: 'L',
            purchase_date: '2025-01-15',
            purchase_price: 90,
            condition: 'good',
            description: longDesc,
            notes: longNotes,
            care_status: 'ready',
          })
        )
      );
    }

    const weather: WeatherSnapshot = {
      location_name: 'Rotterdam, Netherlands',
      latitude: 51.9244,
      longitude: 4.4777,
      unit: 'C',
      temperature: 12,
      apparent_temperature: 10,
      temp_min: 8,
      temp_max: 14,
      precipitation_mm: 0,
      precipitation_prob: 15,
      wind_speed: 14,
      weather_code: 2,
      condition: 'Partly cloudy',
      is_rainy: false,
      is_cold: false,
      is_hot: false,
      is_windy: false,
      fetched_at: new Date().toISOString(),
    };

    // 1. includePhotos: false skips vision payload + compacts >20-item CURRENT_INVENTORY
    const textOnlyPayloads: Array<Record<string, unknown>> = [];
    const textOnlyStages: string[] = [];
    const textOnlyRes = await generateChatReply({
      valetId: 'chino',
      history: [],
      userMessage: 'What else should I wear with this jacket?',
      garments: closetGarments,
      weather,
      attachedGarmentIds: [focusedJacket.id],
      focusGarmentIds: [focusedJacket.id],
      includePhotos: false,
      onProgress: (ev) => textOnlyStages.push(ev.stage),
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        textOnlyPayloads.push(body);
        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    reply: 'Pair it with Wardrobe Piece 2 and Wardrobe Piece 1.',
                    referenced_garment_ids: [focusedJacket.id],
                    suggested_outfit: null,
                    avatar_state: 'default',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      },
    });

    assert.equal(textOnlyRes.meta.image_count, 0);
    assert.equal(textOnlyRes.meta.fell_back_to_text, false);
    assert.equal(textOnlyRes.meta.inventory_count, closetGarments.length);
    assert.ok(!textOnlyStages.includes('images'));
    assert.ok(textOnlyStages.includes('llm'));

    const payloadMsgs = textOnlyPayloads[0]?.messages as Array<{
      role: string;
      content: unknown;
    }>;
    assert.equal(typeof payloadMsgs[payloadMsgs.length - 1]?.content, 'string');

    const systemContent = String(payloadMsgs[0]?.content ?? '');
    const focusedMarker =
      'FOCUSED_GARMENTS (the exact piece(s) the user selected/attached to discuss):\n';
    const invMarker = 'CURRENT_INVENTORY:\n';
    const fStart = systemContent.indexOf(focusedMarker);
    const iStart = systemContent.indexOf(invMarker);
    assert.ok(fStart !== -1 && iStart !== -1 && iStart > fStart);

    const focusedJson = JSON.parse(
      systemContent.slice(fStart + focusedMarker.length, iStart).trim()
    ) as Array<Record<string, unknown>>;
    const compactJson = JSON.parse(
      systemContent.slice(iStart + invMarker.length).trim()
    ) as Array<Record<string, unknown>>;

    assert.equal(focusedJson.length, 1);
    assert.equal(focusedJson[0]?.id, focusedJacket.id);
    assert.equal(focusedJson[0]?.description, longDesc);
    assert.equal(focusedJson[0]?.notes, longNotes);
    assert.equal(focusedJson[0]?.size, 'M');
    assert.equal(focusedJson[0]?.condition, 'very_good');

    assert.equal(compactJson.length, 22);
    assert.ok(!compactJson.some((g) => g.id === focusedJacket.id));
    const sampleCompact = compactJson[0]!;
    assert.ok(typeof sampleCompact.description === 'string');
    assert.ok((sampleCompact.description as string).length <= 140);
    assert.ok(typeof sampleCompact.notes === 'string');
    assert.ok((sampleCompact.notes as string).length <= 100);
    assert.equal('size' in sampleCompact, false);
    assert.equal('purchase_date' in sampleCompact, false);
    assert.equal('purchase_price' in sampleCompact, false);
    assert.equal('condition' in sampleCompact, false);
    assert.equal('brand' in sampleCompact, false);
    assert.equal('colors' in sampleCompact, false);
    assert.equal('weather_sensitive' in sampleCompact, false);
    assert.equal('wear_count' in sampleCompact, false);

    const representedIds = new Set([
      ...focusedJson.map((g) => String(g.id)),
      ...compactJson.map((g) => String(g.id)),
    ]);
    assert.equal(representedIds.size, closetGarments.length);
    for (const g of closetGarments) {
      assert.ok(representedIds.has(g.id));
    }

    // 2. Multimodal 504 timeout triggers automatic text-only fallback and emits images -> llm -> fallback
    const fallbackStages: string[] = [];
    const fallbackRes = await generateChatReply({
      valetId: 'chino',
      history: [],
      userMessage: 'Check color and proportion on this jacket.',
      garments: [focusedJacket, closetGarments[1]!],
      weather,
      attachedGarmentIds: [focusedJacket.id],
      focusGarmentIds: [focusedJacket.id],
      onProgress: (ev) => fallbackStages.push(ev.stage),
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          messages?: Array<{ content?: unknown }>;
        };
        const last = body.messages?.[body.messages.length - 1];
        const hasImage =
          Array.isArray(last?.content) &&
          last.content.some(
            (part) =>
              typeof part === 'object' &&
              part !== null &&
              (part as { type?: unknown }).type === 'image_url'
          );

        if (hasImage) {
          return new Response('Gateway Timeout', { status: 504 });
        }

        return new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    reply: 'Works well over Wardrobe Piece 1.',
                    referenced_garment_ids: [focusedJacket.id],
                    suggested_outfit: null,
                    avatar_state: 'approved',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      },
    });

    assert.equal(fallbackRes.meta.fell_back_to_text, true);
    assert.equal(fallbackRes.meta.image_count, 0);
    assert.ok(fallbackStages.includes('images'));
    assert.ok(fallbackStages.includes('llm'));
    assert.ok(fallbackStages.includes('fallback'));

    // 3. POST /chat/sessions/:id/messages/stream SSE events + reuse_user_message_id retry
    const sseSessRes = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        valet_id: 'chino',
        focus_garment_ids: [focusedJacket.id],
      }),
    });
    assert.equal(sseSessRes.status, 201);
    const { session: sseSession } = (await sseSessRes.json()) as {
      session: { id: string };
    };

    const parseSseBlocks = (raw: string) => {
      const events: Array<{ event: string; data: unknown }> = [];
      for (const block of raw.replace(/\r\n/g, '\n').split('\n\n')) {
        const trimmed = block.trim();
        if (!trimmed) continue;
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of trimmed.split('\n')) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length > 0) {
          events.push({ event: eventName, data: JSON.parse(dataLines.join('\n')) });
        }
      }
      return events;
    };

    let mockShouldFailLlm = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('open-meteo.com')) {
        return new Response('offline', { status: 500 });
      }
      if (mockShouldFailLlm) {
        return new Response(
          JSON.stringify({ error: { message: 'Model rejected prompt' } }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  reply: 'Wear it over an ecru shirt and relaxed trousers.',
                  referenced_garment_ids: [focusedJacket.id],
                  suggested_outfit: null,
                  avatar_state: 'approved',
                  session_title: 'Styling Benzak Jacket',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;

    const streamRes = await valetChatRoutes.request(
      `/chat/sessions/${sseSession.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'What else should I wear with this?',
          valet_id: 'chino',
          attached_garment_ids: [focusedJacket.id],
        }),
      }
    );

    assert.equal(streamRes.status, 200);
    assert.ok(
      streamRes.headers.get('content-type')?.includes('text/event-stream')
    );
    assert.equal(streamRes.headers.get('x-accel-buffering'), 'no');

    const streamEvents = parseSseBlocks(await streamRes.text());
    const statusEvents = streamEvents
      .filter((e) => e.event === 'status')
      .map((e) => e.data as ChatProgressEvent);
    const doneEvent = streamEvents.find((e) => e.event === 'done')?.data as
      | ChatStreamDonePayload
      | undefined;

    assert.ok(statusEvents.some((s) => s.stage === 'saving'));
    assert.ok(statusEvents.some((s) => s.stage === 'weather'));
    assert.ok(statusEvents.some((s) => s.stage === 'llm'));
    assert.ok(doneEvent);
    assert.equal(doneEvent.meta.model, 'gpt-4o-mini');
    assert.equal(doneEvent.assistant_message.role, 'assistant');
    assert.equal(getChatSession(sseSession.id)?.title, 'Styling Benzak Jacket');

    // Simulate failed SSE turn then retry using reuse_user_message_id without duplicating the user message
    const retrySessRes = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        valet_id: 'chino',
        focus_garment_ids: [focusedJacket.id],
      }),
    });
    const { session: retrySess } = (await retrySessRes.json()) as {
      session: { id: string };
    };

    mockShouldFailLlm = true;
    const failedStreamRes = await valetChatRoutes.request(
      `/chat/sessions/${retrySess.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Does indigo go with ecru?',
          valet_id: 'chino',
          attached_garment_ids: [focusedJacket.id],
        }),
      }
    );
    assert.equal(failedStreamRes.status, 200);
    const errEvent = parseSseBlocks(await failedStreamRes.text()).find(
      (e) => e.event === 'error'
    )?.data as ChatStreamErrorPayload | undefined;
    assert.ok(errEvent?.user_message?.id);
    assert.equal(errEvent.status, 502);
    assert.equal(errEvent.stage, 'fallback');
    assert.equal(listChatMessages(retrySess.id).length, 1);

    mockShouldFailLlm = false;
    const retryStreamRes = await valetChatRoutes.request(
      `/chat/sessions/${retrySess.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Does indigo go with ecru?',
          valet_id: 'chino',
          include_photos: false,
          reuse_user_message_id: errEvent.user_message.id,
        }),
      }
    );
    assert.equal(retryStreamRes.status, 200);
    const retryEvents = parseSseBlocks(await retryStreamRes.text());
    const retryDone = retryEvents.find((e) => e.event === 'done')?.data as
      | ChatStreamDonePayload
      | undefined;
    assert.ok(retryDone);
    assert.equal(retryDone.user_message.id, errEvent.user_message.id);
    assert.equal(retryDone.meta.image_count, 0);

    const finalMsgs = listChatMessages(retrySess.id);
    assert.equal(finalMsgs.length, 2);
    assert.equal(finalMsgs[0]?.id, errEvent.user_message.id);
    assert.equal(finalMsgs[1]?.role, 'assistant');
  } finally {
    globalThis.fetch = prevFetch;
    Object.assign(config, prevLlm);
  }
});

test('chat and request schemas accept llm_mode, PATCH preserves session metadata, and SSE persists gemini-4-neon model', async () => {
  const {
    CreateChatSessionRequestSchema,
    PackingRequestSchema,
    PurchaseCheckRequestSchema,
    SendChatMessageRequestSchema,
    UpdateChatSessionSchema,
  } = await import('@tansu/shared');

  for (const mode of ['default', 'gemini_neon'] as const) {
    assert.equal(
      CreateChatSessionRequestSchema.parse({ valet_id: 'chino', llm_mode: mode })
        .llm_mode,
      mode
    );
    assert.equal(
      UpdateChatSessionSchema.parse({ llm_mode: mode }).llm_mode,
      mode
    );
    assert.equal(
      SendChatMessageRequestSchema.parse({ content: 'Hi', llm_mode: mode })
        .llm_mode,
      mode
    );
    assert.equal(
      PackingRequestSchema.parse({
        destination: 'Tokyo',
        days: 3,
        llm_mode: mode,
      }).llm_mode,
      mode
    );
    assert.equal(
      PurchaseCheckRequestSchema.parse({
        name: 'Wool coat',
        category: 'jackets',
        silhouette: 'boxy',
        llm_mode: mode,
      }).llm_mode,
      mode
    );
  }

  ensureTestDataDir();
  const { getDb } = await import('../../db/index.js');
  const { createGarment } = await import('../../db/repositories.js');
  const { valetChatRoutes } = await import('../../routes/valetChat.js');
  const { config } = await import('../../config.js');
  getDb();

  const prevLlm = {
    llmProvider: config.llmProvider,
    llmApiKey: config.llmApiKey,
    llmModel: config.llmModel,
    llmBaseUrl: config.llmBaseUrl,
    geminiApiKey: config.geminiApiKey,
    geminiBaseUrl: config.geminiBaseUrl,
  };
  const prevFetch = globalThis.fetch;

  try {
    config.llmProvider = 'openai';
    config.llmApiKey = 'sk-test-default';
    config.llmModel = 'gpt-4o-mini';
    config.llmBaseUrl = 'https://openai.example.invalid/v1';
    config.geminiApiKey = 'AIza-neon-sse-test';
    config.geminiBaseUrl = 'https://gemini.example.invalid/v1beta/openai';

    const garment = createGarment(
      CreateGarmentSchema.parse({
        name: 'Loopwheel Indigo Sweatshirt',
        category: 'sweatshirts',
        silhouette: 'relaxed',
        fabric: 'cotton fleece',
        warmth: 'mid',
        colors: ['navy'],
        condition: 'good',
        care_status: 'ready',
      })
    );

    const createRes = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        valet_id: 'chino',
        focus_garment_ids: [garment.id],
      }),
    });
    assert.equal(createRes.status, 201);
    const { session: created } = (await createRes.json()) as {
      session: {
        id: string;
        focus_garment_ids: string[];
        llm_mode?: string | null;
      };
    };
    assert.deepEqual(created.focus_garment_ids, [garment.id]);

    // PATCH llm_mode preserves existing focus_garment_ids
    const patchModeRes = await valetChatRoutes.request(
      `/chat/sessions/${created.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ llm_mode: 'gemini_neon' }),
      }
    );
    assert.equal(patchModeRes.status, 200);
    const { session: afterModePatch } = (await patchModeRes.json()) as {
      session: {
        id: string;
        focus_garment_ids: string[];
        llm_mode?: string | null;
      };
    };
    assert.equal(afterModePatch.llm_mode, 'gemini_neon');
    assert.deepEqual(afterModePatch.focus_garment_ids, [garment.id]);

    // PATCH focus_garment_ids preserves existing llm_mode
    const patchFocusRes = await valetChatRoutes.request(
      `/chat/sessions/${created.id}`,
      {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ focus_garment_ids: [] }),
      }
    );
    assert.equal(patchFocusRes.status, 200);
    const { session: afterFocusPatch } = (await patchFocusRes.json()) as {
      session: {
        id: string;
        focus_garment_ids: string[];
        llm_mode?: string | null;
      };
    };
    assert.equal(afterFocusPatch.llm_mode, 'gemini_neon');
    assert.deepEqual(afterFocusPatch.focus_garment_ids, []);

    const capturedLlmBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('open-meteo.com')) {
        return new Response('offline', { status: 500 });
      }
      capturedLlmBodies.push(
        JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      );
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  reply: 'Pair the navy loopwheel sweatshirt with olive chinos.',
                  referenced_garment_ids: [garment.id],
                  suggested_outfit: null,
                  avatar_state: 'approved',
                  session_title: 'Loopwheel Sweatshirt Styling',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;

    // Revert to default on session first, then trigger per-message llm_mode override in SSE turn
    await valetChatRoutes.request(`/chat/sessions/${created.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ llm_mode: 'default' }),
    });

    const sseRes = await valetChatRoutes.request(
      `/chat/sessions/${created.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Style my navy sweatshirt for crisp autumn weather.',
          valet_id: 'chino',
          include_photos: false,
          llm_mode: 'gemini_neon',
        }),
      }
    );
    assert.equal(sseRes.status, 200);
    const sseText = await sseRes.text();
    const events: Array<{ event: string; data: unknown }> = [];
    for (const block of sseText.replace(/\r\n/g, '\n').split('\n\n')) {
      const trimmed = block.trim();
      if (!trimmed) continue;
      let eventName = 'message';
      const dataLines: string[] = [];
      for (const line of trimmed.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      }
      if (dataLines.length > 0) {
        events.push({ event: eventName, data: JSON.parse(dataLines.join('\n')) });
      }
    }

    const doneEvent = events.find((e) => e.event === 'done')?.data as
      | ChatStreamDonePayload
      | undefined;
    assert.ok(doneEvent);
    assert.equal(doneEvent.meta.model, 'gemini-4-neon');
    assert.equal(doneEvent.session?.llm_mode, 'gemini_neon');
    assert.equal(doneEvent.assistant_message.model, 'gemini-4-neon');
    assert.equal(capturedLlmBodies[0]?.model, 'gemini-4-neon');
    assert.equal(capturedLlmBodies[0]?.reasoning_effort, 'medium');
    assert.equal('temperature' in (capturedLlmBodies[0] ?? {}), false);

    // Reload messages over GET endpoint and verify persistence
    const reloadRes = await valetChatRoutes.request(
      `/chat/sessions/${created.id}/messages`
    );
    assert.equal(reloadRes.status, 200);
    const reloaded = (await reloadRes.json()) as {
      session: { llm_mode?: string | null };
      messages: ChatMessage[];
    };
    assert.equal(reloaded.session.llm_mode, 'gemini_neon');
    const persistedAssistant = reloaded.messages.find(
      (m) => m.role === 'assistant'
    );
    assert.equal(persistedAssistant?.model, 'gemini-4-neon');
  } finally {
    globalThis.fetch = prevFetch;
    Object.assign(config, prevLlm);
  }
});

test('generateChatReply serializes assistant history as JSON, normalizes roles/duplicates, sends json_schema, and recovers clean prose', async () => {
  ensureTestDataDir();
  const { config } = await import('../../config.js');
  const { generateChatReply } = await import('../valetBrain.js');

  const prevLlm = {
    llmProvider: config.llmProvider,
    llmApiKey: config.llmApiKey,
    llmModel: config.llmModel,
    llmBaseUrl: config.llmBaseUrl,
    geminiApiKey: config.geminiApiKey,
    geminiBaseUrl: config.geminiBaseUrl,
  };
  Object.assign(config, {
    llmProvider: 'gemini',
    llmApiKey: 'test-gemini-key',
    llmModel: 'gemini-4-helium',
    llmBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
    geminiApiKey: 'test-gemini-key',
    geminiBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
  });

  const weather: WeatherSnapshot = {
    location_name: 'Tilburg',
    latitude: 51.5555,
    longitude: 5.0913,
    unit: 'C',
    temperature: 9,
    apparent_temperature: 7,
    temp_min: 5,
    temp_max: 11,
    precipitation_mm: 0,
    precipitation_prob: 10,
    wind_speed: 10,
    weather_code: 3,
    condition: 'Cloudy',
    is_rainy: false,
    is_cold: false,
    is_hot: false,
    is_windy: false,
    fetched_at: new Date().toISOString(),
  };

  const jacket = {
    id: 'garment-jkt-1',
    name: 'Olive Chore Jacket',
    brand: null,
    category: 'jackets' as const,
    silhouette: 'boxy' as const,
    fabric: 'cotton twill',
    warmth: 'mid' as const,
    weather_sensitive: false,
    colors: ['olive'],
    size: 'M',
    store_url: null,
    purchase_date: null,
    purchase_price: null,
    condition: null,
    image_path: null,
    thumb_path: null,
    photos: [],
    care_status: 'ready' as const,
    notes: null,
    description: null,
    archived: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  try {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const jsonFetch: typeof fetch = async (_input, init) => {
      capturedBodies.push(
        JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      );
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  reply: 'Use a cedar brush and sweater stone.',
                  referenced_garment_ids: [jacket.id],
                  suggested_outfit: null,
                  avatar_state: 'default',
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    };

    const history: ChatMessage[] = [
      {
        id: 'lead-assistant',
        session_id: 's1',
        role: 'assistant',
        content: 'Leading assistant turn that should be dropped.',
        created_at: new Date().toISOString(),
      },
      {
        id: 'u1',
        session_id: 's1',
        role: 'user',
        content: 'How about this knit?',
        created_at: new Date().toISOString(),
      },
      {
        id: 'a1',
        session_id: 's1',
        role: 'assistant',
        content: 'Fifty percent polyester will pill fast.',
        referenced_garment_ids: [jacket.id],
        suggested_outfit: null,
        avatar_state: 'judging',
        created_at: new Date().toISOString(),
      },
      {
        id: 'u2-dup-1',
        session_id: 's1',
        role: 'user',
        content: 'its 56 euros. how do I remove pilling?',
        created_at: new Date().toISOString(),
      },
      {
        id: 'u2-dup-2',
        session_id: 's1',
        role: 'user',
        content: 'its 56 euros. how do I remove pilling?',
        created_at: new Date().toISOString(),
      },
    ];

    const res = await generateChatReply({
      valetId: 'chino',
      history,
      userMessage: 'its 56 euros. how do I remove pilling?',
      garments: [jacket],
      weather,
      needsTitle: false,
      fetchImpl: jsonFetch,
    });

    assert.equal(res.content, 'Use a cedar brush and sweater stone.');
    assert.deepEqual(res.referencedGarmentIds, [jacket.id]);

    const body = capturedBodies[0]!;
    const responseFormat = body.response_format as {
      type: string;
      json_schema?: { name: string; strict: boolean; schema: Record<string, unknown> };
    };
    assert.equal(responseFormat.type, 'json_schema');
    assert.equal(responseFormat.json_schema?.name, 'tansu_chat_reply');
    assert.equal(responseFormat.json_schema?.strict, true);

    const msgs = body.messages as Array<{ role: string; content: string }>;
    // system + u1 + a1 + current user (leading assistant dropped, trailing dup user dropped)
    assert.equal(msgs.length, 4);
    assert.equal(msgs[1]?.role, 'user');
    assert.equal(msgs[1]?.content, 'How about this knit?');
    assert.equal(msgs[2]?.role, 'assistant');
    assert.deepEqual(JSON.parse(msgs[2]!.content), {
      reply: 'Fifty percent polyester will pill fast.',
      referenced_garment_ids: [jacket.id],
      suggested_outfit: null,
      avatar_state: 'judging',
    });
    assert.equal(msgs[3]?.role, 'user');
    assert.equal(msgs[3]?.content, 'its 56 euros. how do I remove pilling?');

    // ai_trace keeps human-readable plain text for assistant history
    const tracePayload = res.meta.ai_trace?.steps[0]?.user_payload ?? '';
    assert.ok(tracePayload.includes('[assistant] Fifty percent polyester will pill fast.'));
    assert.ok(!tracePayload.includes('"referenced_garment_ids"'));

    // Recover clean plain-text prose if model never emits JSON on finish_reason=stop
    const proseFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: 'Air it out and use a gentle fabric shaver.' },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );

    const recovered = await generateChatReply({
      valetId: 'chino',
      history: [],
      userMessage: 'Care tip?',
      garments: [jacket],
      weather,
      fetchImpl: proseFetch,
    });
    assert.equal(recovered.content, 'Air it out and use a gentle fabric shaver.');
    assert.deepEqual(recovered.referencedGarmentIds, []);
    assert.equal(recovered.suggestedOutfit, null);
    assert.equal(recovered.avatarState, 'default');

    // Still reject truncated/broken JSON
    const brokenFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '{"reply": "truncated' },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );

    await assert.rejects(() =>
      generateChatReply({
        valetId: 'chino',
        history: [],
        userMessage: 'Care tip?',
        garments: [jacket],
        weather,
        fetchImpl: brokenFetch,
      })
    );
  } finally {
    Object.assign(config, prevLlm);
  }
});


