import { config } from '../config.js';

export class LlmError extends Error {
  status: 400 | 502 | 503;
  constructor(message: string, status: 400 | 502 | 503 = 502) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
  }
}

export interface LlmImageInput {
  mime: string;
  data: string; // base64
  label?: string;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const DEFAULT_MODELS: Record<string, string> = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.1',
  'openai-compatible': 'gpt-4o-mini',
};

export function getResolvedLlmSettings(): {
  provider: string;
  model: string;
  baseUrl: string;
  configured: boolean;
} {
  const provider = config.llmProvider;
  const model = config.llmModel || DEFAULT_MODELS[provider] || 'gpt-4o-mini';

  let baseUrl = config.llmBaseUrl.replace(/\/+$/, '');
  if (!baseUrl) {
    if (provider === 'openai') baseUrl = 'https://api.openai.com/v1';
    else if (provider === 'gemini')
      baseUrl = 'https://generativelanguage.googleapis.com/v1beta/openai';
    else if (provider === 'anthropic') baseUrl = 'https://api.anthropic.com/v1';
    else if (provider === 'ollama') baseUrl = 'http://localhost:11434/v1';
    else baseUrl = 'http://localhost:11434/v1';
  }

  const configured =
    provider === 'ollama'
      ? Boolean(model)
      : provider === 'openai-compatible'
      ? Boolean(config.llmBaseUrl)
      : Boolean(config.llmApiKey);

  return { provider, model, baseUrl, configured };
}

export function isLlmConfigured(): boolean {
  return getResolvedLlmSettings().configured;
}

export async function callLlmChat(params: {
  systemPrompt: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
    images?: LlmImageInput[];
  }>;
  jsonMode?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}): Promise<string> {
  const { provider, model, baseUrl, configured } = getResolvedLlmSettings();
  if (!configured) {
    throw new LlmError(
      'LLM backend is not configured. Configure your LLM provider and API key in .env.',
      503
    );
  }

  const maxTokens = params.maxTokens ?? 900;
  const temperature = params.temperature ?? 0.6;
  const timeoutMs = params.timeoutMs ?? 45000;

  if (provider === 'anthropic') {
    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': config.llmApiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        system: params.systemPrompt,
        messages: params.messages.map((m) => {
          if (!m.images || m.images.length === 0) {
            return { role: m.role, content: m.content };
          }
          const blocks: Array<Record<string, unknown>> = [
            { type: 'text', text: m.content },
          ];
          for (const img of m.images) {
            if (img.label) {
              blocks.push({ type: 'text', text: img.label });
            }
            blocks.push({
              type: 'image',
              source: {
                type: 'base64',
                media_type: img.mime,
                data: img.data,
              },
            });
          }
          return { role: m.role, content: blocks };
        }),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new LlmError(
        `Anthropic API error (${res.status}): ${errText.slice(0, 200)}`,
        502
      );
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string }>;
    };
    const text =
      data.content
        ?.filter((b) => b.type === 'text' && b.text)
        .map((b) => b.text)
        .join('\n') ?? '';
    if (!text) throw new LlmError('Empty response from Anthropic', 502);
    return text;
  }

  // OpenAI-compatible path (OpenAI, Gemini OpenAI-compat, Ollama, OpenAI-compatible)
  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (config.llmApiKey) {
    headers.authorization = `Bearer ${config.llmApiKey}`;
  }

  const body: Record<string, unknown> = {
    model,
    temperature,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: params.systemPrompt },
      ...params.messages.map((m) => {
        if (!m.images || m.images.length === 0) {
          return { role: m.role, content: m.content };
        }
        const parts: Array<Record<string, unknown>> = [
          { type: 'text', text: m.content },
        ];
        for (const img of m.images) {
          if (img.label) {
            parts.push({ type: 'text', text: img.label });
          }
          parts.push({
            type: 'image_url',
            image_url: {
              url: `data:${img.mime};base64,${img.data}`,
            },
          });
        }
        return { role: m.role, content: parts };
      }),
    ],
  };

  if (params.jsonMode && provider !== 'ollama') {
    body.response_format = { type: 'json_object' };
  }

  if (provider === 'gemini') {
    if (/^gemini-2\.5-flash/i.test(model)) {
      body.reasoning_effort = 'none';
    } else {
      body.reasoning_effort = 'low';
      body.max_tokens = Math.max(maxTokens, 2048);
    }
  }

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new LlmError(
      `LLM API error (${res.status}): ${errText.slice(0, 200)}`,
      502
    );
  }

  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string };
      finish_reason?: string;
    }>;
  };
  const choice = data.choices?.[0];
  const text = choice?.message?.content?.trim();
  if (!text) {
    const reason = choice?.finish_reason
      ? ` (finish_reason=${choice.finish_reason})`
      : '';
    throw new LlmError(`Empty response from LLM${reason}`, 502);
  }
  return text;
}

export function extractJsonObject(raw: string): unknown {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        throw new LlmError('Could not parse JSON from LLM output', 502);
      }
    }
    throw new LlmError('Could not parse JSON from LLM output', 502);
  }
}
