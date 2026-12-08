import assert from 'node:assert/strict';
import test from 'node:test';
import { config } from '../../config.js';
import {
  GEMINI_THINKING_MAX_TOKENS_CAP,
  GEMINI_THINKING_MIN_MAX_TOKENS,
  LlmError,
  callLlmChat,
  resolveGeminiRequestOptions,
} from '../llm.js';

async function withLlmConfig(
  overrides: Partial<
    Pick<
      typeof config,
      'llmProvider' | 'llmApiKey' | 'llmModel' | 'llmBaseUrl'
    >
  >,
  fn: () => Promise<void>
): Promise<void> {
  const prev = {
    llmProvider: config.llmProvider,
    llmApiKey: config.llmApiKey,
    llmModel: config.llmModel,
    llmBaseUrl: config.llmBaseUrl,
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
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-2.5-flash-lite', 450), {
    reasoningEffort: 'none',
    maxTokens: 450,
  });

  assert.deepEqual(resolveGeminiRequestOptions('gemini-4-hydrogen', 1100), {
    reasoningEffort: 'low',
    maxTokens: GEMINI_THINKING_MIN_MAX_TOKENS,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-2.5-pro', 3000), {
    reasoningEffort: 'low',
    maxTokens: 12000,
  });
  assert.deepEqual(resolveGeminiRequestOptions('gemini-3-flash', 5000), {
    reasoningEffort: 'low',
    maxTokens: GEMINI_THINKING_MAX_TOKENS_CAP,
  });
});

test('callLlmChat retries transient 503 and 429 errors on Gemini and applies thinking token budget', async () => {
  await withLlmConfig(
    {
      llmProvider: 'gemini',
      llmApiKey: 'test-key',
      llmModel: 'gemini-4-hydrogen',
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
    }
  );
});

test('callLlmChat does not retry non-retryable 400 or 401 API errors', async () => {
  for (const status of [400, 401] as const) {
    await withLlmConfig(
      {
        llmProvider: 'gemini',
        llmApiKey: 'test-key',
        llmModel: 'gemini-4-hydrogen',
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
      llmModel: 'gemini-4-hydrogen',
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
      llmModel: 'gemini-4-hydrogen',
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
