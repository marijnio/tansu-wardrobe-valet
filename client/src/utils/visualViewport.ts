export interface ViewportSnapshot {
  innerHeight: number;
  visualViewport?: {
    height: number;
    offsetTop: number;
    scale?: number;
  } | null;
}

export interface ViewportBox {
  top: number;
  height: number;
}

export const COMPACT_VIEWPORT_HEIGHT = 520;
export const VERY_SHORT_VIEWPORT_HEIGHT = 360;

const MIN_VIEWPORT_HEIGHT = 120;

function fallbackFromInnerHeight(innerHeight: number): ViewportBox | null {
  if (innerHeight > 0 && Number.isFinite(innerHeight)) {
    return {
      top: 0,
      height: Math.max(MIN_VIEWPORT_HEIGHT, Math.floor(innerHeight)),
    };
  }
  return null;
}

export function computeViewportBox(snapshot: ViewportSnapshot): ViewportBox | null {
  const vv = snapshot.visualViewport;
  if (!vv) {
    return fallbackFromInnerHeight(snapshot.innerHeight);
  }

  if (!Number.isFinite(vv.height) || vv.height <= 0) {
    return fallbackFromInnerHeight(snapshot.innerHeight);
  }

  const scale = vv.scale ?? 1;
  if (Number.isFinite(scale) && scale > 1.02) {
    return null;
  }

  const top = Math.max(
    0,
    Math.round(Number.isFinite(vv.offsetTop) ? vv.offsetTop : 0)
  );
  const height = Math.max(MIN_VIEWPORT_HEIGHT, Math.floor(vv.height));

  return { top, height };
}

export function isSameViewportBox(
  a: ViewportBox | null,
  b: ViewportBox | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.top === b.top && a.height === b.height;
}
