import React from 'react';
import { Check, MessageSquare, Share2, Wind } from 'lucide-react';
import type { Garment, OutfitRecommendation } from '@tansu/shared';
import { capitalize, swatchHex as swatchHexFromName } from '../utils/garmentDisplay';

interface DailyPullCardProps {
  recommendation: OutfitRecommendation;
  index: number;
  isSelected?: boolean;
  isToday?: boolean;
  onToggleSelect?: () => void;
  selecting?: boolean;
  onAskAboutOutfit?: () => void;
  onAskAboutGarment?: (garment: Garment) => void;
  onShareOutfit?: () => void;
}

function swatchHex(colors: string[]): string {
  const first = colors[0]?.trim() ?? '';
  return first ? swatchHexFromName(first) : '#D9D5CC';
}

export function DailyPullCard({
  recommendation,
  index,
  isSelected = false,
  isToday = true,
  onToggleSelect,
  selecting = false,
  onAskAboutOutfit,
  onAskAboutGarment,
  onShareOutfit,
}: DailyPullCardProps) {
  const garments = recommendation.garments ?? [];

  return (
    <article
      className={`tansu-card p-5 flex flex-col justify-between gap-4 transition-all ${
        isSelected
          ? 'ring-2 ring-[var(--accent)] border-[var(--accent)]'
          : ''
      }`}
    >
      <div>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted tabular-nums">
                Look {index + 1} · {garments.length} pieces
              </span>
              {isSelected && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--accent)] text-[var(--accent-ink)]">
                  <Check size={11} /> {isToday ? 'Wearing today' : 'Planned look'}
                </span>
              )}
            </div>
            <h3 className="text-base font-semibold tracking-tight m-0 mt-0.5 text-[var(--ink)]">
              {recommendation.title}
            </h3>
          </div>

          {onToggleSelect && (
            <button
              type="button"
              disabled={selecting}
              onClick={onToggleSelect}
              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer transition-colors border ${
                isSelected
                  ? 'bg-[var(--accent-soft)] border-[var(--accent)] text-[var(--ink)]'
                  : 'bg-[var(--bg)] border-[var(--border)] text-muted hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
              }`}
              title={
                isSelected
                  ? isToday
                    ? 'Unmark this look as today’s pick'
                    : 'Unmark this planned look'
                  : isToday
                  ? 'Mark this look as what you are wearing today'
                  : 'Save this look as your planned pick for this day'
              }
            >
              <Check size={11} className={isSelected ? 'opacity-100' : 'opacity-60'} />
              <span>{isSelected ? 'Picked' : isToday ? 'Wearing this' : 'Pick this'}</span>
            </button>
          )}
        </div>

        {/* Garment rows */}
        <div className="space-y-2 mb-3.5">
          {garments.map((g) => (
            <div
              key={g.id}
              className="rounded-xl bg-[var(--bg)] border border-[var(--border)] px-3 py-2 flex items-center gap-3"
            >
              {g.thumb_path || g.image_path ? (
                <img
                  src={g.thumb_path || g.image_path || ''}
                  alt={g.name}
                  className="w-9 h-9 shrink-0 rounded-lg object-cover border border-[var(--border)] bg-white"
                />
              ) : (
                <span
                  className="w-9 h-9 shrink-0 rounded-lg border border-black/10"
                  style={{ backgroundColor: swatchHex(g.colors) }}
                  title={g.category}
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium truncate m-0 text-[var(--ink)]">
                  {g.name}
                </p>
                <p className="text-xs text-muted truncate m-0 mt-0.5">
                  {capitalize(g.silhouette)} · {g.fabric}
                  {g.size ? ` · Size ${g.size}` : ''}
                </p>
              </div>
              {g.care_status === 'needs_refresh' && (
                <span
                  title="Needs a quick steam or airing out, wearable now"
                  className="text-[11px] px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 inline-flex items-center gap-1 font-medium shrink-0"
                >
                  <Wind size={11} /> Needs refreshing
                </span>
              )}
              {onAskAboutGarment && (
                <button
                  type="button"
                  onClick={() => onAskAboutGarment(g)}
                  title={`Ask valet about ${g.name}`}
                  aria-label={`Ask valet about ${g.name}`}
                  className="shrink-0 p-1.5 rounded-full text-muted hover:text-[var(--ink)] hover:bg-[var(--surface)] transition-colors cursor-pointer border-0 bg-transparent"
                >
                  <MessageSquare size={13} />
                </button>
              )}
            </div>
          ))}
        </div>

        <p className="text-xs leading-relaxed m-0 text-muted">
          {recommendation.briefing}
        </p>
      </div>

      {(onShareOutfit || onAskAboutOutfit) && (
        <div className="pt-3 border-t border-[var(--border)] flex items-center justify-end gap-2">
          {onShareOutfit && (
            <button
              type="button"
              onClick={onShareOutfit}
              className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white inline-flex items-center gap-1.5"
              title={`Share ${recommendation.title} as an image`}
            >
              <Share2 size={13} />
              <span>Share</span>
            </button>
          )}
          {onAskAboutOutfit && (
            <button
              type="button"
              onClick={onAskAboutOutfit}
              className="tansu-btn tansu-btn-secondary px-3 py-1.5 text-xs bg-white inline-flex items-center gap-1.5"
              title={`Ask your valet about ${recommendation.title} in chat`}
            >
              <MessageSquare size={13} />
              <span>Ask in chat</span>
            </button>
          )}
        </div>
      )}
    </article>
  );
}
