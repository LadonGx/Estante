import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  appSettingsSchema,
  DEFAULT_APP_SETTINGS,
  librarySortSchema,
  newId,
  type AppSettings,
  type LibrarySort,
  type ThemeName,
} from '../index';

function makeValidAppSettings(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    ...DEFAULT_APP_SETTINGS,
    sidebar: true,
    ...overrides,
  };
}

describe('appSettingsSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<AppSettings['theme']>().toEqualTypeOf<ThemeName>();
    expectTypeOf<AppSettings['sidebar']>().toEqualTypeOf<boolean>();
    expectTypeOf<AppSettings['gridDensity']>().toEqualTypeOf<'comfortable' | 'compact' | 'list'>();
    expectTypeOf<AppSettings['showContinueReading']>().toEqualTypeOf<boolean>();
    expectTypeOf<AppSettings['librarySort']>().toEqualTypeOf<LibrarySort>();
    expectTypeOf<LibrarySort>().toEqualTypeOf<'title' | 'lastRead' | 'added'>();
  });

  it('defaults librarySort to title when the field is missing', () => {
    const record = makeValidAppSettings();
    delete record['librarySort'];
    const result = appSettingsSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.librarySort).toBe('title');
    }
  });

  it('accepts every library sort and rejects an unknown one', () => {
    for (const librarySort of ['title', 'lastRead', 'added']) {
      expect(librarySortSchema.safeParse(librarySort).success).toBe(true);
      expect(appSettingsSchema.safeParse(makeValidAppSettings({ librarySort })).success).toBe(true);
    }
    for (const librarySort of ['recent', 'author', '', null, 1]) {
      expect(appSettingsSchema.safeParse(makeValidAppSettings({ librarySort })).success).toBe(
        false,
      );
    }
  });

  it('accepts a valid settings row', () => {
    const record = makeValidAppSettings();
    const result = appSettingsSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('accepts every theme and grid density', () => {
    for (const theme of ['matte', 'oled', 'light']) {
      for (const gridDensity of ['comfortable', 'compact', 'list']) {
        expect(
          appSettingsSchema.safeParse(makeValidAppSettings({ theme, gridDensity })).success,
        ).toBe(true);
      }
    }
  });

  it('rejects an unknown theme', () => {
    for (const theme of ['dark', 'paper', '', null]) {
      expect(appSettingsSchema.safeParse(makeValidAppSettings({ theme })).success).toBe(false);
    }
  });

  it('rejects an unknown gridDensity', () => {
    for (const gridDensity of ['dense', 'grid', '', null]) {
      expect(appSettingsSchema.safeParse(makeValidAppSettings({ gridDensity })).success).toBe(
        false,
      );
    }
  });

  it('rejects non-boolean flags', () => {
    for (const sidebar of ['true', 1, null, undefined]) {
      expect(appSettingsSchema.safeParse(makeValidAppSettings({ sidebar })).success).toBe(false);
    }
    for (const showContinueReading of ['false', 0, null, undefined]) {
      expect(
        appSettingsSchema.safeParse(makeValidAppSettings({ showContinueReading })).success,
      ).toBe(false);
    }
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidAppSettings();
    delete record['updatedAt'];
    expect(appSettingsSchema.safeParse(record).success).toBe(false);
  });

  it.each([
    ['metadataLanguage', ['pt-BR', 'en']],
    ['organizeByFileName', [true, false]],
    ['progressBar', ['left', 'top', 'right', 'bottom', 'hidden']],
    ['defaultComicKind', ['comic', 'manga']],
  ])('requires %s and accepts only its values', (field, values) => {
    const accepts = (value: unknown): boolean =>
      appSettingsSchema.safeParse(makeValidAppSettings({ [field]: value })).success;
    for (const value of values) expect(accepts(value)).toBe(true);
    for (const value of ['other', '', 'true', 1, null, undefined]) {
      expect(accepts(value)).toBe(false);
    }
  });
});
