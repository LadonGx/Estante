import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@estante/shared';
import { db, resetDbForTests } from '../db';
import { loadHistorySnapshot } from './activity-repo';
import { categoryRepo } from './category-repo';
import { progressRepo } from './progress-repo';
import { workCategoryRepo } from './work-category-repo';
import { workRepo } from './work-repo';
import { createWorkWithFiles, workInput } from './test-fixtures';

const T1 = '2026-03-01T10:00:00.000Z';
const T2 = '2026-03-02T10:00:00.000Z';
const T3 = '2026-03-03T10:00:00.000Z';

function at(iso: string): void {
  vi.setSystemTime(new Date(iso));
}

async function currentWork(workId: string): Promise<Work> {
  const work = await workRepo.get(workId);
  if (!work) throw new Error('work missing');
  return work;
}

async function readWork(workId: string): Promise<Work | undefined> {
  return workRepo.get(workId, { includeDeleted: true });
}

async function createVisibleWork(title: string, lastReadAt: string | null): Promise<Work> {
  return workRepo.create(workInput({ title, sortTitle: title.toLowerCase(), lastReadAt }));
}

function byId<T extends { id: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.id.localeCompare(b.id));
}

async function recordSession(workFileId: string, pageIndex: number): Promise<void> {
  await progressRepo.recordReadingSession({
    workFileId,
    locator: { type: 'cbz', pageIndex, total: 20 },
    fraction: 0.1,
    reachedEnd: false,
  });
}

beforeEach(async () => {
  await resetDbForTests();
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T1);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('workRepo.unhideFromHistory', () => {
  it('clears hiddenFromHistoryAt and moves updatedAt, keeping everything else', async () => {
    const { work } = await createWorkWithFiles(1);
    await workRepo.hideFromHistory(work.id);
    const hidden = await currentWork(work.id);
    expect(hidden.hiddenFromHistoryAt).toBe(T1);
    expect(hidden.updatedAt).toBe(T1);

    at(T2);
    await workRepo.unhideFromHistory(work.id);
    const visible = await currentWork(work.id);
    expect(visible).toEqual({
      ...hidden,
      hiddenFromHistoryAt: null,
      updatedAt: T2,
    });
    expect(visible.id).toBe(work.id);
    expect(visible.lastReadAt).toBe(hidden.lastReadAt);
    expect(await workRepo.get(work.id)).toEqual(visible);
  });

  it('does not write when the work is already visible', async () => {
    const { work } = await createWorkWithFiles(1);
    const visible = await currentWork(work.id);
    expect(visible.hiddenFromHistoryAt).toBeNull();
    expect(visible.updatedAt).toBe(T1);

    at(T2);
    await workRepo.unhideFromHistory(work.id);
    expect(await currentWork(work.id)).toEqual(visible);
    expect((await currentWork(work.id)).updatedAt).toBe(T1);
  });

  it('does not write for a deleted work', async () => {
    const { work } = await createWorkWithFiles(1);
    await workRepo.hideFromHistory(work.id);
    at(T2);
    await workRepo.softDeleteWork(work.id);
    const tombstone = await workRepo.get(work.id, { includeDeleted: true });
    if (!tombstone) throw new Error('expected a tombstone');
    expect(tombstone.deletedAt).toBe(T2);
    expect(tombstone.hiddenFromHistoryAt).toBe(T1);

    at(T3);
    await workRepo.unhideFromHistory(work.id);
    expect(await workRepo.get(work.id)).toBeUndefined();
    expect(await workRepo.get(work.id, { includeDeleted: true })).toEqual(tombstone);
    expect((await workRepo.get(work.id, { includeDeleted: true }))?.updatedAt).toBe(T2);
  });

  it('ignores an unknown work id', async () => {
    await expect(
      workRepo.unhideFromHistory('0190a000-0000-7000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });
});

describe('workRepo.clearHistory', () => {
  it('hides all 250 visible works, far beyond the page cap, with one timestamp', async () => {
    const works: Work[] = [];
    for (let index = 0; index < 250; index += 1) {
      works.push(await createVisibleWork(`Work ${index}`, T1));
    }
    expect((await loadHistorySnapshot()).works).toHaveLength(200);

    at(T2);
    await workRepo.clearHistory();

    expect(await loadHistorySnapshot()).toEqual({ works: [], files: [], progress: [] });
    expect(await workRepo.list()).toHaveLength(250);
    for (const work of works) {
      expect(await currentWork(work.id)).toEqual({
        ...work,
        hiddenFromHistoryAt: T2,
        updatedAt: T2,
      });
      expect((await currentWork(work.id)).lastReadAt).toBe(T1);
    }
  });

  it('leaves progress, files, links and excluded works untouched', async () => {
    const visible = await createWorkWithFiles(2, { title: 'Visible' });
    await recordSession(visible.files[0]!.id, 3);
    const category = await categoryRepo.create('Favoritos');
    await workCategoryRepo.setCategoriesForWork(visible.work.id, [category.id]);
    const visibleBefore = await currentWork(visible.work.id);

    const hidden = await createWorkWithFiles(1, { title: 'Hidden' });
    await recordSession(hidden.files[0]!.id, 1);
    await workRepo.hideFromHistory(hidden.work.id);

    const deleted = await createWorkWithFiles(1, { title: 'Deleted' });
    await recordSession(deleted.files[0]!.id, 1);
    await workRepo.softDeleteWork(deleted.work.id);

    const unread = await createWorkWithFiles(1, { title: 'Unread' });

    const hiddenBefore = await readWork(hidden.work.id);
    const deletedBefore = await readWork(deleted.work.id);
    const unreadBefore = await readWork(unread.work.id);
    const rowsBefore = {
      files: byId(await db.workFiles.toArray()),
      progress: byId(await db.progress.toArray()),
      links: byId(await db.workCategories.toArray()),
    };

    at(T2);
    await workRepo.clearHistory();

    expect(await currentWork(visible.work.id)).toEqual({
      ...visibleBefore,
      hiddenFromHistoryAt: T2,
      updatedAt: T2,
    });
    expect((await currentWork(visible.work.id)).lastReadAt).toBe(T1);
    expect(await readWork(hidden.work.id)).toEqual(hiddenBefore);
    expect(await readWork(deleted.work.id)).toEqual(deletedBefore);
    expect(await readWork(unread.work.id)).toEqual(unreadBefore);
    expect(byId(await db.workFiles.toArray())).toEqual(rowsBefore.files);
    expect(byId(await db.progress.toArray())).toEqual(rowsBefore.progress);
    expect(byId(await db.workCategories.toArray())).toEqual(rowsBefore.links);
  });

  it('brings a work back when it is read again', async () => {
    const { work, files } = await createWorkWithFiles(1, { title: 'Again' });
    await recordSession(files[0]!.id, 1);

    at(T2);
    await workRepo.clearHistory();
    expect((await loadHistorySnapshot()).works).toEqual([]);

    at(T3);
    await recordSession(files[0]!.id, 2);

    const snapshot = await loadHistorySnapshot();
    expect(snapshot.works.map((row) => row.id)).toEqual([work.id]);
    expect(snapshot.works[0]!.lastReadAt).toBe(T3);
    expect(snapshot.works[0]!.hiddenFromHistoryAt).toBeNull();
  });

  it('keeps unhideFromHistory working after clearing', async () => {
    const { work, files } = await createWorkWithFiles(1, { title: 'Unhide' });
    await recordSession(files[0]!.id, 1);

    at(T2);
    await workRepo.clearHistory();
    const cleared = await currentWork(work.id);
    expect(cleared.hiddenFromHistoryAt).toBe(T2);

    at(T3);
    await workRepo.unhideFromHistory(work.id);

    const restored = await currentWork(work.id);
    expect(restored).toEqual({ ...cleared, hiddenFromHistoryAt: null, updatedAt: T3 });
    expect(restored.lastReadAt).toBe(T1);
    expect((await loadHistorySnapshot()).works.map((row) => row.id)).toEqual([work.id]);
  });

  it('rolls back every work when a write fails in the middle', async () => {
    await createVisibleWork('A', T1);
    await createVisibleWork('B', T1);
    await createVisibleWork('C', T1);
    const before = byId(await db.works.toArray());

    at(T2);
    const originalPut = db.works.put.bind(db.works);
    let calls = 0;
    vi.spyOn(db.works, 'put').mockImplementation((record) => {
      calls += 1;
      if (calls === 2) throw new Error('boom');
      return originalPut(record);
    });

    await expect(workRepo.clearHistory()).rejects.toThrow('boom');
    vi.restoreAllMocks();

    expect(byId(await db.works.toArray())).toEqual(before);
  });

  it('does nothing on an empty history', async () => {
    const put = vi.spyOn(db.works, 'put');

    at(T2);
    await expect(workRepo.clearHistory()).resolves.toBeUndefined();

    expect(put).not.toHaveBeenCalled();
    expect(await db.works.count()).toBe(0);
  });

  it('does not rewrite hidden, deleted or unread works when nothing is visible', async () => {
    const hidden = await createVisibleWork('Hidden', T1);
    await workRepo.hideFromHistory(hidden.id);
    const deleted = await createVisibleWork('Deleted', T1);
    await workRepo.softDeleteWork(deleted.id);
    await createVisibleWork('Unread', null);
    const before = byId(await db.works.toArray());
    const put = vi.spyOn(db.works, 'put');

    at(T2);
    await workRepo.clearHistory();

    expect(put).not.toHaveBeenCalled();
    expect(byId(await db.works.toArray())).toEqual(before);
  });
});
