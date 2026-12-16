import { describe, expect, expectTypeOf, it } from 'vitest';
import { newId, workCategorySchema, type WorkCategory } from '../index';

function makeValidWorkCategory(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    workId: newId(),
    categoryId: newId(),
    ...overrides,
  };
}

describe('workCategorySchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<WorkCategory['workId']>().toEqualTypeOf<string>();
    expectTypeOf<WorkCategory['categoryId']>().toEqualTypeOf<string>();
  });

  it('accepts a valid link', () => {
    const record = makeValidWorkCategory();
    const result = workCategorySchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('rejects workId and categoryId that are not UUID v7', () => {
    const v4 = '550e8400-e29b-41d4-a716-446655440000';
    for (const workId of ['', v4, 'not-a-uuid']) {
      expect(workCategorySchema.safeParse(makeValidWorkCategory({ workId })).success).toBe(false);
    }
    for (const categoryId of ['', v4, 'not-a-uuid']) {
      expect(workCategorySchema.safeParse(makeValidWorkCategory({ categoryId })).success).toBe(
        false,
      );
    }
  });

  it('rejects missing workId or categoryId', () => {
    const withoutWorkId = makeValidWorkCategory();
    delete withoutWorkId['workId'];
    expect(workCategorySchema.safeParse(withoutWorkId).success).toBe(false);

    const withoutCategoryId = makeValidWorkCategory();
    delete withoutCategoryId['categoryId'];
    expect(workCategorySchema.safeParse(withoutCategoryId).success).toBe(false);
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidWorkCategory();
    delete record['updatedAt'];
    expect(workCategorySchema.safeParse(record).success).toBe(false);
  });
});
