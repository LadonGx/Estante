import { describe, expect, it } from 'vitest';
import { compareWorkFiles, computeSortIndex, type ReadingOrderFile } from './reading-order';

function makeFile(overrides: Partial<ReadingOrderFile> & { id: string }): ReadingOrderFile {
  return {
    sortIndex: 0,
    volume: null,
    fileName: `${overrides.id}.cbz`,
    importedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('computeSortIndex', () => {
  it.each([
    {
      label: 'uses chapter number when both number and volume are present',
      input: { number: 12, volume: 2, existingSortIndexes: [0, 1, 2] },
      expected: 12,
    },
    {
      label: 'preserves decimal chapter numbers',
      input: { number: 12.5, volume: 2, existingSortIndexes: [12] },
      expected: 12.5,
    },
    {
      label: 'accepts chapter number 0',
      input: { number: 0, volume: 1, existingSortIndexes: [1, 2] },
      expected: 0,
    },
    {
      label: 'falls back to volume when number is null',
      input: { number: null, volume: 3, existingSortIndexes: [1, 2] },
      expected: 3,
    },
    {
      label: 'accepts volume 0 when number is null',
      input: { number: null, volume: 0, existingSortIndexes: [1, 2] },
      expected: 0,
    },
    {
      label: 'returns 0 when number and volume are null and work has no files yet',
      input: { number: null, volume: null, existingSortIndexes: [] },
      expected: 0,
    },
    {
      label: 'returns max(existingSortIndexes) + 1 when number and volume are null',
      input: { number: null, volume: null, existingSortIndexes: [0, 1, 2] },
      expected: 3,
    },
    {
      label: 'computes max + 1 across unordered and decimal existing indexes',
      input: { number: null, volume: null, existingSortIndexes: [12, 12.5, 5] },
      expected: 13.5,
    },
  ])('$label', ({ input, expected }) => {
    expect(computeSortIndex(input)).toBe(expected);
  });
});

describe('compareWorkFiles', () => {
  it('sorts a series mixing files with and without volume by chapter number', () => {
    const files: ReadingOrderFile[] = [
      makeFile({
        id: 'c4',
        sortIndex: computeSortIndex({ number: 4, volume: null, existingSortIndexes: [] }),
        volume: null,
        fileName: 'Series Ch 4.cbz',
      }),
      makeFile({
        id: 'c2',
        sortIndex: computeSortIndex({ number: 2, volume: 1, existingSortIndexes: [] }),
        volume: 1,
        fileName: 'Series Vol 1 Ch 2.cbz',
      }),
      makeFile({
        id: 'c3',
        sortIndex: computeSortIndex({ number: 3, volume: null, existingSortIndexes: [] }),
        volume: null,
        fileName: 'Series Ch 3.cbz',
      }),
      makeFile({
        id: 'c1',
        sortIndex: computeSortIndex({ number: 1, volume: 1, existingSortIndexes: [] }),
        volume: 1,
        fileName: 'Series Vol 1 Ch 1.cbz',
      }),
    ];

    expect([...files].sort(compareWorkFiles).map((file) => file.id)).toEqual([
      'c1',
      'c2',
      'c3',
      'c4',
    ]);
  });

  it('sorts decimal chapters numerically (12 < 12.5 < 13)', () => {
    const files: ReadingOrderFile[] = [
      makeFile({ id: 'ch13', sortIndex: 13, fileName: 'ch13.cbz' }),
      makeFile({ id: 'ch12', sortIndex: 12, fileName: 'ch12.cbz' }),
      makeFile({ id: 'ch12.5', sortIndex: 12.5, fileName: 'ch12.5.cbz' }),
    ];

    expect([...files].sort(compareWorkFiles).map((file) => file.id)).toEqual([
      'ch12',
      'ch12.5',
      'ch13',
    ]);
  });

  it('breaks sortIndex ties by volume asc with nulls last', () => {
    const files: ReadingOrderFile[] = [
      makeFile({ id: 'no-vol', sortIndex: 1, volume: null, fileName: 'a.cbz' }),
      makeFile({ id: 'vol-2', sortIndex: 1, volume: 2, fileName: 'a.cbz' }),
      makeFile({ id: 'vol-1', sortIndex: 1, volume: 1, fileName: 'z.cbz' }),
    ];

    expect([...files].sort(compareWorkFiles).map((file) => file.id)).toEqual([
      'vol-1',
      'vol-2',
      'no-vol',
    ]);
  });

  it('breaks sortIndex and volume ties by naturalCompare(fileName)', () => {
    const files: ReadingOrderFile[] = [
      makeFile({ id: 'f10', sortIndex: 1, volume: 1, fileName: 'Part 10.cbz' }),
      makeFile({ id: 'f2', sortIndex: 1, volume: 1, fileName: 'Part 2.cbz' }),
      makeFile({ id: 'f1', sortIndex: 1, volume: 1, fileName: 'Part 1.cbz' }),
    ];

    expect([...files].sort(compareWorkFiles).map((file) => file.id)).toEqual(['f1', 'f2', 'f10']);
  });

  it('breaks remaining ties by importedAt asc', () => {
    const files: ReadingOrderFile[] = [
      makeFile({
        id: 'later',
        sortIndex: 1,
        volume: null,
        fileName: 'same.cbz',
        importedAt: '2026-01-02T00:00:00.000Z',
      }),
      makeFile({
        id: 'earlier',
        sortIndex: 1,
        volume: null,
        fileName: 'same.cbz',
        importedAt: '2026-01-01T12:00:00.000Z',
      }),
    ];

    expect([...files].sort(compareWorkFiles).map((file) => file.id)).toEqual(['earlier', 'later']);
  });
});
