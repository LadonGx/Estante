import { StrictMode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDelayedLoading } from './use-delayed-loading';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(strict: boolean) {
  const seen: boolean[] = [];
  const hook = renderHook(
    (isLoading: boolean) => {
      const visible = useDelayedLoading(isLoading);
      seen.push(visible);
      return visible;
    },
    { initialProps: true, wrapper: strict ? StrictMode : undefined },
  );
  return { ...hook, seen };
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** A second of loading, split where the hook arms its next timer (effects run between acts). */
function loadForOneSecond(): void {
  wait(200);
  wait(300);
  wait(500);
}

describe.each([false, true])('useDelayedLoading (StrictMode: %s)', (strict) => {
  it('never shows a 100 ms load', () => {
    const { seen, rerender } = setup(strict);

    wait(100);
    rerender(false);
    wait(1000);

    expect(seen).not.toContain(true);
  });

  it('shows a 250 ms load after 200 ms and keeps it for 300 ms', () => {
    const { result, seen, rerender } = setup(strict);

    wait(199);
    expect(result.current).toBe(false);
    wait(1);
    expect(result.current).toBe(true);

    wait(50);
    const loadEndedAt = seen.length;
    rerender(false);
    // No render between the end of the load and the end of the minimum says false.
    expect(seen.slice(loadEndedAt)).not.toContain(false);

    wait(249);
    expect(result.current).toBe(true);
    wait(1);
    expect(result.current).toBe(false);
  });

  it('hides a 1 s load as soon as it ends', () => {
    const { result, seen, rerender } = setup(strict);
    loadForOneSecond();
    const shownAt = seen.indexOf(true);
    expect(seen.slice(shownAt)).not.toContain(false);

    rerender(false);

    expect(result.current).toBe(false);
  });

  it('waits the delay again on a reload', () => {
    const { result, rerender } = setup(strict);
    loadForOneSecond();
    rerender(false);

    rerender(true);
    expect(result.current).toBe(false);
    wait(199);
    expect(result.current).toBe(false);
    wait(1);
    expect(result.current).toBe(true);
    wait(100);
    rerender(false);
    wait(199);
    expect(result.current).toBe(true);
    wait(1);
    expect(result.current).toBe(false);
  });

  it('stays visible when loading starts again inside the minimum time', () => {
    const { result, rerender } = setup(strict);
    wait(250);
    rerender(false);
    rerender(true);

    wait(1000);
    expect(result.current).toBe(true);
  });

  it('leaves no timer behind on unmount', () => {
    for (const elapsed of [100, 250]) {
      const { unmount } = setup(strict);
      wait(elapsed);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    }
  });
});
