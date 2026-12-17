import React from 'react';
import type { AvatarState, ValetPublicConfig } from '@tansu/shared';
import { getValetPoseMeta } from '../utils/valetPoses';
import { ValetPortrait } from './ValetPortrait';

interface ValetAvatarPanelProps {
  valet: ValetPublicConfig;
  state?: AvatarState;
  briefing?: string;
  tag?: string;
  compact?: boolean;
  children?: React.ReactNode;
}

export function ValetAvatarPanel({
  valet,
  state = 'default',
  briefing,
  tag,
  compact = false,
  children,
}: ValetAvatarPanelProps) {
  const poseMeta = getValetPoseMeta(state);

  return (
    <div className="tansu-card p-4 sm:p-5 flex flex-col sm:flex-row gap-4 items-center sm:items-start">
      <ValetPortrait
        valet={valet}
        state={state}
        className={
          compact
            ? 'w-22 h-28 px-1 pt-1 pb-0'
            : 'w-28 h-35 sm:w-32 sm:h-40 px-1.5 pt-1.5 pb-0'
        }
      />

      <div className="flex-1 min-w-0 w-full text-center sm:text-left">
        <div className="flex flex-wrap items-center justify-center sm:justify-between gap-2 pb-2.5 mb-2.5 soft-divider">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-base text-[var(--ink)]">
              {valet.name}
            </span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-[var(--surface)] text-muted">
              {tag || poseMeta.label}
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
