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

export function DailyPullCard({
  recommendation,
  index,
  wearing,
  wornSuccess,
  onWearThis,
}: DailyPullCardProps) {
  const garments = recommendation.garments ?? [];

  return (
    <article className="manga-panel bg-[var(--bg)] p-4 flex flex-col justify-between gap-4">
      <div>
        <div className="flex items-start justify-between gap-3 pb-3 mb-3 hairline-b">
          <div>
            <span className="font-mono-meta text-[11px] uppercase opacity-70">
              PULL 0{index + 1} // {recommendation.occasion}
            </span>
            <h3 className="text-lg font-bold tracking-tight m-0 mt-0.5">
              {recommendation.title}
            </h3>
          </div>
          {recommendation.includes_dust_collector && (
            <span className="font-mono-meta text-[10px] uppercase px-2 py-0.5 border border-[var(--ink)] bg-[var(--surface)] inline-flex items-center gap-1 shrink-0">
              <Sparkles size={11} /> RESCUE
            </span>
          )}
        </div>

        {/* Garment strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3">
          {garments.map((g) => (
            <div
              key={g.id}
              className="border border-[var(--ink)] bg-[var(--surface)] p-2 flex items-center gap-2.5"
            >
              {g.thumb_path || g.image_path ? (
                <img
                  src={g.thumb_path || g.image_path || ''}
                  alt={g.name}
                  className="w-12 h-12 shrink-0 object-cover border border-[var(--ink)] bg-[var(--bg)]"
                />
              ) : (
                <div className="w-12 h-12 shrink-0 border border-[var(--ink)] bg-[var(--bg)] screentone-bg flex items-center justify-center font-mono-meta text-[9px] uppercase text-center px-1">
                  {g.category}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold truncate m-0">{g.name}</p>
                <p className="font-mono-meta text-[10px] opacity-75 truncate m-0 mt-0.5">
                  {g.silhouette} · {g.fabric}
                </p>
                <p className="font-mono-meta text-[10px] opacity-65 m-0">
                  Wears: {g.wear_count}
                </p>
              </div>
            </div>
          ))}
        </div>

        <p className="text-sm leading-relaxed m-0 opacity-95">
          {recommendation.briefing}
        </p>
      </div>

      <div className="pt-2 flex items-center justify-between gap-3">
        <span className="font-mono-meta text-[11px] opacity-70">
          {garments.length} clean pieces
        </span>

        <button
          type="button"
          disabled={wearing || wornSuccess}
          onClick={() => onWearThis(recommendation)}
          className={`manga-btn px-4 py-2 text-xs uppercase tracking-wide ${
            wornSuccess ? 'manga-btn-surface' : 'manga-btn-accent'
          }`}
        >
          <Check size={14} />
          {wornSuccess ? 'Logged Today' : wearing ? 'Logging...' : 'Wear This'}
        </button>
      </div>
    </article>
  );
}
