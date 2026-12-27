import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';
import { ToastProvider } from '../../ui';
import { useSidebarSetting } from './sidebar-setting';

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useSidebarSetting', () => {
  it('defaults to false', () => {
    const { result } = renderHook(() => useSidebarSetting(), { wrapper: ToastProvider });
    expect(result.current.sidebar).toBe(false);
  });

  it('reads the stored value from Dexie', async () => {
    await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      theme: 'matte',
      sidebar: true,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });

    const { result } = renderHook(() => useSidebarSetting(), { wrapper: ToastProvider });
    await waitFor(() => expect(result.current.sidebar).toBe(true));
  });

  it('persists changes to Dexie and keeps consumers in sync', async () => {
    const first = renderHook(() => useSidebarSetting(), { wrapper: ToastProvider });
    const second = renderHook(() => useSidebarSetting(), { wrapper: ToastProvider });

    act(() => first.result.current.setSidebar(true));
    await waitFor(() => expect(second.result.current.sidebar).toBe(true));
    expect(first.result.current.sidebar).toBe(true);
    expect((await appSettingsRepo.get())?.sidebar).toBe(true);

    act(() => first.result.current.setSidebar(false));
    await waitFor(() => expect(second.result.current.sidebar).toBe(false));
    expect((await appSettingsRepo.get())?.sidebar).toBe(false);
  });

  it('shows a retryable error toast when saving fails and persists on retry', async () => {
    const updateSpy = vi
      .spyOn(appSettingsRepo, 'update')
      .mockRejectedValueOnce(new Error('disk error'));

    const { result } = renderHook(() => useSidebarSetting(), { wrapper: ToastProvider });
    act(() => result.current.setSidebar(true));

    expect(await screen.findByText(FEEDBACK_LABELS.sidebarFailed)).toBeInTheDocument();
    expect(result.current.sidebar).toBe(false);

    updateSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));

    await waitFor(() => expect(result.current.sidebar).toBe(true));
    expect((await appSettingsRepo.get())?.sidebar).toBe(true);
    expect(screen.queryByText(FEEDBACK_LABELS.sidebarFailed)).not.toBeInTheDocument();
  });
});
