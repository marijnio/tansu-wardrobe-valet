import assert from 'node:assert/strict';
import test from 'node:test';
import {
  VALET_POSE_META,
  VALET_POSE_ORDER,
  getValetAvatarUrl,
  getValetPoseMeta,
  stepAvatarState,
} from '../src/utils/valetPoses.ts';

test('VALET_POSE_ORDER contains all 5 unique poses with complete metadata', () => {
  assert.deepEqual(VALET_POSE_ORDER, [
    'default',
    'approved',
    'weather_rain',
    'laundry_alert',
    'judging',
  ]);
  assert.equal(new Set(VALET_POSE_ORDER).size, 5);

  for (const state of VALET_POSE_ORDER) {
    const meta = VALET_POSE_META[state];
    assert.equal(meta.state, state);
    assert.ok(meta.label.trim().length > 0);
    assert.ok(meta.shortLabel.trim().length > 0);
    assert.ok(meta.description.trim().length > 0);
  }
});

test('getValetPoseMeta returns pose metadata and falls back to default for unknown values', () => {
  assert.equal(getValetPoseMeta('weather_rain').label, 'Rain watch');
  assert.equal(getValetPoseMeta('laundry_alert').shortLabel, 'Laundry');

  const fallback = getValetPoseMeta('unknown_pose' as never);
  assert.equal(fallback.state, 'default');
  assert.equal(fallback.label, 'On duty');
});

test('getValetAvatarUrl formats and encodes valet id and pose state', () => {
  assert.equal(
    getValetAvatarUrl('chino', 'judging'),
    '/api/valets/chino/avatar/judging'
  );
  assert.equal(
    getValetAvatarUrl('custom valet', 'approved'),
    '/api/valets/custom%20valet/avatar/approved'
  );
});

test('stepAvatarState navigates forward/backward with wrap-around', () => {
  assert.equal(stepAvatarState('default', 1), 'approved');
  assert.equal(stepAvatarState('approved', 1), 'weather_rain');
  assert.equal(stepAvatarState('judging', 1), 'default');

  assert.equal(stepAvatarState('default', -1), 'judging');
  assert.equal(stepAvatarState('approved', -1), 'default');
  assert.equal(stepAvatarState('judging', -1), 'laundry_alert');
});
