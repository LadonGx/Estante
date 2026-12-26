import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Work, WorkFile } from '@estante/shared';
import { db, resetDbForTests } from '../db';
import { setFileStore } from '../file-store';
import { MemoryFileStore } from '../file-store/memory-file-store';
import { categoryRepo } from './category-repo';
import { workCategoryRepo } from './work-category-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';
import { categoryInput, createWorkWithFiles, workFileInput } from './test-fixtures';

let store: MemoryFileStore;

beforeEach(async () => {
  await resetDbForTests();
  store = new MemoryFileStore();
  setFileStore(store);
});

afterEach(() => {
  setFileStore(null);
});

interface Seeded {
  work: Work;
  files: WorkFile[];
  customKey: string;
}

/** A work with a chosen cover, its blob and the blobs of its files in the current store. */
async function seed(fileCount: number, title = 'Obra'): Promise<Seeded> {
  const customKey = `covers/work-${crypto.randomUUID()}`;
  const { work, files } = await createWorkWithFiles(fileCount, {
    title,
    customCoverKey: customKey,
  });
  await store.put(customKey, new Blob(['custom']));
  for (const file of files) {
    await store.put(file.storageKey, new Blob(['data']));
    if (file.coverKey) await store.put(file.coverKey, new Blob(['cover']));
  }
  store.calls.length = 0;
  return { work, files, customKey };
}

async function row(workId: string): Promise<Work> {
  const work = await workRepo.get(workId, { includeDeleted: true });
  if (!work) throw new Error(`Expected a work row ${workId}`);
  return work;
}

function ids(files: readonly WorkFile[]): string[] {
  return files.map((file) => file.id);
}

function blobKeysOf(files: readonly WorkFile[]): string[] {
  return files.flatMap((file) =>
    file.coverKey === null ? [file.storageKey] : [file.storageKey, file.coverKey],
  );
}

function deleted(): string[] {
  return store.deletedKeys().sort();
}

function expectKept(keys: readonly string[]): void {
  for (const key of keys) {
    expect(store.deletedKeys()).not.toContain(key);
    expect(store.has(key)).toBe(true);
  }
}

describe('customCoverKey is never recalculated', () => {
  it('survives an import that adds a file and re-points coverKey', async () => {
    const { work, files, customKey } = await seed(1);

    await workRepo.inWorkTransaction(async () => {
      const added = await workFileRepo.create(workFileInput(work.id, { sortIndex: 0 }));
      await workRepo.update(work.id, { coverKey: added.coverKey });
    });

    const stored = await row(work.id);
    expect(stored.coverKey).not.toBe(files[0]!.coverKey);
    expect(stored.customCoverKey).toBe(customKey);
    expect(deleted()).toEqual([]);
  });
});

describe('moveFilesToWork', () => {
  it('leaves both custom covers alone when the source keeps a file', async () => {
    const source = await seed(2, 'Origem');
    const target = await seed(1, 'Destino');

    await workRepo.moveFilesToWork([source.files[0]!.id], target.work.id);

    const sourceRow = await row(source.work.id);
    expect(sourceRow.deletedAt).toBeNull();
    expect(sourceRow.coverKey).toBe(source.files[1]!.coverKey);
    expect(sourceRow.customCoverKey).toBe(source.customKey);
    expect((await row(target.work.id)).customCoverKey).toBe(target.customKey);
    expect(deleted()).toEqual([]);
  });

  it('deletes only the custom cover of a source it empties', async () => {
    const source = await seed(2, 'Origem');
    const target = await seed(1, 'Destino');

    const result = await workRepo.moveFilesToWork(ids(source.files), target.work.id);

    expect(result).toEqual({
      sourceWorkIds: [source.work.id],
      emptiedWorkIds: [source.work.id],
    });
    expect((await row(source.work.id)).deletedAt).not.toBeNull();
    expect((await row(target.work.id)).customCoverKey).toBe(target.customKey);
    expect(deleted()).toEqual([source.customKey]);
    expectKept([target.customKey, ...blobKeysOf([...source.files, ...target.files])]);
  });

  it('deletes the custom cover of every work emptied at once', async () => {
    const a = await seed(1, 'A');
    const b = await seed(2, 'B');
    const c = await seed(2, 'C');
    const target = await seed(1, 'Destino');

    await workRepo.moveFilesToWork(
      [...ids(a.files), ...ids(b.files), c.files[0]!.id],
      target.work.id,
    );

    expect(deleted()).toEqual([a.customKey, b.customKey].sort());
    expectKept([
      c.customKey,
      target.customKey,
      ...blobKeysOf([...a.files, ...b.files, ...c.files]),
    ]);
  });
});

describe('splitFilesToNewWork', () => {
  it('gives the new work no custom cover and keeps the one of the source', async () => {
    const source = await seed(2);

    const { newWork } = await workRepo.splitFilesToNewWork([source.files[0]!.id]);

    expect(newWork.customCoverKey).toBeNull();
    expect((await row(newWork.id)).customCoverKey).toBeNull();
    expect((await row(source.work.id)).customCoverKey).toBe(source.customKey);
    expect(deleted()).toEqual([]);
  });

  it('deletes only the custom cover of a source it empties', async () => {
    const source = await seed(2);

    const result = await workRepo.splitFilesToNewWork(ids(source.files));

    expect(Object.keys(result).sort()).toEqual(['emptiedWorkIds', 'newWork']);
    expect(result.emptiedWorkIds).toEqual([source.work.id]);
    expect(result.newWork.customCoverKey).toBeNull();
    expect((await row(source.work.id)).deletedAt).not.toBeNull();
    expect(deleted()).toEqual([source.customKey]);
    expectKept(blobKeysOf(source.files));
  });

  it('deletes the custom cover of every source emptied at once', async () => {
    const a = await seed(1, 'A');
    const b = await seed(1, 'B');

    await workRepo.splitFilesToNewWork([...ids(a.files), ...ids(b.files)]);

    expect(deleted()).toEqual([a.customKey, b.customKey].sort());
    expectKept(blobKeysOf([...a.files, ...b.files]));
  });
});

describe('softDeleteFiles', () => {
  it('keeps the custom cover while the work has files', async () => {
    const { work, files, customKey } = await seed(3);

    await workRepo.softDeleteFiles([files[0]!.id, files[1]!.id]);

    const stored = await row(work.id);
    expect(stored.deletedAt).toBeNull();
    expect(stored.customCoverKey).toBe(customKey);
    expect(deleted()).toEqual(blobKeysOf(files.slice(0, 2)).sort());
    expectKept([customKey, ...blobKeysOf(files.slice(2))]);
  });

  it('deletes the custom cover with the last files', async () => {
    const { work, files, customKey } = await seed(2);

    await workRepo.softDeleteFiles(ids(files));

    expect((await row(work.id)).deletedAt).not.toBeNull();
    expect(deleted()).toEqual([customKey, ...blobKeysOf(files)].sort());
  });

  it('deletes the custom covers of several works emptied at once', async () => {
    const a = await seed(1, 'A');
    const b = await seed(1, 'B');

    await workRepo.softDeleteFiles([...ids(a.files), ...ids(b.files)]);

    expect(deleted()).toEqual(
      [a.customKey, b.customKey, ...blobKeysOf([...a.files, ...b.files])].sort(),
    );
  });
});

describe('softDeleteWork', () => {
  it('deletes the custom cover with the file blobs, and only of that work', async () => {
    const { work, files, customKey } = await seed(2);
    const other = await seed(1, 'Outra');

    await workRepo.softDeleteWork(work.id);

    expect((await row(work.id)).deletedAt).not.toBeNull();
    expect(deleted()).toEqual([customKey, ...blobKeysOf(files)].sort());
    expectKept([other.customKey, ...blobKeysOf(other.files)]);
  });

  it('deletes the custom cover of a work without files', async () => {
    const { work, customKey } = await seed(0);

    await workRepo.softDeleteWork(work.id);

    expect((await row(work.id)).deletedAt).not.toBeNull();
    expect(deleted()).toEqual([customKey]);
  });

  it('deletes nothing for an already deleted work', async () => {
    const { work } = await seed(1);
    await workRepo.softDeleteWork(work.id);
    const tombstone = await row(work.id);
    store.calls.length = 0;

    await workRepo.softDeleteWork(work.id);

    expect(await row(work.id)).toEqual(tombstone);
    expect(store.calls).toEqual([]);
  });
});

describe('failures', () => {
  const emptyingOperations: [string, (seeded: Seeded, targetId: string) => Promise<unknown>][] = [
    ['softDeleteWork', (seeded) => workRepo.softDeleteWork(seeded.work.id)],
    ['softDeleteFiles', (seeded) => workRepo.softDeleteFiles(ids(seeded.files))],
    [
      'moveFilesToWork',
      (seeded, targetId) => workRepo.moveFilesToWork(ids(seeded.files), targetId),
    ],
    ['splitFilesToNewWork', (seeded) => workRepo.splitFilesToNewWork(ids(seeded.files))],
  ];

  it.each(emptyingOperations)(
    'deletes no blob when the %s transaction fails',
    async (_name, run) => {
      const source = await seed(2, 'Origem');
      const target = await seed(1, 'Destino');
      const category = await categoryRepo.create(categoryInput());
      await workCategoryRepo.create({ workId: source.work.id, categoryId: category.id });
      const before = await row(source.work.id);
      // The category link is written after the work row, so the failure comes late.
      const fail = (): never => {
        throw new Error('write failed');
      };
      db.workCategories.hook('updating', fail);

      try {
        await expect(run(source, target.work.id)).rejects.toThrow();
      } finally {
        db.workCategories.hook('updating').unsubscribe(fail);
      }

      expect(await row(source.work.id)).toEqual(before);
      expect(await workFileRepo.listByWork(source.work.id)).toHaveLength(2);
      expect(store.calls).toEqual([]);
    },
  );

  it.each(emptyingOperations)(
    'resolves %s and keeps the rows when FileStore.delete rejects',
    async (_name, run) => {
      store = new MemoryFileStore({ onDelete: () => Promise.reject(new Error('disk on fire')) });
      setFileStore(store);
      const source = await seed(2, 'Origem');
      const target = await seed(1, 'Destino');

      await run(source, target.work.id);

      expect((await row(source.work.id)).deletedAt).not.toBeNull();
      expect(store.deletedKeys()).toContain(source.customKey);
      expect(store.has(source.customKey)).toBe(true); // orphan accepted
    },
  );

  it('deletes nothing when inWorkTransaction cannot hold the cascade', async () => {
    const { work } = await seed(1);

    await expect(
      workRepo.inWorkTransaction(async () => workRepo.softDeleteWork(work.id)),
    ).rejects.toThrow();

    expect((await row(work.id)).deletedAt).toBeNull();
    expect(store.calls).toEqual([]);
  });
});
