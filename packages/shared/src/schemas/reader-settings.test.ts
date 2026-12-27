import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  DEFAULT_READER_SETTINGS,
  newId,
  readerSettingsSchema,
  type ProgressBarPosition,
  type ReadingDirection,
  type ReaderSettings,
} from '../index';

function makeValidReaderSettings(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    workId: newId(),
    visual: { ...DEFAULT_READER_SETTINGS.visual },
    text: { ...DEFAULT_READER_SETTINGS.text },
    ...overrides,
  };
}

const visualWith = (patch: Record<string, unknown>): Record<string, unknown> => ({
  ...DEFAULT_READER_SETTINGS.visual,
  ...patch,
});

const textWith = (patch: Record<string, unknown>): Record<string, unknown> => ({
  ...DEFAULT_READER_SETTINGS.text,
  ...patch,
});

const acceptsVisual = (patch: Record<string, unknown>): boolean =>
  readerSettingsSchema.safeParse(makeValidReaderSettings({ visual: visualWith(patch) })).success;

const acceptsText = (patch: Record<string, unknown>): boolean =>
  readerSettingsSchema.safeParse(makeValidReaderSettings({ text: textWith(patch) })).success;

describe('readerSettingsSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<ReaderSettings['visual']['direction']>().toEqualTypeOf<ReadingDirection | null>();
    expectTypeOf<ReaderSettings['visual']['mode']>().toEqualTypeOf<
      'single' | 'longStrip' | 'double'
    >();
    expectTypeOf<ReaderSettings['visual']['background']>().toEqualTypeOf<
      'default' | 'oled' | 'white'
    >();
    expectTypeOf<ReaderSettings['visual']['fit']>().toEqualTypeOf<
      'screen' | 'width' | 'original'
    >();
    expectTypeOf<ReaderSettings['visual']['stripWidth']>().toEqualTypeOf<number | null>();
    expectTypeOf<
      ReaderSettings['visual']['progressBar']
    >().toEqualTypeOf<ProgressBarPosition | null>();
    expectTypeOf<
      ReaderSettings['text']['progressBar']
    >().toEqualTypeOf<ProgressBarPosition | null>();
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
            visual: visualWith({ mode: 'longStrip', direction, background: 'oled', fit: 'width' }),
          }),
        ).success,
      ).toBe(true);
    }
    for (const fontSize of [50, 300]) {
      expect(
        readerSettingsSchema.safeParse(
          makeValidReaderSettings({
            text: textWith({ theme: 'paper', font: 'sans', fontSize, columnWidthCh: 50 }),
          }),
        ).success,
      ).toBe(true);
    }
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          text: textWith({ theme: 'oled', font: 'serif', fontSize: 150, columnWidthCh: 72 }),
        }),
      ).success,
    ).toBe(true);
  });

  it('rejects fontSize outside 50..300 or not an integer', () => {
    for (const fontSize of [49, 301, 100.5, '100', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        readerSettingsSchema.safeParse(
          makeValidReaderSettings({
            text: textWith({ theme: 'dark', font: 'serif', fontSize, columnWidthCh: 66 }),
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
            text: textWith({ theme: 'dark', font: 'serif', fontSize: 100, columnWidthCh }),
          }),
        ).success,
      ).toBe(false);
    }
  });

  it('rejects unknown visual values', () => {
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: visualWith({
            mode: 'triple',
            direction: null,
            background: 'default',
            fit: 'screen',
          }),
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: visualWith({
            mode: 'single',
            direction: 'ttb',
            background: 'default',
            fit: 'screen',
          }),
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: visualWith({
            mode: 'single',
            direction: null,
            background: 'beige',
            fit: 'screen',
          }),
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          visual: visualWith({
            mode: 'single',
            direction: null,
            background: 'default',
            fit: 'height',
          }),
        }),
      ).success,
    ).toBe(false);
  });

  it('rejects unknown text values', () => {
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          text: textWith({ theme: 'night', font: 'serif', fontSize: 100, columnWidthCh: 66 }),
        }),
      ).success,
    ).toBe(false);
    expect(
      readerSettingsSchema.safeParse(
        makeValidReaderSettings({
          text: textWith({ theme: 'dark', font: 'mono', fontSize: 100, columnWidthCh: 66 }),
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

  const PROGRESS_BARS = ['left', 'top', 'right', 'bottom', 'hidden', null];

  it.each([
    ['mode', ['single', 'longStrip', 'double']],
    ['fit', ['screen', 'width', 'original']],
    ['autoScrollMode', ['continuous', 'step']],
    ['scrollStyle', ['smooth', 'instant']],
    ['progressBar', PROGRESS_BARS],
  ])('accepts every value of visual.%s and rejects the others', (field, values) => {
    for (const value of values) expect(acceptsVisual({ [field]: value })).toBe(true);
    for (const value of ['other', '', 1, undefined]) {
      expect(acceptsVisual({ [field]: value })).toBe(false);
    }
  });

  it('accepts every text.progressBar and rejects the others', () => {
    for (const progressBar of PROGRESS_BARS) expect(acceptsText({ progressBar })).toBe(true);
    for (const progressBar of ['other', '', 1, undefined]) {
      expect(acceptsText({ progressBar })).toBe(false);
    }
  });

  it.each([
    'doubleOffset',
    'stretchSmall',
    'cropBorders',
    'warmFilter',
    'grayscale',
    'swipeToTurn',
  ])('takes only a boolean in visual.%s', (field) => {
    for (const value of [true, false]) expect(acceptsVisual({ [field]: value })).toBe(true);
    for (const value of ['true', 0, null, undefined]) {
      expect(acceptsVisual({ [field]: value })).toBe(false);
    }
  });

  it.each([
    ['brightness', 30, 100],
    ['stripWidth', 10, 100],
    ['stripGap', 0, 48],
    ['autoTurnSeconds', 3, 60],
    ['autoScrollSpeed', 20, 500],
    ['scrollStep', 25, 100],
  ])('limits visual.%s to the integers %i..%i', (field, min, max) => {
    for (const value of [min, max]) expect(acceptsVisual({ [field]: value })).toBe(true);
    for (const value of [min - 1, max + 1, min + 0.5, String(min), Number.NaN, undefined]) {
      expect(acceptsVisual({ [field]: value })).toBe(false);
    }
    expect(acceptsVisual({ [field]: null })).toBe(field === 'stripWidth');
  });

  it('requires every new field', () => {
    const visual = visualWith({});
    const text = textWith({});
    delete visual['brightness'];
    delete text['progressBar'];
    expect(readerSettingsSchema.safeParse(makeValidReaderSettings({ visual })).success).toBe(false);
    expect(readerSettingsSchema.safeParse(makeValidReaderSettings({ text })).success).toBe(false);
  });
});
