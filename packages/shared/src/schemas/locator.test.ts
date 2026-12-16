import { describe, expect, expectTypeOf, it } from 'vitest';
import { locatorSchema, type Locator } from '../index';

describe('locatorSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<Locator>().toEqualTypeOf<
      | { type: 'cbz'; pageIndex: number; total: number }
      | { type: 'epub'; cfi: string; fraction: number }
      | { type: 'pdf'; pageNumber: number; total: number }
    >();
  });

  it('accepts every locator variant', () => {
    const locators: Locator[] = [
      { type: 'cbz', pageIndex: 0, total: 1 },
      { type: 'cbz', pageIndex: 19, total: 20 },
      { type: 'epub', cfi: 'epubcfi(/6/4[chap01]!/4/2/1:0)', fraction: 0 },
      { type: 'epub', cfi: 'epubcfi(/6/4[chap01]!/4/2/1:0)', fraction: 1 },
      { type: 'pdf', pageNumber: 1, total: 1 },
      { type: 'pdf', pageNumber: 5, total: 5 },
    ];

    for (const locator of locators) {
      expect(locatorSchema.safeParse(locator).success).toBe(true);
    }
  });

  it('rejects a cbz locator with pageIndex >= total', () => {
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: 20, total: 20 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: 21, total: 20 }).success).toBe(false);
  });

  it('rejects a cbz locator with an invalid pageIndex or total', () => {
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: -1, total: 20 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: 1.5, total: 20 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: 0, total: 0 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: 0, total: -1 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'cbz', pageIndex: 0 }).success).toBe(false);
  });

  it('rejects an epub locator with an empty cfi or fraction outside 0..1', () => {
    for (const cfi of ['', '   ']) {
      expect(locatorSchema.safeParse({ type: 'epub', cfi, fraction: 0.5 }).success).toBe(false);
    }
    expect(locatorSchema.safeParse({ type: 'epub', fraction: 0.5 }).success).toBe(false);
    for (const fraction of [-0.1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        locatorSchema.safeParse({ type: 'epub', cfi: 'epubcfi(/6/4)', fraction }).success,
      ).toBe(false);
    }
  });

  it('rejects a pdf locator with pageNumber > total', () => {
    expect(locatorSchema.safeParse({ type: 'pdf', pageNumber: 6, total: 5 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'pdf', pageNumber: 1, total: 0 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'pdf', pageNumber: 0, total: 5 }).success).toBe(false);
    expect(locatorSchema.safeParse({ type: 'pdf', pageNumber: 1.5, total: 5 }).success).toBe(false);
  });

  it('rejects an unknown locator type', () => {
    expect(locatorSchema.safeParse({ type: 'mobi', pageIndex: 0, total: 1 }).success).toBe(false);
    expect(locatorSchema.safeParse({ pageIndex: 0, total: 1 }).success).toBe(false);
  });
});
