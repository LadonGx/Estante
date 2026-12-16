import { describe, expect, expectTypeOf, it } from 'vitest';
import { appSettingsSchema, newId, type AppSettings, type ThemeName } from '../index';

function makeValidAppSettings(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    theme: 'matte',
    sidebar: true,
    gridDensity: 'comfortable',
    showContinueReading: true,
    ...overrides,
  };
}

describe('appSettingsSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<AppSettings['theme']>().toEqualTypeOf<ThemeName>();
    expectTypeOf<AppSettings['sidebar']>().toEqualTypeOf<boolean>();
    expectTypeOf<AppSettings['gridDensity']>().toEqualTypeOf<'comfortable' | 'compact' | 'list'>();
    expectTypeOf<AppSettings['showContinueReading']>().toEqualTypeOf<boolean>();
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
});
