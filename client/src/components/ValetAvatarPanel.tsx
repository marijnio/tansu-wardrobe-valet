import React from 'react';
import type { AvatarState, ValetPublicConfig } from '@tansu/shared';

interface ValetAvatarPanelProps {
  valet: ValetPublicConfig;
  state?: AvatarState;
  briefing?: string;
  tag?: string;
  compact?: boolean;
  children?: React.ReactNode;
}

const STATE_LABELS: Record<AvatarState, string> = {
  default: 'On duty',
  weather_rain: 'Rain watch',
  laundry_alert: 'Laundry reminder',
  approved: 'Recommended',
  judging: 'Closet check',
};

export function ValetAvatarPanel({
  valet,
  state = 'default',
  briefing,
  tag,
  compact = false,
  children,
}: ValetAvatarPanelProps) {
  const src = `/api/valets/${valet.id}/avatar/${state}`;

  return (
    <div className="tansu-card p-4 sm:p-5 flex flex-col sm:flex-row gap-4 items-center sm:items-start">
      <div
        className={`valet-portrait-well shrink-0 flex items-end justify-center ${
          compact ? 'w-20 h-24 px-1 pt-1 pb-0' : 'w-24 h-28 sm:w-28 sm:h-32 px-1.5 pt-1.5 pb-0'
        }`}
      >
        <img
          src={src}
          alt={`${valet.name} (${state})`}
          className="valet-portrait-img w-full h-full object-contain object-bottom block"
        />
      </div>

      <div className="flex-1 min-w-0 w-full text-center sm:text-left">
        <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2 pb-2.5 mb-2.5 soft-divider">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-base text-[var(--ink)]">
              {valet.name}
            </span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-muted">
              {tag || STATE_LABELS[state]}
            </span>
          </div>
          <span className="text-xs text-muted">{valet.tagline}</span>
        </div>

        {briefing && (
          <p className="text-sm sm:text-[15px] leading-relaxed text-[var(--ink)] m-0">
            {briefing}
          </p>
        )}

        {children}
      </div>
    </div>
  );
}
