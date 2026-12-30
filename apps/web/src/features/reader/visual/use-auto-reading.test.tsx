import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoReading, type AutoReadingOptions } from './use-auto-reading';

/** Frames are run by hand, 100 ms apart. */
let now = 0;
let nextId = 1;
const frames = new Map<number, FrameRequestCallback>();

function run(ms: number): void {
  for (let passed = 0; passed < ms; passed += 100) {
    now += 100;
    const due = [...frames.values()];
    frames.clear();
    act(() => due.forEach((frame) => frame(now)));
  }
}

/** The first frame only marks the time. */
function begin(start: () => void): void {
  act(start);
  run(100);
}

function setHidden(hidden: boolean): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}

interface FakeLock {
  release: ReturnType<typeof vi.fn<() => Promise<void>>>;
}
let locks: FakeLock[];
let request: ReturnType<typeof vi.fn<(type: string) => Promise<FakeLock>>>;

beforeEach(() => {
  now = 0;
  frames.clear();
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
    frames.set(nextId, frame);
    return nextId++;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void frames.delete(id));
  locks = [];
  request = vi.fn(async () => {
    const lock = { release: vi.fn(async () => undefined) };
    locks.push(lock);
    return lock;
  });
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
});

afterEach(() => {
  cleanup();
  setHidden(false);
  delete (navigator as { wakeLock?: unknown }).wakeLock;
  vi.restoreAllMocks();
});

function options(overrides: Partial<AutoReadingOptions> = {}): AutoReadingOptions {
  return {
    mode: 'single',
    kind: 'turn',
    finished: false,
    seconds: 3,
    speed: 100,
    paused: false,
    isReady: () => true,
    advance: vi.fn(() => true),
    atEnd: () => false,
    autoScrollBy: vi.fn(() => true),
    ...overrides,
  };
}

function setup(initial: AutoReadingOptions) {
  return renderHook((props: AutoReadingOptions) => useAutoReading(props), {
    initialProps: initial,
  });
}

describe('useAutoReading: start and stop', () => {
  it('runs no frame and keeps no lock until it is started', () => {
    const { result } = setup(options());
    expect(result.current).toMatchObject({ running: false, secondsLeft: null });
    expect(frames.size).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });

  it('advances every `seconds` with the countdown, one loop only, until stopped', () => {
    const props = options();
    const { result } = setup(props);
    begin(result.current.start);
    expect(result.current).toMatchObject({ running: true, secondsLeft: 3 });
    expect(frames.size).toBe(1);

    run(1_100);
    expect(result.current.secondsLeft).toBe(2);
    run(1_800);
    expect(props.advance).not.toHaveBeenCalled();
    run(200);
    expect(props.advance).toHaveBeenCalledTimes(1);
    expect(result.current.secondsLeft).toBe(3);
    run(3_100);
    expect(props.advance).toHaveBeenCalledTimes(2);

    act(() => result.current.stop());
    expect(result.current).toMatchObject({ running: false, secondsLeft: null });
    expect(frames.size).toBe(0);
  });

  it('stops when there is nothing further, and when the views say it is over', () => {
    const props = options({ advance: vi.fn(() => false) });
    const { result, rerender } = setup(props);
    begin(result.current.start);
    run(3_200);
    expect(result.current.running).toBe(false);
    expect(frames.size).toBe(0);

    rerender(options());
    begin(result.current.start);
    rerender(options({ finished: true }));
    expect(result.current.running).toBe(false);
    // It does not come back by itself.
    rerender(options());
    expect(result.current.running).toBe(false);
  });

  it('stops when the mode changes and stays stopped on the way back', () => {
    const { result, rerender } = setup(options());
    begin(result.current.start);
    rerender(options({ mode: 'longStrip', kind: 'continuous' }));
    expect(result.current.running).toBe(false);
    rerender(options());
    expect(result.current.running).toBe(false);
  });

  it('leaves no frame and no lock after unmount', async () => {
    const { result, unmount } = setup(options());
    begin(result.current.start);
    await act(async () => Promise.resolve());
    unmount();
    expect(frames.size).toBe(0);
    expect(locks).toHaveLength(1);
    expect(locks[0]!.release).toHaveBeenCalledTimes(1);
  });
});

describe('useAutoReading: pauses', () => {
  it.each([
    ['a panel is open', { paused: true }],
    ['the page is not ready', { isReady: () => false }],
  ])('counts no time while %s, and goes on after', (_name, pause) => {
    const advance = vi.fn(() => true);
    const { result, rerender } = setup(options({ advance }));
    begin(result.current.start);
    run(2_000);
    rerender(options({ advance, ...pause }));
    run(20_000);
    expect(result.current).toMatchObject({ running: true, secondsLeft: 1 });
    expect(advance).not.toHaveBeenCalled();
    rerender(options({ advance }));
    run(1_000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it('counts no time while the tab is hidden, also with no frame in between', () => {
    const props = options();
    const { result } = setup(props);
    begin(result.current.start);
    run(2_000);
    setHidden(true);
    run(10_000);
    // A browser gives no frames to a hidden tab: the time jumps.
    now += 60_000;
    setHidden(false);
    run(100);
    expect(result.current.secondsLeft).toBe(1);
    expect(props.advance).not.toHaveBeenCalled();
    run(1_100);
    expect(props.advance).toHaveBeenCalledTimes(1);
  });
});

describe('useAutoReading: the strip', () => {
  it('scrolls `speed` px a second in whole pixels, with no countdown', () => {
    const scrolled: number[] = [];
    const props = options({
      mode: 'longStrip',
      kind: 'continuous',
      speed: 25,
      autoScrollBy: (pixels) => scrolled.push(pixels) > 0,
    });
    const { result } = setup(props);
    begin(result.current.start);
    run(4_000);
    expect(scrolled.every((pixels) => Number.isInteger(pixels) && pixels > 0)).toBe(true);
    expect(scrolled.reduce((sum, pixels) => sum + pixels, 0)).toBeGreaterThanOrEqual(99);
    expect(scrolled.reduce((sum, pixels) => sum + pixels, 0)).toBeLessThanOrEqual(100);
    expect(result.current).toMatchObject({ running: true, secondsLeft: null });
  });

  it('stops when the strip says there is nothing further, and not before', () => {
    let goOn = true;
    const props = options({ mode: 'longStrip', kind: 'continuous', autoScrollBy: () => goOn });
    const { result } = setup(props);
    begin(result.current.start);
    run(5_000);
    expect(result.current.running).toBe(true);
    goOn = false;
    run(100);
    expect(result.current.running).toBe(false);
  });

  it('by step, waits at the end for the last page and stops once it is read', () => {
    let atEnd = false;
    let lastPageLoading = true;
    const props = options({
      mode: 'longStrip',
      kind: 'step',
      atEnd: () => atEnd,
      autoScrollBy: vi.fn(() => lastPageLoading),
    });
    const { result } = setup(props);
    begin(result.current.start);
    run(3_100);
    expect(props.advance).toHaveBeenCalledTimes(1);
    expect(props.autoScrollBy).not.toHaveBeenCalled();

    atEnd = true;
    run(10_000);
    expect(result.current.running).toBe(true);
    expect(props.advance).toHaveBeenCalledTimes(1);
    lastPageLoading = false;
    run(100);
    expect(result.current.running).toBe(false);
  });
});

describe('useAutoReading: screen awake', () => {
  it('asks while running, lets go in a hidden tab and asks again on the way back', async () => {
    const { result } = setup(options());
    begin(result.current.start);
    await act(async () => Promise.resolve());
    expect(request).toHaveBeenCalledWith('screen');

    setHidden(true);
    expect(locks[0]!.release).toHaveBeenCalledTimes(1);
    setHidden(false);
    await act(async () => Promise.resolve());
    expect(request).toHaveBeenCalledTimes(2);

    act(() => result.current.stop());
    expect(locks[1]!.release).toHaveBeenCalledTimes(1);
  });

  it('releases a lock that arrives after the stop', async () => {
    let grant: (lock: FakeLock) => void = () => undefined;
    request.mockImplementation(() => new Promise<FakeLock>((resolve) => (grant = resolve)));
    const { result } = setup(options());
    begin(result.current.start);
    act(() => result.current.stop());
    const lock = { release: vi.fn(async () => undefined) };
    await act(async () => grant(lock));
    expect(lock.release).toHaveBeenCalledTimes(1);
  });

  it('keeps reading in silence when the lock is refused or does not exist', async () => {
    request.mockRejectedValue(new Error('refused'));
    const error = vi.spyOn(console, 'error');
    const { result } = setup(options());
    begin(result.current.start);
    await act(async () => Promise.resolve());
    expect(result.current.running).toBe(true);
    act(() => result.current.stop());

    delete (navigator as { wakeLock?: unknown }).wakeLock;
    begin(result.current.start);
    expect(result.current.running).toBe(true);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('useAutoReading: scrolling by hand in the paged views', () => {
  function tall(height: number): void {
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: height,
    });
  }

  afterEach(() => tall(0));

  const pointer = (type: string, init: MouseEventInit & { pointerType?: string }): void => {
    const event = new MouseEvent(type, { bubbles: true, ...init });
    Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'mouse' });
    act(() => void document.body.dispatchEvent(event));
  };

  it.each([
    ['the wheel', () => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }))],
    [
      'an arrow',
      () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })),
    ],
    [
      'a middle click',
      () =>
        void document.body.dispatchEvent(
          new MouseEvent('pointerdown', { bubbles: true, button: 1 }),
        ),
    ],
  ])('stops on %s when the page can scroll', (_name, scroll) => {
    tall(2_000);
    const { result } = setup(options());
    begin(result.current.start);
    act(scroll);
    expect(result.current.running).toBe(false);
  });

  it('keeps going when the page fits, and with Ctrl + wheel, which zooms', () => {
    const { result } = setup(options());
    begin(result.current.start);
    act(() => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 })));
    tall(2_000);
    act(() => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true })));
    expect(result.current.running).toBe(true);
  });

  it('stops on a finger that drags, not on one that taps', () => {
    tall(2_000);
    const { result } = setup(options());
    begin(result.current.start);
    const touch = (type: string, y: number): void => {
      const event = new Event(type, { bubbles: true });
      Object.defineProperty(event, 'touches', { value: [{ clientX: 0, clientY: y }] });
      act(() => void document.body.dispatchEvent(event));
    };
    touch('touchstart', 100);
    touch('touchmove', 103);
    expect(result.current.running).toBe(true);
    touch('touchmove', 140);
    expect(result.current.running).toBe(false);
  });

  it('does not stop on the drag of a mouse that moves no page', () => {
    tall(2_000);
    const { result } = setup(options());
    begin(result.current.start);
    pointer('pointerdown', { button: 0, clientX: 0, clientY: 0 });
    pointer('pointermove', { buttons: 1, clientX: 80, clientY: 0 });
    expect(result.current.running).toBe(true);
  });

  it('leaves the strip to say for itself', () => {
    tall(2_000);
    const { result } = setup(options({ mode: 'longStrip', kind: 'continuous' }));
    begin(result.current.start);
    act(() => void window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 })));
    expect(result.current.running).toBe(true);
  });
});
