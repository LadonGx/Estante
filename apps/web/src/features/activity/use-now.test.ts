import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './use-now';

const TICK_MS = 60_000;
const START = new Date('2026-12-18T15:00:00Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useNow', () => {
  it('returns the current time on first render', () => {
    const { result } = renderHook(() => useNow());

    expect(result.current.toISOString()).toBe(START.toISOString());
  });

  it('replaces the Date every 60 s', () => {
    const { result } = renderHook(() => useNow());
    const first = result.current;

    advance(TICK_MS - 1);
    expect(result.current).toBe(first);

    advance(1);
    expect(result.current).not.toBe(first);
    expect(result.current.getTime()).toBe(first.getTime() + TICK_MS);

    advance(TICK_MS);
    expect(result.current.getTime()).toBe(first.getTime() + 2 * TICK_MS);
  });

  it('runs a single 60 s interval and clears it on unmount', () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const { unmount } = renderHook(() => useNow());

    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), TICK_MS);
    const intervalId: unknown = setIntervalSpy.mock.results[0]?.value;

    unmount();

    expect(clearIntervalSpy).toHaveBeenCalledTimes(1);
    expect(clearIntervalSpy).toHaveBeenCalledWith(intervalId);
  });

  it('does not tick after unmount', () => {
    const { result, unmount } = renderHook(() => useNow());
    const first = result.current;

    unmount();
    advance(5 * TICK_MS);

    expect(result.current).toBe(first);
  });
});
