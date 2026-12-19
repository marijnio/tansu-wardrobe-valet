import type {
  AiRequestContextSection,
  AiRequestImageTrace,
  AiRequestStepTrace,
  AiRequestTrace,
  AiTraceFeature,
} from '@tansu/shared';

export const MAX_TRACE_TEXT_CHARS = 32_000;

export function estimateBase64Kb(base64: string): number {
  if (!base64) return 0;
  const approxBytes = Math.round((base64.length * 3) / 4);
  return Math.max(1, Math.round(approxBytes / 1024));
}

export function clampTraceText(
  text: string,
  maxChars = MAX_TRACE_TEXT_CHARS
): string {
  if (text.length <= maxChars) return text;
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n\n…[truncated ${omitted.toLocaleString()} chars]`;
}

export function buildStepTrace(params: {
  step: number;
  name: string;
  provider: string;
  model: string;
  elapsedMs: number;
  fellBackToText?: boolean;
  images: AiRequestImageTrace[];
  contextSections: AiRequestContextSection[];
  systemPrompt: string;
  userPayload: string;
}): AiRequestStepTrace {
  return {
    step: params.step,
    name: params.name,
    provider: params.provider,
    model: params.model,
    elapsed_ms: Math.max(0, Math.round(params.elapsedMs)),
    ...(params.fellBackToText ? { fell_back_to_text: true } : {}),
    images: params.images,
    context_sections: params.contextSections,
    system_prompt_chars: params.systemPrompt.length,
    user_payload_chars: params.userPayload.length,
    system_prompt: clampTraceText(params.systemPrompt),
    user_payload: clampTraceText(params.userPayload),
  };
}

export function buildAiTrace(params: {
  feature: AiTraceFeature;
  totalElapsedMs: number;
  steps: AiRequestStepTrace[];
}): AiRequestTrace {
  const totalImages = params.steps.reduce(
    (sum, s) => sum + (s.fell_back_to_text ? 0 : s.images.length),
    0
  );
  return {
    feature: params.feature,
    total_elapsed_ms: Math.max(0, Math.round(params.totalElapsedMs)),
    total_images: totalImages,
    steps: params.steps,
  };
}
