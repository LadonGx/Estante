import { describe, expect, expectTypeOf, it } from 'vitest';
import { newId, progressSchema, type Locator, type Progress } from '../index';

function makeValidProgress(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    workId: newId(),
    workFileId: newId(),
    locator: { type: 'cbz', pageIndex: 3, total: 20 },
    fraction: 0.2,
    completed: false,
    lastReadAt: now,
    ...overrides,
  };
}

describe('progressSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<Progress['locator']>().toEqualTypeOf<Locator | null>();
    expectTypeOf<Progress['fraction']>().toEqualTypeOf<number>();
    expectTypeOf<Progress['completed']>().toEqualTypeOf<boolean>();
    expectTypeOf<Progress['lastReadAt']>().toEqualTypeOf<string | null>();
  });

  it('accepts a valid progress record', () => {
    const record = makeValidProgress();
    const result = progressSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('accepts a null locator and null lastReadAt', () => {
    expect(progressSchema.safeParse(makeValidProgress({ locator: null })).success).toBe(true);
    expect(progressSchema.safeParse(makeValidProgress({ lastReadAt: null })).success).toBe(true);
  });

  it('rejects a fraction outside 0..1', () => {
    for (const fraction of [-0.1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(progressSchema.safeParse(makeValidProgress({ fraction })).success).toBe(false);
    }
  });

  it('rejects a non-boolean completed flag', () => {
    for (const completed of ['yes', 1, null, undefined]) {
      expect(progressSchema.safeParse(makeValidProgress({ completed })).success).toBe(false);
    }
  });

  it('rejects workId and workFileId that are not UUID v7', () => {
    const v4 = '550e8400-e29b-41d4-a716-446655440000';
    expect(progressSchema.safeParse(makeValidProgress({ workId: v4 })).success).toBe(false);
    expect(progressSchema.safeParse(makeValidProgress({ workFileId: v4 })).success).toBe(false);
  });

  it('rejects an invalid lastReadAt', () => {
    for (const lastReadAt of ['not-a-date', '2026-12-15', '2026-02-30T12:00:00Z']) {
      expect(progressSchema.safeParse(makeValidProgress({ lastReadAt })).success).toBe(false);
    }
  });

  it('rejects an invalid locator payload', () => {
    expect(
      progressSchema.safeParse(
        makeValidProgress({ locator: { type: 'cbz', pageIndex: 20, total: 20 } }),
      ).success,
    ).toBe(false);
    expect(
      progressSchema.safeParse(
        makeValidProgress({ locator: { type: 'mobi', pageIndex: 0, total: 1 } }),
      ).success,
    ).toBe(false);
    expect(progressSchema.safeParse(makeValidProgress({ locator: undefined })).success).toBe(false);
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidProgress();
    delete record['updatedAt'];
    expect(progressSchema.safeParse(record).success).toBe(false);
  });
});
