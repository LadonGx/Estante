import { describe, expect, it } from 'vitest';
import {
  isInProgressWork,
  resolveCurrentWorkFile,
  type ProgressByFileId,
  type ProgressState,
} from './current-file';
import type { ReadingOrderFile } from './reading-order';

function makeFile(
  id: string,
  sortIndex: number,
  overrides: Partial<ReadingOrderFile> = {},
): ReadingOrderFile {
  return {
    id,
    sortIndex,
    volume: null,
    number: null,
    fileName: `${id}.cbz`,
    importedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function progressMap(entries: Array<[string, ProgressState]>): ProgressByFileId {
  return new Map(entries);
}

describe('resolveCurrentWorkFile', () => {
  it('returns null for an empty file list', () => {
    expect(resolveCurrentWorkFile([], new Map())).toBeNull();
  });

  it('returns first file in reading order with mode "start" when nothing was read', () => {
    const files = [makeFile('v2', 2), makeFile('v1', 1), makeFile('v3', 3)];
    const snapshot = [...files];

    const result = resolveCurrentWorkFile(files, new Map());

    expect(result).toEqual({ file: files[1], mode: 'start' });
    expect(files).toEqual(snapshot);
  });

  it.each([
    {
      name: 'two files in progress -> latest lastReadAt wins (even with timezone offsets)',
      files: [makeFile('v1', 1), makeFile('v2', 2), makeFile('v3', 3)],
      progress: progressMap([
        ['v1', { completed: false, lastReadAt: '2026-01-02T12:00:00.000Z' }],
        ['v2', { completed: false, lastReadAt: '2026-01-02T10:30:00-03:00' }], // 13:30 UTC
      ]),
      expectedId: 'v2',
      expectedMode: 'continue' as const,
    },
    {
      name: 'in-progress file takes precedence over completed files later in reading order',
      files: [makeFile('v1', 1), makeFile('v2', 2), makeFile('v3', 3)],
      progress: progressMap([
        ['v1', { completed: false, lastReadAt: '2026-01-02T10:00:00.000Z' }],
        ['v2', { completed: true, lastReadAt: '2026-01-03T10:00:00.000Z' }],
      ]),
      expectedId: 'v1',
      expectedMode: 'continue' as const,
    },
    {
      name: 'files marked read by hand without reading (completed, lastReadAt null) -> continue at next',
      files: [makeFile('v1', 1), makeFile('v2', 2), makeFile('v3', 3)],
      progress: progressMap([
        ['v1', { completed: true, lastReadAt: null }],
        ['v2', { completed: true, lastReadAt: null }],
      ]),
      expectedId: 'v3',
      expectedMode: 'continue' as const,
    },
    {
      name: 'Vol. 1 imported after Vols. 2-3 were read -> points to Vol. 4 when present',
      files: [
        makeFile('v2', 2, { volume: 2, importedAt: '2026-01-01T00:00:00.000Z' }),
        makeFile('v3', 3, { volume: 3, importedAt: '2026-01-01T00:00:00.000Z' }),
        makeFile('v4', 4, { volume: 4, importedAt: '2026-01-01T00:00:00.000Z' }),
        makeFile('v1', 1, { volume: 1, importedAt: '2026-02-01T00:00:00.000Z' }),
      ],
      progress: progressMap([
        ['v2', { completed: true, lastReadAt: '2026-01-05T10:00:00.000Z' }],
        ['v3', { completed: true, lastReadAt: '2026-01-06T10:00:00.000Z' }],
      ]),
      expectedId: 'v4',
      expectedMode: 'continue' as const,
    },
    {
      name: 'Vol. 1 imported after Vols. 2-3 were read -> falls back to Vol. 1 when no Vol. 4 exists',
      files: [
        makeFile('v2', 2, { volume: 2, importedAt: '2026-01-01T00:00:00.000Z' }),
        makeFile('v3', 3, { volume: 3, importedAt: '2026-01-01T00:00:00.000Z' }),
        makeFile('v1', 1, { volume: 1, importedAt: '2026-02-01T00:00:00.000Z' }),
      ],
      progress: progressMap([
        ['v2', { completed: true, lastReadAt: '2026-01-05T10:00:00.000Z' }],
        ['v3', { completed: true, lastReadAt: '2026-01-06T10:00:00.000Z' }],
      ]),
      expectedId: 'v1',
      expectedMode: 'continue' as const,
    },
    {
      name: 'all completed -> returns first file in reading order with mode "reread"',
      files: [makeFile('v2', 2), makeFile('v1', 1)],
      progress: progressMap([
        ['v1', { completed: true, lastReadAt: '2026-01-02T00:00:00.000Z' }],
        ['v2', { completed: true, lastReadAt: null }],
      ]),
      expectedId: 'v1',
      expectedMode: 'reread' as const,
    },
  ])('$name', ({ files, progress, expectedId, expectedMode }) => {
    const result = resolveCurrentWorkFile(files, progress);
    expect(result).not.toBeNull();
    expect(result?.file.id).toBe(expectedId);
    expect(result?.mode).toBe(expectedMode);
  });
});

describe('isInProgressWork', () => {
  const files = [makeFile('v1', 1), makeFile('v2', 2)];

  it.each([
    {
      label: 'false when work.lastReadAt is null and nothing is read',
      work: { lastReadAt: null },
      fileList: files,
      progress: progressMap([]),
      expected: false,
    },
    {
      label: 'false when work.lastReadAt is null even if files were manually marked completed',
      work: { lastReadAt: null },
      fileList: files,
      progress: progressMap([['v1', { completed: true, lastReadAt: null }]]),
      expected: false,
    },
    {
      label: 'false when work has no files',
      work: { lastReadAt: '2026-01-05T00:00:00.000Z' },
      fileList: [],
      progress: progressMap([]),
      expected: false,
    },
    {
      label: 'false when all files are completed (reread)',
      work: { lastReadAt: '2026-01-05T00:00:00.000Z' },
      fileList: files,
      progress: progressMap([
        ['v1', { completed: true, lastReadAt: '2026-01-04T00:00:00.000Z' }],
        ['v2', { completed: true, lastReadAt: '2026-01-05T00:00:00.000Z' }],
      ]),
      expected: false,
    },
    {
      label: 'true when work has lastReadAt and a file is in progress',
      work: { lastReadAt: '2026-01-05T00:00:00.000Z' },
      fileList: files,
      progress: progressMap([['v1', { completed: false, lastReadAt: '2026-01-05T00:00:00.000Z' }]]),
      expected: true,
    },
    {
      label: 'true when work has lastReadAt and has unread files remaining after completed ones',
      work: { lastReadAt: '2026-01-05T00:00:00.000Z' },
      fileList: files,
      progress: progressMap([['v1', { completed: true, lastReadAt: '2026-01-05T00:00:00.000Z' }]]),
      expected: true,
    },
  ])('$label', ({ work, fileList, progress, expected }) => {
    expect(isInProgressWork(work, fileList, progress)).toBe(expected);
  });
});
