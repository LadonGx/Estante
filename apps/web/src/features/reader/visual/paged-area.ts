import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Size } from './page-size';

/** A classic scrollbar is not wider than this. */
const SCROLLBAR_MAX_PX = 24;

interface WidthHistory {
  key: string;
  width: number;
  previous: number;
}

/**
 * The reading area: the width of the stage and the height of the window.
 *
 * `settleKey` names what is on screen. With the same content in the same window, a page that only
 * fits without the scrollbar it causes would be sized back and forth for ever: the narrow one stays.
 */
export function useReadingArea(
  stageRef: RefObject<HTMLElement | null>,
  drawerWidth: number,
  settleKey: string,
): Size {
  const [area, setArea] = useState<Size>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const keyRef = useRef(settleKey);
  const historyRef = useRef<WidthHistory | null>(null);

  const measure = useCallback((): void => {
    const stage = stageRef.current;
    if (stage === null) return;
    const width = stage.clientWidth || window.innerWidth;
    const height = window.innerHeight;
    const key = `${keyRef.current}|${window.innerWidth}x${height}`;
    const last = historyRef.current;
    const same = last !== null && last.key === key;
    if (
      same &&
      width === last.previous &&
      width > last.width &&
      width - last.width <= SCROLLBAR_MAX_PX
    ) {
      return;
    }
    if (!same || width !== last.width) {
      historyRef.current = { key, width, previous: same ? last.width : 0 };
    }
    setArea((current) =>
      current.width === width && current.height === height ? current : { width, height },
    );
  }, [stageRef]);

  // Before paint: the drawer narrows the stage in the same commit.
  useLayoutEffect(() => {
    keyRef.current = settleKey;
    measure();
  }, [settleKey, drawerWidth, measure]);

  useEffect(() => {
    const stage = stageRef.current;
    let observer: ResizeObserver | undefined;
    if (stage !== null && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(stage);
    }
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [stageRef, measure]);

  return area;
}
