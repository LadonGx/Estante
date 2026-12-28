import { describe, expect, it } from 'vitest';
import { defaultWorkFields, type Work, type WorkFile } from '@estante/shared';
import type { NewFilesSnapshot } from '../../data/repos';
import { buildNewEntries } from './new-entries';

// Self-made data only: plain records, no database.

const T1 = '2026-03-01T10:00:00.000Z';
const T2 = '2026-03-01T10:00:01.000Z';
const T3 = '2026-03-01T10:00:02.000Z';

const base = {
  createdAt: T1,
  updatedAt: T1,
  deletedAt: null,
  ownerId: null,
} as const;

function makeWork(id: string, sortTitle: string): Work {
  return {
    ...base,
    id,
    title: sortTitle,
    sortTitle,
    seriesKey: null,
    kind: 'comic',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt: null,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
  };
}

function makeFile(
  id: string,
  workId: string,
  importedAt: string,
  overrides: Partial<WorkFile> = {},
): WorkFile {
  return {
    ...base,
    id,
    workId,
    fileName: `${id}.cbz`,
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 10,
    sourceSha256: id.padStart(64, '0'),
    sha256: id.padStart(64, '0'),
    storageKey: `files/${id}.cbz`,
    coverKey: null,
    label: id,
    title: null,
    number: null,
    volume: null,
    sortIndex: 0,
    pageCount: null,
    importedAt,
    ...overrides,
  };
}

function shuffled<T>(items: readonly T[], seed: number): T[] {
  const result = [...items];
  let state = seed;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const other = state % (index + 1);
    [result[index], result[other]] = [result[other]!, result[index]!];
  }
  return result;
}

describe('buildNewEntries', () => {
  it('orders by importedAt desc and pairs each file with its work', () => {
    const work = makeWork('w', 'series');
    const old = makeFile('old', 'w', T1);
    const newest = makeFile('newest', 'w', T3);
    const middle = makeFile('middle', 'w', T2);

    const entries = buildNewEntries({
      files: [old, newest, middle],
      works: [work],
      firstFileIds: new Set(),
    });

    expect(entries.map((entry) => entry.file.id)).toEqual(['newest', 'middle', 'old']);
    expect(entries.every((entry) => entry.work === work)).toBe(true);
  });

  it('breaks same-second ties by work sortTitle, then by reading order (volumes 1, 2, 10)', () => {
    const alpha = makeWork('alpha', 'alpha');
    const beta = makeWork('beta', 'beta');
    const files = [
      // A real batch stamps each file a few milliseconds apart within the same second.
      makeFile('b-v1', 'beta', '2026-03-01T10:00:01.999Z', {
        fileName: 'beta v1.cbz',
        volume: 1,
        sortIndex: 1,
      }),
      makeFile('a-v10', 'alpha', '2026-03-01T10:00:01.240Z', {
        fileName: 'alpha v10.cbz',
        volume: 10,
        sortIndex: 10,
      }),
      makeFile('a-v2', 'alpha', '2026-03-01T10:00:01.780Z', {
        fileName: 'alpha v2.cbz',
        volume: 2,
        sortIndex: 2,
      }),
      makeFile('a-v1', 'alpha', '2026-03-01T10:00:01.050Z', {
        fileName: 'alpha v1.cbz',
        volume: 1,
        sortIndex: 1,
      }),
      makeFile('newer', 'beta', T3),
    ];

    const entries = buildNewEntries({
      files,
      works: [beta, alpha],
      firstFileIds: new Set(),
    });

    expect(entries.map((entry) => entry.file.id)).toEqual([
      'newer',
      'a-v1',
      'a-v2',
      'a-v10',
      'b-v1',
    ]);
  });

  it('compares sortTitle by code point', () => {
    const upper = makeWork('upper', 'Z');
    const lower = makeWork('lower', 'a');
    const files = [makeFile('l', 'lower', T2), makeFile('u', 'upper', T2)];

    const entries = buildNewEntries({
      files,
      works: [lower, upper],
      firstFileIds: new Set(),
    });

    // 'Z' (U+005A) comes before 'a' (U+0061).
    expect(entries.map((entry) => entry.file.id)).toEqual(['u', 'l']);
  });

  it('skips files whose work is not in the snapshot', () => {
    const work = makeWork('w', 'series');
    const files = [makeFile('kept', 'w', T1), makeFile('orphan', 'gone', T3)];

    const entries = buildNewEntries({ files, works: [work], firstFileIds: new Set() });

    expect(entries.map((entry) => entry.file.id)).toEqual(['kept']);
  });

  it('returns an empty list for an empty snapshot', () => {
    expect(buildNewEntries({ files: [], works: [], firstFileIds: new Set() })).toEqual([]);
  });

  it('does not depend on the order of the input', () => {
    const works = [
      makeWork('alpha', 'alpha'),
      makeWork('beta', 'beta'),
      makeWork('gamma', 'gamma'),
    ];
    const files = [
      makeFile('a1', 'alpha', T2, { volume: 1, sortIndex: 1, fileName: 'a v1.cbz' }),
      makeFile('a2', 'alpha', T2, { volume: 2, sortIndex: 2, fileName: 'a v2.cbz' }),
      makeFile('a10', 'alpha', T2, { volume: 10, sortIndex: 10, fileName: 'a v10.cbz' }),
      makeFile('b1', 'beta', T2, { volume: 1, sortIndex: 1, fileName: 'b v1.cbz' }),
      makeFile('g1', 'gamma', T3),
      makeFile('g0', 'gamma', T1),
    ];
    const expected = buildNewEntries({ files, works, firstFileIds: new Set() }).map(
      (entry) => entry.file.id,
    );

    for (let seed = 1; seed <= 10; seed += 1) {
      const snapshot: NewFilesSnapshot = {
        files: shuffled(files, seed),
        works: shuffled(works, seed + 100),
        firstFileIds: new Set(),
      };
      expect(buildNewEntries(snapshot).map((entry) => entry.file.id)).toEqual(expected);
    }
    expect(expected).toEqual(['g1', 'a1', 'a2', 'a10', 'b1', 'g0']);
  });
});
