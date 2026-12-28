import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_QUERY, SHEET_QUERY, useMediaQuery } from './use-media-query';

interface FakeMediaQueryList {
  matches: boolean;
  media: string;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  setMatches: (next: boolean) => void;
}

function stubMatchMedia(initial: Record<string, boolean> = {}) {
  const lists = new Map<string, FakeMediaQueryList>();

  function getList(query: string): FakeMediaQueryList {
    let list = lists.get(query);
    if (!list) {
      const listeners = new Set<() => void>();
      list = {
        matches: initial[query] ?? false,
        media: query,
        addEventListener: vi.fn((event: string, listener: () => void) => {
          if (event === 'change') listeners.add(listener);
        }),
        removeEventListener: vi.fn((event: string, listener: () => void) => {
          if (event === 'change') listeners.delete(listener);
        }),
        setMatches(next: boolean) {
          this.matches = next;
          for (const listener of [...listeners]) {
            listener();
          }
        },
      };
      lists.set(query, list);
    }
    return list;
  }

  const matchMedia = vi.fn((query: string) => getList(query));
  vi.stubGlobal('matchMedia', matchMedia);
  return { matchMedia, getList };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useMediaQuery', () => {
  it('shares a single matchMedia listener across many subscribers and removes it with the last one', () => {
    const { getList } = stubMatchMedia({ [SHEET_QUERY]: false });
    const hooks = Array.from({ length: 20 }, () => renderHook(() => useMediaQuery(SHEET_QUERY)));

    const list = getList(SHEET_QUERY);
    expect(list.addEventListener).toHaveBeenCalledTimes(1);
    expect(list.removeEventListener).not.toHaveBeenCalled();
    for (const hook of hooks) {
      expect(hook.result.current).toBe(false);
    }

    act(() => {
      list.setMatches(true);
    });
    for (const hook of hooks) {
      expect(hook.result.current).toBe(true);
    }

    for (let i = 0; i < hooks.length - 1; i += 1) {
      hooks[i]!.unmount();
    }
    expect(list.removeEventListener).not.toHaveBeenCalled();

    const registeredListener = list.addEventListener.mock.calls[0]?.[1];
    hooks[hooks.length - 1]!.unmount();
    expect(list.removeEventListener).toHaveBeenCalledTimes(1);
    expect(list.removeEventListener).toHaveBeenCalledWith('change', registeredListener);

    // A later subscriber attaches a fresh listener cleanly.
    const next = renderHook(() => useMediaQuery(SHEET_QUERY));
    expect(list.addEventListener).toHaveBeenCalledTimes(2);
    expect(next.result.current).toBe(true);
    next.unmount();
    expect(list.removeEventListener).toHaveBeenCalledTimes(2);
  });

  it('keeps separate shared listeners per query string', () => {
    const { getList } = stubMatchMedia({ [DESKTOP_QUERY]: true, [SHEET_QUERY]: false });

    const desktopA = renderHook(() => useMediaQuery(DESKTOP_QUERY));
    const desktopB = renderHook(() => useMediaQuery(DESKTOP_QUERY));
    const sheetA = renderHook(() => useMediaQuery(SHEET_QUERY));
    const sheetB = renderHook(() => useMediaQuery(SHEET_QUERY));

    const desktopList = getList(DESKTOP_QUERY);
    const sheetList = getList(SHEET_QUERY);
    expect(desktopList.addEventListener).toHaveBeenCalledTimes(1);
    expect(sheetList.addEventListener).toHaveBeenCalledTimes(1);

    act(() => {
      sheetList.setMatches(true);
    });
    expect(desktopA.result.current).toBe(true);
    expect(desktopB.result.current).toBe(true);
    expect(sheetA.result.current).toBe(true);
    expect(sheetB.result.current).toBe(true);

    sheetA.unmount();
    sheetB.unmount();
    expect(sheetList.removeEventListener).toHaveBeenCalledTimes(1);
    expect(desktopList.removeEventListener).not.toHaveBeenCalled();

    desktopA.unmount();
    desktopB.unmount();
    expect(desktopList.removeEventListener).toHaveBeenCalledTimes(1);
  });
});
