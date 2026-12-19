import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Check,
  Image as ImageIcon,
  FileText,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import type { AiRequestStepTrace, AiRequestTrace } from '@tansu/shared';

interface AiRequestInspectorProps {
  trace: AiRequestTrace | null | undefined;
  className?: string;
}

function formatChars(count: number): string {
  if (count < 1000) return `${count} chars`;
  return `${(count / 1000).toFixed(1)}k chars`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function buildCompactSummary(trace: AiRequestTrace): string {
  const firstStep = trace.steps[0];
  const lastStep = trace.steps[trace.steps.length - 1];
  const parts: string[] = [];

  if (trace.total_images > 0) {
    parts.push(
      `${trace.total_images} ${trace.total_images === 1 ? 'photo' : 'photos'}`
    );
  } else if (firstStep?.fell_back_to_text) {
    parts.push('text-only fallback');
  } else {
    parts.push('text only');
  }

  if (firstStep) {
    const inv = firstStep.context_sections.find((s) => s.key === 'inventory');
    if (inv) {
      const m = inv.summary.match(/^(\d+\s+\w+(?:\s+\w+)?)/);
      if (m) parts.push(m[1]!);
    }
    const weather = firstStep.context_sections.find((s) => s.key === 'weather');
    if (weather) parts.push('weather');
  }

  if (trace.steps.length > 1) {
    parts.push(`${trace.steps.length} steps`);
  }

  parts.push(formatDuration(trace.total_elapsed_ms));

  const model = lastStep?.model ?? firstStep?.model;
  if (model) parts.push(model);

  return `Sent: ${parts.join(' · ')}`;
}

function StepBlock({
  step,
  multipleSteps,
}: {
  step: AiRequestStepTrace;
  multipleSteps: boolean;
}) {
  const [rawOpen, setRawOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const hasRaw = Boolean(step.system_prompt || step.user_payload);

  const handleCopy = async () => {
    const combined = [
      step.system_prompt
        ? `=== SYSTEM PROMPT (${step.system_prompt_chars} chars) ===\n${step.system_prompt}`
        : null,
      step.user_payload
        ? `=== USER PAYLOAD (${step.user_payload_chars} chars) ===\n${step.user_payload}`
        : null,
    ]
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(combined);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles size={12} className="text-muted shrink-0" />
          <span className="text-[11px] font-semibold text-[var(--ink)]">
            {multipleSteps ? `Step ${step.step}: ${step.name}` : step.name}
          </span>
          {step.fell_back_to_text && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px]">
              <AlertTriangle size={10} />
              Text fallback
            </span>
          )}
        </div>
        <span className="text-[10px] font-mono tabular-nums text-muted">
          {step.provider}/{step.model} · {formatDuration(step.elapsed_ms)}
        </span>
      </div>

      {/* Text Context Sections */}
      {step.context_sections.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-medium uppercase tracking-wide text-muted m-0">
            Text context sent
          </p>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] divide-y divide-[var(--border)]">
            {step.context_sections.map((sec) => (
              <div
                key={sec.key}
                className="px-2.5 py-1.5 flex items-baseline justify-between gap-2 text-[11px]"
              >
                <div className="min-w-0">
                  <span className="font-medium text-[var(--ink)]">
                    {sec.label}:{' '}
                  </span>
                  <span className="text-muted break-words">{sec.summary}</span>
                </div>
                {sec.char_count !== undefined && (
                  <span className="text-[10px] font-mono tabular-nums text-muted shrink-0">
                    {formatChars(sec.char_count)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Images Sent */}
      <div className="space-y-1">
        <p className="text-[10px] font-medium uppercase tracking-wide text-muted m-0">
          Images sent ({step.images.length})
        </p>
        {step.images.length === 0 ? (
          <p className="text-[11px] text-muted m-0 italic">
            No images sent in this step (text metadata only).
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {step.images.map((img, idx) => (
              <div
                key={`${img.label}-${idx}`}
                className="inline-flex items-center gap-2 pr-2.5 pl-1.5 py-1 rounded-lg border border-[var(--border)] bg-white max-w-full"
              >
                {img.preview_url ? (
                  <img
                    src={img.preview_url}
                    alt={img.label}
                    className="w-7 h-7 rounded object-cover border border-[var(--border)] shrink-0 bg-[var(--surface)]"
                  />
                ) : (
                  <div className="w-7 h-7 rounded border border-[var(--border)] bg-[var(--surface)] flex items-center justify-center shrink-0 text-muted">
                    <ImageIcon size={13} />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[var(--ink)] truncate max-w-[180px] m-0">
                    {img.label}
                  </p>
                  <p className="text-[10px] text-muted font-mono tabular-nums m-0">
                    ~{img.approx_kb} KB · {img.mime.replace(/^image\//, '')}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Verbatim Prompt & Payload */}
      {hasRaw && (
        <div className="pt-0.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setRawOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
            >
              <FileText size={11} />
              <span>
                {rawOpen
                  ? 'Hide exact prompt & payload'
                  : 'View exact prompt & payload'}
              </span>
              <span className="font-mono text-[10px] text-muted">
                ({formatChars(step.system_prompt_chars + step.user_payload_chars)})
              </span>
              {rawOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
            {rawOpen && (
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1 text-[10px] text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0"
              >
                {copied ? <Check size={11} /> : <Copy size={11} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          </div>

          {rawOpen && (
            <div className="mt-2 space-y-2">
              {step.system_prompt && (
                <div>
                  <p className="text-[10px] font-medium text-muted m-0 mb-1">
                    System prompt ({formatChars(step.system_prompt_chars)})
                  </p>
                  <pre className="m-0 p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[10px] leading-relaxed font-mono text-[var(--ink)] whitespace-pre-wrap break-words max-h-56 overflow-y-auto">
                    {step.system_prompt}
                  </pre>
                </div>
              )}
              {step.user_payload && (
                <div>
                  <p className="text-[10px] font-medium text-muted m-0 mb-1">
                    User payload ({formatChars(step.user_payload_chars)})
                  </p>
                  <pre className="m-0 p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-[10px] leading-relaxed font-mono text-[var(--ink)] whitespace-pre-wrap break-words max-h-56 overflow-y-auto">
                    {step.user_payload}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AiRequestInspector({
  trace,
  className = '',
}: AiRequestInspectorProps) {
  const [open, setOpen] = useState(false);

  if (!trace || trace.steps.length === 0) return null;

  const summary = buildCompactSummary(trace);

  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 text-[11px] text-muted hover:text-[var(--ink)] cursor-pointer bg-transparent border-0 p-0 text-left transition-colors"
      >
        <span>{summary}</span>
        <span className="inline-flex items-center gap-0.5 font-medium underline decoration-dotted underline-offset-2">
          <span>{open ? 'Hide' : 'Details'}</span>
          {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
        </span>
      </button>

      {open && (
        <div className="mt-2 rounded-xl border border-[var(--border)] bg-white p-3 space-y-3 shadow-xs">
          {trace.steps.map((step, idx) => (
            <div
              key={`${step.step}-${step.name}-${idx}`}
              className={
                idx > 0 ? 'pt-3 border-t border-[var(--border)]' : undefined
              }
            >
              <StepBlock
                step={step}
                multipleSteps={trace.steps.length > 1}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
