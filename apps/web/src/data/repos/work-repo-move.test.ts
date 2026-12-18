import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { toSortTitle, type Progress, type Work, type WorkFile } from '@estante/shared';
import { resetDbForTests } from '../db';
import { setFileStore } from '../file-store';
import { MemoryFileStore } from '../file-store/memory-file-store';
import { categoryRepo } from './category-repo';
import { progressRepo } from './progress-repo';
import { readerSettingsRepo } from './reader-settings-repo';
import { workCategoryRepo } from './work-category-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';
import { categoryInput, createWorkWithFiles, workFileInput, workInput } from './test-fixtures';

let store: MemoryFileStore;

beforeEach(async () => {
  await resetDbForTests();
  store = new MemoryFileStore();
  setFileStore(store);
});

afterEach(() => {
  setFileStore(null);
});

async function activeWork(id: string): Promise<Work> {
  const work = await workRepo.get(id);
  if (!work) throw new Error(`Expected an active work ${id}`);
  return work;
}

async function activeFile(id: string): Promise<WorkFile> {
  const file = await workFileRepo.get(id);
  if (!file) throw new Error(`Expected an active file ${id}`);
  return file;
}

/** A progress row with a fixed `lastReadAt` (the repo's own writers stamp "now"). */
async function readAt(file: WorkFile, lastReadAt: string): Promise<Progress> {
  return progressRepo.create({
    workId: file.workId,
    workFileId: file.id,
    locator: { type: 'cbz', pageIndex: 1, total: 10 },
    fraction: 0.1,
    completed: false,
    lastReadAt,
  });
}

async function putBlobs(files: readonly WorkFile[]): Promise<void> {
  for (const file of files) {
    await store.put(file.storageKey, new Blob(['data']));
    if (file.coverKey) await store.put(file.coverKey, new Blob(['cover']));
  }
  store.calls.length = 0;
}

describe('workRepo.moveFilesToWork', () => {
  it('sets WorkFile.workId and keeps number/volume as sortIndex for structured files', async () => {
    const source = await createWorkWithFiles(0, { title: 'Source' });
    const target = await createWorkWithFiles(2, { title: 'Target' });
    const chapter = await workFileRepo.create(
      workFileInput(source.work.id, { label: 'Cap. 7', number: 7, sortIndex: 99 }),
    );
    const volume = await workFileRepo.create(
      workFileInput(source.work.id, { label: 'Vol. 4', volume: 4, sortIndex: 99 }),
    );

    await workRepo.moveFilesToWork([chapter.id, volume.id], target.work.id);

    expect(await activeFile(chapter.id)).toMatchObject({ workId: target.work.id, sortIndex: 7 });
    expect(await activeFile(volume.id)).toMatchObject({ workId: target.work.id, sortIndex: 4 });
  });

  it('queues unstructured files after the target in compareWorkFiles order', async () => {
    const source = await createWorkWithFiles(0, { title: 'Source' });
    const target = await createWorkWithFiles(3, { title: 'Target' }); // sortIndex 1..3
    const late = await workFileRepo.create(
      workFileInput(source.work.id, { fileName: 'late.cbz', label: 'Late', sortIndex: 5 }),
    );
    const early = await workFileRepo.create(
      workFileInput(source.work.id, { fileName: 'early.cbz', label: 'Early', sortIndex: 2 }),
    );
    const chapter = await workFileRepo.create(
      workFileInput(source.work.id, { label: 'Cap. 50', number: 50, sortIndex: 50 }),
    );

    // The caller's id order does not matter: the current reading order does.
    await workRepo.moveFilesToWork([late.id, chapter.id, early.id], target.work.id);

    expect((await activeFile(early.id)).sortIndex).toBe(4);
    expect((await activeFile(late.id)).sortIndex).toBe(5);
    expect((await activeFile(chapter.id)).sortIndex).toBe(50);
    const order = (await workFileRepo.listByWork(target.work.id)).map((file) => file.id);
    expect(order.slice(0, 3)).toEqual(target.files.map((file) => file.id));
    expect(order.slice(3)).toEqual([early.id, late.id, chapter.id]);
  });

  it('starts unstructured files at 0 in an empty target', async () => {
    const source = await createWorkWithFiles(0, { title: 'Source' });
    const target = await createWorkWithFiles(0, { title: 'Target' });
    const a = await workFileRepo.create(
      workFileInput(source.work.id, { fileName: 'a.cbz', label: 'A', sortIndex: 9 }),
    );
    const b = await workFileRepo.create(
      workFileInput(source.work.id, { fileName: 'b.cbz', label: 'B', sortIndex: 10 }),
    );

    await workRepo.moveFilesToWork([a.id, b.id], target.work.id);

    expect((await activeFile(a.id)).sortIndex).toBe(0);
    expect((await activeFile(b.id)).sortIndex).toBe(1);
  });

  it('queues an unstructured file after a structured file moved before it', async () => {
    const source = await createWorkWithFiles(0, { title: 'Source' });
    const target = await createWorkWithFiles(0, { title: 'Target' });
    const chapter = await workFileRepo.create(
      workFileInput(source.work.id, { label: 'Cap. 50', number: 50, sortIndex: 50 }),
    );
    const extra = await workFileRepo.create(
      workFileInput(source.work.id, { fileName: 'extra.cbz', label: 'Extra', sortIndex: 51 }),
    );

    await workRepo.moveFilesToWork([extra.id, chapter.id], target.work.id);

    expect((await activeFile(chapter.id)).sortIndex).toBe(50);
    expect((await activeFile(extra.id)).sortIndex).toBe(51);
    const order = (await workFileRepo.listByWork(target.work.id)).map((file) => file.id);
    expect(order).toEqual([chapter.id, extra.id]);
  });

  it('makes Progress.workId follow the moved files', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    const [moved, kept] = [source.files[0]!, source.files[1]!];
    await progressRepo.markRead([moved.id, kept.id]);

    await workRepo.moveFilesToWork([moved.id], target.work.id);

    expect((await progressRepo.getByWorkFileId(moved.id))?.workId).toBe(target.work.id);
    expect((await progressRepo.getByWorkFileId(kept.id))?.workId).toBe(source.work.id);
    expect((await progressRepo.listByWork(target.work.id)).map((row) => row.workFileId)).toEqual([
      moved.id,
    ]);
    expect((await progressRepo.listByWork(source.work.id)).map((row) => row.workFileId)).toEqual([
      kept.id,
    ]);
  });

  it('moves updatedAt on every row it writes', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    const moved = source.files[0]!;
    const progress = await readAt(moved, '2026-03-01T00:00:00.000Z');
    const before = '2000-01-01T00:00:00.000Z';
    expect(moved.updatedAt > before).toBe(true);

    await workRepo.moveFilesToWork([moved.id], target.work.id);

    expect((await activeFile(moved.id)).updatedAt >= moved.updatedAt).toBe(true);
    const stored = await progressRepo.getByWorkFileId(moved.id);
    expect(stored?.workId).toBe(target.work.id);
    expect(stored?.updatedAt && stored.updatedAt >= progress.updatedAt).toBe(true);
    expect(stored?.id).toBe(progress.id);
  });

  it('re-points coverKey on both works', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(0, { title: 'Target' });
    expect(target.work.coverKey).toBeNull();
    const [first, second] = [source.files[0]!, source.files[1]!];

    await workRepo.moveFilesToWork([first.id], target.work.id);

    expect((await activeWork(target.work.id)).coverKey).toBe(first.coverKey);
    expect((await activeWork(source.work.id)).coverKey).toBe(second.coverKey);
  });

  it('recomputes lastReadAt on both works from the progress that moved', async () => {
    const source = await createWorkWithFiles(2, {
      title: 'Source',
      lastReadAt: '2026-03-01T00:00:00.000Z',
    });
    const target = await createWorkWithFiles(1, {
      title: 'Target',
      lastReadAt: '2026-02-01T00:00:00.000Z',
    });
    const [moved, kept] = [source.files[0]!, source.files[1]!];
    await readAt(moved, '2026-03-01T00:00:00.000Z');
    await readAt(kept, '2026-01-01T00:00:00.000Z');
    await readAt(target.files[0]!, '2026-02-01T00:00:00.000Z');

    await workRepo.moveFilesToWork([moved.id], target.work.id);

    expect((await activeWork(target.work.id)).lastReadAt).toBe('2026-03-01T00:00:00.000Z');
    expect((await activeWork(source.work.id)).lastReadAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('clears lastReadAt on a source that keeps no read file', async () => {
    const source = await createWorkWithFiles(2, {
      title: 'Source',
      lastReadAt: '2026-03-01T00:00:00.000Z',
    });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    await readAt(source.files[0]!, '2026-03-01T00:00:00.000Z');

    await workRepo.moveFilesToWork([source.files[0]!.id], target.work.id);

    expect((await activeWork(source.work.id)).lastReadAt).toBeNull();
  });

  it('returns the distinct sources and skips files already in the target', async () => {
    const a = await createWorkWithFiles(2, { title: 'A' });
    const b = await createWorkWithFiles(2, { title: 'B' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    const inTarget = target.files[0]!;
    const before = await activeFile(inTarget.id);

    const result = await workRepo.moveFilesToWork(
      [a.files[0]!.id, a.files[1]!.id, b.files[0]!.id, inTarget.id],
      target.work.id,
    );

    expect([...result.sourceWorkIds].sort()).toEqual([a.work.id, b.work.id].sort());
    expect(result.emptiedWorkIds).toEqual([a.work.id]);
    expect(await activeFile(inTarget.id)).toEqual(before);
    expect(await workRepo.get(b.work.id)).toBeDefined();
  });

  it('does nothing when every file is already in the target', async () => {
    const target = await createWorkWithFiles(2, { title: 'Target' });
    const before = await workFileRepo.listByWork(target.work.id);

    const result = await workRepo.moveFilesToWork(
      target.files.map((file) => file.id),
      target.work.id,
    );

    expect(result).toEqual({ sourceWorkIds: [], emptiedWorkIds: [] });
    expect(await workFileRepo.listByWork(target.work.id)).toEqual(before);
  });

  it('ignores unknown and deleted file ids', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    await workRepo.softDeleteFiles([source.files[1]!.id]);

    const result = await workRepo.moveFilesToWork(
      [source.files[1]!.id, '0190a000-0000-7000-8000-000000000000'],
      target.work.id,
    );

    expect(result).toEqual({ sourceWorkIds: [], emptiedWorkIds: [] });
    expect((await workFileRepo.listByWork(target.work.id)).length).toBe(1);
  });

  it('throws for a missing or deleted target and changes nothing', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    await workRepo.softDeleteWork(target.work.id);
    const moved = source.files[0]!;

    await expect(workRepo.moveFilesToWork([moved.id], target.work.id)).rejects.toThrow();
    await expect(
      workRepo.moveFilesToWork([moved.id], '0190a000-0000-7000-8000-000000000000'),
    ).rejects.toThrow();

    expect((await activeFile(moved.id)).workId).toBe(source.work.id);
  });

  it('soft-deletes an emptied source with its links and reader settings, keeping every blob', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    const category = await categoryRepo.create(categoryInput());
    const link = await workCategoryRepo.create({ workId: source.work.id, categoryId: category.id });
    await readerSettingsRepo.save(
      source.work.id,
      await readerSettingsRepo.getForWork(source.work.id),
    );
    await progressRepo.markRead(source.files.map((file) => file.id));
    await putBlobs([...source.files, ...target.files]);

    const result = await workRepo.moveFilesToWork(
      source.files.map((file) => file.id),
      target.work.id,
    );

    expect(result).toEqual({
      sourceWorkIds: [source.work.id],
      emptiedWorkIds: [source.work.id],
    });
    expect(await workRepo.get(source.work.id)).toBeUndefined();
    expect(await workRepo.get(source.work.id, { includeDeleted: true })).toBeDefined();
    expect(await workCategoryRepo.get(link.id)).toBeUndefined();
    expect(await readerSettingsRepo.getByWork(source.work.id)).toBeUndefined();
    // The files, their progress and the category stay alive in the target.
    expect((await workFileRepo.listByWork(target.work.id)).length).toBe(3);
    expect((await progressRepo.listByWork(target.work.id)).length).toBe(2);
    expect(await categoryRepo.get(category.id)).toBeDefined();
    // No blob and no cover is deleted: the files still own them.
    expect(store.deletedKeys()).toEqual([]);
    for (const file of source.files) {
      expect(store.has(file.storageKey)).toBe(true);
      expect(store.has(file.coverKey!)).toBe(true);
    }
  });

  it('keeps a source that still has files, with its links and settings', async () => {
    const source = await createWorkWithFiles(2, { title: 'Source' });
    const target = await createWorkWithFiles(1, { title: 'Target' });
    const category = await categoryRepo.create(categoryInput());
    const link = await workCategoryRepo.create({ workId: source.work.id, categoryId: category.id });
    await readerSettingsRepo.save(
      source.work.id,
      await readerSettingsRepo.getForWork(source.work.id),
    );

    const result = await workRepo.moveFilesToWork([source.files[0]!.id], target.work.id);

    expect(result.emptiedWorkIds).toEqual([]);
    expect(await workCategoryRepo.get(link.id)).toBeDefined();
    expect(await readerSettingsRepo.getByWork(source.work.id)).toBeDefined();
  });
});

describe('workRepo.splitFilesToNewWork', () => {
  it('creates exactly one work from the source, with the selected files in it', async () => {
    const { work, files } = await createWorkWithFiles(3, {
      title: 'Saga',
      seriesKey: 'saga',
      kind: 'manga',
      authors: ['Autora Um'],
      description: 'Uma história.',
      genres: ['Aventura'],
      year: 1999,
      hiddenFromHistoryAt: '2026-01-01T00:00:00.000Z',
    });
    const category = await categoryRepo.create(categoryInput());
    await workCategoryRepo.create({ workId: work.id, categoryId: category.id });
    await readerSettingsRepo.save(work.id, await readerSettingsRepo.getForWork(work.id));
    const worksBefore = await workRepo.list();

    const { newWork, emptiedWorkIds } = await workRepo.splitFilesToNewWork([files[1]!.id]);

    expect(await workRepo.list()).toHaveLength(worksBefore.length + 1);
    expect(emptiedWorkIds).toEqual([]);
    expect(newWork).toMatchObject({
      kind: 'manga',
      authors: ['Autora Um'],
      genres: ['Aventura'],
      year: 1999,
      seriesKey: null,
      description: null,
      hiddenFromHistoryAt: null,
      source: { type: 'local' },
      deletedAt: null,
    });
    expect(newWork.id).not.toBe(work.id);
    expect(await workRepo.get(newWork.id)).toEqual(newWork);
    expect((await workFileRepo.listByWork(newWork.id)).map((file) => file.id)).toEqual([
      files[1]!.id,
    ]);
    expect((await workFileRepo.listByWork(work.id)).map((file) => file.id)).toEqual([
      files[0]!.id,
      files[2]!.id,
    ]);
    // Nothing owned by the source is copied.
    expect(await workCategoryRepo.listByWork(newWork.id)).toEqual([]);
    expect(await readerSettingsRepo.getByWork(newWork.id)).toBeUndefined();
    // The source keeps its identity.
    expect(await activeWork(work.id)).toMatchObject({
      seriesKey: 'saga',
      description: 'Uma história.',
    });
    expect(await workCategoryRepo.listByWork(work.id)).toHaveLength(1);
  });

  it('keeps the reading order of a structured file followed by an unstructured one', async () => {
    const source = await createWorkWithFiles(0, { title: 'Source' });
    const chapter = await workFileRepo.create(
      workFileInput(source.work.id, { label: 'Cap. 50', number: 50, sortIndex: 50 }),
    );
    const extra = await workFileRepo.create(
      workFileInput(source.work.id, { fileName: 'extra.cbz', label: 'Extra', sortIndex: 51 }),
    );
    await workFileRepo.create(workFileInput(source.work.id, { label: 'Cap. 51', number: 51 }));

    const { newWork } = await workRepo.splitFilesToNewWork([chapter.id, extra.id]);

    expect((await activeFile(extra.id)).sortIndex).toBe(51);
    const order = (await workFileRepo.listByWork(newWork.id)).map((file) => file.id);
    expect(order).toEqual([chapter.id, extra.id]);
  });

  it('titles the work after the first file title when it has one', async () => {
    const { work } = await createWorkWithFiles(0, { title: 'Saga' });
    const file = await workFileRepo.create(
      workFileInput(work.id, { title: '  A Origem ', number: 1, sortIndex: 1, label: 'Cap. 1' }),
    );
    await workFileRepo.create(workFileInput(work.id, { number: 2, sortIndex: 2, label: 'Cap. 2' }));

    const { newWork } = await workRepo.splitFilesToNewWork([file.id]);

    expect(newWork.title).toBe('A Origem');
    expect(newWork.sortTitle).toBe(toSortTitle('A Origem'));
  });

  it('titles "<source> — <label>" when the file has a number or volume but no title', async () => {
    const { work } = await createWorkWithFiles(0, { title: 'One Piece' });
    const volume = await workFileRepo.create(
      workFileInput(work.id, { volume: 3, sortIndex: 3, label: 'Vol. 3', title: null }),
    );
    await workFileRepo.create(workFileInput(work.id, { volume: 4, sortIndex: 4, label: 'Vol. 4' }));
    const chapter = await workFileRepo.create(
      workFileInput(work.id, { number: 8, sortIndex: 8, label: 'Cap. 8', title: '   ' }),
    );

    const fromVolume = await workRepo.splitFilesToNewWork([volume.id]);
    const fromChapter = await workRepo.splitFilesToNewWork([chapter.id]);

    expect(fromVolume.newWork.title).toBe('One Piece — Vol. 3');
    expect(fromVolume.newWork.sortTitle).toBe(toSortTitle('One Piece — Vol. 3'));
    expect(fromChapter.newWork.title).toBe('One Piece — Cap. 8');
  });

  it('titles the work after the label when the file has no title, number or volume', async () => {
    const { work } = await createWorkWithFiles(0, { title: 'Antologia' });
    const loose = await workFileRepo.create(
      workFileInput(work.id, { label: 'Conto solto', title: null, sortIndex: 0 }),
    );
    await workFileRepo.create(workFileInput(work.id, { label: 'Outro', sortIndex: 1 }));

    const { newWork } = await workRepo.splitFilesToNewWork([loose.id]);

    expect(newWork.title).toBe('Conto solto');
  });

  it('derives the title from the first selected file in reading order', async () => {
    const { work, files } = await createWorkWithFiles(3, { title: 'Saga' });

    const { newWork } = await workRepo.splitFilesToNewWork([files[2]!.id, files[1]!.id]);

    expect(newWork.title).toBe('Saga — Cap. 2');
    expect(await workFileRepo.listByWork(work.id)).toHaveLength(1);
  });

  it('numbers unstructured files from 0 and re-points the new cover and lastReadAt', async () => {
    const { work } = await createWorkWithFiles(0, { title: 'Antologia' });
    const a = await workFileRepo.create(workFileInput(work.id, { fileName: 'a.cbz', label: 'A' }));
    const b = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'b.cbz', label: 'B', sortIndex: 1 }),
    );
    await workFileRepo.create(
      workFileInput(work.id, { fileName: 'c.cbz', label: 'C', sortIndex: 2 }),
    );
    await readAt(b, '2026-04-01T00:00:00.000Z');

    const { newWork } = await workRepo.splitFilesToNewWork([a.id, b.id]);

    expect((await workFileRepo.listByWork(newWork.id)).map((file) => file.sortIndex)).toEqual([
      0, 1,
    ]);
    expect(newWork.coverKey).toBe(a.coverKey);
    expect(newWork.lastReadAt).toBe('2026-04-01T00:00:00.000Z');
    expect((await progressRepo.getByWorkFileId(b.id))?.workId).toBe(newWork.id);
    expect((await activeWork(work.id)).lastReadAt).toBeNull();
  });

  it('reports the source as emptied when every file is selected', async () => {
    const { work, files } = await createWorkWithFiles(2, { title: 'Saga' });

    const { newWork, emptiedWorkIds } = await workRepo.splitFilesToNewWork(
      files.map((file) => file.id),
    );

    expect(emptiedWorkIds).toEqual([work.id]);
    expect(await workRepo.get(work.id)).toBeUndefined();
    expect(await workFileRepo.listByWork(newWork.id)).toHaveLength(2);
  });

  it('throws and creates nothing when no selected file is active', async () => {
    const { files } = await createWorkWithFiles(2, { title: 'Saga' });
    await workRepo.softDeleteFiles([files[1]!.id]);
    const worksBefore = await workRepo.list();

    await expect(workRepo.splitFilesToNewWork([])).rejects.toThrow();
    await expect(workRepo.splitFilesToNewWork([files[1]!.id])).rejects.toThrow();

    expect(await workRepo.list()).toEqual(worksBefore);
  });

  it('keeps every blob', async () => {
    const { files } = await createWorkWithFiles(2, { title: 'Saga' });
    await putBlobs(files);

    await workRepo.splitFilesToNewWork([files[0]!.id]);

    expect(store.deletedKeys()).toEqual([]);
    expect(store.has(files[0]!.storageKey)).toBe(true);
  });
});

describe('workRepo.update (rename)', () => {
  it('trims the title and recomputes sortTitle, keeping seriesKey', async () => {
    const work = await workRepo.create(
      workInput({ title: 'Old Name', sortTitle: 'old name', seriesKey: 'old-series' }),
    );

    const updated = await workRepo.update(work.id, { title: '  Ação Épica  ' });

    expect(updated.title).toBe('Ação Épica');
    expect(updated.sortTitle).toBe('acao epica');
    expect(updated.seriesKey).toBe('old-series');
    expect(updated.updatedAt >= work.updatedAt).toBe(true);
    expect(await workRepo.get(work.id)).toEqual(updated);
    expect((await workRepo.listBySeriesKey('old-series')).map((row) => row.id)).toEqual([work.id]);
  });

  it('rejects an empty or whitespace-only title and changes nothing', async () => {
    const work = await workRepo.create(workInput({ title: 'Keep', sortTitle: 'keep' }));

    await expect(workRepo.update(work.id, { title: '' })).rejects.toThrow();
    await expect(workRepo.update(work.id, { title: '   \n' })).rejects.toThrow();

    expect(await workRepo.get(work.id)).toEqual(work);
  });

  it('ignores a sortTitle passed along with a title', async () => {
    const work = await workRepo.create(workInput({ title: 'Old', sortTitle: 'old' }));

    // @ts-expect-error WorkPatch no longer accepts sortTitle
    const updated = await workRepo.update(work.id, { title: 'Novo Título', sortTitle: 'zzz' });

    expect(updated.sortTitle).toBe('novo titulo');
  });

  it('leaves title and sortTitle alone when the patch has no title', async () => {
    const work = await workRepo.create(workInput({ title: 'Título', sortTitle: 'titulo' }));

    const updated = await workRepo.update(work.id, { kind: 'book', description: 'Nova.' });

    expect(updated).toMatchObject({
      title: 'Título',
      sortTitle: 'titulo',
      kind: 'book',
      description: 'Nova.',
    });
  });
});
