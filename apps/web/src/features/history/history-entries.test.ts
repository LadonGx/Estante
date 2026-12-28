import { describe, expect, it } from 'vitest';
import { defaultWorkFields, type Progress, type Work, type WorkFile } from '@estante/shared';
import type { HistorySnapshot } from '../../data/repos';
import { buildHistoryEntries } from './history-entries';

// Self-made data only: plain records, no database.

const T1 = '2026-03-01T10:00:00.000Z';
const T2 = '2026-03-02T10:00:00.000Z';
const T3 = '2026-03-03T10:00:00.000Z';
const T4 = '2026-03-04T10:00:00.000Z';

const base = {
  createdAt: T1,
  updatedAt: T1,
  deletedAt: null,
  ownerId: null,
} as const;

function makeWork(id: string, lastReadAt: string | null = T3, overrides: Partial<Work> = {}): Work {
  return {
    ...base,
    id,
    title: `Work ${id}`,
    sortTitle: `work ${id}`,
    seriesKey: null,
    kind: 'comic',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: null,
    lastReadAt,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    ...overrides,
  };
}

function makeFile(workId: string, number: number, overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    ...base,
    id: `${workId}-f${number}`,
    workId,
    fileName: `chapter-${number}.cbz`,
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 10,
    sourceSha256: String(number).padStart(64, '0'),
    sha256: String(number).padStart(64, '0'),
    storageKey: `files/${workId}-${number}.cbz`,
    coverKey: null,
    label: `Cap. ${number}`,
    title: null,
    number,
    volume: null,
    sortIndex: number,
    pageCount: 20,
    importedAt: T1,
    ...overrides,
  };
}

function makeProgress(
  file: WorkFile,
  state: { lastReadAt: string | null; completed?: boolean; fraction?: number },
  overrides: Partial<Progress> = {},
): Progress {
  const completed = state.completed ?? false;
  return {
    ...base,
    id: `progress-${file.id}`,
    workId: file.workId,
    workFileId: file.id,
    locator: completed ? null : { type: 'cbz', pageIndex: 3, total: 20 },
    fraction: completed ? 1 : (state.fraction ?? 0.2),
    completed,
    lastReadAt: state.lastReadAt,
    ...overrides,
  };
}

function snapshotOf(works: Work[], files: WorkFile[], progress: Progress[]): HistorySnapshot {
  return { works, files, progress };
}

describe('buildHistoryEntries', () => {
  it('opens the last file when it is in progress, with no note', () => {
    const work = makeWork('a');
    const [f1, f2, f3] = [makeFile('a', 1), makeFile('a', 2), makeFile('a', 3)] as [
      WorkFile,
      WorkFile,
      WorkFile,
    ];
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        [f1, f2, f3],
        [
          makeProgress(f1, { lastReadAt: T1, completed: true }),
          makeProgress(f2, { lastReadAt: T3, fraction: 0.4 }),
        ],
      ),
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]!.work).toBe(work);
    expect(entries[0]!.lastFile.id).toBe(f2.id);
    expect(entries[0]!.lastProgress.workFileId).toBe(f2.id);
    expect(entries[0]!.fileCount).toBe(3);
    expect(entries[0]!.destination.id).toBe(f2.id);
    expect(entries[0]!.destinationNote).toBeNull();
  });

  it('compares lastReadAt as instants, not strings, like resolveCurrentWorkFile', () => {
    const work = makeWork('a');
    const [f1, f2] = [makeFile('a', 1), makeFile('a', 2)] as [WorkFile, WorkFile];
    // As strings '…00Z' > '…00.500Z' ('Z' > '.'), but 10:00:00.500 is the later instant.
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        [f1, f2],
        [
          makeProgress(f1, { lastReadAt: '2026-03-03T10:00:00Z', fraction: 0.3 }),
          makeProgress(f2, { lastReadAt: '2026-03-03T10:00:00.500Z', fraction: 0.6 }),
        ],
      ),
    );

    expect(entries[0]!.lastFile.id).toBe(f2.id);
    expect(entries[0]!.destination.id).toBe(f2.id);
  });

  it('shows the finished last file and opens the next unread one', () => {
    const work = makeWork('a');
    const [f1, f2, f3] = [makeFile('a', 1), makeFile('a', 2), makeFile('a', 3)] as [
      WorkFile,
      WorkFile,
      WorkFile,
    ];
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        [f1, f2, f3],
        [
          makeProgress(f1, { lastReadAt: T1, completed: true }),
          makeProgress(f2, { lastReadAt: T3, completed: true }),
        ],
      ),
    );

    expect(entries[0]!.lastFile.id).toBe(f2.id);
    expect(entries[0]!.destination.id).toBe(f3.id);
    expect(entries[0]!.destinationNote).toBe('next');
  });

  it('goes back to the first file in reading order when everything is finished', () => {
    const work = makeWork('a');
    const [f1, f2, f3] = [makeFile('a', 1), makeFile('a', 2), makeFile('a', 3)] as [
      WorkFile,
      WorkFile,
      WorkFile,
    ];
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        // Unordered on purpose: the destination follows reading order, not array order.
        [f3, f1, f2],
        [
          makeProgress(f1, { lastReadAt: T1, completed: true }),
          makeProgress(f2, { lastReadAt: T2, completed: true }),
          makeProgress(f3, { lastReadAt: T3, completed: true }),
        ],
      ),
    );

    expect(entries[0]!.lastFile.id).toBe(f3.id);
    expect(entries[0]!.destination.id).toBe(f1.id);
    expect(entries[0]!.destinationNote).toBe('reread');
  });

  it('has no note for a single finished file, which opens itself', () => {
    const work = makeWork('a');
    const only = makeFile('a', 1);
    const entries = buildHistoryEntries(
      snapshotOf([work], [only], [makeProgress(only, { lastReadAt: T3, completed: true })]),
    );

    expect(entries[0]!.lastFile.id).toBe(only.id);
    expect(entries[0]!.destination.id).toBe(only.id);
    expect(entries[0]!.destinationNote).toBeNull();
  });

  it('follows resolveCurrentWorkFile when another file is in progress and the last one is finished', () => {
    const work = makeWork('a');
    const [f1, f2, f3] = [makeFile('a', 1), makeFile('a', 2), makeFile('a', 3)] as [
      WorkFile,
      WorkFile,
      WorkFile,
    ];
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        [f1, f2, f3],
        [
          makeProgress(f1, { lastReadAt: T1, fraction: 0.5 }),
          makeProgress(f2, { lastReadAt: T3, completed: true }),
        ],
      ),
    );

    expect(entries[0]!.lastFile.id).toBe(f2.id);
    expect(entries[0]!.destination.id).toBe(f1.id);
    expect(entries[0]!.destinationNote).toBe('next');
  });

  it('skips a work that has lastReadAt but no progress row with lastReadAt', () => {
    const inconsistent = makeWork('a');
    const f1 = makeFile('a', 1);
    const f2 = makeFile('a', 2);
    const fine = makeWork('b', T2);
    const g1 = makeFile('b', 1);
    const entries = buildHistoryEntries(
      snapshotOf(
        [inconsistent, fine],
        [f1, f2, g1],
        [
          // A manual mark: completed but never read.
          makeProgress(f1, { lastReadAt: null, completed: true }),
          makeProgress(g1, { lastReadAt: T2 }),
        ],
      ),
    );

    expect(entries.map((entry) => entry.work.id)).toEqual(['b']);
  });

  it('skips a work without files or progress, without throwing', () => {
    const entries = buildHistoryEntries(snapshotOf([makeWork('a')], [], []));

    expect(entries).toEqual([]);
  });

  it('ignores progress rows of soft-deleted or absent files', () => {
    const work = makeWork('a');
    const live = makeFile('a', 1);
    const deleted = makeFile('a', 2, { deletedAt: T4 });
    const absent = makeFile('a', 3);
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        [live, deleted],
        [
          makeProgress(live, { lastReadAt: T1, fraction: 0.3 }),
          // More recent, but their file is deleted / not in the snapshot.
          makeProgress(deleted, { lastReadAt: T4 }),
          makeProgress(absent, { lastReadAt: T4 }),
        ],
      ),
    );

    expect(entries).toHaveLength(1);
    expect(entries[0]!.fileCount).toBe(1);
    expect(entries[0]!.lastFile.id).toBe(live.id);
    expect(entries[0]!.destination.id).toBe(live.id);
  });

  it('ignores soft-deleted progress rows', () => {
    const work = makeWork('a');
    const f1 = makeFile('a', 1);
    const f2 = makeFile('a', 2);
    const entries = buildHistoryEntries(
      snapshotOf(
        [work],
        [f1, f2],
        [
          makeProgress(f1, { lastReadAt: T1 }),
          makeProgress(f2, { lastReadAt: T4 }, { deletedAt: T4 }),
        ],
      ),
    );

    expect(entries[0]!.lastFile.id).toBe(f1.id);
  });

  it('only looks at the files and progress of each work', () => {
    const a = makeWork('a', T3);
    const b = makeWork('b', T2);
    const af = makeFile('a', 1);
    const bf = makeFile('b', 1);
    const entries = buildHistoryEntries(
      snapshotOf(
        [a, b],
        [bf, af],
        [makeProgress(bf, { lastReadAt: T4 }), makeProgress(af, { lastReadAt: T3 })],
      ),
    );

    expect(entries.map((entry) => [entry.work.id, entry.lastFile.id])).toEqual([
      ['a', af.id],
      ['b', bf.id],
    ]);
  });

  it('keeps the order of snapshot.works', () => {
    const works = [makeWork('c', T4), makeWork('a', T3), makeWork('b', T2)];
    const files = works.map((work) => makeFile(work.id, 1));
    const progress = files.map((file) => makeProgress(file, { lastReadAt: T1 }));

    const entries = buildHistoryEntries(snapshotOf(works, files, progress));

    expect(entries.map((entry) => entry.work.id)).toEqual(['c', 'a', 'b']);
  });
});
