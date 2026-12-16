import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, resetDbForTests } from '../db';
import { MemoryFileStore } from '../file-store/memory-file-store';
import { setFileStore } from '../file-store';
import { categoryRepo } from './category-repo';
import { progressRepo } from './progress-repo';
import { readerSettingsRepo } from './reader-settings-repo';
import { workCategoryRepo } from './work-category-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';
import { categoryInput, createWorkWithFiles, workFileInput } from './test-fixtures';

let store: MemoryFileStore;

/** Rows seen from inside `FileStore.delete`: proves the Dexie transaction already committed. */
const seenFromDelete: { fileDeleted: boolean[]; workDeleted: boolean[] } = {
  fileDeleted: [],
  workDeleted: [],
};

beforeEach(async () => {
  await resetDbForTests();
  seenFromDelete.fileDeleted = [];
  seenFromDelete.workDeleted = [];
  store = new MemoryFileStore({
    onDelete: async () => {
      const files = await db.workFiles.toArray();
      const works = await db.works.toArray();
      seenFromDelete.fileDeleted.push(files.every((file) => file.deletedAt !== null));
      seenFromDelete.workDeleted.push(works.every((work) => work.deletedAt !== null));
    },
  });
  setFileStore(store);
});

afterEach(() => {
  setFileStore(null);
});

async function putBlobs(files: { storageKey: string; coverKey: string | null }[]): Promise<void> {
  for (const file of files) {
    await store.put(file.storageKey, new Blob(['data']));
    if (file.coverKey) await store.put(file.coverKey, new Blob(['cover']));
  }
  store.calls.length = 0;
}

describe('softDeleteFiles', () => {
  it('soft-deletes the files and their progress, keeping the work while files remain', async () => {
    const { work, files } = await createWorkWithFiles(3);
    const [a, b, c] = [files[0]!, files[1]!, files[2]!];
    await progressRepo.markRead([a.id, b.id]);

    await workRepo.softDeleteFiles([b.id]);

    expect(await workFileRepo.get(b.id)).toBeUndefined();
    expect((await workFileRepo.listByWork(work.id)).map((file) => file.id)).toEqual([a.id, c.id]);
    expect(await progressRepo.getByWorkFileId(b.id)).toBeUndefined();
    expect(await progressRepo.getByWorkFileId(b.id, { includeDeleted: true })).toBeDefined();
    expect(await progressRepo.getByWorkFileId(a.id)).toBeDefined();
    expect(await workRepo.get(work.id)).toBeDefined();
  });

  it('soft-deletes the work, its category links and reader settings with its last active file', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const category = await categoryRepo.create(categoryInput());
    const link = await workCategoryRepo.create({ workId: work.id, categoryId: category.id });
    await readerSettingsRepo.save(work.id, await readerSettingsRepo.getForWork(work.id));

    await workRepo.softDeleteFiles([files[0]!.id]);
    expect(await workRepo.get(work.id)).toBeDefined();

    await workRepo.softDeleteFiles([files[1]!.id]);
    expect(await workRepo.get(work.id)).toBeUndefined();
    expect(await workRepo.get(work.id, { includeDeleted: true })).toBeDefined();
    expect(await workCategoryRepo.get(link.id)).toBeUndefined();
    expect(await readerSettingsRepo.getByWork(work.id)).toBeUndefined();
    expect(await readerSettingsRepo.getByWork(work.id, { includeDeleted: true })).toBeDefined();
    // The category itself is not owned by the work.
    expect(await categoryRepo.get(category.id)).toBeDefined();
  });

  it('deletes blobs and covers only after the Dexie transaction committed', async () => {
    const { files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await putBlobs([file]);

    await workRepo.softDeleteFiles([file.id]);

    expect(store.deletedKeys().sort()).toEqual([file.coverKey!, file.storageKey].sort());
    // Inside every FileStore.delete the rows were already soft-deleted (committed).
    expect(seenFromDelete.fileDeleted).toEqual([true, true]);
    expect(seenFromDelete.workDeleted).toEqual([true, true]);
    expect(store.has(file.storageKey)).toBe(false);
    expect(store.has(file.coverKey!)).toBe(false);
  });

  it('does not touch the FileStore for ids that are unknown or already deleted', async () => {
    const { files } = await createWorkWithFiles(2);
    await workRepo.softDeleteFiles([files[0]!.id]);
    store.calls.length = 0;

    await workRepo.softDeleteFiles([files[0]!.id, '0190a000-0000-7000-8000-000000000000']);
    expect(store.calls).toEqual([]);
  });

  it('swallows a failing blob delete: the call resolves and the rows stay deleted', async () => {
    const failing = new MemoryFileStore({
      onDelete: () => {
        throw new Error('disk on fire');
      },
    });
    setFileStore(failing);
    const { work, files } = await createWorkWithFiles(1);
    await failing.put(files[0]!.storageKey, new Blob(['data']));

    await expect(workRepo.softDeleteFiles([files[0]!.id])).resolves.toBeUndefined();

    expect(await workRepo.get(work.id)).toBeUndefined();
    expect(failing.has(files[0]!.storageKey)).toBe(true); // orphan accepted
  });

  it('still tries every key when one blob delete fails', async () => {
    const failFirst = new MemoryFileStore({
      onDelete: (key) => {
        if (key.startsWith('files/')) throw new Error('nope');
      },
    });
    setFileStore(failFirst);
    const { files } = await createWorkWithFiles(1);
    await failFirst.put(files[0]!.coverKey!, new Blob(['cover']));

    await workRepo.softDeleteFiles([files[0]!.id]);
    expect(failFirst.has(files[0]!.coverKey!)).toBe(false);
  });
});

describe('Work.coverKey re-pointing', () => {
  it('points to the new first file when the first file is deleted', async () => {
    const { work, files } = await createWorkWithFiles(3);
    expect(work.coverKey).toBe(files[0]!.coverKey);

    await workRepo.softDeleteFiles([files[0]!.id]);

    expect((await workRepo.get(work.id))?.coverKey).toBe(files[1]!.coverKey);
  });

  it('follows reading order, not insertion order', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const early = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'prologue.cbz', sortIndex: 0, number: null }),
    );
    await workRepo.update(work.id, { coverKey: early.coverKey });

    await workRepo.softDeleteFiles([early.id]);

    expect((await workRepo.get(work.id))?.coverKey).toBe(files[0]!.coverKey);
  });

  it('keeps the work untouched when a later file is deleted', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const before = await workRepo.get(work.id);
    await workRepo.softDeleteFiles([files[1]!.id]);
    expect(await workRepo.get(work.id)).toEqual(before);
  });

  it('recomputes Work.lastReadAt from the remaining files', async () => {
    const { work, files } = await createWorkWithFiles(2);
    await progressRepo.recordReadingSession({
      workFileId: files[0]!.id,
      locator: { type: 'cbz', pageIndex: 1, total: 10 },
      fraction: 0.1,
      reachedEnd: false,
    });
    expect((await workRepo.get(work.id))?.lastReadAt).not.toBeNull();

    await workRepo.softDeleteFiles([files[0]!.id]);
    expect((await workRepo.get(work.id))?.lastReadAt).toBeNull();
  });
});

describe('softDeleteWork', () => {
  it('soft-deletes the work, all its files, progress, links and settings, then deletes blobs', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const category = await categoryRepo.create(categoryInput());
    const link = await workCategoryRepo.create({ workId: work.id, categoryId: category.id });
    await readerSettingsRepo.save(work.id, await readerSettingsRepo.getForWork(work.id));
    await progressRepo.markRead(files.map((file) => file.id));
    await putBlobs(files);

    await workRepo.softDeleteWork(work.id);

    expect(await workRepo.get(work.id)).toBeUndefined();
    expect(await workFileRepo.listByWork(work.id)).toEqual([]);
    expect(await progressRepo.listByWork(work.id)).toEqual([]);
    expect(await workCategoryRepo.get(link.id)).toBeUndefined();
    expect(await readerSettingsRepo.getByWork(work.id)).toBeUndefined();

    const expectedKeys = files.flatMap((file) => [file.storageKey, file.coverKey!]).sort();
    expect(store.deletedKeys().sort()).toEqual(expectedKeys);
    expect(seenFromDelete.fileDeleted.every(Boolean)).toBe(true);
    expect(seenFromDelete.workDeleted.every(Boolean)).toBe(true);
  });

  it('deletes a work that has no files', async () => {
    const { work } = await createWorkWithFiles(0);
    await workRepo.softDeleteWork(work.id);
    expect(await workRepo.get(work.id)).toBeUndefined();
  });

  it('is idempotent', async () => {
    const { work } = await createWorkWithFiles(1);
    await workRepo.softDeleteWork(work.id);
    await expect(workRepo.softDeleteWork(work.id)).resolves.toBeUndefined();
  });
});
