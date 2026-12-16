import { useLayoutEffect, useState } from 'react';
import {
  computeViewportBox,
  isSameViewportBox,
  type ViewportBox,
} from '../utils/visualViewport';

export function useVisualViewport(active: boolean): ViewportBox | null {
  const [box, setBox] = useState<ViewportBox | null>(null);

  useLayoutEffect(() => {
    if (!active) {
      setBox(null);
      return;
    }

    let rafId: number | null = null;
    const timers = new Set<number>();

    const sync = () => {
      const next = computeViewportBox({
        innerHeight: window.innerHeight,
        visualViewport: window.visualViewport,
      });
      setBox((prev) => (isSameViewportBox(prev, next) ? prev : next));
    };

    const queueRafSync = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        sync();
      });
    };

    const handleViewportChange = () => {
      sync();
      queueRafSync();
    };

    const scheduleSettledSync = () => {
      sync();
      queueRafSync();
      for (const delay of [100, 300]) {
        const timerId = window.setTimeout(() => {
          timers.delete(timerId);
          sync();
        }, delay);
        timers.add(timerId);
      }
    };

    sync();

    const vv = window.visualViewport;
    vv?.addEventListener('resize', handleViewportChange);
    vv?.addEventListener('scroll', handleViewportChange);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', scheduleSettledSync);
    document.addEventListener('focusin', scheduleSettledSync);
    document.addEventListener('focusout', scheduleSettledSync);

    return () => {
      vv?.removeEventListener('resize', handleViewportChange);
      vv?.removeEventListener('scroll', handleViewportChange);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', scheduleSettledSync);
      document.removeEventListener('focusin', scheduleSettledSync);
      document.removeEventListener('focusout', scheduleSettledSync);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [active]);

  return active ? box : null;
}
