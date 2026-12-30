import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { RefObject } from 'react';
import { zoomForPinch, zoomForWheel } from './zoom';

interface Point {
  x: number;
  y: number;
}

type OnZoom = (zoom: number, point: Point) => void;

interface Latest {
  zoom: { current: number };
  onZoom: { current: OnZoom };
  pinching: { current: boolean };
}

interface Pinch {
  readonly ids: readonly [number, number];
  readonly startDistance: number;
  readonly startZoom: number;
}

function preventDefault(event: Event): void {
  // Not cancelable while the browser is already scrolling: asking would only log a warning.
  if (event.cancelable) event.preventDefault();
}

function findTouch(touches: TouchList, identifier: number): Touch | undefined {
  return Array.from(touches).find((touch) => touch.identifier === identifier);
}

function distanceBetween(a: Touch, b: Touch): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
}

/** Adds the listeners to `area` and returns what removes them. */
function listen(area: HTMLElement, latest: Latest): () => void {
  /** Fingers that went down inside the area and are still there. */
  const fingers = new Set<number>();
  let pinch: Pinch | null = null;
  let pending: { zoom: number; point: Point } | null = null;
  let frame: number | null = null;

  const currentZoom = (): number => pending?.zoom ?? latest.zoom.current;

  const flush = (): void => {
    frame = null;
    const next = pending;
    pending = null;
    if (next === null || next.zoom === latest.zoom.current) return;
    // Until the new zoom comes back as a prop, later events count from this one.
    latest.zoom.current = next.zoom;
    latest.onZoom.current(next.zoom, next.point);
  };

  const schedule = (zoom: number, point: Point): void => {
    pending = { zoom, point };
    frame ??= window.requestAnimationFrame(flush);
  };

  const onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return;
    preventDefault(event);
    schedule(zoomForWheel(currentZoom(), event), { x: event.clientX, y: event.clientY });
  };

  const onTouchStart = (event: TouchEvent): void => {
    // A page unmounted under a finger never sends its end here: forget the fingers that are gone.
    const down = new Set(Array.from(event.touches, (touch) => touch.identifier));
    for (const id of fingers) {
      if (!down.has(id)) fingers.delete(id);
    }
    if (fingers.size === 0) {
      pinch = null;
      latest.pinching.current = false;
    }
    for (const touch of Array.from(event.changedTouches)) fingers.add(touch.identifier);
    if (fingers.size < 2) return;

    preventDefault(event);
    latest.pinching.current = true;
    if (pinch !== null) return;
    const [first, second] = [...fingers];
    if (first === undefined || second === undefined) return;
    const a = findTouch(event.touches, first);
    const b = findTouch(event.touches, second);
    if (!a || !b) return;
    pinch = {
      ids: [first, second],
      startDistance: distanceBetween(a, b),
      startZoom: currentZoom(),
    };
  };

  const onTouchMove = (event: TouchEvent): void => {
    if (!latest.pinching.current) return;
    preventDefault(event);
    if (pinch === null) return;
    const a = findTouch(event.touches, pinch.ids[0]);
    const b = findTouch(event.touches, pinch.ids[1]);
    if (!a || !b) return;
    schedule(zoomForPinch(pinch.startZoom, pinch.startDistance, distanceBetween(a, b)), {
      x: (a.clientX + b.clientX) / 2,
      y: (a.clientY + b.clientY) / 2,
    });
  };

  const onTouchEnd = (event: TouchEvent): void => {
    for (const touch of Array.from(event.changedTouches)) {
      fingers.delete(touch.identifier);
      if (pinch?.ids.includes(touch.identifier)) pinch = null;
    }
    if (fingers.size === 0) latest.pinching.current = false;
  };

  const active: AddEventListenerOptions = { passive: false };
  area.addEventListener('wheel', onWheel, active);
  area.addEventListener('touchstart', onTouchStart, active);
  area.addEventListener('touchmove', onTouchMove, active);
  area.addEventListener('touchend', onTouchEnd);
  area.addEventListener('touchcancel', onTouchEnd);

  return () => {
    area.removeEventListener('wheel', onWheel);
    area.removeEventListener('touchstart', onTouchStart);
    area.removeEventListener('touchmove', onTouchMove);
    area.removeEventListener('touchend', onTouchEnd);
    area.removeEventListener('touchcancel', onTouchEnd);
    if (frame !== null) window.cancelAnimationFrame(frame);
    latest.pinching.current = false;
  };
}

/** Ctrl (or Meta) + wheel and the pinch, taken from the browser inside `areaRef` only. */
export function useZoomGestures({
  areaRef,
  zoom,
  onZoom,
}: {
  areaRef: RefObject<HTMLElement | null>;
  zoom: number;
  /** `point`: where the pointer or the middle of the fingers is, in window coordinates. */
  onZoom: OnZoom;
}): {
  /** True from the second finger until every finger left: no tap, no swipe, no drag. */
  isPinching(): boolean;
} {
  const zoomRef = useRef(zoom);
  const onZoomRef = useRef(onZoom);
  const pinchingRef = useRef(false);
  const attachedRef = useRef<{ area: HTMLElement; detach: () => void } | null>(null);

  useLayoutEffect(() => {
    zoomRef.current = zoom;
    onZoomRef.current = onZoom;
  });

  // After every render, because the area may appear late; listeners are only added to a new one.
  useEffect(() => {
    const area = areaRef.current;
    if ((attachedRef.current?.area ?? null) === area) return;
    attachedRef.current?.detach();
    attachedRef.current =
      area === null
        ? null
        : {
            area,
            detach: listen(area, { zoom: zoomRef, onZoom: onZoomRef, pinching: pinchingRef }),
          };
  });

  useEffect(
    () => () => {
      attachedRef.current?.detach();
      attachedRef.current = null;
    },
    [],
  );

  return useMemo(() => ({ isPinching: () => pinchingRef.current }), []);
}
