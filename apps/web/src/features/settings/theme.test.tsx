import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';
import { THEME_MIRROR_KEY, writeThemeMirror } from '../../data/theme-mirror';
import { ToastProvider } from '../../ui';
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
    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
  });

  it('uses the localStorage mirror while the first query is pending', () => {
    window.localStorage.setItem('estante:theme', 'light');
    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('falls back to matte for an invalid mirror value', () => {
    window.localStorage.setItem('estante:theme', 'neon');
    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
  });

  it('reads the stored theme from Dexie', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'oled',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    window.localStorage.removeItem('estante:theme');

    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    await waitFor(() => expect(result.current.theme).toBe('oled'));
    expect(document.documentElement.dataset.theme).toBe('oled');
  });

  it('setTheme applies the attribute at once, then persists to Dexie and the mirror', async () => {
    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    act(() => result.current.setTheme('oled'));

    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');

    await waitFor(() => expect(window.localStorage.getItem('estante:theme')).toBe('oled'));
    expect(await storedTheme()).toBe('oled');
    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');
  });

  it('keeps two consumers in sync', async () => {
    const first = renderHook(() => useTheme(), { wrapper: ToastProvider });
    const second = renderHook(() => useTheme(), { wrapper: ToastProvider });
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

    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    expect(result.current.theme).toBe('matte');

    act(() => result.current.setTheme('oled'));
    expect(result.current.theme).toBe('oled');
    expect(document.documentElement.dataset.theme).toBe('oled');

    // Dexie still holds the value even though the mirror could not be written.
    await waitFor(async () => expect(await storedTheme()).toBe('oled'));
  });

  it('reverts attribute, control and theme-mirror on failure, retries, and dismisses stale error when a new theme saves', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });

    const updateSpy = vi.spyOn(appSettingsRepo, 'update').mockImplementationOnce(async () => {
      // Simulate the mirror having been written before the write fails.
      writeThemeMirror('oled');
      throw new DOMException('full', 'QuotaExceededError');
    });

    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    await waitFor(() => expect(result.current.theme).toBe('matte'));

    act(() => result.current.setTheme('oled'));

    expect(await screen.findByText(FEEDBACK_LABELS.themeFailed)).toBeInTheDocument();
    expect(screen.getByText(FEEDBACK_LABELS.noSpace)).toBeInTheDocument();
    expect(result.current.theme).toBe('matte');
    expect(document.documentElement.dataset.theme).toBe('matte');
    expect(window.localStorage.getItem(THEME_MIRROR_KEY)).toBe('matte');

    // Picking a newer theme that succeeds dismisses the outdated error toast.
    updateSpy.mockRestore();
    act(() => result.current.setTheme('light'));

    await waitFor(() => expect(window.localStorage.getItem(THEME_MIRROR_KEY)).toBe('light'));
    expect(await storedTheme()).toBe('light');
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(screen.queryByText(FEEDBACK_LABELS.themeFailed)).not.toBeInTheDocument();

    // Failing again and clicking Retry persists the failed choice.
    const secondSpy = vi
      .spyOn(appSettingsRepo, 'update')
      .mockRejectedValueOnce(new Error('write failed'));
    act(() => result.current.setTheme('oled'));
    expect(await screen.findByText(FEEDBACK_LABELS.themeFailed)).toBeInTheDocument();
    expect(result.current.theme).toBe('light');
    expect(document.documentElement.dataset.theme).toBe('light');

    secondSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => expect(await storedTheme()).toBe('oled'));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(window.localStorage.getItem(THEME_MIRROR_KEY)).toBe('oled');
    expect(screen.queryByText(FEEDBACK_LABELS.themeFailed)).not.toBeInTheDocument();
  });

  it('goes back to the theme in the database when an earlier choice was saved meanwhile', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });
    const { result } = renderHook(() => useTheme(), { wrapper: ToastProvider });
    await waitFor(() => expect(result.current.theme).toBe('matte'));

    const save = appSettingsRepo.update.bind(appSettingsRepo);
    let light: Promise<unknown> = Promise.resolve();
    vi.spyOn(appSettingsRepo, 'update')
      .mockImplementationOnce((patch) => {
        const saved = save(patch);
        light = saved;
        return saved;
      })
      .mockImplementationOnce(async () => {
        await light;
        throw new Error('write failed');
      });
    act(() => {
      result.current.setTheme('light');
      result.current.setTheme('oled');
    });

    expect(await screen.findByText(FEEDBACK_LABELS.themeFailed)).toBeInTheDocument();
    await waitFor(() => expect(result.current.theme).toBe('light'));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(window.localStorage.getItem(THEME_MIRROR_KEY)).toBe('light');
  });

  it('retries theme save even after the hook unmounts', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });

    const spy = vi.spyOn(appSettingsRepo, 'update').mockRejectedValueOnce(new Error('fail'));
    let setThemeFn: ((theme: 'matte' | 'oled' | 'light') => void) | null = null;
    function Consumer(): null {
      const { setTheme } = useTheme();
      setThemeFn = setTheme;
      return null;
    }

    const { rerender } = render(
      <ToastProvider>
        <Consumer />
      </ToastProvider>,
    );
    await waitFor(() => expect(setThemeFn).not.toBeNull());

    act(() => setThemeFn!('oled'));
    expect(await screen.findByText(FEEDBACK_LABELS.themeFailed)).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('matte');

    // Unmount Consumer while ToastProvider stays mounted.
    rerender(
      <ToastProvider>
        <div />
      </ToastProvider>,
    );

    spy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(async () => expect(await storedTheme()).toBe('oled'));
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(window.localStorage.getItem(THEME_MIRROR_KEY)).toBe('oled');
    expect(screen.queryByText(FEEDBACK_LABELS.themeFailed)).not.toBeInTheDocument();
  });
});
