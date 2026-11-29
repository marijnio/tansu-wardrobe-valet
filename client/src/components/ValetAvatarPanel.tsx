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
  default: 'READY',
  weather_rain: 'RAIN WATCH',
  laundry_alert: 'LAUNDRY ALERT',
  approved: 'APPROVED',
  judging: 'INSPECTING',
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
    <div className="manga-panel p-3 sm:p-4 flex flex-col sm:flex-row gap-3 sm:gap-4 items-start">
      <div
        className={`relative shrink-0 border border-[var(--ink)] bg-[var(--bg)] overflow-hidden ${
          compact ? 'w-20 h-21' : 'w-24 h-25 sm:w-28 sm:h-30'
        }`}
      >
        <img
          src={src}
          alt={`${valet.name} — ${state}`}
          className="w-full h-full object-cover block"
        />
      </div>

      <div className="flex-1 min-w-0 w-full">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 hairline-b">
          <div className="flex items-center gap-2">
            <span className="font-bold tracking-tight text-base sm:text-lg uppercase">
              {valet.name}
            </span>
            <span className="font-mono-meta text-[11px] px-1.5 py-0.5 border border-[var(--ink)] bg-[var(--bg)]">
              {tag || STATE_LABELS[state]}
            </span>
          </div>
          <span className="font-mono-meta text-[11px] opacity-75">
            {valet.tagline}
          </span>
        </div>

        {briefing && (
          <p className="text-sm sm:text-[15px] leading-relaxed m-0">
            “{briefing}”
          </p>
        )}

        {children}
      </div>
    </div>
  );
}
