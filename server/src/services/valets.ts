import fs from 'node:fs';
import { z } from 'zod';
import {
  ValetMicrocopySchema,
  ValetThemeSchema,
  type ValetPublicConfig,
} from '@tansu/shared';
import { config } from '../config.js';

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

export function getPublicValets(): ValetPublicConfig[] {
  const { valets } = loadValetsConfig();
  return valets.map(({ system_prompt: _prompt, ...pub }) => pub);
}

export function getDefaultValetId(): string {
  const { valets } = loadValetsConfig();
  return valets[0]!.id;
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

  const parts = [
    valet.system_prompt,
    '',
    'GLOBAL GUARDRAILS (ALWAYS OBEY):',
    guardrailsBlock,
  ];

  if (taskContext) {
    parts.push('', taskContext);
  }

  return parts.join('\n');
}
