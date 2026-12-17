import React from 'react';
import { Maximize2 } from 'lucide-react';
import type { AvatarState, ValetPublicConfig } from '@tansu/shared';
import { useValet } from '../context/ValetContext';
import { getValetAvatarUrl, getValetPoseMeta } from '../utils/valetPoses';

interface ValetPortraitProps {
  valet: ValetPublicConfig;
  state?: AvatarState;
  className?: string;
  surface?: 'theme' | 'white' | 'valet-accent';
  showZoomHint?: boolean;
  allowPoseBrowse?: boolean;
  alt?: string;
  onClick?: () => void;
}

/** Interactive valet portrait button that opens the enlarged portrait lightbox. */
export function ValetPortrait({
  valet,
  state = 'default',
  className = '',
  surface = 'theme',
  showZoomHint = true,
  allowPoseBrowse = false,
  alt,
  onClick,
}: ValetPortraitProps) {
  const { openPortraitLightbox } = useValet();
  const pose = getValetPoseMeta(state);

  const surfaceClass =
    surface === 'theme' ? 'valet-portrait-well' : 'rounded-xl';

  const surfaceStyle: React.CSSProperties | undefined =
    surface === 'white'
      ? {
          backgroundColor: '#FFFFFF',
          border: '1px solid rgba(17, 24, 39, 0.08)',
        }
      : surface === 'valet-accent'
      ? {
          backgroundColor: valet.theme.surface,
          border: `1.5px solid ${valet.theme.accent}`,
        }
      : undefined;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (onClick) {
          onClick();
        } else {
          openPortraitLightbox(valet, state, { allowPoseBrowse });
        }
      }}
      aria-label={`View ${valet.name} (${pose.label}) portrait larger`}
      title={`View ${valet.name} larger`}
      className={`group valet-portrait-trigger relative shrink-0 flex items-end justify-center overflow-hidden cursor-zoom-in p-0 ${surfaceClass} ${className}`}
      style={surfaceStyle}
    >
      <img
        src={getValetAvatarUrl(valet.id, state)}
        alt={alt ?? `${valet.name} (${pose.label})`}
        className="valet-portrait-img w-full h-full object-contain object-bottom block transition-transform duration-200 group-hover:scale-[1.03]"
      />
      {showZoomHint && (
        <span
          aria-hidden="true"
          className="absolute top-1 right-1 w-5 h-5 rounded-full bg-white/85 text-[var(--ink)] border border-black/10 shadow-xs flex items-center justify-center pointer-events-none opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
        >
          <Maximize2 size={10} />
        </span>
      )}
    </button>
  );
}
