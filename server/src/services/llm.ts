import {
  GEMINI_HELIUM_MODEL_ID,
  GEMINI_NEON_MODEL_ID,
  type GeminiNeonThinkingLevel,
  type LlmModelMode,
  type LlmModelOption,
  type LlmProviderId,
} from '@tansu/shared';
import { config } from '../config.js';

export class LlmError extends Error {
  status: 400 | 502 | 503 | 504;
  constructor(message: string, status: 400 | 502 | 503 | 504 = 502) {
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

export interface LlmJsonSchemaOption {
  name: string;
  schema: Record<string, unknown>;
  strict?: boolean;
}

export const GEMINI_THINKING_MIN_MAX_TOKENS = 8192;
export const GEMINI_THINKING_MAX_TOKENS_CAP = 16384;
export const GEMINI_NEON_MAX_TOKENS_CAP = 65_536;

const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_DELAY_MS = 600;
const RETRYABLE_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504, 529]);

const DEFAULT_MODELS: Record<string, string> = {
  openai: 'gpt-4o-mini',
  gemini: 'gemini-4-helium',
  anthropic: 'claude-3-5-haiku-latest',
  ollama: 'llama3.1',
  'openai-compatible': 'gpt-4o-mini',
};

export function isGeminiNeonModel(model: string): boolean {
  return /^gemini-4-neon/i.test(model.trim());
}

export function isGemini4Model(model: string): boolean {
  return /^gemini-4/i.test(model.trim());
}

function resolveGeminiApiKey(): string {
  return config.llmProvider === 'gemini'
    ? config.llmApiKey || config.geminiApiKey
    : config.geminiApiKey;
}

function resolveGeminiBaseUrl(): string {
  const raw =
    config.llmProvider === 'gemini'
      ? config.llmBaseUrl || config.geminiBaseUrl
      : config.geminiBaseUrl;
  return (
    raw || 'https://generativelanguage.googleapis.com/v1beta/openai'
  ).replace(/\/+$/, '');
}

export function isGeminiNeonAvailable(): boolean {
  return Boolean(resolveGeminiApiKey());
}

const KNOWN_MODEL_LABELS: Record<string, string> = {
  [GEMINI_HELIUM_MODEL_ID]: 'Gemini 4 Helium',
  [GEMINI_NEON_MODEL_ID]: 'Gemini 4 Neon',
  'gemini-2.5-flash': 'Gemini 2.5 Flash',
  'gemini-2.5-flash-lite': 'Gemini 2.5 Flash Lite',
  'gemini-2.5-pro': 'Gemini 2.5 Pro',
};

export function formatLlmModelLabel(modelId: string): string {
  const trimmed = modelId.trim();
  const known = KNOWN_MODEL_LABELS[trimmed.toLowerCase()];
  if (known) return known;
  return trimmed;
}

export function inferProviderForModel(modelId: string): LlmProviderId {
  const trimmed = modelId.trim().toLowerCase();
  if (/^gemini-/i.test(trimmed)) return 'gemini';
  if (/^claude-/i.test(trimmed)) return 'anthropic';
  return config.llmProvider;
}

export function getAvailableLlmModelOptions(): LlmModelOption[] {
  const envProvider = config.llmProvider;
  const envModel = config.llmModel || DEFAULT_MODELS[envProvider] || 'gpt-4o-mini';
  const envConfigured =
    envProvider === 'gemini'
      ? Boolean(resolveGeminiApiKey())
      : envProvider === 'ollama'
      ? Boolean(envModel)
      : envProvider === 'openai-compatible'
      ? Boolean(config.llmBaseUrl)
      : Boolean(config.llmApiKey);
  const geminiAvailable = isGeminiNeonAvailable();

  const options: LlmModelOption[] = [];
  const seen = new Set<string>();

  const pushOption = (
    rawId: string,
    opts?: { isEnvDefault?: boolean; provider?: LlmProviderId }
  ) => {
    const id = rawId.trim();
    if (!id) return;
    const key = id.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);

    const provider = opts?.provider ?? inferProviderForModel(id);
    const available =
      provider === 'gemini' ? geminiAvailable : envConfigured;
    const mode: LlmModelMode =
      isGeminiNeonModel(id) && !isGeminiNeonModel(envModel)
        ? 'gemini_neon'
        : 'default';

    options.push({
      id,
      label: formatLlmModelLabel(id),
      provider,
      mode,
      supports_thinking: provider === 'gemini' && isGemini4Model(id),
      ...(opts?.isEnvDefault ? { is_env_default: true } : {}),
      available,
    });
  };

  if (envConfigured) {
    pushOption(envModel, { isEnvDefault: true, provider: envProvider });
  }

  if (geminiAvailable) {
    pushOption(GEMINI_HELIUM_MODEL_ID, { provider: 'gemini' });
    pushOption(GEMINI_NEON_MODEL_ID, { provider: 'gemini' });
  }

  for (const extraModel of config.llmModels ?? []) {
    pushOption(extraModel);
  }

  return options;
}

export function resolveGeminiRequestOptions(
  model: string,
  requestedMaxTokens: number,
  thinkingLevel?: GeminiNeonThinkingLevel
): {
  reasoningEffort: 'none' | 'low' | 'medium' | 'high';
  maxTokens: number;
  maxTokensCap: number;
  omitTemperature: boolean;
} {
  if (/^gemini-2\.5-flash/i.test(model)) {
    return {
      reasoningEffort: 'none',
      maxTokens: requestedMaxTokens,
      maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
      omitTemperature: false,
    };
  }
  if (isGeminiNeonModel(model)) {
    const level: GeminiNeonThinkingLevel = thinkingLevel ?? 'medium';
    const maxTokens =
      level === 'low'
        ? Math.min(
            Math.max(requestedMaxTokens * 4, GEMINI_THINKING_MIN_MAX_TOKENS),
            32_768
          )
        : level === 'high'
        ? Math.min(
            Math.max(requestedMaxTokens * 16, 32_768),
            GEMINI_NEON_MAX_TOKENS_CAP
          )
        : Math.min(
            Math.max(requestedMaxTokens * 8, 16_384),
            GEMINI_NEON_MAX_TOKENS_CAP
          );
    return {
      reasoningEffort: level,
      maxTokens,
      maxTokensCap: GEMINI_NEON_MAX_TOKENS_CAP,
      omitTemperature: true,
    };
  }
  return {
    reasoningEffort: 'low',
    maxTokens: Math.min(
      Math.max(requestedMaxTokens * 4, GEMINI_THINKING_MIN_MAX_TOKENS),
      GEMINI_THINKING_MAX_TOKENS_CAP
    ),
    maxTokensCap: GEMINI_THINKING_MAX_TOKENS_CAP,
    omitTemperature: isGemini4Model(model),
  };
}

function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds * 1000)) : null;
  }
  const timestamp = Date.parse(trimmed);
  if (Number.isFinite(timestamp)) {
    return Math.max(0, timestamp - Date.now());
  }
  return null;
}

function formatFetchError(
  err: unknown,
  timeoutMs: number
): { error: LlmError; retryable: boolean } {
  const errName =
    err && typeof err === 'object' && 'name' in err
      ? String((err as { name?: unknown }).name)
      : '';
  if (errName === 'TimeoutError' || errName === 'AbortError') {
    return {
      error: new LlmError(
        `LLM request timed out after ${Math.round(timeoutMs / 1000)}s`,
        504
      ),
      retryable: false,
    };
  }

  const errObj = err as
    | { message?: unknown; cause?: { code?: unknown; message?: unknown } }
    | null;
  const baseMsg =
    err instanceof Error ? err.message : String(err ?? 'Unknown network error');
  const causeCode =
    typeof errObj?.cause?.code === 'string' ? errObj.cause.code : '';
  const causeMsg =
    typeof errObj?.cause?.message === 'string' ? errObj.cause.message : '';
  const detail = [
    baseMsg,
    causeCode,
    causeMsg && causeMsg !== baseMsg ? causeMsg : '',
  ]
    .filter(Boolean)
    .join(' ');

  return {
    error: new LlmError(`LLM network error: ${detail}`, 502),
    retryable: true,
  };
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function resolveLlmConnection(options?: {
  llmMode?: LlmModelMode;
  llmModel?: string | null;
}): {
  provider: string;
  model: string;
  baseUrl: string;
  configured: boolean;
  apiKey: string;
} {
  const requestedModel = options?.llmModel?.trim();
  if (requestedModel) {
    const provider = inferProviderForModel(requestedModel);
    if (provider === 'gemini') {
      const apiKey = resolveGeminiApiKey();
      return {
        provider: 'gemini',
        model: requestedModel,
        baseUrl: resolveGeminiBaseUrl(),
        configured: Boolean(apiKey),
        apiKey,
      };
    }

    let baseUrl = config.llmBaseUrl.replace(/\/+$/, '');
    if (!baseUrl) {
      if (provider === 'openai') baseUrl = 'https://api.openai.com/v1';
      else if (provider === 'anthropic') baseUrl = 'https://api.anthropic.com/v1';
      else if (provider === 'ollama') baseUrl = 'http://localhost:11434/v1';
      else baseUrl = 'http://localhost:11434/v1';
    }
    const configured =
      provider === 'ollama'
        ? Boolean(requestedModel)
        : provider === 'openai-compatible'
        ? Boolean(config.llmBaseUrl)
        : Boolean(config.llmApiKey);

    return {
      provider,
      model: requestedModel,
      baseUrl,
      configured,
      apiKey: config.llmApiKey,
    };
  }

  if (options?.llmMode === 'gemini_neon') {
    const apiKey = resolveGeminiApiKey();
    return {
      provider: 'gemini',
      model: GEMINI_NEON_MODEL_ID,
      baseUrl: resolveGeminiBaseUrl(),
      configured: Boolean(apiKey),
      apiKey,
    };
  }

  const provider = config.llmProvider;
  const model = config.llmModel || DEFAULT_MODELS[provider] || 'gpt-4o-mini';

  if (provider === 'gemini') {
    const apiKey = resolveGeminiApiKey();
    return {
      provider,
      model,
      baseUrl: resolveGeminiBaseUrl(),
      configured: Boolean(apiKey),
      apiKey,
    };
  }

  let baseUrl = config.llmBaseUrl.replace(/\/+$/, '');
  if (!baseUrl) {
    if (provider === 'openai') baseUrl = 'https://api.openai.com/v1';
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

  return {
    provider,
    model,
    baseUrl,
    configured,
    apiKey: config.llmApiKey,
  };
}

export function getResolvedLlmSettings(options?: {
  llmMode?: LlmModelMode;
  llmModel?: string | null;
}): {
  provider: string;
  model: string;
  baseUrl: string;
  configured: boolean;
} {
  const { provider, model, baseUrl, configured } = resolveLlmConnection(options);
  return { provider, model, baseUrl, configured };
}

export function isLlmConfigured(options?: {
  llmMode?: LlmModelMode;
  llmModel?: string | null;
}): boolean {
  return getResolvedLlmSettings(options).configured;
}

export function resolveEffectiveLlmMode(
  settings: { llm_default_mode?: LlmModelMode | null },
  requestedMode?: LlmModelMode | null
): LlmModelMode {
  if (requestedMode === 'default' || requestedMode === 'gemini_neon') {
    return requestedMode;
  }
  return settings.llm_default_mode === 'gemini_neon' && isGeminiNeonAvailable()
    ? 'gemini_neon'
    : 'default';
}

export async function callLlmChat(params: {
  systemPrompt: string;
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
    images?: LlmImageInput[];
  }>;
  llmMode?: LlmModelMode;
  llmModel?: string | null;
  geminiThinkingLevel?: GeminiNeonThinkingLevel;
  jsonMode?: boolean;
  jsonSchema?: LlmJsonSchemaOption;
  allowPlainTextFallback?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  onProgress?: (info: { stage: 'retry'; message: string; detail?: string }) => void;
  fetchImpl?: typeof fetch;
}): Promise<string> {
  const { provider, model, baseUrl, configured, apiKey } = resolveLlmConnection(
    { llmMode: params.llmMode, llmModel: params.llmModel }
  );
  if (!configured) {
    throw new LlmError(
      params.llmMode === 'gemini_neon'
        ? 'Gemini 4 Neon is not configured. Set LLM_PROVIDER=gemini with LLM_API_KEY (or set GEMINI_API_KEY) in .env.'
        : 'LLM backend is not configured. Configure your LLM provider and API key in .env.',
      503
    );
  }

  const startedAt = Date.now();
  const imageCount = params.messages.reduce(
    (sum, m) => sum + (m.images?.length ?? 0),
    0
  );
  const maxTokens = params.maxTokens ?? 900;
  const temperature = params.temperature ?? 0.6;
  const timeoutMs = params.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(0, params.maxRetries ?? DEFAULT_MAX_RETRIES);
  const retryBaseDelayMs = Math.max(
    0,
    params.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS
  );
  const fetchImpl = params.fetchImpl ?? fetch;

  const deadline = startedAt + timeoutMs;
  const minRemainingForRetryMs = Math.min(5_000, Math.floor(timeoutMs * 0.25));

  const geminiOpts =
    provider === 'gemini'
      ? resolveGeminiRequestOptions(model, maxTokens, params.geminiThinkingLevel)
      : null;
  const maxTokensCap = geminiOpts
    ? geminiOpts.maxTokensCap
    : GEMINI_THINKING_MAX_TOKENS_CAP;
  let currentMaxTokens = geminiOpts ? geminiOpts.maxTokens : maxTokens;
  let useJsonSchema = Boolean(
    params.jsonMode &&
      params.jsonSchema &&
      (provider === 'gemini' || provider === 'openai')
  );
  let didJsonSchemaFallback = false;
  let jsonCorrectionReminder = false;
  let lastError: LlmError | null = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw (
        lastError ??
        new LlmError(
          `LLM request timed out after ${Math.round(timeoutMs / 1000)}s`,
          504
        )
      );
    }

    const requestUrl =
      provider === 'anthropic'
        ? `${baseUrl}/messages`
        : `${baseUrl}/chat/completions`;

    const effectiveSystemPrompt = jsonCorrectionReminder
      ? `${params.systemPrompt}\n\nIMPORTANT: Your previous response was not valid JSON. Respond ONLY with a single valid JSON object matching the requested schema—no prose or markdown outside the JSON object.`
      : params.systemPrompt;

    let headers: Record<string, string>;
    let requestBody: Record<string, unknown>;

    if (provider === 'anthropic') {
      headers = {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      };
      requestBody = {
        model,
        max_tokens: currentMaxTokens,
        temperature,
        system: effectiveSystemPrompt,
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
      };
    } else {
      // OpenAI-compatible path (OpenAI, Gemini OpenAI-compat, Ollama, OpenAI-compatible)
      headers = {
        'content-type': 'application/json',
      };
      if (apiKey) {
        headers.authorization = `Bearer ${apiKey}`;
      }

      requestBody = {
        model,
        ...(geminiOpts?.omitTemperature ? {} : { temperature }),
        max_tokens: currentMaxTokens,
        messages: [
          { role: 'system', content: effectiveSystemPrompt },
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
        if (useJsonSchema && params.jsonSchema) {
          requestBody.response_format = {
            type: 'json_schema',
            json_schema: {
              name: params.jsonSchema.name,
              strict: params.jsonSchema.strict ?? true,
              schema: params.jsonSchema.schema,
            },
          };
        } else {
          requestBody.response_format = { type: 'json_object' };
        }
      }

      if (geminiOpts) {
        requestBody.reasoning_effort = geminiOpts.reasoningEffort;
      }
    }

    let res: Response;
    try {
      res = await fetchImpl(requestUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(remainingMs),
      });
    } catch (err) {
      const { error, retryable } = formatFetchError(err, timeoutMs);
      lastError = error;
      const waitMs = Math.min(retryBaseDelayMs * 2 ** attempt, 3000);
      if (
        retryable &&
        attempt < maxRetries &&
        deadline - Date.now() > waitMs + minRemainingForRetryMs
      ) {
        console.warn(
          `[tansu-llm] Retryable fetch error (${provider}/${model}, attempt ${attempt + 1}/${maxRetries + 1}): ${error.message}`
        );
        params.onProgress?.({
          stage: 'retry',
          message: `Network hiccup — retrying (attempt ${attempt + 2}/${maxRetries + 1})...`,
          detail: error.message,
        });
        await sleep(waitMs);
        continue;
      }
      throw error;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const prefix =
        provider === 'anthropic' ? 'Anthropic API error' : 'LLM API error';
      const apiErr = new LlmError(
        `${prefix} (${res.status}): ${errText.slice(0, 200)}`,
        502
      );
      lastError = apiErr;

      const looksLikeJsonSchemaRejection =
        /json_schema|response_format|schema|structured/i.test(errText);
      if (
        res.status === 400 &&
        useJsonSchema &&
        !didJsonSchemaFallback &&
        looksLikeJsonSchemaRejection &&
        deadline - Date.now() > minRemainingForRetryMs
      ) {
        useJsonSchema = false;
        didJsonSchemaFallback = true;
        attempt -= 1;
        console.warn(
          `[tansu-llm] Endpoint rejected json_schema with HTTP 400 (${provider}/${model}); falling back to json_object: ${errText.slice(0, 200)}`
        );
        params.onProgress?.({
          stage: 'retry',
          message: 'Switching to standard JSON mode — retrying...',
          detail: `${provider}/${model}`,
        });
        continue;
      }

      if (RETRYABLE_HTTP_STATUSES.has(res.status) && attempt < maxRetries) {
        const backoffMs = retryBaseDelayMs * 2 ** attempt;
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
        const waitMs =
          retryAfterMs !== null
            ? Math.min(Math.max(backoffMs, retryAfterMs), 3000)
            : Math.min(backoffMs, 3000);
        if (deadline - Date.now() > waitMs + minRemainingForRetryMs) {
          console.warn(
            `[tansu-llm] Retryable HTTP ${res.status} (${provider}/${model}, attempt ${attempt + 1}/${maxRetries + 1}): retrying in ${waitMs}ms`
          );
          params.onProgress?.({
            stage: 'retry',
            message: `Provider returned HTTP ${res.status} — retrying (attempt ${attempt + 2}/${maxRetries + 1})...`,
            detail: `${provider}/${model}`,
          });
          await sleep(waitMs);
          continue;
        }
      }
      throw apiErr;
    }

    let text = '';
    let finishReason: string | undefined;

    try {
      if (provider === 'anthropic') {
        const data = (await res.json()) as {
          content?: Array<{ type: string; text?: string }>;
          stop_reason?: string | null;
        };
        finishReason = data.stop_reason ?? undefined;
        text =
          data.content
            ?.filter((b) => b.type === 'text' && b.text)
            .map((b) => b.text)
            .join('\n')
            .trim() ?? '';
      } else {
        const data = (await res.json()) as {
          choices?: Array<{
            message?: { content?: string };
            finish_reason?: string;
          }>;
        };
        const choice = data.choices?.[0];
        finishReason = choice?.finish_reason;
        text = choice?.message?.content?.trim() ?? '';
      }
    } catch {
      const parseJsonErr = new LlmError(
        'Invalid JSON response from LLM endpoint',
        502
      );
      lastError = parseJsonErr;
      const waitMs = Math.min(retryBaseDelayMs * 2 ** attempt, 3000);
      if (
        attempt < maxRetries &&
        deadline - Date.now() > waitMs + minRemainingForRetryMs
      ) {
        console.warn(
          `[tansu-llm] Invalid endpoint JSON (${provider}/${model}, attempt ${attempt + 1}/${maxRetries + 1}): retrying`
        );
        params.onProgress?.({
          stage: 'retry',
          message: `Invalid endpoint response — retrying (attempt ${attempt + 2}/${maxRetries + 1})...`,
          detail: `${provider}/${model}`,
        });
        await sleep(waitMs);
        continue;
      }
      throw parseJsonErr;
    }

    const truncated =
      finishReason === 'length' || finishReason === 'max_tokens';

    if (!text) {
      const emptyErr =
        provider === 'anthropic'
          ? new LlmError('Empty response from Anthropic', 502)
          : new LlmError(
              `Empty response from LLM${
                finishReason ? ` (finish_reason=${finishReason})` : ''
              }`,
              502
            );
      lastError = emptyErr;
      if (truncated) {
        currentMaxTokens = Math.min(
          Math.max(currentMaxTokens * 2, 4096),
          maxTokensCap
        );
      }
      const waitMs = Math.min(retryBaseDelayMs * 2 ** attempt, 3000);
      if (
        attempt < maxRetries &&
        deadline - Date.now() > waitMs + minRemainingForRetryMs
      ) {
        console.warn(
          `[tansu-llm] Empty LLM response (${provider}/${model}, attempt ${attempt + 1}/${maxRetries + 1}): ${emptyErr.message}`
        );
        params.onProgress?.({
          stage: 'retry',
          message: `Model returned an empty response — retrying${
            truncated ? ' with more output budget' : ''
          } (attempt ${attempt + 2}/${maxRetries + 1})...`,
          detail: finishReason ? `finish_reason=${finishReason}` : undefined,
        });
        await sleep(waitMs);
        continue;
      }
      throw emptyErr;
    }

    if (params.jsonMode) {
      try {
        extractJsonObject(text);
      } catch (err) {
        const jsonErr = truncated
          ? new LlmError(
              `Could not parse JSON from LLM output (finish_reason=${finishReason})`,
              502
            )
          : err instanceof LlmError
          ? err
          : new LlmError('Could not parse JSON from LLM output', 502);
        lastError = jsonErr;
        const preview = text.slice(0, 160).replace(/\s+/g, ' ');
        if (truncated) {
          currentMaxTokens = Math.min(
            Math.max(currentMaxTokens * 2, 4096),
            maxTokensCap
          );
        } else {
          jsonCorrectionReminder = true;
        }
        const waitMs = Math.min(retryBaseDelayMs * 2 ** attempt, 3000);
        if (
          attempt < maxRetries &&
          deadline - Date.now() > waitMs + minRemainingForRetryMs
        ) {
          console.warn(
            `[tansu-llm] Unparseable JSON output (${provider}/${model}, attempt ${attempt + 1}/${maxRetries + 1}, finish=${finishReason ?? 'ok'}): ${jsonErr.message} | preview="${preview}"`
          );
          params.onProgress?.({
            stage: 'retry',
            message: truncated
              ? `Incomplete JSON output — retrying with more output budget (attempt ${attempt + 2}/${maxRetries + 1})...`
              : `Unexpected response format — retrying (attempt ${attempt + 2}/${maxRetries + 1})...`,
            detail: finishReason ? `finish_reason=${finishReason}` : undefined,
          });
          await sleep(waitMs);
          continue;
        }
        if (
          params.allowPlainTextFallback &&
          !truncated &&
          !looksLikeBrokenJson(text)
        ) {
          console.warn(
            `[tansu-llm] Falling back to plain-text response after JSON retries (${provider}/${model}, finish=${finishReason ?? 'ok'})`
          );
          return text;
        }
        throw jsonErr;
      }
    }

    console.log(
      `[tansu-llm] Completed ${provider}/${model} in ${Date.now() - startedAt}ms (attempt=${attempt + 1}/${maxRetries + 1}, images=${imageCount}, finish=${finishReason ?? 'ok'})`
    );
    return text;
  }

  throw (
    lastError ??
    new LlmError('LLM request failed after retries', 502)
  );
}

export function looksLikeBrokenJson(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^(?:\{|\[|```json\b)/i.test(trimmed)) return true;
  return /"(?:reply|referenced_garment_ids|suggested_outfit|avatar_state|session_title)"\s*:/.test(
    trimmed
  );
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
    const fencedMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fencedMatch?.[1]) {
      try {
        return JSON.parse(fencedMatch[1].trim());
      } catch {
        // Fall through to balanced-brace scanner
      }
    }

    let inString = false;
    let escaped = false;
    let depth = 0;
    let startIdx = -1;

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        if (depth > 0) inString = true;
        continue;
      }

      if (ch === '{') {
        if (depth === 0) startIdx = i;
        depth += 1;
      } else if (ch === '}' && depth > 0) {
        depth -= 1;
        if (depth === 0 && startIdx !== -1) {
          try {
            return JSON.parse(cleaned.slice(startIdx, i + 1));
          } catch {
            startIdx = -1;
          }
        }
      }
    }

    throw new LlmError('Could not parse JSON from LLM output', 502);
  }
}
