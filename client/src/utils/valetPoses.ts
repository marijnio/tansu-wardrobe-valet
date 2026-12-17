import type { AvatarState } from '@tansu/shared';

export interface ValetPoseMeta {
  state: AvatarState;
  label: string;
  shortLabel: string;
  description: string;
}

export const VALET_POSE_ORDER: readonly AvatarState[] = [
  'default',
  'approved',
  'weather_rain',
  'laundry_alert',
  'judging',
] as const;

export const VALET_POSE_META: Record<AvatarState, ValetPoseMeta> = {
  default: {
    state: 'default',
    label: 'On duty',
    shortLabel: 'On duty',
    description: 'Everyday greeting and standard check-in.',
  },
  approved: {
    state: 'approved',
    label: 'Recommended',
    shortLabel: 'Recommended',
    description: 'Confident outfit pick or clear green light.',
  },
  weather_rain: {
    state: 'weather_rain',
    label: 'Rain watch',
    shortLabel: 'Rain watch',
    description: 'Wet weather and rain-safe layering alert.',
  },
  laundry_alert: {
    state: 'laundry_alert',
    label: 'Laundry reminder',
    shortLabel: 'Laundry',
    description: 'Laundry basket filling up or garment care due.',
  },
  judging: {
    state: 'judging',
    label: 'Closet check',
    shortLabel: 'Closet check',
    description: 'A skeptical pause on a duplicate or tricky call.',
  },
};

/** Return display metadata for a valet pose, falling back to `default`. */
export function getValetPoseMeta(state: AvatarState): ValetPoseMeta {
  return VALET_POSE_META[state] ?? VALET_POSE_META.default;
}

/** Build the API URL for a valet portrait pose. */
export function getValetAvatarUrl(valetId: string, state: AvatarState): string {
  return `/api/valets/${encodeURIComponent(valetId)}/avatar/${state}`;
}

/** Step forward (+1) or backward (-1) across VALET_POSE_ORDER with wrap-around. */
export function stepAvatarState(
  current: AvatarState,
  delta: 1 | -1
): AvatarState {
  const index = VALET_POSE_ORDER.indexOf(current);
  const safeIndex = index >= 0 ? index : 0;
  const len = VALET_POSE_ORDER.length;
  return VALET_POSE_ORDER[(safeIndex + delta + len) % len]!;
}
