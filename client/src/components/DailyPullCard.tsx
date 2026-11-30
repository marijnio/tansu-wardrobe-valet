import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import type { OutfitRecommendation } from '@tansu/shared';

interface DailyPullCardProps {
  recommendation: OutfitRecommendation;
  index: number;
  wearing: boolean;
  wornSuccess: boolean;
  onWearThis: (rec: OutfitRecommendation) => void;
}

const COLOR_MAP: Record<string, string> = {
  black: '#1A1A1A',
  'faded black': '#3A3A3A',
  charcoal: '#424549',
  ecru: '#EFECE2',
  'off-white': '#F7F5EE',
  white: '#FFFFFF',
  bone: '#E6E1D3',
  stone: '#C8C2B4',
  khaki: '#B6A789',
  sand: '#D4C3A3',
  olive: '#5A6345',
  moss: '#48523A',
  indigo: '#283A5E',
  cobalt: '#2563EB',
  slate: '#5D6B7A',
  terracotta: '#C85A3F',
  tobacco: '#8D5B34',
  brown: '#6B4423',
  mustard: '#D4A017',
  ochre: '#C68B2C',
  silver: '#B8C0C8',
};

function swatchHex(colors: string[]): string {
  const first = colors[0]?.trim().toLowerCase() ?? '';
  return COLOR_MAP[first] || '#D9D5CC';
}

function capitalize(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

export function DailyPullCard({
  recommendation,
  index,
  wearing,
  wornSuccess,
  onWearThis,
}: DailyPullCardProps) {
  const garments = recommendation.garments ?? [];

  return (
    <article className="tansu-card p-5 flex flex-col justify-between gap-4">
      <div>
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted tabular-nums">
                Look {index + 1} · {garments.length} pieces
              </span>
              {recommendation.includes_dust_collector && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-[var(--surface)] text-[var(--ink)] inline-flex items-center gap-1 font-medium">
                  <Sparkles size={11} /> Rotation rescue
                </span>
              )}
            </div>
            <h3 className="text-base font-semibold tracking-tight m-0 mt-0.5 text-[var(--ink)]">
              {recommendation.title}
            </h3>
          </div>

          <button
            type="button"
            disabled={wearing || wornSuccess}
            onClick={() => onWearThis(recommendation)}
            className={`tansu-btn px-4 py-1.5 text-xs shrink-0 ${
              wornSuccess ? 'tansu-btn-secondary' : 'tansu-btn-primary'
            }`}
          >
            <Check size={13} />
            {wornSuccess ? 'Worn today' : wearing ? 'Saving...' : 'Wear this'}
          </button>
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
              <span className="text-xs text-muted tabular-nums shrink-0">
                {g.wear_count}×
              </span>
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
