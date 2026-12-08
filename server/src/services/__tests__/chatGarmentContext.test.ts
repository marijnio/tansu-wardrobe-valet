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
  type WeatherSnapshot,
} from '@tansu/shared';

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
  assert.ok(emptyPrompts.includes('What needs washing right now?'));

  const shoePrompts = buildContextualChatPrompts([
    {
      id: 'shoe-1',
      name: 'Black Derbies',
      category: 'footwear',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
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
      laundry_status: 'clean',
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
      laundry_status: 'needs_wash',
    },
  ]);
  assert.ok(
    dirtyPantsPrompts.includes('What tops and shoes pair best with this?')
  );
  assert.ok(dirtyPantsPrompts.includes('What shoes work best with this?'));
  assert.ok(
    dirtyPantsPrompts.includes('How should I wash and care for this fabric?')
  );

  // 2+ items WITHOUT footwear -> asks what shoes to wear
  const shirtAndPants = buildContextualChatPrompts([
    {
      id: 'top-1',
      name: 'Navy Overshirt',
      category: 'casual-shirts',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
    },
    {
      id: 'bot-1',
      name: 'Ecru Chinos',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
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
      laundry_status: 'clean',
    },
    {
      id: 'bot-1',
      name: 'Ecru Chinos',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
    },
    {
      id: 'shoe-1',
      name: 'White Trainers',
      category: 'footwear',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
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
      laundry_status: 'clean',
    },
    {
      id: 'jkt-1',
      name: 'Olive Chore Coat',
      category: 'jackets',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
    },
    {
      id: 'bot-1',
      name: 'Ecru Chinos',
      category: 'pants-shorts',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
    },
    {
      id: 'shoe-1',
      name: 'Brown Boots',
      category: 'footwear',
      warmth: 'mid',
      weather_sensitive: false,
      laundry_status: 'clean',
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
      laundry_status: 'clean',
    },
    {
      id: 'top-2',
      name: 'Chambray Work Shirt',
      category: 'casual-shirts',
      warmth: 'light',
      weather_sensitive: false,
      laundry_status: 'clean',
    },
  ]);
  assert.ok(twoShirts.includes('Which of these two works better for today?'));
});

test('Chat session focus, message attachments, suggested_outfit hydration, routes, and vision fallback work end-to-end', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tansu-chat-garments-'));
  process.env.DATA_DIR = tmpDir;
  process.env.LLM_PROVIDER = 'openai';
  process.env.LLM_API_KEY = 'test-key';
  process.env.LLM_MODEL = 'gpt-4o-mini';

  try {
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
        laundry_status: 'clean',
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
        laundry_status: 'clean',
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
        laundry_status: 'clean',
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
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
