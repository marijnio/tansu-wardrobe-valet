import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  AVATAR_STATES,
  UpdateValetPreferenceSchema,
  type AvatarState,
} from '@tansu/shared';
import { config } from '../config.js';
import { isRequestAuthenticated } from '../middleware/auth.js';
import {
  ValetServiceError,
  getPublicValets,
  getValetPreferenceDetail,
  hasValetId,
  resetValetPreference,
  updateValetPreference,
} from '../services/valets.js';

export const valetRoutes = new Hono();

const AVATAR_EXTS: Array<{ ext: string; mime: string }> = [
  { ext: '.png', mime: 'image/png' },
  { ext: '.webp', mime: 'image/webp' },
  { ext: '.jpg', mime: 'image/jpeg' },
  { ext: '.jpeg', mime: 'image/jpeg' },
  { ext: '.svg', mime: 'image/svg+xml' },
];

function findAvatarFile(
  id: string,
  state: AvatarState
): { filePath: string; mime: string } | null {
  const safeId = path.basename(id);
  if (!hasValetId(safeId)) return null;

  const searchDirs = [
    path.join(config.customValetsDir, safeId),
    path.join(config.clientDistDir, 'assets', 'valets', safeId),
    path.join(config.clientPublicAssetsDir, 'valets', safeId),
  ];

  for (const dir of searchDirs) {
    for (const candidate of AVATAR_EXTS) {
      const filePath = path.join(dir, `${state}${candidate.ext}`);
      if (fs.existsSync(filePath)) {
        return { filePath, mime: candidate.mime };
      }
    }
  }
  return null;
}

valetRoutes.get('/valets', (c) => {
  const includePrivate = isRequestAuthenticated(c);
  return c.json({ valets: getPublicValets({ includePrivate }) });
});

valetRoutes.get('/valets/:id/avatar/:state', (c) => {
  const id = c.req.param('id');
  const rawState = c.req.param('state');
  const parsedState = z.enum(AVATAR_STATES).safeParse(rawState);
  const state: AvatarState = parsedState.success ? parsedState.data : 'default';

  const found = findAvatarFile(id, state) ?? findAvatarFile(id, 'default');
  if (!found) {
    return c.json({ error: 'Avatar not found' }, 404);
  }

  const bytes = fs.readFileSync(found.filePath);
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': found.mime,
      'Cache-Control': 'public, max-age=300',
    },
  });
});

valetRoutes.get('/valets/:id/preferences', (c) => {
  const id = c.req.param('id');
  const detail = getValetPreferenceDetail(id);
  if (!detail) {
    return c.json({ error: 'Unknown valet id' }, 404);
  }
  return c.json(detail);
});

valetRoutes.patch('/valets/:id/preferences', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => null);
  const parsed = UpdateValetPreferenceSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Invalid valet preference payload',
        details: parsed.error.flatten(),
      },
      400
    );
  }

  try {
    const result = updateValetPreference(id, parsed.data);
    return c.json(result);
  } catch (err) {
    if (err instanceof ValetServiceError) {
      return c.json({ error: err.message }, err.status);
    }
    throw err;
  }
});

valetRoutes.delete('/valets/:id/preferences', (c) => {
  const id = c.req.param('id');
  const result = resetValetPreference(id);
  if (!result) {
    return c.json({ error: 'Unknown valet id' }, 404);
  }
  return c.json(result);
});
