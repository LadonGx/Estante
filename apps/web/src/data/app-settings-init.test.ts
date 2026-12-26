import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initAppSettings } from './app-settings-init';
import { db, resetDbForTests } from './db';
import { appSettingsRepo } from './repos/app-settings-repo';
import { seedVersion1, v1AppSettings } from './repos/version1-fixtures';

beforeEach(async () => {
  window.localStorage.clear();
  await resetDbForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('initAppSettings', () => {
  it('creates the defaults when there is nothing to migrate', async () => {
    await initAppSettings();
    const settings = await appSettingsRepo.get();
    expect(settings).toMatchObject({
      theme: 'matte',
      sidebar: false,
      gridDensity: 'comfortable',
      showContinueReading: true,
      librarySort: 'title',
      deletedAt: null,
      ownerId: null,
    });
    expect(window.localStorage.getItem('estante:theme')).toBe('matte');
  });

  it('backfills librarySort on a row created before feature 05, keeping the other values', async () => {
    const legacyRow = v1AppSettings({
      createdAt: '2026-01-01T00:00:00.000Z',
      theme: 'oled',
      sidebar: true,
      gridDensity: 'compact',
      showContinueReading: false,
    });
    delete legacyRow['librarySort'];
    // The backfill is part of the version 2 upgrade, so the row has to be a version 1 one.
    await db.delete();
    await seedVersion1({ appSettings: [legacyRow] });
    await db.open();

    await initAppSettings();

    const settings = await appSettingsRepo.get();
    expect(settings).toMatchObject({
      id: legacyRow.id,
      theme: 'oled',
      sidebar: true,
      gridDensity: 'compact',
      showContinueReading: false,
      librarySort: 'title',
    });
    expect(settings?.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(await db.appSettings.count()).toBe(1);
  });

  it('keeps a stored librarySort on later runs', async () => {
    await initAppSettings();
    await appSettingsRepo.update({ librarySort: 'lastRead' });

    await initAppSettings();

    expect((await appSettingsRepo.get())?.librarySort).toBe('lastRead');
  });

  it('migrates the legacy localStorage values once and removes the legacy sidebar key', async () => {
    window.localStorage.setItem('estante:theme', 'light');
    window.localStorage.setItem('estante:sidebar', 'true');

    await initAppSettings();

    expect(await appSettingsRepo.get()).toMatchObject({ theme: 'light', sidebar: true });
    expect(window.localStorage.getItem('estante:sidebar')).toBeNull();
    // The theme key stays: it is the pre-paint mirror.
    expect(window.localStorage.getItem('estante:theme')).toBe('light');
  });

  it('falls back to defaults for invalid legacy values', async () => {
    window.localStorage.setItem('estante:theme', 'neon');
    window.localStorage.setItem('estante:sidebar', 'maybe');

    await initAppSettings();

    expect(await appSettingsRepo.get()).toMatchObject({ theme: 'matte', sidebar: false });
    expect(window.localStorage.getItem('estante:sidebar')).toBeNull();
    expect(window.localStorage.getItem('estante:theme')).toBe('matte');
  });

  it('is idempotent: later runs never overwrite the stored settings', async () => {
    window.localStorage.setItem('estante:theme', 'light');
    await initAppSettings();
    const first = await appSettingsRepo.get();
    await appSettingsRepo.update({ theme: 'oled', sidebar: true });

    // A stale legacy value must not win over what is in Dexie.
    window.localStorage.setItem('estante:sidebar', 'false');
    await initAppSettings();
    await initAppSettings();

    expect(await db.appSettings.count()).toBe(1);
    expect(await appSettingsRepo.get()).toMatchObject({
      id: first?.id,
      theme: 'oled',
      sidebar: true,
    });
    expect(window.localStorage.getItem('estante:sidebar')).toBeNull();
  });

  it('creates a single row when called concurrently', async () => {
    await Promise.all([initAppSettings(), initAppSettings(), initAppSettings()]);
    expect(await db.appSettings.count()).toBe(1);
  });

  it('works when localStorage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('denied');
    });

    await expect(initAppSettings()).resolves.toBeUndefined();
    expect(await appSettingsRepo.get()).toMatchObject({ theme: 'matte', sidebar: false });
  });
});

describe('appSettingsRepo', () => {
  it('mirrors the theme to localStorage whenever it is written', async () => {
    await initAppSettings();
    window.localStorage.removeItem('estante:theme');

    await appSettingsRepo.update({ theme: 'oled' });
    expect(window.localStorage.getItem('estante:theme')).toBe('oled');

    await appSettingsRepo.update({ theme: 'light' });
    expect(window.localStorage.getItem('estante:theme')).toBe('light');
  });

  it('does not touch the mirror when the theme is not part of the patch', async () => {
    await initAppSettings();
    window.localStorage.setItem('estante:theme', 'oled');
    await appSettingsRepo.update({ sidebar: true });
    expect(window.localStorage.getItem('estante:theme')).toBe('oled');
  });

  it('ignores mirror write failures', async () => {
    await initAppSettings();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    await expect(appSettingsRepo.update({ theme: 'oled' })).resolves.toMatchObject({
      theme: 'oled',
    });
    expect((await appSettingsRepo.get())?.theme).toBe('oled');
  });

  it('rejects invalid values and throws when the row does not exist', async () => {
    await expect(appSettingsRepo.update({ sidebar: true })).rejects.toThrow();
    await initAppSettings();
    // @ts-expect-error invalid theme on purpose
    await expect(appSettingsRepo.update({ theme: 'neon' })).rejects.toThrow();
    expect((await appSettingsRepo.get())?.theme).toBe('matte');
  });

  it('moves updatedAt on every update', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
      await initAppSettings();
      vi.setSystemTime(new Date('2026-03-01T10:01:00.000Z'));
      await appSettingsRepo.update({ gridDensity: 'compact' });
      const settings = await appSettingsRepo.get();
      expect(settings?.updatedAt).toBe('2026-03-01T10:01:00.000Z');
      expect(settings?.createdAt).toBe('2026-03-01T10:00:00.000Z');
    } finally {
      vi.useRealTimers();
    }
  });
});
