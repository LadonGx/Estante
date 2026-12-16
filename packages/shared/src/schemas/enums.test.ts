import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  fileFormatSchema,
  originalFormatSchema,
  readingDirectionSchema,
  themeNameSchema,
  workKindSchema,
  type FileFormat,
  type OriginalFormat,
  type ReadingDirection,
  type ThemeName,
  type WorkKind,
} from '../index';

describe('enums', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<WorkKind>().toEqualTypeOf<'manga' | 'comic' | 'book' | 'document'>();
    expectTypeOf<FileFormat>().toEqualTypeOf<'cbz' | 'epub' | 'pdf'>();
    expectTypeOf<OriginalFormat>().toEqualTypeOf<'cbz' | 'epub' | 'pdf' | 'cbr'>();
    expectTypeOf<ThemeName>().toEqualTypeOf<'matte' | 'oled' | 'light'>();
    expectTypeOf<ReadingDirection>().toEqualTypeOf<'rtl' | 'ltr'>();
  });

  it('accepts every allowed value', () => {
    for (const kind of ['manga', 'comic', 'book', 'document']) {
      expect(workKindSchema.safeParse(kind).success).toBe(true);
    }
    for (const format of ['cbz', 'epub', 'pdf']) {
      expect(fileFormatSchema.safeParse(format).success).toBe(true);
    }
    for (const format of ['cbz', 'epub', 'pdf', 'cbr']) {
      expect(originalFormatSchema.safeParse(format).success).toBe(true);
    }
    for (const theme of ['matte', 'oled', 'light']) {
      expect(themeNameSchema.safeParse(theme).success).toBe(true);
    }
    for (const direction of ['rtl', 'ltr']) {
      expect(readingDirectionSchema.safeParse(direction).success).toBe(true);
    }
  });

  it('rejects values outside each enum', () => {
    for (const kind of ['novel', '', null, 1]) {
      expect(workKindSchema.safeParse(kind).success).toBe(false);
    }
    expect(fileFormatSchema.safeParse('cbr').success).toBe(false);
    expect(originalFormatSchema.safeParse('zip').success).toBe(false);
    expect(themeNameSchema.safeParse('dark').success).toBe(false);
    expect(readingDirectionSchema.safeParse('ttb').success).toBe(false);
  });
});
