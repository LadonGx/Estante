import { describe, expect, expectTypeOf, it } from 'vitest';
import { newId, readerSettingsSchema, type ReadingDirection, type ReaderSettings } from '../index';

function makeValidReaderSettings(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    workId: newId(),
    visual: { mode: 'single', direction: null, background: 'default', fit: 'screen' },
    text: { theme: 'dark', font: 'serif', fontSize: 100, columnWidthCh: 66 },
    ...overrides,
  };
}

describe('readerSettingsSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<ReaderSettings['visual']['direction']>().toEqualTypeOf<ReadingDirection | null>();
    expectTypeOf<ReaderSettings['visual']['mode']>().toEqualTypeOf<'single' | 'longStrip'>();
    expectTypeOf<ReaderSettings['visual']['background']>().toEqualTypeOf<
      'default' | 'oled' | 'white'
    >();
    expectTypeOf<ReaderSettings['visual']['fit']>().toEqualTypeOf<'screen' | 'width'>();
    expectTypeOf<ReaderSettings['text']['theme']>().toEqualTypeOf<
      'paper' | 'sepia' | 'dark' | 'oled'
    >();
    expectTypeOf<ReaderSettings['text']['font']>().toEqualTypeOf<'serif' | 'sans'>();
    expectTypeOf<ReaderSettings['text']['fontSize']>().toEqualTypeOf<number>();
    expectTypeOf<ReaderSettings['text']['columnWidthCh']>().toEqualTypeOf<number>();
  });

  it('accepts valid defaults (direction null, fontSize 100, columnWidthCh 66)', () => {
    const record = makeValidReaderSettings();
    const result = readerSettingsSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('accepts an explicit direction and the boundary values', () => {
    for (const direction of ['rtl', 'ltr']) {
      expect(
        readerSettingsSchema.safeParse(
          makeValidReaderSettings({
            visual: { mode: 'longStrip', direction, background: 'oled', fit: 'width' },
          }),
        ).success,
      ).toBe(true);
    }
    for (const fontSize of [50, 300]) {
      expect(
        readerSettingsSchema.safeParse(
          makeValidReaderSettings({
            text: { theme: 'paper', font: 'sans', fontSize, columnWidthCh: 50 },
          }),
        ).success,
      ).toBe(true);
    }
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          text: { theme: 'oled', font: 'serif', fontSize: 150, columnWidthCh: 72 },
        }),
      ).success,
    ).toBe(true);
  });

  it('rejects fontSize outside 50..300 or not an integer', () => {
    for (const fontSize of [49, 301, 100.5, '100', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        readerSettingsSchema.safeParse(
          makeValidReaderSettings({
            text: { theme: 'dark', font: 'serif', fontSize, columnWidthCh: 66 },
          }),
        ).success,
      ).toBe(false);
    }
  });

  it('rejects columnWidthCh outside 50..72 or not an integer', () => {
    for (const columnWidthCh of [49, 80, 66.5, '66']) {
      expect(
        readerSettingsSchema.safeParse(
          makeValidReaderSettings({
            text: { theme: 'dark', font: 'serif', fontSize: 100, columnWidthCh },
          }),
        ).success,
      ).toBe(false);
    }
  });

  it('rejects unknown visual values', () => {
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: { mode: 'double', direction: null, background: 'default', fit: 'screen' },
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: { mode: 'single', direction: 'ttb', background: 'default', fit: 'screen' },
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: { mode: 'single', direction: null, background: 'beige', fit: 'screen' },
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: { mode: 'single', direction: null, background: 'default', fit: 'height' },
        }),
      ).success,
    ).toBe(false);
  });

  it('rejects unknown text values', () => {
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          text: { theme: 'night', font: 'serif', fontSize: 100, columnWidthCh: 66 },
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          text: { theme: 'dark', font: 'mono', fontSize: 100, columnWidthCh: 66 },
        }),
      ).success,
    ).toBe(false);
  });

  it('rejects missing visual or text blocks', () => {
    const withoutVisual = makeValidReaderSettings();
    delete withoutVisual['visual'];
    expect(readerSettingsSchema.safeParse(withoutVisual).success).toBe(false);

    const withoutText = makeValidReaderSettings();
    delete withoutText['text'];
    expect(readerSettingsSchema.safeParse(withoutText).success).toBe(false);
  });

  it('rejects a workId that is not UUID v7', () => {
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({ workId: '550e8400-e29b-41d4-a716-446655440000' }),
      ).success,
    ).toBe(false);
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidReaderSettings();
    delete record['updatedAt'];
    expect(readerSettingsSchema.safeParse(record).success).toBe(false);
  });
});
