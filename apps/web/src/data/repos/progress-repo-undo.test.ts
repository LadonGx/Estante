import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { progressSchema, type Locator, type Progress, type Work } from '@estante/shared';
import { db, resetDbForTests } from '../db';
import { applySoftDelete } from './base-repo';
import { progressRepo } from './progress-repo';
import { workRepo } from './work-repo';
import { createWorkWithFiles, requireProgress } from './test-fixtures';

const T1 = '2026-03-01T10:00:00.000Z';
const T2 = '2026-03-02T10:00:00.000Z';
const T3 = '2026-03-03T10:00:00.000Z';
const T4 = '2026-03-04T10:00:00.000Z';
const T5 = '2026-03-05T10:00:00.000Z';
const T6 = '2026-03-06T10:00:00.000Z';
const T7 = '2026-03-07T10:00:00.000Z';

const UNKNOWN_ID = '0190a000-0000-7000-8000-000000000000';

function at(iso: string): void {
  vi.setSystemTime(new Date(iso));
}

function cbzLocator(pageIndex: number): Locator {
  return { type: 'cbz', pageIndex, total: 20 };
}

function pickValues(row: Progress) {
  return {
    locator: row.locator,
    fraction: row.fraction,
    completed: row.completed,
    lastReadAt: row.lastReadAt,
  };
}

async function read(
  workFileId: string,
  pageIndex: number,
  fraction: number,
  reachedEnd = false,
): Promise<void> {
  await progressRepo.recordReadingSession({
    workFileId,
    locator: cbzLocator(pageIndex),
    fraction,
    reachedEnd,
  });
}

async function currentWork(workId: string): Promise<Work> {
  const work = await workRepo.get(workId);
  if (!work) throw new Error('work missing');
  return work;
}

beforeEach(async () => {
  await resetDbForTests();
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T1);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('progressRepo.undoMark', () => {
  it('restores the exact previous progress after undoing markRead', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await read(file.id, 7, 0.35);
    const before = await requireProgress(file.id);
    const workBefore = await currentWork(work.id);

    at(T2);
    const undo = await progressRepo.markRead([file.id]);
    expect(undo).toEqual({
      entries: [{ workFileId: file.id, before: pickValues(before), writtenAt: T2 }],
    });
    const marked = await requireProgress(file.id);
    expect(marked).toMatchObject({
      locator: null,
      fraction: 1,
      completed: true,
      lastReadAt: T1,
      updatedAt: T2,
    });

    at(T3);
    await progressRepo.undoMark(undo);
    const restored = await requireProgress(file.id);
    expect(restored).toEqual({ ...before, updatedAt: T3 });
    expect(restored.id).toBe(before.id);
    expect(restored.createdAt).toBe(before.createdAt);
    expect(await progressRepo.list()).toHaveLength(1);
    // The recomputed value did not change, so the work was not written.
    expect(await currentWork(work.id)).toEqual(workBefore);
  });

  it('restores the exact previous progress after undoing markUnread', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await read(file.id, 19, 1, true);
    at(T2);
    await read(file.id, 3, 0.15);
    const before = await requireProgress(file.id);
    expect(before).toMatchObject({
      locator: cbzLocator(3),
      fraction: 0.15,
      completed: true,
      lastReadAt: T2,
    });
    expect((await currentWork(work.id)).lastReadAt).toBe(T2);

    at(T3);
    const undo = await progressRepo.markUnread([file.id]);
    expect(undo).toEqual({
      entries: [{ workFileId: file.id, before: pickValues(before), writtenAt: T3 }],
    });
    expect(await requireProgress(file.id)).toMatchObject({
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T3,
    });
    expect((await currentWork(work.id)).lastReadAt).toBeNull();

    at(T4);
    await progressRepo.undoMark(undo);
    const restored = await requireProgress(file.id);
    expect(restored).toEqual({ ...before, updatedAt: T4 });
    expect(restored.id).toBe(before.id);
    expect(restored.createdAt).toBe(before.createdAt);
    expect(await progressRepo.list()).toHaveLength(1);
    const restoredWork = await currentWork(work.id);
    expect(restoredWork.lastReadAt).toBe(T2);
    expect(restoredWork.updatedAt).toBe(T4);
  });

  it('treats a file never opened before as having no previous row (markRead)', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    const workBefore = await currentWork(work.id);

    at(T2);
    const undo = await progressRepo.markRead([file.id]);
    expect(undo).toEqual({
      entries: [{ workFileId: file.id, before: null, writtenAt: T2 }],
    });
    const marked = await requireProgress(file.id);
    expect(marked).toMatchObject({
      workId: work.id,
      workFileId: file.id,
      locator: null,
      fraction: 1,
      completed: true,
      lastReadAt: null,
      updatedAt: T2,
      createdAt: T2,
    });

    at(T3);
    await progressRepo.undoMark(undo);
    const restored = await requireProgress(file.id);
    expect(restored).toMatchObject({
      id: marked.id,
      createdAt: marked.createdAt,
      workId: work.id,
      workFileId: file.id,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T3,
    });
    expect(await progressRepo.list()).toHaveLength(1);
    expect(await currentWork(work.id)).toEqual(workBefore);
  });

  it('treats a file never opened before as having no previous row (markUnread)', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    const workBefore = await currentWork(work.id);

    at(T2);
    const undo = await progressRepo.markUnread([file.id]);
    expect(undo).toEqual({
      entries: [{ workFileId: file.id, before: null, writtenAt: T2 }],
    });
    const marked = await requireProgress(file.id);
    expect(marked).toMatchObject({
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T2,
    });

    at(T3);
    await progressRepo.undoMark(undo);
    const restored = await requireProgress(file.id);
    expect(restored).toMatchObject({
      id: marked.id,
      createdAt: marked.createdAt,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T3,
    });
    expect(await progressRepo.list()).toHaveLength(1);
    expect(await currentWork(work.id)).toEqual(workBefore);
  });

  it('treats a soft-deleted previous row as no previous row for markRead and markUnread', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const [a, b] = [files[0]!, files[1]!];
    await read(a.id, 5, 0.5);
    await read(b.id, 9, 0.9);
    const [previousA, previousB] = [await requireProgress(a.id), await requireProgress(b.id)];
    at(T2);
    await db.progress.put(applySoftDelete(progressSchema, previousA, T2));
    await db.progress.put(applySoftDelete(progressSchema, previousB, T2));

    at(T3);
    const undo = {
      entries: [
        ...(await progressRepo.markRead([a.id])).entries,
        ...(await progressRepo.markUnread([b.id])).entries,
      ],
    };
    expect(undo.entries).toEqual([
      { workFileId: a.id, before: null, writtenAt: T3 },
      { workFileId: b.id, before: null, writtenAt: T3 },
    ]);
    const markedA = await requireProgress(a.id);
    expect(markedA).toMatchObject({
      id: previousA.id,
      createdAt: previousA.createdAt,
      deletedAt: null,
      locator: null,
      fraction: 1,
      completed: true,
      lastReadAt: T1,
      updatedAt: T3,
    });
    expect(await requireProgress(b.id)).toMatchObject({
      id: previousB.id,
      createdAt: previousB.createdAt,
      deletedAt: null,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T3,
    });

    at(T4);
    await progressRepo.undoMark(undo);
    expect(await requireProgress(a.id)).toMatchObject({
      id: previousA.id,
      createdAt: previousA.createdAt,
      deletedAt: null,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T4,
    });
    expect(await requireProgress(b.id)).toMatchObject({
      id: previousB.id,
      createdAt: previousB.createdAt,
      deletedAt: null,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
      updatedAt: T4,
    });
    expect(await progressRepo.list({ includeDeleted: true })).toHaveLength(2);
    const restoredWork = await currentWork(work.id);
    expect(restoredWork.lastReadAt).toBeNull();
    expect(restoredWork.updatedAt).toBe(T4);
  });

  it('marks and undoes a whole series at once', async () => {
    const { work, files } = await createWorkWithFiles(3);
    const [a, b, c] = [files[0]!, files[1]!, files[2]!];
    await read(a.id, 2, 0.2);
    at(T2);
    await read(b.id, 8, 0.4);
    at(T3);
    await read(c.id, 14, 0.7);
    const previous = await Promise.all(files.map((file) => requireProgress(file.id)));
    expect((await currentWork(work.id)).lastReadAt).toBe(T3);

    at(T4);
    const readUndo = await progressRepo.markRead(files.map((file) => file.id));
    expect(readUndo.entries).toEqual(
      files.map((file, index) => ({
        workFileId: file.id,
        before: pickValues(previous[index]!),
        writtenAt: T4,
      })),
    );
    for (const file of files) {
      expect(await requireProgress(file.id)).toMatchObject({
        completed: true,
        fraction: 1,
        locator: null,
      });
    }

    at(T5);
    await progressRepo.undoMark(readUndo);
    for (const [index, file] of files.entries()) {
      expect(await requireProgress(file.id)).toEqual({
        ...previous[index]!,
        updatedAt: T5,
      });
    }
    expect(await progressRepo.list()).toHaveLength(3);
    expect((await currentWork(work.id)).lastReadAt).toBe(T3);

    at(T6);
    const beforeUnread = await Promise.all(files.map((file) => requireProgress(file.id)));
    const unreadUndo = await progressRepo.markUnread(files.map((file) => file.id));
    expect(unreadUndo.entries).toEqual(
      files.map((file, index) => ({
        workFileId: file.id,
        before: pickValues(beforeUnread[index]!),
        writtenAt: T6,
      })),
    );
    expect((await currentWork(work.id)).lastReadAt).toBeNull();

    at(T7);
    await progressRepo.undoMark(unreadUndo);
    for (const [index, file] of files.entries()) {
      expect(await requireProgress(file.id)).toEqual({
        ...beforeUnread[index]!,
        updatedAt: T7,
      });
    }
    const restoredWork = await currentWork(work.id);
    expect(restoredWork.lastReadAt).toBe(T3);
    expect(restoredWork.updatedAt).toBe(T7);
  });

  it('does not overwrite a file read again since the mark', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await read(file.id, 2, 0.2);
    at(T2);
    const undo = await progressRepo.markRead([file.id]);

    at(T3);
    await read(file.id, 10, 0.6);
    const reread = await requireProgress(file.id);
    const workAfterReading = await currentWork(work.id);
    expect(reread).toMatchObject({
      locator: cbzLocator(10),
      fraction: 0.6,
      completed: true,
      lastReadAt: T3,
      updatedAt: T3,
    });

    at(T4);
    await progressRepo.undoMark(undo);
    expect(await requireProgress(file.id)).toEqual(reread);
    expect(await currentWork(work.id)).toEqual(workAfterReading);
    expect(await progressRepo.list()).toHaveLength(1);
  });

  it('restores the other files when one was read again since the mark', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const [a, b] = [files[0]!, files[1]!];
    await read(a.id, 2, 0.2);
    at(T2);
    await read(b.id, 8, 0.4);
    const beforeB = await requireProgress(b.id);

    at(T3);
    const undo = await progressRepo.markUnread([a.id, b.id]);
    at(T4);
    await read(a.id, 12, 0.6);
    const rereadA = await requireProgress(a.id);
    const workAfterReading = await currentWork(work.id);
    expect(workAfterReading.lastReadAt).toBe(T4);

    at(T5);
    await progressRepo.undoMark(undo);
    expect(await requireProgress(a.id)).toEqual(rereadA);
    expect(await requireProgress(b.id)).toEqual({ ...beforeB, updatedAt: T5 });
    expect(await currentWork(work.id)).toEqual(workAfterReading);
    expect(await progressRepo.list()).toHaveLength(2);
  });

  it('skips a file deleted since the mark and restores the others', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const [a, b] = [files[0]!, files[1]!];
    await read(a.id, 6, 0.3);
    at(T2);
    await read(b.id, 9, 0.45);
    const beforeB = await requireProgress(b.id);

    at(T3);
    const undo = await progressRepo.markUnread([a.id, b.id]);
    at(T4);
    await workRepo.softDeleteFiles([a.id]);
    const deletedProgress = await progressRepo.getByWorkFileId(a.id, { includeDeleted: true });
    expect(deletedProgress?.deletedAt).toBe(T4);

    at(T5);
    await progressRepo.undoMark(undo);
    expect(await requireProgress(b.id)).toEqual({ ...beforeB, updatedAt: T5 });
    expect(await progressRepo.getByWorkFileId(a.id)).toBeUndefined();
    expect(await progressRepo.getByWorkFileId(a.id, { includeDeleted: true })).toEqual(
      deletedProgress,
    );
    expect(await progressRepo.list()).toHaveLength(1);
    const restoredWork = await currentWork(work.id);
    expect(restoredWork.lastReadAt).toBe(T2);
    expect(restoredWork.updatedAt).toBe(T5);
  });

  it('skips an entry whose active progress row is missing', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    at(T2);
    const undo = await progressRepo.markRead([file.id]);
    const marked = await requireProgress(file.id);
    const workBefore = await currentWork(work.id);
    at(T3);
    const tombstone = applySoftDelete(progressSchema, marked, T3);
    await db.progress.put(tombstone);

    at(T4);
    await progressRepo.undoMark(undo);
    expect(await progressRepo.getByWorkFileId(file.id)).toBeUndefined();
    expect(await progressRepo.getByWorkFileId(file.id, { includeDeleted: true })).toEqual(
      tombstone,
    );
    expect(await progressRepo.list({ includeDeleted: true })).toHaveLength(1);
    expect(await currentWork(work.id)).toEqual(workBefore);
  });

  it('recomputes Work.lastReadAt from the remaining files after undoing markUnread', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const [a, b] = [files[0]!, files[1]!];
    await read(a.id, 3, 0.3);
    at(T3);
    await read(b.id, 7, 0.7);
    expect((await currentWork(work.id)).lastReadAt).toBe(T3);

    at(T4);
    const undo = await progressRepo.markUnread([b.id]);
    expect((await currentWork(work.id)).lastReadAt).toBe(T1);
    expect((await currentWork(work.id)).updatedAt).toBe(T4);

    at(T5);
    await progressRepo.undoMark(undo);
    const restoredWork = await currentWork(work.id);
    expect(restoredWork.lastReadAt).toBe(T3);
    expect(restoredWork.updatedAt).toBe(T5);
  });

  it('is harmless when the same undo is applied twice', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await read(file.id, 4, 0.4);
    at(T2);
    const undo = await progressRepo.markRead([file.id]);
    at(T3);
    await progressRepo.undoMark(undo);
    const restored = await requireProgress(file.id);
    const workRestored = await currentWork(work.id);

    at(T4);
    await progressRepo.undoMark(undo);
    expect(await requireProgress(file.id)).toEqual(restored);
    expect(await currentWork(work.id)).toEqual(workRestored);
    expect(await progressRepo.list()).toHaveLength(1);
  });

  it('returns no entry for unknown, duplicated or deleted files', async () => {
    const { files } = await createWorkWithFiles(3);
    const [a, b, deleted] = [files[0]!, files[1]!, files[2]!];
    await workRepo.softDeleteFiles([deleted.id]);

    at(T2);
    const readUndo = await progressRepo.markRead([a.id, a.id, UNKNOWN_ID, deleted.id]);
    expect(readUndo).toEqual({
      entries: [{ workFileId: a.id, before: null, writtenAt: T2 }],
    });
    expect(await progressRepo.list()).toHaveLength(1);

    at(T3);
    const unreadUndo = await progressRepo.markUnread([a.id, b.id, b.id, UNKNOWN_ID, deleted.id]);
    expect(unreadUndo.entries).toEqual([
      {
        workFileId: a.id,
        before: { locator: null, fraction: 1, completed: true, lastReadAt: null },
        writtenAt: T3,
      },
      { workFileId: b.id, before: null, writtenAt: T3 },
    ]);
    expect(await progressRepo.list()).toHaveLength(2);
  });

  it('uses the current workId of a file moved since the mark', async () => {
    const source = await createWorkWithFiles(1, { title: 'Source' });
    const target = await createWorkWithFiles(0, { title: 'Target' });
    const moved = source.files[0]!;
    await read(moved.id, 4, 0.4);
    const before = await requireProgress(moved.id);
    expect(before.workId).toBe(source.work.id);

    at(T2);
    const undo = await progressRepo.markUnread([moved.id]);
    expect(undo.entries).toEqual([
      { workFileId: moved.id, before: pickValues(before), writtenAt: T2 },
    ]);

    // The move keeps the same timestamp here, so `updatedAt` still matches `writtenAt` and the
    // undo actually runs; it must use the file's new work, not the one stored before the move.
    const move = await workRepo.moveFilesToWork([moved.id], target.work.id);
    expect(move.emptiedWorkIds).toEqual([source.work.id]);
    const movedProgress = await requireProgress(moved.id);
    expect(movedProgress).toMatchObject({ workId: target.work.id, updatedAt: T2 });

    at(T3);
    await progressRepo.undoMark(undo);
    const restored = await requireProgress(moved.id);
    expect(restored).toEqual({
      ...before,
      workId: target.work.id,
      updatedAt: T3,
    });
    expect(await progressRepo.listByWork(target.work.id)).toHaveLength(1);
    expect(await progressRepo.listByWork(source.work.id)).toEqual([]);
    expect(await workRepo.get(source.work.id)).toBeUndefined();
    const targetWork = await currentWork(target.work.id);
    expect(targetWork.lastReadAt).toBe(T1);
    expect(targetWork.updatedAt).toBe(T3);
  });
});
