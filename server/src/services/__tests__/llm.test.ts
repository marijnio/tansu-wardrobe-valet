import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../../config.js';
import {
  GEMINI_NEON_MAX_TOKENS_CAP,
  GEMINI_THINKING_MAX_TOKENS_CAP,
  GEMINI_THINKING_MIN_MAX_TOKENS,
  LlmError,
  callLlmChat,
  extractJsonObject,
  getAvailableLlmModelOptions,
  looksLikeBrokenJson,
  resolveGeminiRequestOptions,
} from '../llm.js';

async function withLlmConfig(
  overrides: Partial<
    Pick<
      typeof config,
      | 'llmProvider'
      | 'llmApiKey'
      | 'llmModel'
      | 'llmModels'
      | 'llmBaseUrl'
      | 'geminiApiKey'
      | 'geminiBaseUrl'
    >
  >,
  fn: () => Promise<void>
): Promise<void> {
  const prev = {
    llmProvider: config.llmProvider,
    llmApiKey: config.llmApiKey,
    llmModel: config.llmModel,
    llmModels: config.llmModels,
    llmBaseUrl: config.llmBaseUrl,
    geminiApiKey: config.geminiApiKey,
    geminiBaseUrl: config.geminiBaseUrl,
  };
  Object.assign(config, overrides);
  try {
    await fn();
  } finally {
    Object.assign(config, prev);
  }
}

function makeJsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

test('resolveGeminiRequestOptions disables reasoning for 2.5-flash and budgets thinking tokens for other Gemini models', () => {
  assert.deepEqual(resolveGeminiRequestOptions('gemini-2.5-flash', 1100), {
    reasoningEffort: 'none',
    maxTokens: 1100,
    maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
    omitTemperature: false,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-2.5-flash-lite', 450), {
    reasoningEffort: 'none',
    maxTokens: 450,
    maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
    omitTemperature: false,
  });

  assert.deepEqual(resolveGeminiRequestOptions('gemini-4-helium', 1100), {
    reasoningEffort: 'low',
    maxTokens: GEMINI_THINKING_MIN_MAX_TOKENS,
    maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
    omitTemperature: true,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-2.5-pro', 3000), {
    reasoningEffort: 'low',
    maxTokens: 12000,
    maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
    omitTemperature: false,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-3-flash', 5000), {
    reasoningEffort: 'low',
    maxTokens: GEMINI_THINKING_MAX_TOKENS_CAP,
    maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
    omitTemperature: false,
  });
});

test('callLlmChat retries transient 503 and 429 errors on Gemini and applies thinking token budget', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'test-key',
      llmModel: 'gemini-4-helium',
      llmBaseUrl: 'https://example.invalid/v1beta/openai',
    },
    async () => {
      const capturedBodies: Array<Record<string, unknown>> = [];
      let attempts = 0;

      const fetchMock: typeof fetch = async (_input, init) => {
        attempts += 1;
        capturedBodies.push(
          JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        );
        if (attempts === 1) {
          return new Response('Service temporarily unavailable', {
            status: 503,
          });
        }
        if (attempts === 2) {
          return new Response('Rate limited', {
            status: 429,
            headers: { 'retry-after': '0' },
          });
        }
        return makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '{"ok":true}' },
            },
          ],
        });
      };

      const result = await callLlmChat({
        systemPrompt: 'Respond with JSON.',
        messages: [{ role: 'user', content: 'Hello' }],
        jsonMode: true,
        maxTokens: 1100,
        retryBaseDelayMs: 0,
        fetchImpl: fetchMock,
      });

      assert.equal(result, '{"ok":true}');
      assert.equal(attempts, 3);
      assert.equal(capturedBodies[0]?.reasoning_effort, 'low');
      assert.equal(capturedBodies[0]?.max_tokens, GEMINI_THINKING_MIN_MAX_TOKENS);
      assert.equal('temperature' in (capturedBodies[0] ?? {}), false);
    }
  );
});

test('callLlmChat does not retry non-retryable 400 or 401 API errors', async () => {
  for (const status of [400, 401] as const) {
    await withLlmConfig(
      {
        llmProvider: 'gemini',
        llmApiKey: 'test-key',
        llmModel: 'gemini-4-helium',
        llmBaseUrl: 'https://example.invalid/v1beta/openai',
      },
      async () => {
        let attempts = 0;
        const fetchMock: typeof fetch = async () => {
          attempts += 1;
          return new Response(`HTTP ${status} failure`, { status });
        };

        await assert.rejects(
          () =>
            callLlmChat({
              systemPrompt: 'Test',
              messages: [{ role: 'user', content: 'Ping' }],
              retryBaseDelayMs: 0,
              fetchImpl: fetchMock,
            }),
          (err: unknown) =>
            err instanceof LlmError &&
            err.status === 502 &&
            err.message.includes(`(${status})`)
        );
        assert.equal(attempts, 1);
      }
    );
  }
});

test('callLlmChat retries transient network errors and wraps exhausted failures in 502 LlmError', async () => {
  await withLlmConfig(
    {
      llmProvider: 'openai',
      llmApiKey: 'test-key',
      llmModel: 'gpt-4o-mini',
      llmBaseUrl: 'https://example.invalid/v1',
    },
    async () => {
      let attempts = 0;
      const fetchRetrySuccess: typeof fetch = async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new TypeError('fetch failed', {
            cause: { code: 'ECONNRESET' },
          });
        }
        return makeJsonResponse({
          choices: [{ finish_reason: 'stop', message: { content: 'Ready.' } }],
        });
      };

      const ok = await callLlmChat({
        systemPrompt: 'Test',
        messages: [{ role: 'user', content: 'Ping' }],
        retryBaseDelayMs: 0,
        fetchImpl: fetchRetrySuccess,
      });
      assert.equal(ok, 'Ready.');
      assert.equal(attempts, 2);

      let failAttempts = 0;
      const fetchAlwaysReset: typeof fetch = async () => {
        failAttempts += 1;
        throw new TypeError('fetch failed', {
          cause: { code: 'ECONNRESET' },
        });
      };

      await assert.rejects(
        () =>
          callLlmChat({
            systemPrompt: 'Test',
            messages: [{ role: 'user', content: 'Ping' }],
            maxRetries: 2,
            retryBaseDelayMs: 0,
            fetchImpl: fetchAlwaysReset,
          }),
        (err: unknown) =>
          err instanceof LlmError &&
          err.status === 502 &&
          err.message.includes('ECONNRESET')
      );
      assert.equal(failAttempts, 3);
    }
  );
});

test('callLlmChat maps TimeoutError immediately to 504 LlmError without retrying', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'test-key',
      llmModel: 'gemini-4-helium',
      llmBaseUrl: 'https://example.invalid/v1beta/openai',
    },
    async () => {
      let attempts = 0;
      const fetchTimeout: typeof fetch = async () => {
        attempts += 1;
        throw new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError'
        );
      };

      await assert.rejects(
        () =>
          callLlmChat({
            systemPrompt: 'Test',
            messages: [{ role: 'user', content: 'Ping' }],
            timeoutMs: 30_000,
            retryBaseDelayMs: 0,
            fetchImpl: fetchTimeout,
          }),
        (err: unknown) =>
          err instanceof LlmError &&
          err.status === 504 &&
          err.message.includes('30s')
      );
      assert.equal(attempts, 1);
    }
  );
});

test('callLlmChat retries truncated JSON or empty length-limited responses with doubled max_tokens up to cap', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'test-key',
      llmModel: 'gemini-4-helium',
      llmBaseUrl: 'https://example.invalid/v1beta/openai',
    },
    async () => {
      const seenMaxTokens: number[] = [];
      let attempts = 0;

      const fetchTruncated: typeof fetch = async (_input, init) => {
        attempts += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          max_tokens: number;
        };
        seenMaxTokens.push(body.max_tokens);

        if (attempts === 1) {
          return makeJsonResponse({
            choices: [
              {
                finish_reason: 'length',
                message: { content: '{"summary_line":"Chilly day","outfits":[' },
              },
            ],
          });
        }
        if (attempts === 2) {
          return makeJsonResponse({
            choices: [
              {
                finish_reason: 'length',
                message: { content: '' },
              },
            ],
          });
        }
        return makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '{"summary_line":"Chilly day","outfits":[]}' },
            },
          ],
        });
      };

      const res = await callLlmChat({
        systemPrompt: 'Return JSON.',
        messages: [{ role: 'user', content: 'Outfits' }],
        jsonMode: true,
        maxTokens: 1100,
        maxRetries: 2,
        retryBaseDelayMs: 0,
        fetchImpl: fetchTruncated,
      });

      assert.equal(res, '{"summary_line":"Chilly day","outfits":[]}');
      assert.equal(attempts, 3);
      assert.deepEqual(seenMaxTokens, [
        GEMINI_THINKING_MIN_MAX_TOKENS,
        GEMINI_THINKING_MAX_TOKENS_CAP,
        GEMINI_THINKING_MAX_TOKENS_CAP,
      ]);
    }
  );
});

test('callLlmChat retries transient 529 and 503 responses on Anthropic path', async () => {
  await withLlmConfig(
    {
      llmProvider: 'anthropic',
      llmApiKey: 'test-anthropic-key',
      llmModel: 'claude-3-5-haiku-latest',
      llmBaseUrl: 'https://example.invalid/v1',
    },
    async () => {
      let attempts = 0;
      const fetchAnthropic: typeof fetch = async () => {
        attempts += 1;
        if (attempts === 1) {
          return new Response('Overloaded', { status: 529 });
        }
        if (attempts === 2) {
          return new Response('Unavailable', { status: 503 });
        }
        return makeJsonResponse({
          stop_reason: 'end_turn',
          content: [{ type: 'text', text: 'Tansu ready.' }],
        });
      };

      const res = await callLlmChat({
        systemPrompt: 'Reply concisely.',
        messages: [{ role: 'user', content: 'Ping.' }],
        retryBaseDelayMs: 0,
        fetchImpl: fetchAnthropic,
      });

      assert.equal(res, 'Tansu ready.');
      assert.equal(attempts, 3);
    }
  );
});

test('resolveGeminiRequestOptions configures Gemini 4 Neon thinking depths, omitTemperature, and 65k cap', () => {
  assert.deepEqual(resolveGeminiRequestOptions('gemini-4-neon', 900, 'low'), {
    reasoningEffort: 'low',
    maxTokens: GEMINI_THINKING_MIN_MAX_TOKENS,
    maxTokensCap: GEMINI_NEON_MAX_TOKENS_CAP,
    omitTemperature: true,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-4-neon', 900, 'medium'), {
    reasoningEffort: 'medium',
    maxTokens: 16384,
    maxTokensCap: GEMINI_NEON_MAX_TOKENS_CAP,
    omitTemperature: true,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-4-neon', 900, 'high'), {
    reasoningEffort: 'high',
    maxTokens: 32768,
    maxTokensCap: GEMINI_NEON_MAX_TOKENS_CAP,
    omitTemperature: true,
  });
});

test('callLlmChat sends Gemini 4 Neon reasoning_effort, omits temperature, and doubles truncated max_tokens up to 65_536', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'AIza-neon-primary',
      llmModel: 'gemini-2.5-flash',
      llmBaseUrl: 'https://example.invalid/v1beta/openai',
    },
    async () => {
      const bodies: Array<Record<string, unknown>> = [];
      let attempts = 0;

      const fetchMock: typeof fetch = async (_input, init) => {
        attempts += 1;
        bodies.push(
          JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
        );
        if (attempts === 1) {
          return makeJsonResponse({
            choices: [
              {
                finish_reason: 'length',
                message: { content: '{"reply":"Trun' },
              },
            ],
          });
        }
        return makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '{"reply":"Full Neon reply."}' },
            },
          ],
        });
      };

      const neonReply = await callLlmChat({
        systemPrompt: 'Style advice.',
        messages: [{ role: 'user', content: 'Layering?' }],
        llmMode: 'gemini_neon',
        geminiThinkingLevel: 'high',
        jsonMode: true,
        maxTokens: 900,
        maxRetries: 1,
        retryBaseDelayMs: 0,
        fetchImpl: fetchMock,
      });

      assert.equal(neonReply, '{"reply":"Full Neon reply."}');
      assert.equal(attempts, 2);
      assert.equal(bodies[0]?.model, 'gemini-4-neon');
      assert.equal(bodies[0]?.reasoning_effort, 'high');
      assert.equal('temperature' in (bodies[0] ?? {}), false);
      assert.equal(bodies[0]?.max_tokens, 32768);
      assert.equal(bodies[1]?.max_tokens, GEMINI_NEON_MAX_TOKENS_CAP);

      // Contrast with gemini-2.5-flash standard path still sending temperature
      bodies.length = 0;
      const flashReply = await callLlmChat({
        systemPrompt: 'Style advice.',
        messages: [{ role: 'user', content: 'Quick check?' }],
        llmMode: 'default',
        temperature: 0.4,
        maxTokens: 600,
        retryBaseDelayMs: 0,
        fetchImpl: async (_input, init) => {
          bodies.push(
            JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
          );
          return makeJsonResponse({
            choices: [
              {
                finish_reason: 'stop',
                message: { content: 'Quick flash reply.' },
              },
            ],
          });
        },
      });

      assert.equal(flashReply, 'Quick flash reply.');
      assert.equal(bodies[0]?.model, 'gemini-2.5-flash');
      assert.equal(bodies[0]?.temperature, 0.4);
      assert.equal(bodies[0]?.reasoning_effort, 'none');
    }
  );
});

test('callLlmChat routes hybrid OpenAI primary + GEMINI_API_KEY Neon requests to distinct endpoints and keys', async () => {
  await withLlmConfig(
    {
      llmProvider: 'openai',
      llmApiKey: 'sk-openai-test',
      llmModel: 'gpt-4o-mini',
      llmBaseUrl: 'https://openai.example.invalid/v1',
      geminiApiKey: 'AIza-hybrid-test',
      geminiBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
    },
    async () => {
      const seen: Array<{ url: string; auth: string | null; body: Record<string, unknown> }> = [];
      const fetchMock: typeof fetch = async (input, init) => {
        const headers = new Headers(init?.headers);
        seen.push({
          url: String(input),
          auth: headers.get('authorization'),
          body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        });
        return makeJsonResponse({
          choices: [{ finish_reason: 'stop', message: { content: 'OK' } }],
        });
      };

      await callLlmChat({
        systemPrompt: 'Sys',
        messages: [{ role: 'user', content: 'Hi' }],
        llmMode: 'default',
        temperature: 0.5,
        fetchImpl: fetchMock,
      });
      await callLlmChat({
        systemPrompt: 'Sys',
        messages: [{ role: 'user', content: 'Hi' }],
        llmMode: 'gemini_neon',
        geminiThinkingLevel: 'medium',
        fetchImpl: fetchMock,
      });

      assert.equal(seen[0]?.url, 'https://openai.example.invalid/v1/chat/completions');
      assert.equal(seen[0]?.auth, 'Bearer sk-openai-test');
      assert.equal(seen[0]?.body.model, 'gpt-4o-mini');
      assert.equal(seen[0]?.body.temperature, 0.5);

      assert.equal(
        seen[1]?.url,
        'https://gemini.example.invalid/v1beta/openai/chat/completions'
      );
      assert.equal(seen[1]?.auth, 'Bearer AIza-hybrid-test');
      assert.equal(seen[1]?.body.model, 'gemini-4-neon');
      assert.equal(seen[1]?.body.reasoning_effort, 'medium');
      assert.equal('temperature' in (seen[1]?.body ?? {}), false);
    }
  );
});

test('callLlmChat rejects gemini_neon with 503 LlmError when no Gemini key is configured', async () => {
  await withLlmConfig(
    {
      llmProvider: 'openai',
      llmApiKey: 'sk-openai-only',
      llmModel: 'gpt-4o-mini',
      llmBaseUrl: 'https://openai.example.invalid/v1',
      geminiApiKey: '',
      geminiBaseUrl: '',
    },
    async () => {
      await assert.rejects(
        () =>
          callLlmChat({
            systemPrompt: 'Sys',
            messages: [{ role: 'user', content: 'Ping' }],
            llmMode: 'gemini_neon',
          }),
        (err: unknown) =>
          err instanceof LlmError &&
          err.status === 503 &&
          err.message.includes('Gemini 4 Neon is not configured')
      );
    }
  );
});

test('getAvailableLlmModelOptions returns Gemini 4 Helium default, Neon, and custom LLM_MODELS without duplicates', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'gemini-key',
      llmModel: '',
      llmModels: ['gemini-2.5-flash', 'gemini-4-helium'],
      llmBaseUrl: '',
      geminiApiKey: '',
      geminiBaseUrl: '',
    },
    async () => {
      const options = getAvailableLlmModelOptions();
      assert.deepEqual(
        options.map((o) => ({
          id: o.id,
          label: o.label,
          provider: o.provider,
          mode: o.mode,
          supports_thinking: o.supports_thinking,
          is_env_default: Boolean(o.is_env_default),
          available: o.available,
        })),
        [
          {
            id: 'gemini-4-helium',
            label: 'Gemini 4 Helium',
            provider: 'gemini',
            mode: 'default',
            supports_thinking: true,
            is_env_default: true,
            available: true,
          },
          {
            id: 'gemini-4-neon',
            label: 'Gemini 4 Neon',
            provider: 'gemini',
            mode: 'gemini_neon',
            supports_thinking: true,
            is_env_default: false,
            available: true,
          },
          {
            id: 'gemini-2.5-flash',
            label: 'Gemini 2.5 Flash',
            provider: 'gemini',
            mode: 'default',
            supports_thinking: false,
            is_env_default: false,
            available: true,
          },
        ]
      );
    }
  );
});

test('callLlmChat routes explicit llmModel override to Gemini endpoint when selecting a Gemini model from an OpenAI primary config', async () => {
  await withLlmConfig(
    {
      llmProvider: 'openai',
      llmApiKey: 'sk-openai',
      llmModel: 'gpt-4o-mini',
      llmModels: [],
      llmBaseUrl: 'https://openai.example.invalid/v1',
      geminiApiKey: 'gem-key',
      geminiBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
    },
    async () => {
      let seenUrl = '';
      let seenAuth = '';
      let seenBody: Record<string, unknown> = {};
      const fetchMock: typeof fetch = async (input, init) => {
        seenUrl = String(input);
        seenAuth = String(
          (init?.headers as Record<string, string>)?.authorization ?? ''
        );
        seenBody = JSON.parse(String(init?.body ?? '{}')) as Record<
          string,
          unknown
        >;
        return makeJsonResponse({
          choices: [{ finish_reason: 'stop', message: { content: 'ok' } }],
        });
      };

      const res = await callLlmChat({
        systemPrompt: 'Sys',
        messages: [{ role: 'user', content: 'Hi' }],
        llmModel: 'gemini-4-helium',
        maxRetries: 0,
        fetchImpl: fetchMock,
      });

      assert.equal(res, 'ok');
      assert.equal(seenUrl, 'https://gemini.example.invalid/v1beta/openai/chat/completions');
      assert.equal(seenAuth, 'Bearer gem-key');
      assert.equal(seenBody.model, 'gemini-4-helium');
      assert.equal('temperature' in seenBody, false);
    }
  );
});

test('callLlmChat sends json_schema response_format and falls back to json_object on HTTP 400 without consuming retry budget', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'gem-key',
      llmModel: 'gemini-4-helium',
      llmBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
    },
    async () => {
      const seenFormats: unknown[] = [];
      const progressMessages: string[] = [];
      let attempts = 0;

      const fetchMock: typeof fetch = async (_input, init) => {
        attempts += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          response_format?: unknown;
        };
        seenFormats.push(body.response_format);
        if (attempts === 1) {
          return new Response('json_schema unsupported', { status: 400 });
        }
        return makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '{"reply":"All set."}' },
            },
          ],
        });
      };

      const schema = {
        name: 'test_schema',
        strict: true,
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { reply: { type: 'string' } },
          required: ['reply'],
        },
      };

      const res = await callLlmChat({
        systemPrompt: 'Respond with JSON.',
        messages: [{ role: 'user', content: 'Hi' }],
        jsonMode: true,
        jsonSchema: schema,
        maxRetries: 0,
        retryBaseDelayMs: 0,
        onProgress: (info) => progressMessages.push(info.message),
        fetchImpl: fetchMock,
      });

      assert.equal(res, '{"reply":"All set."}');
      assert.equal(attempts, 2);
      assert.deepEqual(seenFormats[0], {
        type: 'json_schema',
        json_schema: schema,
      });
      assert.deepEqual(seenFormats[1], { type: 'json_object' });
      assert.ok(
        progressMessages.some((m) => m.includes('standard JSON mode'))
      );
    }
  );
});

test('callLlmChat sends corrective JSON reminder and accurate progress message on non-truncated format failures', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'gem-key',
      llmModel: 'gemini-4-helium',
      llmBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
    },
    async () => {
      const systemPrompts: string[] = [];
      const progressMessages: string[] = [];
      let attempts = 0;

      const fetchMock: typeof fetch = async (_input, init) => {
        attempts += 1;
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          messages?: Array<{ role: string; content: string }>;
        };
        systemPrompts.push(String(body.messages?.[0]?.content ?? ''));
        if (attempts === 1) {
          return makeJsonResponse({
            choices: [
              {
                finish_reason: 'stop',
                message: { content: 'Brush it gently with a sweater comb.' },
              },
            ],
          });
        }
        return makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: '{"reply":"Brush it gently with a sweater comb."}',
              },
            },
          ],
        });
      };

      const res = await callLlmChat({
        systemPrompt: 'Return JSON.',
        messages: [{ role: 'user', content: 'Care tip?' }],
        jsonMode: true,
        maxRetries: 2,
        retryBaseDelayMs: 0,
        onProgress: (info) => progressMessages.push(info.message),
        fetchImpl: fetchMock,
      });

      assert.equal(res, '{"reply":"Brush it gently with a sweater comb."}');
      assert.equal(attempts, 2);
      assert.equal(systemPrompts[0], 'Return JSON.');
      assert.ok(
        systemPrompts[1]?.includes('Your previous response was not valid JSON')
      );
      assert.ok(
        progressMessages.some((m) => m.includes('Unexpected response format'))
      );
      assert.ok(
        progressMessages.every((m) => !m.includes('Incomplete JSON output'))
      );
    }
  );
});

test('callLlmChat allowPlainTextFallback returns clean prose after retries but rejects truncated or broken JSON', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'gem-key',
      llmModel: 'gemini-4-helium',
      llmBaseUrl: 'https://gemini.example.invalid/v1beta/openai',
    },
    async () => {
      const proseFetch: typeof fetch = async () =>
        makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: 'Use a fabric shaver gently on a flat surface.',
              },
            },
          ],
        });

      const proseResult = await callLlmChat({
        systemPrompt: 'Return JSON.',
        messages: [{ role: 'user', content: 'How to remove pilling?' }],
        jsonMode: true,
        allowPlainTextFallback: true,
        maxRetries: 1,
        retryBaseDelayMs: 0,
        fetchImpl: proseFetch,
      });
      assert.equal(
        proseResult,
        'Use a fabric shaver gently on a flat surface.'
      );

      const truncatedFetch: typeof fetch = async () =>
        makeJsonResponse({
          choices: [
            {
              finish_reason: 'length',
              message: { content: 'Use a fabric shaver gently' },
            },
          ],
        });

      await assert.rejects(
        () =>
          callLlmChat({
            systemPrompt: 'Return JSON.',
            messages: [{ role: 'user', content: 'How to remove pilling?' }],
            jsonMode: true,
            allowPlainTextFallback: true,
            maxRetries: 1,
            retryBaseDelayMs: 0,
            fetchImpl: truncatedFetch,
          }),
        (err: unknown) =>
          err instanceof LlmError && err.message.includes('finish_reason=length')
      );

      const brokenJsonFetch: typeof fetch = async () =>
        makeJsonResponse({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: '{"reply": "cut off here' },
            },
          ],
        });

      await assert.rejects(
        () =>
          callLlmChat({
            systemPrompt: 'Return JSON.',
            messages: [{ role: 'user', content: 'How to remove pilling?' }],
            jsonMode: true,
            allowPlainTextFallback: true,
            maxRetries: 1,
            retryBaseDelayMs: 0,
            fetchImpl: brokenJsonFetch,
          }),
        (err: unknown) => err instanceof LlmError && err.status === 502
      );
    }
  );
});

test('extractJsonObject handles fenced JSON inside prose and stray braces, and looksLikeBrokenJson detects partial JSON', () => {
  const embeddedFence =
    'Sure, here is the response:\n```json\n{"reply":"Keep it simple."}\n```\nHope that helps!';
  assert.deepEqual(extractJsonObject(embeddedFence), {
    reply: 'Keep it simple.',
  });

  const strayBraces =
    'Note {size: M} — result: {"reply":"Try {braced} text inside!"} done.';
  assert.deepEqual(extractJsonObject(strayBraces), {
    reply: 'Try {braced} text inside!',
  });

  assert.equal(looksLikeBrokenJson(''), false);
  assert.equal(looksLikeBrokenJson('Just normal styling advice.'), false);
  assert.equal(looksLikeBrokenJson('{"reply": "cut off'), true);
  assert.equal(looksLikeBrokenJson('["a", "b"'), true);
  assert.equal(looksLikeBrokenJson('```json\n{"reply": "oops"'), true);
  assert.equal(looksLikeBrokenJson('Here is "reply": "partial"'), true);
});



