import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';
import { useTheme } from './theme';

beforeEach(async () => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  await resetDbForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function storedTheme(): Promise<string | undefined> {
  return (await appSettingsRepo.get())?.theme;
}

describe('useTheme', () => {
  it('defaults to matte when nothing is stored', () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
  });

  it('uses the localStorage mirror while the first query is pending', () => {
    window.localStorage.setItem('estante:theme', 'light');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('falls back to matte for an invalid mirror value', () => {
    window.localStorage.setItem('estante:theme', 'neon');
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
  });

  it('reads the stored theme from Dexie', async () => {
    await appSettingsRepo.createIfMissing({
      theme: 'oled',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    window.localStorage.removeItem('estante:theme');

    const { result } = renderHook(() => useTheme());
    await waitFor(() => expect(result.current.theme).toBe('oled'));
    expect(document.documentElement.dataset.theme).toBe('oled');
  });

  it('setTheme applies the attribute at once, then persists to Dexie and the mirror', async () => {
    const { result } = renderHook(() => useTheme());
    act(() => result.current.setTheme('oled'));

    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');

    await waitFor(() => expect(window.localStorage.getItem('estante:theme')).toBe('oled'));
    expect(await storedTheme()).toBe('oled');
    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');
  });

  it('keeps two consumers in sync', async () => {
    const first = renderHook(() => useTheme());
    const second = renderHook(() => useTheme());
    act(() => first.result.current.setTheme('light'));

    await waitFor(() => expect(second.result.current.theme).toBe('light'));
    expect(first.result.current.theme).toBe('light');
  });

  it('does not crash when localStorage is unavailable', async () => {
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

    // Dexie still holds the value even though the mirror could not be written.
    await waitFor(async () => expect(await storedTheme()).toBe('oled'));
  });
});
