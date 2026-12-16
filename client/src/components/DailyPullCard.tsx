import React from 'react';
import { Wind } from 'lucide-react';
import type { OutfitRecommendation } from '@tansu/shared';
import { capitalize, swatchHex as swatchHexFromName } from '../utils/garmentDisplay';

interface DailyPullCardProps {
  recommendation: OutfitRecommendation;
  index: number;
}

function swatchHex(colors: string[]): string {
  const first = colors[0]?.trim() ?? '';
  return first ? swatchHexFromName(first) : '#D9D5CC';
}

export function DailyPullCard({ recommendation, index }: DailyPullCardProps) {
  const garments = recommendation.garments ?? [];

  return (
    <article className="tansu-card p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="mb-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted tabular-nums">
              Look {index + 1} · {garments.length} pieces
            </span>
          </div>
          <h3 className="text-base font-semibold tracking-tight m-0 mt-0.5 text-[var(--ink)]">
            {recommendation.title}
          </h3>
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
            </div>
          ))}
        </div>

        <p className="text-xs leading-relaxed m-0 text-muted">
          {recommendation.briefing}
        </p>
      </div>
    </article>
  );
}
