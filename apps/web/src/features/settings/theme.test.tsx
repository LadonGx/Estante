import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTheme } from './theme';

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useTheme', () => {
  it('defaults to matte when nothing is stored', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
  });

  it('reads the initial value from storage', () => {
    window.localStorage.setItem('estante:theme', 'light');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('falls back to matte for an invalid stored value', () => {
    window.localStorage.setItem('estante:theme', 'neon');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
  });

  it('setTheme updates the html attribute and localStorage', () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('oled'));
    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(window.localStorage.getItem('estante:theme')).toBe('oled');
  });

  it('keeps two consumers in sync', () => {
    const first = renderHook(() => useTheme());
    const second = renderHook(() => useTheme());
    act(() => first.result.current.setTheme('light'));
    expect(first.result.current.theme).toBe('light');
    expect(second.result.current.theme).toBe('light');
  });

  it('does not crash when localStorage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });

    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('matte');

    act(() => result.current.setTheme('oled'));
    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');

    // Storage works again: a successful write replaces the in-memory fallback.
    vi.restoreAllMocks();
    act(() => result.current.setTheme('matte'));
    expect(result.current.theme).toBe('matte');
    expect(window.localStorage.getItem('estante:theme')).toBe('matte');
  });
});
