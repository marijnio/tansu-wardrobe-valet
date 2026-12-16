import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeViewportBox,
  isSameViewportBox,
} from '../src/utils/visualViewport.ts';

test('computeViewportBox handles Android Firefox/Chrome resizes-content keyboard open', () => {
  const box = computeViewportBox({
    innerHeight: 465,
    visualViewport: {
      height: 465,
      offsetTop: 0,
      scale: 1,
    },
  });
  assert.deepEqual(box, { top: 0, height: 465 });
});

test('computeViewportBox floors subpixel visualViewport height so bottom composer does not clip', () => {
  const box = computeViewportBox({
    innerHeight: 419,
    visualViewport: {
      height: 418.7,
      offsetTop: 0,
      scale: 1,
    },
  });
  assert.deepEqual(box, { top: 0, height: 418 });
});

test('computeViewportBox tracks offsetTop under resizes-visual fallback when browser pans', () => {
  const box = computeViewportBox({
    innerHeight: 800,
    visualViewport: {
      height: 440,
      offsetTop: 210.4,
      scale: 1,
    },
  });
  assert.deepEqual(box, { top: 210, height: 440 });
});

test('computeViewportBox does not clamp visualViewport height to innerHeight when Firefox dynamic toolbar hides', () => {
  const box = computeViewportBox({
    innerHeight: 744,
    visualViewport: {
      height: 800,
      offsetTop: 0,
      scale: 1,
    },
  });
  assert.deepEqual(box, { top: 0, height: 800 });
});

test('computeViewportBox clamps negative offsetTop during overscroll bounce', () => {
  const box = computeViewportBox({
    innerHeight: 800,
    visualViewport: {
      height: 800,
      offsetTop: -24,
      scale: 1,
    },
  });
  assert.deepEqual(box, { top: 0, height: 800 });
});

test('computeViewportBox returns null during intentional pinch-zoom so CSS fallback is used', () => {
  const box = computeViewportBox({
    innerHeight: 800,
    visualViewport: {
      height: 520,
      offsetTop: 100,
      scale: 1.5,
    },
  });
  assert.equal(box, null);
});

test('computeViewportBox falls back to innerHeight when visualViewport is missing or transiently invalid', () => {
  assert.deepEqual(
    computeViewportBox({
      innerHeight: 760,
      visualViewport: null,
    }),
    { top: 0, height: 760 }
  );

  assert.deepEqual(
    computeViewportBox({
      innerHeight: 760,
      visualViewport: {
        height: 0,
        offsetTop: 10,
        scale: 1,
      },
    }),
    { top: 0, height: 760 }
  );

  assert.deepEqual(
    computeViewportBox({
      innerHeight: 760,
      visualViewport: {
        height: Number.NaN,
        offsetTop: 0,
        scale: 1,
      },
    }),
    { top: 0, height: 760 }
  );

  assert.equal(
    computeViewportBox({
      innerHeight: 0,
      visualViewport: null,
    }),
    null
  );
});

test('computeViewportBox enforces minimum 120px height floor for tiny viewports', () => {
  assert.deepEqual(
    computeViewportBox({
      innerHeight: 80,
      visualViewport: {
        height: 80,
        offsetTop: 0,
        scale: 1,
      },
    }),
    { top: 0, height: 120 }
  );
});

test('isSameViewportBox compares null and ViewportBox values accurately', () => {
  assert.equal(isSameViewportBox(null, null), true);
  assert.equal(isSameViewportBox({ top: 0, height: 500 }, null), false);
  assert.equal(isSameViewportBox(null, { top: 0, height: 500 }), false);
  assert.equal(
    isSameViewportBox({ top: 10, height: 500 }, { top: 10, height: 500 }),
    true
  );
  assert.equal(
    isSameViewportBox({ top: 10, height: 500 }, { top: 11, height: 500 }),
    false
  );
  assert.equal(
    isSameViewportBox({ top: 10, height: 500 }, { top: 10, height: 501 }),
    false
  );
});
