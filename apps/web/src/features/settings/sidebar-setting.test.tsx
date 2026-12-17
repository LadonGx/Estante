import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../../data/db';
import { appSettingsRepo } from '../../data/repos/app-settings-repo';
import { useSidebarSetting } from './sidebar-setting';

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
});

describe('useSidebarSetting', () => {
  it('defaults to false', () => {
    const { result } = renderHook(() => useSidebarSetting());
    expect(result.current.sidebar).toBe(false);
  });

  it('reads the stored value from Dexie', async () => {
    await appSettingsRepo.createIfMissing({
      theme: 'matte',
      sidebar: true,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
    });

    const { result } = renderHook(() => useSidebarSetting());
    await waitFor(() => expect(result.current.sidebar).toBe(true));
  });

  it('persists changes to Dexie and keeps consumers in sync', async () => {
    const first = renderHook(() => useSidebarSetting());
    const second = renderHook(() => useSidebarSetting());

    act(() => first.result.current.setSidebar(true));
    await waitFor(() => expect(second.result.current.sidebar).toBe(true));
    expect(first.result.current.sidebar).toBe(true);
    expect((await appSettingsRepo.get())?.sidebar).toBe(true);

    act(() => first.result.current.setSidebar(false));
    await waitFor(() => expect(second.result.current.sidebar).toBe(false));
    expect((await appSettingsRepo.get())?.sidebar).toBe(false);
  });
});
