import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AVATAR_STATES } from '@tansu/shared';
import { config } from '../../config.js';
import { getPublicValets, getValetById, hasValetId } from '../valets.js';

test('valet roster loads all 4 valets with complete themes, voice prompts, and microcopy', () => {
  const valets = getPublicValets({ includePrivate: false });
  const ids = valets.map((v) => v.id);

  assert.deepEqual(ids, ['chino', 'linen', 'poplin', 'mohair']);

  for (const valet of valets) {
    assert.ok(hasValetId(valet.id), `Expected valet ${valet.id} to exist`);
    assert.ok(valet.name.length > 0);
    assert.ok(valet.tagline.length > 0);
    assert.match(valet.theme.bg, /^#[0-9A-Fa-f]{6}$/);
    assert.match(valet.theme.surface, /^#[0-9A-Fa-f]{6}$/);
    assert.match(valet.theme.ink, /^#[0-9A-Fa-f]{6}$/);
    assert.match(valet.theme.accent, /^#[0-9A-Fa-f]{6}$/);

    assert.ok(
      valet.microcopy.chat_greeting && valet.microcopy.chat_greeting.length > 10,
      `Expected chat_greeting for ${valet.id}`
    );
    assert.ok(
      Array.isArray(valet.microcopy.chat_starters) &&
        valet.microcopy.chat_starters.length >= 3,
      `Expected at least 3 chat_starters for ${valet.id}`
    );

    const full = getValetById(valet.id);
    assert.ok(
      full.system_prompt.includes('Style anchors:'),
      `Expected voice style anchors in system_prompt for ${valet.id}`
    );
  }
});

test('every valet in the roster has all 5 avatar pose assets on disk', () => {
  const valets = getPublicValets({ includePrivate: false });
  for (const valet of valets) {
    const dir = path.join(config.clientPublicAssetsDir, 'valets', valet.id);
    for (const state of AVATAR_STATES) {
      const webpPath = path.join(dir, `${state}.webp`);
      assert.ok(
        fs.existsSync(webpPath),
        `Missing ${state}.webp for valet "${valet.id}" at ${webpPath}`
      );
    }
  }
});
