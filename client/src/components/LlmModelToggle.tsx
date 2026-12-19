import React from 'react';
import { Sparkles } from 'lucide-react';
import {
  GEMINI_NEON_MODEL_ID,
  type AppSettings,
  type LlmModelMode,
  type LlmModelOption,
} from '@tansu/shared';
import { useValet } from '../context/ValetContext';

export function isGeminiNeonModelName(model: string | null | undefined): boolean {
  return /^gemini-4-neon/i.test((model ?? '').trim());
}

export function isEnvModelAlreadyNeon(
  settings: AppSettings | null | undefined
): boolean {
  return (
    settings?.llm_env_provider === 'gemini' &&
    isGeminiNeonModelName(settings?.llm_env_model)
  );
}

export function getAvailableModelOptions(
  settings: AppSettings | null | undefined
): LlmModelOption[] {
  const catalog = settings?.llm_model_options?.filter((opt) => opt.available) ?? [];
  if (catalog.length > 0) return catalog;
  return [];
}

export function getModelLabelForMode(
  settings: AppSettings | null | undefined,
  mode: LlmModelMode
): string {
  if (mode === 'gemini_neon') {
    return GEMINI_NEON_MODEL_ID;
  }
  return settings?.llm_env_model || settings?.llm_model || 'default model';
}

function compactModelLabel(
  option: LlmModelOption | undefined,
  fallback: string,
  size: 'xs' | 'sm'
): string {
  if (!option) return fallback;
  if (isGeminiNeonModelName(option.id)) {
    return size === 'sm' ? 'Gemini 4 Neon' : 'Neon';
  }
  if (/^gemini-4-helium/i.test(option.id)) {
    return size === 'sm' ? 'Gemini 4 Helium' : 'Helium';
  }
  if (size === 'sm') {
    return option.id.length <= 18 ? option.id : option.label;
  }
  return option.label.length <= 14 ? option.label : option.id.slice(0, 12);
}

interface LlmModelToggleProps {
  value: LlmModelMode;
  onChange: (mode: LlmModelMode) => void;
  disabled?: boolean;
  size?: 'xs' | 'sm';
  label?: string;
  showThinkingHint?: boolean;
  className?: string;
}

export function LlmModelToggle({
  value,
  onChange,
  disabled = false,
  size = 'xs',
  label,
  showThinkingHint = false,
  className = '',
}: LlmModelToggleProps) {
  const { settings } = useValet();

  const options = getAvailableModelOptions(settings);
  const hasNeon =
    Boolean(settings?.gemini_neon_available) ||
    options.some((opt) => isGeminiNeonModelName(opt.id));

  if (!hasNeon && options.length <= 1) {
    return null;
  }

  const thinkingLevel = settings?.gemini_neon_thinking_level ?? 'medium';
  const envConfigured = settings?.llm_env_configured ?? true;

  if (isEnvModelAlreadyNeon(settings) && options.length <= 1) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 text-[11px] text-muted ${className}`}
      >
        {label && <span>{label}:</span>}
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--ink)] border border-[var(--border)] font-medium">
          <Sparkles size={11} className="text-[var(--accent)] shrink-0" />
          <span>Gemini 4 Neon</span>
          {showThinkingHint && (
            <span className="opacity-70 capitalize">· {thinkingLevel}</span>
          )}
        </span>
      </div>
    );
  }

  const standardOption = options.find((opt) => opt.mode === 'default');
  const neonOption = options.find((opt) => opt.mode === 'gemini_neon');

  const btnSizeClass =
    size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  const standardLabel = !envConfigured
    ? 'Local'
    : compactModelLabel(standardOption, 'Standard', size);
  const neonLabel = compactModelLabel(
    neonOption,
    size === 'sm' ? 'Gemini 4 Neon' : 'Neon',
    size
  );

  return (
    <div className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {label && <span className="text-[11px] text-muted">{label}</span>}
      <div
        role="group"
        aria-label="AI model"
        className="inline-flex items-center p-0.5 rounded-full bg-[var(--bg)] border border-[var(--border)]"
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('default')}
          aria-pressed={value === 'default'}
          title={
            envConfigured
              ? `Use ${standardOption?.label || settings?.llm_env_model || 'default'} (${
                  standardOption?.id || settings?.llm_env_model || settings?.llm_env_provider || '.env'
                })`
              : 'Local fallback (no primary .env API key configured)'
          }
          className={`${btnSizeClass} rounded-full font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            value === 'default'
              ? 'bg-white text-[var(--ink)] shadow-xs border border-[var(--border)]'
              : 'text-muted hover:text-[var(--ink)] border border-transparent'
          }`}
        >
          {standardLabel}
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange('gemini_neon')}
          aria-pressed={value === 'gemini_neon'}
          title={`Use ${neonOption?.label || 'Gemini 4 Neon'} (${
            neonOption?.id || GEMINI_NEON_MODEL_ID
          } · ${thinkingLevel} thinking)`}
          className={`${btnSizeClass} rounded-full font-medium inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
            value === 'gemini_neon'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border border-transparent'
              : 'text-muted hover:text-[var(--ink)] border border-transparent'
          }`}
        >
          <Sparkles size={size === 'sm' ? 12 : 10} className="shrink-0" />
          <span>{neonLabel}</span>
        </button>
      </div>
      {showThinkingHint && value === 'gemini_neon' && (
        <span className="text-[11px] text-muted capitalize">
          {thinkingLevel} thinking
        </span>
      )}
    </div>
  );
}
