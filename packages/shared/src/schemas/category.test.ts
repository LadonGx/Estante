import { describe, expect, expectTypeOf, it } from 'vitest';
import { categorySchema, newId, type Category } from '../index';

function makeValidCategory(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    name: 'Mangá',
    sortIndex: 0,
    ...overrides,
  };
}

describe('categorySchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<Category['name']>().toEqualTypeOf<string>();
    expectTypeOf<Category['sortIndex']>().toEqualTypeOf<number>();
  });

  it('accepts a valid category', () => {
    const record = makeValidCategory();
    const result = categorySchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('rejects a name that is empty after trim', () => {
    for (const name of ['', '   ', '\t\n']) {
      expect(categorySchema.safeParse(makeValidCategory({ name })).success).toBe(false);
    }
    expect(categorySchema.safeParse(makeValidCategory({ name: 42 })).success).toBe(false);
    expect(categorySchema.safeParse(makeValidCategory({ name: null })).success).toBe(false);
  });

  it('rejects a missing name', () => {
    const record = makeValidCategory();
    delete record['name'];
    expect(categorySchema.safeParse(record).success).toBe(false);
  });

  it('rejects a non-finite or non-numeric sortIndex', () => {
    for (const sortIndex of ['0', Number.NaN, Number.POSITIVE_INFINITY, null]) {
      expect(categorySchema.safeParse(makeValidCategory({ sortIndex })).success).toBe(false);
    }
  });

  it('accepts decimal sortIndex values', () => {
    expect(categorySchema.safeParse(makeValidCategory({ sortIndex: 1.5 })).success).toBe(true);
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidCategory();
    delete record['updatedAt'];
    expect(categorySchema.safeParse(record).success).toBe(false);
  });
});
