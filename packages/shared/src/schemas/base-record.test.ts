import { describe, expect, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';
import { baseRecordSchema, newId, type BaseRecord } from '../index';

type ContractBaseRecordSchema = z.ZodObject<{
  id: z.ZodString;
  createdAt: z.ZodString;
  updatedAt: z.ZodString;
  deletedAt: z.ZodNullable<z.ZodString>;
  ownerId: z.ZodNullable<z.ZodString>;
}>;

function makeValidRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    ...overrides,
  };
}

describe('baseRecordSchema', () => {
  it('matches the exact Spec 01 Zod schema contract type', () => {
    expectTypeOf(baseRecordSchema).toEqualTypeOf<ContractBaseRecordSchema>();
    expectTypeOf<BaseRecord>().toEqualTypeOf<{
      id: string;
      createdAt: string;
      updatedAt: string;
      deletedAt: string | null;
      ownerId: string | null;
    }>();
  });

  it('accepts a valid record with null deletedAt and ownerId', () => {
    const record = makeValidRecord();
    const result = baseRecordSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('accepts a valid record with non-null deletedAt and ownerId and timezone offsets', () => {
    const record = makeValidRecord({
      id: '01937A2B-7C4D-7E8F-9A0B-1C2D3E4F5A6B',
      createdAt: '2026-12-14T23:32:06.123-03:00',
      updatedAt: '2026-12-15T02:32:06Z',
      deletedAt: '2026-12-15T05:00:00+02:00',
      ownerId: 'usr_abc123',
    });

    const result = baseRecordSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('rejects a record missing updatedAt', () => {
    const record = makeValidRecord();
    delete record['updatedAt'];

    const result = baseRecordSchema.safeParse(record);
    expect(result.success).toBe(false);
  });

  it('rejects non-ISO dates and invalid calendar dates', () => {
    const invalidDates = [
      'not-a-date',
      '2026-12-14',
      '2026-12-14T12:00:00',
      '2026-12-14 12:00:00Z',
      '2026-02-30T12:00:00Z',
      '2026-13-01T12:00:00Z',
      '2026-12-14T24:00:00Z',
      '2026-12-14T12:00:00+25:00',
    ];

    for (const badDate of invalidDates) {
      expect(baseRecordSchema.safeParse(makeValidRecord({ createdAt: badDate })).success).toBe(
        false,
      );
      expect(baseRecordSchema.safeParse(makeValidRecord({ updatedAt: badDate })).success).toBe(
        false,
      );
      expect(baseRecordSchema.safeParse(makeValidRecord({ deletedAt: badDate })).success).toBe(
        false,
      );
    }
  });

  it('rejects ids that are not UUID v7', () => {
    const invalidIds = [
      '',
      'not-a-uuid',
      '12345',
      '01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a6g', // non-hex character
      '550e8400-e29b-41d4-a716-446655440000', // UUID v4
      '01937a2b-7c4d-1e8f-9a0b-1c2d3e4f5a6b', // UUID v1 layout
      '01937a2b-7c4d-7e8f-7a0b-1c2d3e4f5a6b', // v7 nibble but wrong variant
    ];

    for (const badId of invalidIds) {
      expect(baseRecordSchema.safeParse(makeValidRecord({ id: badId })).success).toBe(false);
    }
  });

  it('rejects undefined deletedAt (must be explicitly null)', () => {
    const withUndefined = makeValidRecord({ deletedAt: undefined });
    expect(baseRecordSchema.safeParse(withUndefined).success).toBe(false);

    const withoutKey = makeValidRecord();
    delete withoutKey['deletedAt'];
    expect(baseRecordSchema.safeParse(withoutKey).success).toBe(false);
  });

  it('rejects undefined ownerId (must be explicitly null)', () => {
    const withUndefined = makeValidRecord({ ownerId: undefined });
    expect(baseRecordSchema.safeParse(withUndefined).success).toBe(false);
  });
});
