import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useSidebarSetting } from './sidebar-setting';

beforeEach(() => {
  window.localStorage.clear();
});

describe('useSidebarSetting', () => {
  it('defaults to false', () => {
    const { result } = renderHook(() => useSidebarSetting());
    expect(result.current.sidebar).toBe(false);
  });

  it('falls back to false for an invalid stored value', () => {
    window.localStorage.setItem('estante:sidebar', 'maybe');
    const { result } = renderHook(() => useSidebarSetting());
    expect(result.current.sidebar).toBe(false);
  });

  it('reads the stored value', () => {
    window.localStorage.setItem('estante:sidebar', 'true');
    const { result } = renderHook(() => useSidebarSetting());
    expect(result.current.sidebar).toBe(true);
  });

  it('persists changes and keeps consumers in sync', () => {
    const first = renderHook(() => useSidebarSetting());
    const second = renderHook(() => useSidebarSetting());

    act(() => first.result.current.setSidebar(true));
    expect(window.localStorage.getItem('estante:sidebar')).toBe('true');
    expect(second.result.current.sidebar).toBe(true);

    act(() => first.result.current.setSidebar(false));
    expect(window.localStorage.getItem('estante:sidebar')).toBe('false');
    expect(second.result.current.sidebar).toBe(false);
  });
});
