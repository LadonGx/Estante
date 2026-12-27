import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, type Locator, type Work, type WorkFile } from '@estante/shared';
import { db, resetDbForTests } from '../db';
import {
  ACTIVITY_LIMIT,
  loadHistorySnapshot,
  loadNewFilesSnapshot,
  type HistorySnapshot,
} from './activity-repo';
import { progressRepo } from './progress-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';
import { createWorkWithFiles, workFileInput, workInput } from './test-fixtures';

/** `index` seconds after a fixed start: strictly increasing, same format as `nowIso()`. */
function stamp(index: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, 0) + index * 1000).toISOString();
}

function cbzLocator(pageIndex: number): Locator {
  return { type: 'cbz', pageIndex, total: 20 };
}

async function createReadableWork(
  title: string,
  lastReadAt: string | null,
  overrides: Partial<Parameters<typeof workInput>[0]> = {},
): Promise<Work> {
  return workRepo.create(
    workInput({ title, sortTitle: title.toLowerCase(), lastReadAt, ...overrides }),
  );
}

async function createFile(
  workId: string,
  overrides: Partial<Parameters<typeof workFileInput>[1]> = {},
): Promise<WorkFile> {
  return workFileRepo.create(workFileInput(workId, overrides));
}

/** Soft-deletes only the work row (its files stay active), as a half-finished delete could. */
async function softDeleteWorkRowOnly(work: Work): Promise<void> {
  await db.works.put({ ...work, deletedAt: stamp(5000), updatedAt: stamp(5000) });
}

function titles(snapshot: HistorySnapshot): string[] {
  return snapshot.works.map((work) => work.title);
}

beforeEach(async () => {
  await resetDbForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('loadHistorySnapshot', () => {
  it('returns empty lists on an empty database', async () => {
    expect(await loadHistorySnapshot()).toEqual({ works: [], files: [], progress: [] });
  });

  it('keeps only active, visible works that were read', async () => {
    await createReadableWork('Shown', stamp(10));
    const deleted = await createReadableWork('Deleted', stamp(20));
    await workRepo.softDeleteWork(deleted.id);
    await createReadableWork('Hidden', stamp(30), { hiddenFromHistoryAt: stamp(31) });
    await createReadableWork('Never read', null);

    const snapshot = await loadHistorySnapshot();

    expect(titles(snapshot)).toEqual(['Shown']);
  });

  it('returns nothing when every work is excluded', async () => {
    const deleted = await createReadableWork('Deleted', stamp(1));
    await workRepo.softDeleteWork(deleted.id);
    await createReadableWork('Hidden', stamp(2), { hiddenFromHistoryAt: stamp(3) });
    await createReadableWork('Never read', null);

    expect(await loadHistorySnapshot()).toEqual({ works: [], files: [], progress: [] });
  });

  it('orders works by lastReadAt desc, whatever the creation order', async () => {
    await createReadableWork('Middle', stamp(20));
    await createReadableWork('Newest', stamp(30));
    await createReadableWork('Oldest', stamp(10));

    expect(titles(await loadHistorySnapshot())).toEqual(['Newest', 'Middle', 'Oldest']);
  });

  it('orders by lastReadAt, not by updatedAt', async () => {
    const older = await createReadableWork('Read earlier', stamp(10));
    await createReadableWork('Read later', stamp(20));
    await workRepo.update(older.id, { description: 'edited after' });

    expect(titles(await loadHistorySnapshot())).toEqual(['Read later', 'Read earlier']);
  });

  it('stops at the cap, and hidden or deleted works do not use up a slot', async () => {
    const readable: string[] = [];
    for (let index = 0; index <= ACTIVITY_LIMIT; index += 1) {
      const work = await createReadableWork(`Readable ${index}`, stamp(index));
      await createFile(work.id);
      readable.push(work.title);
    }
    // Newer than every readable work, yet excluded: they must not push readable ones out.
    for (let index = 0; index < 5; index += 1) {
      await createReadableWork(`Hidden ${index}`, stamp(1000 + index), {
        hiddenFromHistoryAt: stamp(2000),
      });
    }
    const deleted = await createReadableWork('Deleted', stamp(1100));
    await workRepo.softDeleteWork(deleted.id);

    const snapshot = await loadHistorySnapshot();

    expect(ACTIVITY_LIMIT).toBe(200);
    expect(snapshot.works).toHaveLength(ACTIVITY_LIMIT);
    // 201 readable works (0..200): the oldest one is the one left out.
    expect(titles(snapshot)).toEqual(readable.slice(1).reverse());
    expect(snapshot.files).toHaveLength(ACTIVITY_LIMIT);
  });

  it('returns only the active files and progress of the returned works', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(stamp(100)));
    const shown = await createWorkWithFiles(3, { title: 'Shown' });
    for (const file of shown.files) {
      await progressRepo.recordReadingSession({
        workFileId: file.id,
        locator: cbzLocator(2),
        fraction: 0.1,
        reachedEnd: false,
      });
    }
    // One of its files is deleted: file and progress go away.
    await workRepo.softDeleteFiles([shown.files[2]!.id]);

    vi.setSystemTime(new Date(stamp(200)));
    const hidden = await createWorkWithFiles(2, { title: 'Hidden' });
    await progressRepo.recordReadingSession({
      workFileId: hidden.files[0]!.id,
      locator: cbzLocator(1),
      fraction: 0.1,
      reachedEnd: false,
    });
    await workRepo.hideFromHistory(hidden.work.id);

    const unread = await createWorkWithFiles(1, { title: 'Unread' });
    await progressRepo.markRead([unread.files[0]!.id]);

    const snapshot = await loadHistorySnapshot();

    expect(titles(snapshot)).toEqual(['Shown']);
    expect(snapshot.files.map((file) => file.id).sort()).toEqual(
      [shown.files[0]!.id, shown.files[1]!.id].sort(),
    );
    expect(snapshot.progress.map((row) => row.workFileId).sort()).toEqual(
      [shown.files[0]!.id, shown.files[1]!.id].sort(),
    );
    expect(snapshot.files.every((file) => file.deletedAt === null)).toBe(true);
    expect(snapshot.progress.every((row) => row.deletedAt === null)).toBe(true);
  });
});

describe('history and manual marks / hiding', () => {
  it('hiding removes the work from the snapshot, keeps its Progress, and a new session restores it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(stamp(10)));
    const { work, files } = await createWorkWithFiles(2, { title: 'Hideable' });
    await progressRepo.recordReadingSession({
      workFileId: files[0]!.id,
      locator: cbzLocator(4),
      fraction: 0.2,
      reachedEnd: false,
    });
    expect(titles(await loadHistorySnapshot())).toEqual(['Hideable']);
    const progressBefore = await progressRepo.listByWork(work.id);

    vi.setSystemTime(new Date(stamp(20)));
    await workRepo.hideFromHistory(work.id);

    expect(await loadHistorySnapshot()).toEqual({ works: [], files: [], progress: [] });
    expect(await progressRepo.listByWork(work.id)).toEqual(progressBefore);

    vi.setSystemTime(new Date(stamp(30)));
    await progressRepo.recordReadingSession({
      workFileId: files[0]!.id,
      locator: cbzLocator(6),
      fraction: 0.3,
      reachedEnd: false,
    });

    const snapshot = await loadHistorySnapshot();
    expect(titles(snapshot)).toEqual(['Hideable']);
    expect(snapshot.works[0]!.lastReadAt).toBe(stamp(30));
    expect(snapshot.works[0]!.hiddenFromHistoryAt).toBeNull();
  });

  it('markRead and markUnread on an older work do not move it above a newer one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(stamp(10)));
    const older = await createWorkWithFiles(2, { title: 'Older' });
    await progressRepo.recordReadingSession({
      workFileId: older.files[0]!.id,
      locator: cbzLocator(3),
      fraction: 0.2,
      reachedEnd: false,
    });
    vi.setSystemTime(new Date(stamp(20)));
    const newer = await createWorkWithFiles(1, { title: 'Newer' });
    await progressRepo.recordReadingSession({
      workFileId: newer.files[0]!.id,
      locator: cbzLocator(3),
      fraction: 0.2,
      reachedEnd: false,
    });
    expect(titles(await loadHistorySnapshot())).toEqual(['Newer', 'Older']);

    vi.setSystemTime(new Date(stamp(30)));
    await progressRepo.markRead([older.files[1]!.id]);
    let snapshot = await loadHistorySnapshot();
    expect(titles(snapshot)).toEqual(['Newer', 'Older']);
    expect(snapshot.works[1]!.lastReadAt).toBe(stamp(10));

    vi.setSystemTime(new Date(stamp(40)));
    await progressRepo.markUnread([older.files[1]!.id]);
    snapshot = await loadHistorySnapshot();
    expect(titles(snapshot)).toEqual(['Newer', 'Older']);
    expect(snapshot.works[1]!.lastReadAt).toBe(stamp(10));
  });
});

describe('loadNewFilesSnapshot', () => {
  it('returns empty lists on an empty database', async () => {
    expect(await loadNewFilesSnapshot()).toEqual({
      files: [],
      works: [],
      firstFileIds: new Set(),
    });
  });

  it('orders files by importedAt desc, whatever the creation order', async () => {
    const work = await createReadableWork('Series', null);
    const middle = await createFile(work.id, { label: 'B', importedAt: stamp(20) });
    const newest = await createFile(work.id, { label: 'C', importedAt: stamp(30) });
    const oldest = await createFile(work.id, { label: 'A', importedAt: stamp(10) });

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files.map((file) => file.id)).toEqual([newest.id, middle.id, oldest.id]);
  });

  it('stops at the cap, keeping the newest files', async () => {
    const work = await createReadableWork('Big series', null);
    for (let index = 0; index <= ACTIVITY_LIMIT; index += 1) {
      await createFile(work.id, { label: `Cap. ${index}`, importedAt: stamp(index) });
    }

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files).toHaveLength(ACTIVITY_LIMIT);
    expect(snapshot.files[0]!.importedAt).toBe(stamp(ACTIVITY_LIMIT));
    expect(snapshot.files.at(-1)!.importedAt).toBe(stamp(1));
    expect(snapshot.works.map((row) => row.id)).toEqual([work.id]);
  });

  it('leaves out deleted files', async () => {
    const { files } = await createWorkWithFiles(3, { title: 'Series' });
    await workRepo.softDeleteFiles([files[1]!.id]);

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files.map((file) => file.id).sort()).toEqual(
      [files[0]!.id, files[2]!.id].sort(),
    );
  });

  it('leaves out files of a deleted or missing work, and they do not count toward the cap', async () => {
    const keeper = await createReadableWork('Keeper', null);
    for (let index = 0; index < ACTIVITY_LIMIT; index += 1) {
      await createFile(keeper.id, { label: `Cap. ${index}`, importedAt: stamp(index) });
    }
    // Newer than every file of the keeper, yet not eligible.
    const ghost = await createReadableWork('Ghost', null);
    await createFile(ghost.id, { label: 'Ghost 1', importedAt: stamp(1000) });
    await createFile(ghost.id, { label: 'Ghost 2', importedAt: stamp(1001) });
    await softDeleteWorkRowOnly(ghost);
    await createFile(newId(), { label: 'Orphan', importedAt: stamp(1002) });

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files).toHaveLength(ACTIVITY_LIMIT);
    expect(snapshot.files.every((file) => file.workId === keeper.id)).toBe(true);
    expect(snapshot.works.map((row) => row.id)).toEqual([keeper.id]);
  });

  it('returns each work once, with only the works of the returned files', async () => {
    const first = await createWorkWithFiles(3, { title: 'First' });
    const second = await createWorkWithFiles(2, { title: 'Second' });
    await createWorkWithFiles(0, { title: 'No files' });

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files).toHaveLength(5);
    expect(snapshot.works.map((row) => row.id).sort()).toEqual(
      [first.work.id, second.work.id].sort(),
    );
  });

  it('returns the only file of a work as its first file', async () => {
    const work = await createReadableWork('Solo', null);
    const file = await createFile(work.id, { importedAt: stamp(10) });

    const snapshot = await loadNewFilesSnapshot();

    expect([...snapshot.firstFileIds]).toEqual([file.id]);
  });

  it('ties files imported in the same second and picks the first in reading order', async () => {
    const work = await createReadableWork('Series', null);
    const firstInReadingOrder = await createFile(work.id, {
      label: 'Cap. 1',
      fileName: 'cap-1.cbz',
      number: 1,
      sortIndex: 1,
      importedAt: '2026-01-01T00:00:10.900Z',
    });
    await createFile(work.id, {
      label: 'Cap. 2',
      fileName: 'cap-2.cbz',
      number: 2,
      sortIndex: 2,
      importedAt: '2026-01-01T00:00:10.100Z',
    });

    const snapshot = await loadNewFilesSnapshot();

    expect([...snapshot.firstFileIds]).toEqual([firstInReadingOrder.id]);
  });

  it('compares importedAt by time, not by text', async () => {
    const work = await createReadableWork('Offsets', null);
    // 00:00 UTC, written with an offset so its text sorts after the later 02:00 UTC stamp.
    const early = await createFile(work.id, {
      importedAt: '2026-01-01T03:00:00+03:00',
    });
    await createFile(work.id, { importedAt: '2026-01-01T02:00:00Z' });

    const snapshot = await loadNewFilesSnapshot();

    expect([...snapshot.firstFileIds]).toEqual([early.id]);
  });

  it('keeps the old first file when a new chapter is added later', async () => {
    const work = await createReadableWork('Series', null);
    const first = await createFile(work.id, {
      label: 'Cap. 1',
      number: 1,
      sortIndex: 1,
      importedAt: stamp(10),
    });
    const added = await createFile(work.id, {
      label: 'Cap. 2',
      number: 2,
      sortIndex: 2,
      importedAt: stamp(20),
    });

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files.map((file) => file.id)).toEqual([added.id, first.id]);
    expect([...snapshot.firstFileIds]).toEqual([first.id]);
  });

  it('points to a first file outside the 200-file page, so no file on screen is first', async () => {
    const work = await createReadableWork('Long series', null);
    const files: WorkFile[] = [];
    for (let index = 0; index <= ACTIVITY_LIMIT; index += 1) {
      files.push(
        await createFile(work.id, {
          label: `Cap. ${index}`,
          number: index,
          sortIndex: index,
          importedAt: stamp(index),
        }),
      );
    }
    const oldest = files[0]!;

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files).toHaveLength(ACTIVITY_LIMIT);
    expect(snapshot.firstFileIds.size).toBe(1);
    expect(snapshot.firstFileIds.has(oldest.id)).toBe(true);
    expect(snapshot.files.every((file) => !snapshot.firstFileIds.has(file.id))).toBe(true);
  });

  it('moves to the next file when the first file is deleted', async () => {
    const work = await createReadableWork('Series', null);
    const first = await createFile(work.id, {
      label: 'Cap. 1',
      number: 1,
      sortIndex: 1,
      importedAt: stamp(10),
    });
    const next = await createFile(work.id, {
      label: 'Cap. 2',
      number: 2,
      sortIndex: 2,
      importedAt: stamp(20),
    });

    await workRepo.softDeleteFiles([first.id]);

    const snapshot = await loadNewFilesSnapshot();

    expect(snapshot.files.map((file) => file.id)).toEqual([next.id]);
    expect([...snapshot.firstFileIds]).toEqual([next.id]);
  });
});
