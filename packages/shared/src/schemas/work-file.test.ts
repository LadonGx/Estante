import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  newId,
  workFileSchema,
  type FileFormat,
  type OriginalFormat,
  type WorkFile,
} from '../index';

const SHA256 = 'a'.repeat(64);

function makeValidWorkFile(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const now = '2026-12-15T10:00:00.000Z';
  return {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    workId: newId(),
    fileName: 'Berserk v01 (1989).cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1048576,
    sourceSha256: SHA256,
    sha256: SHA256,
    storageKey: 'files/01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a6b.cbz',
    coverKey: null,
    label: 'Vol. 1',
    title: null,
    number: 1,
    volume: 1,
    sortIndex: 0,
    pageCount: 200,
    importedAt: now,
    ...overrides,
  };
}

describe('workFileSchema', () => {
  it('matches the spec contract types', () => {
    expectTypeOf<WorkFile['format']>().toEqualTypeOf<FileFormat>();
    expectTypeOf<WorkFile['originalFormat']>().toEqualTypeOf<OriginalFormat>();
    expectTypeOf<WorkFile['number']>().toEqualTypeOf<number | null>();
    expectTypeOf<WorkFile['volume']>().toEqualTypeOf<number | null>();
    expectTypeOf<WorkFile['pageCount']>().toEqualTypeOf<number | null>();
    expectTypeOf<WorkFile['title']>().toEqualTypeOf<string | null>();
    expectTypeOf<WorkFile['sortIndex']>().toEqualTypeOf<number>();
  });

  it('accepts a valid work file', () => {
    const record = makeValidWorkFile();
    const result = workFileSchema.safeParse(record);

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual(record);
    }
  });

  it('accepts a converted .cbr (originalFormat cbr, format cbz) and decimal numbers', () => {
    const record = makeValidWorkFile({
      format: 'cbz',
      originalFormat: 'cbr',
      number: 12.5,
      volume: null,
      title: 'Chapter 12.5',
      pageCount: null,
    });
    expect(workFileSchema.safeParse(record).success).toBe(true);
  });

  it('rejects a workId that is not UUID v7', () => {
    for (const workId of [
      '',
      'not-a-uuid',
      '550e8400-e29b-41d4-a716-446655440000', // UUID v4
      '01937a2b-7c4d-7e8f-7a0b-1c2d3e4f5a6b', // v7 nibble but wrong variant
    ]) {
      expect(workFileSchema.safeParse(makeValidWorkFile({ workId })).success).toBe(false);
    }
  });

  it('rejects sha256 values that are not 64 lowercase hex chars', () => {
    for (const badSha of [
      SHA256.toUpperCase(),
      'a'.repeat(63),
      'a'.repeat(65),
      'g'.repeat(64),
      '',
    ]) {
      expect(workFileSchema.safeParse(makeValidWorkFile({ sha256: badSha })).success).toBe(false);
      expect(workFileSchema.safeParse(makeValidWorkFile({ sourceSha256: badSha })).success).toBe(
        false,
      );
    }
  });

  it('rejects a negative or fractional sizeBytes', () => {
    for (const sizeBytes of [-1, 1.5, '1024', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(workFileSchema.safeParse(makeValidWorkFile({ sizeBytes })).success).toBe(false);
    }
  });

  it('rejects a negative or fractional pageCount', () => {
    for (const pageCount of [-1, 1.5]) {
      expect(workFileSchema.safeParse(makeValidWorkFile({ pageCount })).success).toBe(false);
    }
  });

  it('rejects empty fileName, label or storageKey', () => {
    for (const field of ['fileName', 'label', 'storageKey'] as const) {
      expect(workFileSchema.safeParse(makeValidWorkFile({ [field]: '' })).success).toBe(false);
      expect(workFileSchema.safeParse(makeValidWorkFile({ [field]: '   ' })).success).toBe(false);
      expect(workFileSchema.safeParse(makeValidWorkFile({ [field]: undefined })).success).toBe(
        false,
      );
    }
  });

  it('rejects .cbr as format and unknown original formats', () => {
    expect(workFileSchema.safeParse(makeValidWorkFile({ format: 'cbr' })).success).toBe(false);
    expect(workFileSchema.safeParse(makeValidWorkFile({ originalFormat: 'zip' })).success).toBe(
      false,
    );
  });

  it('rejects a non-numeric number, volume or sortIndex', () => {
    expect(workFileSchema.safeParse(makeValidWorkFile({ number: '1' })).success).toBe(false);
    expect(workFileSchema.safeParse(makeValidWorkFile({ volume: '1' })).success).toBe(false);
    expect(workFileSchema.safeParse(makeValidWorkFile({ sortIndex: '0' })).success).toBe(false);
    expect(
      workFileSchema.safeParse(makeValidWorkFile({ sortIndex: Number.POSITIVE_INFINITY })).success,
    ).toBe(false);
  });

  it('rejects an invalid importedAt', () => {
    for (const importedAt of ['not-a-date', '2026-12-15', '2026-02-30T12:00:00Z']) {
      expect(workFileSchema.safeParse(makeValidWorkFile({ importedAt })).success).toBe(false);
    }
  });

  it('rejects a record missing updatedAt inherited from the base record', () => {
    const record = makeValidWorkFile();
    delete record['updatedAt'];
    expect(workFileSchema.safeParse(record).success).toBe(false);
  });
});
