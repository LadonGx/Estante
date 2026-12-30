// Automatic reading (spec 18): the frame loop, the screen kept awake and the scroll by hand of the
// paged views. The rules of time and pixels are in `auto-reading.ts`.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clockSeconds, scrollAdvance, startClock, tickClock } from './auto-reading';
import { TAP_MOVEMENT_THRESHOLD_PX } from './long-strip-metrics';
import type { ReaderMode } from './types';

/** `turn` = paged views; the other two are the strip. */
export type AutoReadingKind = 'turn' | 'step' | 'continuous';

export interface AutoReadingOptions {
  /** Changing it stops the reading. */
  mode: ReaderMode;
  kind: AutoReadingKind;
  /** Nothing left to read in the paged views: it stops. */
  finished: boolean;
  seconds: number;
  /** Px per second of `continuous`. */
  speed: number;
  /** A panel is open. */
  paused: boolean;
  /** Whether what is on screen has loaded. Read on every frame: no time passes before that. */
  isReady(): boolean;
  /** Turns the page, or steps the strip; `false` = there is nothing further. */
  advance(): boolean;
  /** `step` only: the window is at the end of the document. */
  atEnd(): boolean;
  /** The contract of `LongStripHandle.autoScrollBy`. */
  autoScrollBy(pixels: number): boolean;
}

export interface AutoReading {
  running: boolean;
  /** To the next turn or step; `null` when nothing is being counted. */
  secondsLeft: number | null;
  start(): void;
  stop(): void;
}

const CHROME_SELECTOR =
  '[role="dialog"], dialog, [data-reader-chrome], [role="toolbar"], [role="slider"]';
const VERTICAL_SCROLL_KEYS: ReadonlySet<string> = new Set(['ArrowUp', 'ArrowDown']);

/** Keeps the screen on while `active`. A refusal is silent: the browser does not support it. */
function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const release = (sentinel: WakeLockSentinel): void => {
      sentinel.release().catch(() => undefined);
    };
    navigator.wakeLock.request('screen').then(
      (granted) => {
        if (over) release(granted);
        else lock = granted;
      },
      () => undefined,
    );
    return () => {
      over = true;
      if (lock !== null) release(lock);
    };
  }, [active]);
}

function pagedStage(): Element | null {
  return document.querySelector('[data-testid="paged-stage"]');
}

/** A page wider than the area: only then does a drag of the mouse move it. */
function scrollsSideways(): boolean {
  const stage = pagedStage();
  return stage !== null && stage.scrollWidth > stage.clientWidth + 1;
}

function canScroll(): boolean {
  return document.documentElement.scrollHeight > window.innerHeight + 1 || scrollsSideways();
}

function onPage(target: EventTarget | null): boolean {
  return !(target instanceof Element) || target.closest(CHROME_SELECTOR) === null;
}

/**
 * The paged views do not tell a scroll of the person apart, so their input is watched here: wheel,
 * finger, scroll bar, middle click, drag and the arrows left to the browser. Turning a page and the
 * zoom are not scrolling.
 */
function useScrollByHand(active: boolean, onScroll: () => void): void {
  useEffect(() => {
    if (!active) return undefined;
    let drag: { x: number; y: number } | null = null;
    let touch: { x: number; y: number } | null = null;

    const moved = (from: { x: number; y: number }, x: number, y: number): boolean =>
      Math.hypot(x - from.x, y - from.y) >= TAP_MOVEMENT_THRESHOLD_PX;

    const onWheel = (event: WheelEvent): void => {
      if (event.ctrlKey || event.metaKey || !onPage(event.target)) return;
      if ((event.deltaX !== 0 || event.deltaY !== 0) && canScroll()) onScroll();
    };
    const onTouchStart = (event: TouchEvent): void => {
      const first = event.touches[0];
      // A second finger makes it a pinch.
      touch =
        first && event.touches.length === 1 && onPage(event.target)
          ? { x: first.clientX, y: first.clientY }
          : null;
    };
    const onTouchMove = (event: TouchEvent): void => {
      const first = event.touches[0];
      if (!first || touch === null || event.touches.length !== 1) return;
      if (moved(touch, first.clientX, first.clientY) && canScroll()) onScroll();
    };
    const onPointerDown = (event: PointerEvent): void => {
      drag = null;
      if (!onPage(event.target) || event.pointerType === 'touch') return;
      const root = document.documentElement;
      const onScrollBar =
        root.clientWidth > 0 &&
        (event.clientX >= root.clientWidth || event.clientY >= root.clientHeight);
      if (onScrollBar || event.button === 1) onScroll();
      else if (event.button === 0) drag = { x: event.clientX, y: event.clientY };
    };
    const onPointerMove = (event: PointerEvent): void => {
      if (drag === null || (event.buttons & 1) === 0) return;
      if (moved(drag, event.clientX, event.clientY) && scrollsSideways()) onScroll();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (VERTICAL_SCROLL_KEYS.has(event.key) && onPage(event.target) && canScroll()) onScroll();
    };

    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [active, onScroll]);
}

export function useAutoReading(options: AutoReadingOptions): AutoReading {
  const { mode, kind, finished } = options;
  /** The mode it was started in. */
  const [startedIn, setStartedIn] = useState<ReaderMode | null>(null);
  const [left, setLeft] = useState(0);
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  if (startedIn !== null && (startedIn !== mode || finished)) setStartedIn(null);
  const running = startedIn === mode && !finished;

  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });

  const start = useCallback((): void => {
    setLeft(latest.current.seconds);
    setStartedIn(latest.current.mode);
  }, []);
  const stop = useCallback((): void => setStartedIn(null), []);

  useEffect(() => {
    const sync = (): void => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);

  useEffect(() => {
    if (!running) return undefined;
    let clock = startClock(latest.current.seconds);
    let remainder = 0;
    /** `null`: the next frame counts no time. */
    let last: number | null = null;
    let frame = 0;

    const tick = (now: number): void => {
      const { kind, seconds, speed, paused, isReady, advance, atEnd, autoScrollBy } =
        latest.current;
      const elapsedMs = last === null ? 0 : now - last;
      last = now;
      const waiting = paused || document.visibilityState === 'hidden' || !isReady();
      let goOn = true;

      if (kind === 'continuous') {
        if (!waiting) {
          const next = scrollAdvance({ speed, elapsedMs, remainder });
          remainder = next.remainder;
          // A frame with no whole pixel yet says nothing about the end of the strip.
          if (next.pixels > 0) goOn = autoScrollBy(next.pixels);
        }
      } else if (kind === 'step' && !waiting && atEnd()) {
        // Asking to go further down at the end is reading the last page: stops once it is.
        goOn = autoScrollBy(1);
      } else {
        const next = tickClock(clock, { elapsedMs, paused: waiting, seconds });
        clock = next.clock;
        if (next.fire) goOn = advance();
        setLeft(clockSeconds(clock));
      }

      if (goOn) frame = window.requestAnimationFrame(tick);
      else setStartedIn(null);
    };

    // The time a hidden tab spent is not counted.
    const forget = (): void => {
      last = null;
    };
    document.addEventListener('visibilitychange', forget);
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', forget);
    };
  }, [running]);

  useWakeLock(running && visible);
  useScrollByHand(running && kind === 'turn', stop);

  return { running, secondsLeft: running && kind !== 'continuous' ? left : null, start, stop };
}
