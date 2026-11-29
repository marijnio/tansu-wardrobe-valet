import fs from 'node:fs';
import { z } from 'zod';
import {
  ValetMicrocopySchema,
  ValetThemeSchema,
  type UpdateValetPreferenceInput,
  type ValetPreference,
  type ValetPreferenceDetail,
  type ValetPublicConfig,
} from '@tansu/shared';
import { config } from '../config.js';
import {
  clearDailyPullsForValet,
  deleteValetPreference,
  getSettings,
  getValetPreference,
  listValetPreferences,
  pruneUnknownValetPreferences,
  updateSettings,
  upsertValetPreference,
} from '../db/repositories.js';

const ValetFullSchema = z.object({
  id: z.string(),
  name: z.string(),
  tagline: z.string(),
  theme: ValetThemeSchema,
  microcopy: ValetMicrocopySchema,
  avatar_path: z.string(),
  system_prompt: z.string(),
});

const ValetsFileSchema = z.object({
  global_guardrails: z.array(z.string()),
  valets: z.array(ValetFullSchema).min(1),
});

export type ValetFullConfig = z.infer<typeof ValetFullSchema>;

export class ValetServiceError extends Error {
  status: 400 | 404;
  constructor(message: string, status: 400 | 404) {
    super(message);
    this.status = status;
  }
}

interface LoadedValets {
  global_guardrails: string[];
  valets: ValetFullConfig[];
  byId: Map<string, ValetFullConfig>;
}

let cached: LoadedValets | null = null;

function loadValetsConfig(): LoadedValets {
  if (cached) return cached;
  const raw = fs.readFileSync(config.valetsConfigPath, 'utf8');
  const parsed = ValetsFileSchema.parse(JSON.parse(raw));
  const byId = new Map<string, ValetFullConfig>();
  for (const valet of parsed.valets) {
    byId.set(valet.id, valet);
  }
  cached = {
    global_guardrails: parsed.global_guardrails,
    valets: parsed.valets,
    byId,
  };
  return cached;
}

function toPublicValet(
  valet: ValetFullConfig,
  pref: ValetPreference | undefined,
  includePrivate: boolean
): ValetPublicConfig {
  const { system_prompt: _prompt, ...base } = valet;
  return {
    ...base,
    direction_notes: includePrivate ? pref?.direction_notes ?? '' : '',
    hidden: includePrivate ? pref?.hidden ?? false : false,
  };
}

export function getPublicValets(options?: {
  includePrivate?: boolean;
}): ValetPublicConfig[] {
  const includePrivate = options?.includePrivate ?? true;
  const { valets } = loadValetsConfig();
  const prefs = includePrivate ? listValetPreferences() : new Map();
  return valets.map((v) => toPublicValet(v, prefs.get(v.id), includePrivate));
}

export function getPublicValetById(
  id: string,
  options?: { includePrivate?: boolean }
): ValetPublicConfig | null {
  const includePrivate = options?.includePrivate ?? true;
  const { byId } = loadValetsConfig();
  const valet = byId.get(id);
  if (!valet) return null;
  const pref = includePrivate ? getValetPreference(id) ?? undefined : undefined;
  return toPublicValet(valet, pref, includePrivate);
}

export function isValetHidden(id: string): boolean {
  return Boolean(getValetPreference(id)?.hidden);
}

export function getDefaultValetId(): string {
  const { valets } = loadValetsConfig();
  const prefs = listValetPreferences();
  const firstActive = valets.find((v) => !prefs.get(v.id)?.hidden);
  return (firstActive ?? valets[0]!).id;
}

export function getValetById(id: string | null | undefined): ValetFullConfig {
  const { valets, byId } = loadValetsConfig();
  if (id && byId.has(id)) {
    return byId.get(id)!;
  }
  return valets[0]!;
}

export function hasValetId(id: string): boolean {
  const { byId } = loadValetsConfig();
  return byId.has(id);
}

export function buildSystemPrompt(
  valetId: string | null | undefined,
  taskContext?: string
): string {
  const { global_guardrails } = loadValetsConfig();
  const valet = getValetById(valetId);
  const guardrailsBlock = global_guardrails
    .map((rule, idx) => `${idx + 1}. ${rule}`)
    .join('\n');

  const trimmedDirection =
    getValetPreference(valet.id)?.direction_notes.trim() ?? '';

  const parts = [valet.system_prompt];

  if (trimmedDirection) {
    parts.push(
      '',
      'USER DIRECTION FOR THIS VALET (HIGH PRIORITY — ADAPT YOUR STYLING RECOMMENDATIONS TO THESE TASTES WHILE KEEPING YOUR CORE VOICE AND PERSONA):',
      trimmedDirection
    );
  }

  parts.push('', 'GLOBAL GUARDRAILS (ALWAYS OBEY):', guardrailsBlock);

  if (taskContext) {
    parts.push('', taskContext);
  }

  return parts.join('\n');
}

export function getValetPreferenceDetail(
  valetId: string
): ValetPreferenceDetail | null {
  const { byId } = loadValetsConfig();
  const valet = byId.get(valetId);
  if (!valet) return null;
  const existing = getValetPreference(valetId);
  return {
    preference: existing ?? {
      valet_id: valetId,
      direction_notes: '',
      hidden: false,
      updated_at: null,
    },
    base_persona: valet.system_prompt,
  };
}

export function updateValetPreference(
  valetId: string,
  patch: UpdateValetPreferenceInput
): {
  valet: ValetPublicConfig;
  preference: ValetPreference;
  primary_valet_id: string | null;
  primary_reassigned: boolean;
} {
  const { valets, byId } = loadValetsConfig();
  if (!byId.has(valetId)) {
    throw new ValetServiceError('Unknown valet id', 404);
  }

  const existing = getValetPreference(valetId);
  const nextDirection =
    patch.direction_notes !== undefined
      ? patch.direction_notes
      : existing?.direction_notes ?? '';
  const nextHidden =
    patch.hidden !== undefined ? patch.hidden : existing?.hidden ?? false;

  if (nextHidden) {
    const prefs = listValetPreferences();
    const activeCount = valets.filter((v) =>
      v.id === valetId ? !nextHidden : !prefs.get(v.id)?.hidden
    ).length;
    if (activeCount < 1) {
      throw new ValetServiceError('At least one valet must remain active', 400);
    }
  }

  let preference: ValetPreference;
  if (nextDirection === '' && !nextHidden) {
    deleteValetPreference(valetId);
    preference = {
      valet_id: valetId,
      direction_notes: '',
      hidden: false,
      updated_at: null,
    };
  } else {
    preference = upsertValetPreference(valetId, {
      direction_notes: nextDirection,
      hidden: nextHidden,
    });
  }

  if (
    patch.direction_notes !== undefined &&
    nextDirection !== (existing?.direction_notes ?? '')
  ) {
    clearDailyPullsForValet(valetId);
  }

  const settings = getSettings();
  let primaryValetId = settings.primary_valet_id;
  let primaryReassigned = false;

  if (nextHidden && settings.primary_valet_id === valetId) {
    const nextPrimary = getDefaultValetId();
    const updatedSettings = updateSettings({ primary_valet_id: nextPrimary });
    primaryValetId = updatedSettings.primary_valet_id;
    primaryReassigned = true;
  }

  return {
    valet: getPublicValetById(valetId, { includePrivate: true })!,
    preference,
    primary_valet_id: primaryValetId,
    primary_reassigned: primaryReassigned,
  };
}

export function resetValetPreference(valetId: string): {
  valet: ValetPublicConfig;
  preference: ValetPreference;
} | null {
  if (!hasValetId(valetId)) return null;
  deleteValetPreference(valetId);
  clearDailyPullsForValet(valetId);
  return {
    valet: getPublicValetById(valetId, { includePrivate: true })!,
    preference: {
      valet_id: valetId,
      direction_notes: '',
      hidden: false,
      updated_at: null,
    },
  };
}

export function reconcileValetRoster(): void {
  const { valets } = loadValetsConfig();
  pruneUnknownValetPreferences(valets.map((v) => v.id));

  const settings = getSettings();
  if (
    settings.primary_valet_id &&
    (!hasValetId(settings.primary_valet_id) ||
      isValetHidden(settings.primary_valet_id))
  ) {
    updateSettings({ primary_valet_id: getDefaultValetId() });
  }
}
