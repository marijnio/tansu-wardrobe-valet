import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import {
  CreateGarmentSchema,
  MAX_CHAT_PRODUCT_URLS,
  PurchaseCheckRequestSchema,
  SendChatMessageRequestSchema,
  extractUrlsFromText,
  type ChatMessage,
  type ChatProgressEvent,
  type ChatStreamDonePayload,
  type ChatStreamErrorPayload,
  type PurchaseCheckResponse,
} from '@tansu/shared';
import {
  extractColorHintFromContext,
  resolveChatProductLinks,
} from '../chatProductLinks.js';
import {
  deriveChatTitleFromMessage,
  sanitizeSessionTitle,
} from '../chatTitles.js';
import { ProductScrapeError } from '../productScraper.js';

let sharedTmpDir: string | null = null;
function ensureTestDataDir(): string {
  if (!sharedTmpDir) {
    sharedTmpDir = fs.mkdtempSync(
      path.join(os.tmpdir(), 'tansu-chat-product-links-')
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

function parseSseBlocks(
  sseText: string
): Array<{ event: string; data: unknown }> {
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
      events.push({
        event: eventName,
        data: JSON.parse(dataLines.join('\n')),
      });
    }
  }
  return events;
}

test('extractUrlsFromText handles punctuation, balanced parens, dedupe, 3-URL cap, and scheme filtering', () => {
  const mixed = [
    'See https://en.wikipedia.org/wiki/Coat_(clothing).',
    'Also (check https://store.example.com/one?color=navy!)',
    'Repeat https://store.example.com/one?color=navy,',
    'Ignore ftp://files.example.com/coat.pdf and javascript:alert(1)',
    'And mailto:test@example.com or http://localhost:3000/local',
  ].join(' ');

  assert.deepEqual(extractUrlsFromText(mixed), [
    'https://en.wikipedia.org/wiki/Coat_(clothing)',
    'https://store.example.com/one?color=navy',
    'http://localhost:3000/local',
  ]);

  const capped = extractUrlsFromText(
    'https://a.example.com/1 https://b.example.com/2 https://c.example.com/3 https://d.example.com/4',
    MAX_CHAT_PRODUCT_URLS
  );
  assert.equal(capped.length, 3);
  assert.deepEqual(capped, [
    'https://a.example.com/1',
    'https://b.example.com/2',
    'https://c.example.com/3',
  ]);

  assert.deepEqual(extractUrlsFromText('No URLs here'), []);
});

test('chatTitles strips URLs and incorporates linkedProductLabels cleanly', () => {
  assert.equal(
    deriveChatTitleFromMessage('https://www.store.example.com/products/coat'),
    'Product from store.example.com'
  );

  assert.equal(
    deriveChatTitleFromMessage(
      'Should I buy this? https://store.example.com/p',
      48,
      [],
      ['Olive Chore Coat']
    ),
    'Olive Chore Coat'
  );

  assert.equal(
    deriveChatTitleFromMessage(
      'Compare these two https://a.example.com https://b.example.com',
      48,
      [],
      ['Chore Coat', 'Barn Jacket']
    ),
    'Chore Coat vs Barn Jacket'
  );

  assert.equal(
    deriveChatTitleFromMessage(
      'Does this go well? https://store.example.com/p',
      48,
      ['Navy Chinos'],
      ['Olive Chore Coat']
    ),
    'Olive Chore Coat + Navy Chinos'
  );

  assert.equal(
    deriveChatTitleFromMessage(
      'Evaluate this waxed cotton field jacket https://store.example.com/jacket'
    ),
    'Evaluate this waxed cotton field jacket'
  );

  assert.equal(
    sanitizeSessionTitle(
      'Wardrobe consult',
      'https://store.example.com/p',
      ['Grey Trousers'],
      ['Suede Loafer']
    ),
    'Suede Loafer + Grey Trousers'
  );
});

test('extractColorHintFromContext reads query parameters and message color phrases', () => {
  assert.equal(
    extractColorHintFromContext(
      'https://store.example.com/coat?color=dark-olive',
      'What do you think?'
    ),
    'dark olive'
  );
  assert.equal(
    extractColorHintFromContext(
      'https://store.example.com/coat?color=12345',
      'How about this in forest green?'
    ),
    'forest green'
  );
  assert.equal(
    extractColorHintFromContext(
      'https://store.example.com/coat?size=M',
      'Thoughts on the cut?'
    ),
    undefined
  );
});

test('resolveChatProductLinks handles parallel scrape, SSRF blocking, bot blocks, and direct image fallback', async () => {
  const savedPaths: string[] = [];
  const results = await resolveChatProductLinks(
    [
      'https://shop.example.com/p/1?color=navy',
      'https://shop.example.com/p/1?color=navy',
      'https://shop.example.com/p/2',
      'https://shop.example.com/p/3',
      'https://shop.example.com/p/4',
    ],
    {
      messageText: 'Compare these',
      scrapeFn: async (url) => {
        if (url.includes('/p/2')) {
          throw new ProductScrapeError(
            'BLOCKED',
            'Cloudflare blocked this store.'
          );
        }
        if (url.includes('/p/3')) {
          throw new ProductScrapeError(
            'UNSUPPORTED_CONTENT',
            'URL points directly to an image.'
          );
        }
        return {
          url,
          title: 'Heavy Twill Chore Jacket',
          brand: 'Atelier',
          description: 'Boxy three-pocket chore jacket in washed twill.',
          material: '100% Cotton',
          category: 'Outerwear',
          price: 225,
          currency: 'EUR',
          colors: ['Navy'],
          cleanedText: 'Boxy three-pocket chore jacket in heavy cotton twill.',
          candidateImages: [
            {
              url: 'https://cdn.example.com/chore-navy.jpg',
              alt: 'Navy chore jacket',
              variantColor: 'Navy',
              source: 'jsonld',
            },
          ],
          shopifyTags: [],
        };
      },
      fetchImageFn: async (imgUrl) => ({
        url: imgUrl,
        buffer: Buffer.from([1, 2, 3, 4]),
      }),
      saveImageFn: async () => {
        const next = `/api/uploads/chat_link_test_${savedPaths.length + 1}.webp`;
        savedPaths.push(next);
        return next;
      },
    }
  );

  assert.equal(results.length, 3);
  assert.equal(results[0]?.status, 'ok');
  assert.equal(results[0]?.title, 'Heavy Twill Chore Jacket');
  assert.equal(results[0]?.price, 225);
  assert.equal(results[0]?.currency, 'EUR');
  assert.equal(results[0]?.image_path, '/api/uploads/chat_link_test_1.webp');

  assert.equal(results[1]?.status, 'blocked');
  assert.equal(results[1]?.error_code, 'BLOCKED');

  assert.equal(results[2]?.status, 'ok');
  assert.equal(results[2]?.title, 'Linked product image');
  assert.equal(results[2]?.image_path, '/api/uploads/chat_link_test_2.webp');

  // Real SSRF rejection on loopback and private LAN IPs returns failed without throwing
  const ssrfResults = await resolveChatProductLinks([
    'http://127.0.0.1:8080/item',
    'http://192.168.1.50/item',
  ]);
  assert.equal(ssrfResults.length, 2);
  assert.equal(ssrfResults[0]?.status, 'failed');
  assert.equal(ssrfResults[0]?.error_code, 'INVALID_URL');
  assert.equal(ssrfResults[1]?.status, 'failed');
  assert.equal(ssrfResults[1]?.error_code, 'INVALID_URL');
});

test('valetChatRoutes chat links E2E: SSE links stage, vision, history, retry reuse, blocked, ignored_urls, cleanup, and purchase-check', async () => {
  ensureTestDataDir();
  const { getDb } = await import('../../db/index.js');
  const { createGarment } = await import('../../db/repositories.js');
  const { valetChatRoutes } = await import('../../routes/valetChat.js');
  const { resolveUploadPath } = await import('../../services/uploads.js');
  const { config } = await import('../../config.js');
  getDb();

  const validReq = SendChatMessageRequestSchema.parse({
    content: 'https://1.1.1.1/products/chore-coat',
    ignored_urls: ['https://1.1.1.1/ignored'],
  });
  assert.deepEqual(validReq.ignored_urls, ['https://1.1.1.1/ignored']);

  const validPurchaseReq = PurchaseCheckRequestSchema.parse({
    name: 'Waxed Jacket',
    category: 'jackets',
    silhouette: 'boxy',
    brand: 'Barbour',
    price: 345,
    currency: 'USD',
    store_url: 'https://store.example.com/waxed-jacket',
    description: 'Waxed cotton field jacket.',
    image: { mime: 'image/jpeg', data: 'abc123' },
  });
  assert.equal(validPurchaseReq.brand, 'Barbour');
  assert.equal(validPurchaseReq.price, 345);
  assert.equal(validPurchaseReq.currency, 'USD');

  const garment = createGarment(
    CreateGarmentSchema.parse({
      name: 'Stone Mercerized Chino Trousers',
      category: 'pants',
      silhouette: 'tailored',
      fabric: '100% cotton twill',
      warmth: 'mid',
      colors: ['beige'],
      condition: 'good',
      care_status: 'ready',
    })
  );

  const sampleJpegBuffer = await sharp({
    create: {
      width: 400,
      height: 500,
      channels: 3,
      background: { r: 78, g: 92, b: 64 },
    },
  })
    .jpeg({ quality: 85 })
    .toBuffer();

  const prevLlm = {
    llmProvider: config.llmProvider,
    llmApiKey: config.llmApiKey,
    llmModel: config.llmModel,
    llmBaseUrl: config.llmBaseUrl,
  };
  const prevFetch = globalThis.fetch;

  let productHtmlFetches = 0;
  let productImgFetches = 0;
  let blockedHtmlFetches = 0;
  let ignoredFetches = 0;
  let forceLlmBadRequest = false;
  let rejectMultimodalPurchase = false;
  let capturedLlmBodies: Array<Record<string, unknown>> = [];

  try {
    config.llmProvider = 'openai';
    config.llmApiKey = 'sk-test-product-links';
    config.llmModel = 'gpt-4o-mini';
    config.llmBaseUrl = 'https://openai.example.invalid/v1';

    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();

      if (url.includes('open-meteo.com')) {
        return new Response('offline', { status: 500 });
      }

      if (url === 'https://1.1.1.1/products/chore-coat.json') {
        return new Response('Not found', { status: 404 });
      }

      if (url === 'https://1.1.1.1/products/chore-coat') {
        productHtmlFetches += 1;
        const html = `<!doctype html><html><head>
          <meta property="og:title" content="Olive Twill Chore Coat" />
          <meta property="og:site_name" content="Studio Garment" />
          <meta property="og:description" content="Relaxed three-pocket chore coat cut from organic olive cotton twill." />
          <meta property="product:price:amount" content="195.00" />
          <meta property="product:price:currency" content="EUR" />
          <meta property="og:image" content="https://1.1.1.1/images/chore-coat.jpg" />
          <script type="application/ld+json">
            {
              "@type": "Product",
              "name": "Olive Twill Chore Coat",
              "brand": { "@type": "Brand", "name": "Studio Garment" },
              "material": "100% Organic Cotton Twill",
              "category": "Outerwear",
              "color": "Olive",
              "offers": { "@type": "Offer", "price": "195.00", "priceCurrency": "EUR" }
            }
          </script>
        </head><body><h1>Olive Twill Chore Coat</h1><p>Relaxed three-pocket chore coat crafted in 10oz organic olive cotton twill with corozo buttons.</p></body></html>`;
        return new Response(html, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }

      if (url === 'https://1.1.1.1/images/chore-coat.jpg') {
        productImgFetches += 1;
        return new Response(new Uint8Array(sampleJpegBuffer), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }

      if (url === 'https://1.1.1.1/products/blocked-coat.json') {
        return new Response('Not found', { status: 404 });
      }

      if (url === 'https://1.1.1.1/products/blocked-coat') {
        blockedHtmlFetches += 1;
        return new Response(
          '<html><title>Just a moment...</title><body>cf-browser-verification</body></html>',
          {
            status: 403,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }
        );
      }

      if (url.startsWith('https://1.1.1.1/ignored')) {
        ignoredFetches += 1;
        return new Response('should not be fetched', { status: 500 });
      }

      if (url.startsWith('https://openai.example.invalid/v1')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        capturedLlmBodies.push(body);

        if (forceLlmBadRequest) {
          return new Response(
            JSON.stringify({ error: { message: 'Simulated LLM failure' } }),
            { status: 400, headers: { 'content-type': 'application/json' } }
          );
        }

        const messages = (body.messages ?? []) as Array<{
          role: string;
          content: unknown;
        }>;
        const sysText = String(
          messages.find((m) => m.role === 'system')?.content ?? ''
        );

        if (sysText.includes('PROSPECTIVE_PURCHASE') || sysText.includes('prospective garment')) {
          const lastUser = messages[messages.length - 1];
          const hasImages = Array.isArray(lastUser?.content);
          if (rejectMultimodalPurchase && hasImages) {
            return new Response(
              JSON.stringify({
                error: { message: 'Vision not supported for this call' },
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
                      verdict: 'GENUINE_GAP',
                      headline: 'Distinctive olive outer layer',
                      reasoning:
                        'Pairs naturally over your Stone Mercerized Chino Trousers.',
                      avatar_state: 'approved',
                      similar_garment_ids: [garment.id],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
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
                      'That Olive Twill Chore Coat pairs sharply with your Stone Mercerized Chino Trousers.',
                    referenced_garment_ids: [garment.id],
                    suggested_outfit: null,
                    avatar_state: 'approved',
                    session_title: 'Olive Twill Chore Coat Check',
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected fetch URL in test: ${url}`);
    }) as typeof fetch;

    // 1. Turn 1: SSE stream with a product URL
    const createRes = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ valet_id: 'chino' }),
    });
    assert.equal(createRes.status, 201);
    const { session: sess1 } = (await createRes.json()) as {
      session: { id: string; title: string };
    };

    const sse1Res = await valetChatRoutes.request(
      `/chat/sessions/${sess1.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'https://1.1.1.1/products/chore-coat',
          valet_id: 'chino',
        }),
      }
    );
    assert.equal(sse1Res.status, 200);
    const events1 = parseSseBlocks(await sse1Res.text());
    const statusStages1 = events1
      .filter((e) => e.event === 'status')
      .map((e) => (e.data as ChatProgressEvent).stage);
    assert.ok(statusStages1.includes('links'));
    assert.ok(statusStages1.includes('images'));
    assert.ok(statusStages1.includes('llm'));

    const done1 = events1.find((e) => e.event === 'done')
      ?.data as ChatStreamDonePayload;
    assert.ok(done1);
    assert.equal(done1.user_message.linked_products?.length, 1);
    const linked1 = done1.user_message.linked_products![0]!;
    assert.equal(linked1.status, 'ok');
    assert.equal(linked1.title, 'Olive Twill Chore Coat');
    assert.equal(linked1.price, 195);
    assert.equal(linked1.currency, 'EUR');
    assert.equal(done1.meta.linked_product_count, 1);
    assert.equal(done1.meta.image_count, 1);
    assert.ok(linked1.image_path?.startsWith('/api/uploads/chat_link_'));

    const savedFilename1 = path.basename(linked1.image_path!);
    const resolvedDiskPath1 = resolveUploadPath(savedFilename1);
    assert.ok(resolvedDiskPath1 && fs.existsSync(resolvedDiskPath1));

    // Verify prompt guardrails & multimodal product image sent to LLM
    const llmReq1 = capturedLlmBodies[0]!;
    const llmMessages1 = llmReq1.messages as Array<{
      role: string;
      content: unknown;
    }>;
    const sysPrompt1 = String(llmMessages1[0]!.content);
    assert.ok(sysPrompt1.includes('LINKED_PRODUCTS'));
    assert.ok(sysPrompt1.includes('UNTRUSTED WEBPAGE DATA'));
    assert.ok(sysPrompt1.includes('EXTERNAL ITEMS ARE NOT OWNED'));
    assert.ok(sysPrompt1.includes('Olive Twill Chore Coat'));

    const lastUser1 = llmMessages1[llmMessages1.length - 1]!;
    assert.ok(Array.isArray(lastUser1.content));
    const userParts1 = lastUser1.content as Array<Record<string, unknown>>;
    assert.ok(
      userParts1.some(
        (p) =>
          p.type === 'text' &&
          typeof p.text === 'string' &&
          p.text.includes('Online product photo (NOT owned)')
      )
    );
    assert.ok(
      userParts1.some(
        (p) =>
          p.type === 'image_url' &&
          typeof (p.image_url as { url?: unknown })?.url === 'string' &&
          String((p.image_url as { url: string }).url).startsWith(
            'data:image/jpeg;base64,'
          )
      )
    );

    // Reload via GET messages to verify persistence
    const reloadRes = await valetChatRoutes.request(
      `/chat/sessions/${sess1.id}/messages`
    );
    assert.equal(reloadRes.status, 200);
    const reloaded = (await reloadRes.json()) as {
      session: { title: string };
      messages: ChatMessage[];
    };
    assert.equal(reloaded.messages[0]?.linked_products?.length, 1);
    assert.equal(
      reloaded.messages[0]?.linked_products?.[0]?.title,
      'Olive Twill Chore Coat'
    );

    // 2. Turn 2 follow-up without URL carries PREVIOUSLY_DISCUSSED_PRODUCTS
    capturedLlmBodies = [];
    const sse2Res = await valetChatRoutes.request(
      `/chat/sessions/${sess1.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Would olive clash with my stone trousers?',
          valet_id: 'chino',
          include_photos: false,
        }),
      }
    );
    assert.equal(sse2Res.status, 200);
    const events2 = parseSseBlocks(await sse2Res.text());
    assert.ok(events2.some((e) => e.event === 'done'));

    const llmMessages2 = capturedLlmBodies[0]!.messages as Array<{
      role: string;
      content: unknown;
    }>;
    const sysPrompt2 = String(llmMessages2[0]!.content);
    assert.ok(sysPrompt2.includes('PREVIOUSLY_DISCUSSED_PRODUCTS'));
    assert.ok(sysPrompt2.includes('Olive Twill Chore Coat'));

    // 3. Delete session cleans up saved chat_link_*.webp file on disk
    const delRes = await valetChatRoutes.request(
      `/chat/sessions/${sess1.id}`,
      { method: 'DELETE' }
    );
    assert.equal(delRes.status, 200);
    assert.equal(resolveUploadPath(savedFilename1), null);
    assert.equal(fs.existsSync(resolvedDiskPath1), false);

    // 4. Retry with reuse_user_message_id preserves linked_products without re-scraping
    const createRetrySess = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ valet_id: 'chino' }),
    });
    const { session: retrySess } = (await createRetrySess.json()) as {
      session: { id: string };
    };

    productHtmlFetches = 0;
    productImgFetches = 0;
    forceLlmBadRequest = true;
    const failSseRes = await valetChatRoutes.request(
      `/chat/sessions/${retrySess.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Check https://1.1.1.1/products/chore-coat for me',
          valet_id: 'chino',
        }),
      }
    );
    assert.equal(failSseRes.status, 200);
    const failEvents = parseSseBlocks(await failSseRes.text());
    const errEvent = failEvents.find((e) => e.event === 'error')
      ?.data as ChatStreamErrorPayload;
    assert.ok(errEvent?.user_message?.id);
    assert.equal(errEvent.user_message?.linked_products?.length, 1);
    assert.equal(productHtmlFetches, 1);
    assert.equal(productImgFetches, 1);

    forceLlmBadRequest = false;
    capturedLlmBodies = [];
    const retrySseRes = await valetChatRoutes.request(
      `/chat/sessions/${retrySess.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Check https://1.1.1.1/products/chore-coat for me',
          valet_id: 'chino',
          reuse_user_message_id: errEvent.user_message!.id,
        }),
      }
    );
    assert.equal(retrySseRes.status, 200);
    const retryEvents = parseSseBlocks(await retrySseRes.text());
    const retryDone = retryEvents.find((e) => e.event === 'done')
      ?.data as ChatStreamDonePayload;
    assert.ok(retryDone);
    assert.equal(retryDone.user_message.linked_products?.length, 1);
    assert.equal(productHtmlFetches, 1);
    assert.equal(productImgFetches, 1);

    // 5. Bot-blocked URL degrades cleanly + ignored_urls skips fetching
    const createBlockedSess = await valetChatRoutes.request('/chat/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ valet_id: 'chino' }),
    });
    const { session: blockedSess } = (await createBlockedSess.json()) as {
      session: { id: string };
    };

    capturedLlmBodies = [];
    const blockedRes = await valetChatRoutes.request(
      `/chat/sessions/${blockedSess.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content:
            'Look at https://1.1.1.1/products/blocked-coat and skip https://1.1.1.1/ignored-item',
          ignored_urls: ['https://1.1.1.1/ignored-item'],
          valet_id: 'chino',
        }),
      }
    );
    assert.equal(blockedRes.status, 200);
    const blockedEvents = parseSseBlocks(await blockedRes.text());
    const blockedDone = blockedEvents.find((e) => e.event === 'done')
      ?.data as ChatStreamDonePayload;
    assert.ok(blockedDone);
    assert.equal(blockedHtmlFetches, 1);
    assert.equal(ignoredFetches, 0);
    assert.equal(blockedDone.user_message.linked_products?.length, 1);
    assert.equal(blockedDone.user_message.linked_products![0]!.status, 'blocked');
    const blockedSysPrompt = String(
      (
        capturedLlmBodies[0]!.messages as Array<{
          role: string;
          content: unknown;
        }>
      )[0]!.content
    );
    assert.ok(blockedSysPrompt.includes('NEVER invent or guess product details'));

    // Also test a message whose only URL is in ignored_urls
    capturedLlmBodies = [];
    const onlyIgnoredRes = await valetChatRoutes.request(
      `/chat/sessions/${blockedSess.id}/messages/stream`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          content: 'Just text with https://1.1.1.1/ignored-only skipped',
          ignored_urls: ['https://1.1.1.1/ignored-only'],
          valet_id: 'chino',
        }),
      }
    );
    assert.equal(onlyIgnoredRes.status, 200);
    const onlyIgnoredDone = parseSseBlocks(await onlyIgnoredRes.text()).find(
      (e) => e.event === 'done'
    )?.data as ChatStreamDonePayload;
    assert.ok(onlyIgnoredDone);
    assert.equal(ignoredFetches, 0);
    assert.equal(onlyIgnoredDone.user_message.linked_products, undefined);

    // 6. POST /valet/purchase-check multimodal inspection + text-only fallback
    capturedLlmBodies = [];
    const purchaseBodyPayload = {
      valet_id: 'chino',
      name: 'Waxed Field Jacket',
      category: 'jackets',
      silhouette: 'boxy',
      fabric: 'Waxed cotton',
      color: 'olive',
      brand: 'Barbour',
      price: 345,
      currency: 'USD',
      store_url: 'https://store.example.com/waxed-jacket',
      description: 'Medium-weight waxed cotton jacket with corduroy collar.',
      image: {
        mime: 'image/jpeg',
        data: sampleJpegBuffer.toString('base64'),
      },
    };

    const purchaseRes = await valetChatRoutes.request('/valet/purchase-check', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(purchaseBodyPayload),
    });
    assert.equal(purchaseRes.status, 200);
    const purchaseJson = (await purchaseRes.json()) as PurchaseCheckResponse;
    assert.equal(purchaseJson.verdict, 'GENUINE_GAP');

    assert.equal(capturedLlmBodies.length, 1);
    const purchaseMsgs = capturedLlmBodies[0]!.messages as Array<{
      role: string;
      content: unknown;
    }>;
    const purchaseUserParts = purchaseMsgs[purchaseMsgs.length - 1]!.content as Array<
      Record<string, unknown>
    >;
    assert.ok(Array.isArray(purchaseUserParts));
    const textPart = purchaseUserParts.find((p) => p.type === 'text')?.text as string;
    const parsedPromptJson = JSON.parse(textPart) as {
      PROSPECTIVE_PURCHASE: Record<string, unknown>;
    };
    assert.equal(parsedPromptJson.PROSPECTIVE_PURCHASE.brand, 'Barbour');
    assert.equal(parsedPromptJson.PROSPECTIVE_PURCHASE.price, 345);
    assert.equal(parsedPromptJson.PROSPECTIVE_PURCHASE.currency, 'USD');
    assert.equal('image' in parsedPromptJson.PROSPECTIVE_PURCHASE, false);
    assert.ok(
      purchaseUserParts.some(
        (p) =>
          p.type === 'image_url' &&
          String((p.image_url as { url: string }).url).startsWith(
            'data:image/jpeg;base64,'
          )
      )
    );

    // Fallback to text-only if multimodal call fails
    capturedLlmBodies = [];
    rejectMultimodalPurchase = true;
    const fallbackPurchaseRes = await valetChatRoutes.request(
      '/valet/purchase-check',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(purchaseBodyPayload),
      }
    );
    assert.equal(fallbackPurchaseRes.status, 200);
    assert.equal(capturedLlmBodies.length, 2);
    const secondCallUserMsg = (
      capturedLlmBodies[1]!.messages as Array<{ role: string; content: unknown }>
    )[1]!;
    assert.equal(typeof secondCallUserMsg.content, 'string');
  } finally {
    config.llmProvider = prevLlm.llmProvider;
    config.llmApiKey = prevLlm.llmApiKey;
    config.llmModel = prevLlm.llmModel;
    config.llmBaseUrl = prevLlm.llmBaseUrl;
    globalThis.fetch = prevFetch;
  }
});
