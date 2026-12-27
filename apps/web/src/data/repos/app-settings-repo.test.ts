import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '@estante/shared';
import { db, resetDbForTests } from '../db';
import { appSettingsRepo, useAppSettings } from './app-settings-repo';

beforeEach(async () => {
  await resetDbForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Every value the hook returned, first render first. */
function watchSettings() {
  const seen: (boolean | null | undefined)[] = [];
  const view = renderHook(() => {
    const settings = useAppSettings();
    seen.push(settings === null || settings === undefined ? settings : settings.sidebar);
    return settings;
  });
  return { seen, ...view };
}

describe('useAppSettings', () => {
  it('has no value on the first render when nothing was read or written yet', async () => {
    const { seen, result } = watchSettings();
    expect(seen[0]).toBeUndefined();
    await waitFor(() => expect(result.current).toBeNull());
  });

  it('gives the settings in the first render of a later mount', async () => {
    await appSettingsRepo.createIfMissing({ ...DEFAULT_APP_SETTINGS, sidebar: true });
    const first = watchSettings();
    await waitFor(() => expect(first.result.current).toBeTruthy());
    first.unmount();

    expect(watchSettings().seen[0]).toBe(true);
  });

  it('gives a written value in the first render', async () => {
    await appSettingsRepo.createIfMissing({ ...DEFAULT_APP_SETTINGS, sidebar: false });
    await appSettingsRepo.update({ sidebar: true });

    expect(watchSettings().seen[0]).toBe(true);
  });

  it('does not show a write that failed', async () => {
    await appSettingsRepo.createIfMissing({ ...DEFAULT_APP_SETTINGS, sidebar: false });
    vi.spyOn(db.appSettings, 'put').mockRejectedValueOnce(new Error('quota'));

    await expect(appSettingsRepo.update({ sidebar: true })).rejects.toThrow('quota');

    const { seen, result } = watchSettings();
    expect(seen[0]).toBe(false);
    await waitFor(() => expect(result.current?.sidebar).toBe(false));
    expect(seen).not.toContain(true);
  });

  it('still follows a change made outside the repository', async () => {
    const row = await appSettingsRepo.createIfMissing({
      ...DEFAULT_APP_SETTINGS,
      sidebar: false,
    });
    const { result } = watchSettings();
    await waitFor(() => expect(result.current?.sidebar).toBe(false));

    await db.appSettings.put({ ...row, sidebar: true });

    await waitFor(() => expect(result.current?.sidebar).toBe(true));
    expect(watchSettings().seen[0]).toBe(true);
  });
});
