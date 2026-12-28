import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../db';
import { categoryRepo } from './category-repo';
import { progressRepo } from './progress-repo';
import { readerSettingsRepo } from './reader-settings-repo';
import { workCategoryRepo } from './work-category-repo';
import { workFileRepo } from './work-file-repo';
import { loadWorkDetails, useWorkDetails, type WorkDetails } from './work-details-repo';
import { workRepo } from './work-repo';
import { categoryInput, createWorkWithFiles, workFileInput, workInput } from './test-fixtures';

beforeEach(async () => {
  await resetDbForTests();
});

describe('loadWorkDetails', () => {
  it('returns null for a missing work', async () => {
    expect(await loadWorkDetails('0190a000-0000-7000-8000-000000000000')).toBeNull();
  });

  it('returns null for a soft-deleted work', async () => {
    const { work } = await createWorkWithFiles(1);
    await workRepo.softDeleteWork(work.id);

    expect(await loadWorkDetails(work.id)).toBeNull();
  });

  it('returns only the active rows of this work', async () => {
    const { work, files } = await createWorkWithFiles(3);
    const other = await createWorkWithFiles(1, { title: 'Other' });
    await progressRepo.markRead([files[0]!.id, files[1]!.id, other.files[0]!.id]);
    await workRepo.softDeleteFiles([files[1]!.id]);

    const details = await loadWorkDetails(work.id);

    expect(details?.work.id).toBe(work.id);
    expect(details?.files.map((file) => file.id)).toEqual([files[0]!.id, files[2]!.id]);
    // The deleted file's progress and the other work's progress are left out.
    expect(details?.progress.map((row) => row.workFileId)).toEqual([files[0]!.id]);
  });

  it('orders files by compareWorkFiles, not by insertion', async () => {
    const { work } = await createWorkWithFiles(0);
    const third = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'c.cbz', label: 'C', sortIndex: 3 }),
    );
    const first = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'a.cbz', label: 'A', sortIndex: 1 }),
    );
    const second = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'b.cbz', label: 'B', sortIndex: 2 }),
    );

    const details = await loadWorkDetails(work.id);

    expect(details?.files.map((file) => file.id)).toEqual([first.id, second.id, third.id]);
  });

  it('puts a loose volume after the chapters of the earlier volumes', async () => {
    const { work } = await createWorkWithFiles(0);
    const add = (label: string, sortIndex: number, volume: number, number: number | null) =>
      workFileRepo.create(
        workFileInput(work.id, { fileName: `${label}.cbz`, label, sortIndex, volume, number }),
      );
    const volume3 = await add('Vol. 3', 3, 3, null);
    const chapter3 = await add('Vol. 2 Cap. 3', 3, 2, 3);
    const chapter1 = await add('Vol. 1 Cap. 1', 1, 1, 1);
    const chapter2 = await add('Vol. 1 Cap. 2', 2, 1, 2);

    const details = await loadWorkDetails(work.id);

    expect(details?.files.map((file) => file.id)).toEqual([
      chapter1.id,
      chapter2.id,
      chapter3.id,
      volume3.id,
    ]);
  });

  it('lists the active categories by sortIndex and the links of this work only', async () => {
    const { work } = await createWorkWithFiles(1);
    const other = await createWorkWithFiles(1, { title: 'Other' });
    const second = await categoryRepo.create(categoryInput({ name: 'Segunda', sortIndex: 2 }));
    const first = await categoryRepo.create(categoryInput({ name: 'Primeira', sortIndex: 1 }));
    const removed = await categoryRepo.create(categoryInput({ name: 'Removida', sortIndex: 0 }));
    await workCategoryRepo.setCategoriesForWork(work.id, [second.id, removed.id]);
    await workCategoryRepo.setCategoriesForWork(other.work.id, [first.id]);
    await categoryRepo.softDelete(removed.id);

    const details = await loadWorkDetails(work.id);

    expect(details?.categories.map((category) => category.id)).toEqual([first.id, second.id]);
    // Deleting a category also drops its links; the other work's link is not listed.
    expect(details?.categoryIds).toEqual([second.id]);
  });

  it('leaves out soft-deleted links', async () => {
    const { work } = await createWorkWithFiles(1);
    const category = await categoryRepo.create(categoryInput());
    await workCategoryRepo.setCategoriesForWork(work.id, [category.id]);
    await workCategoryRepo.setCategoriesForWork(work.id, []);

    const details = await loadWorkDetails(work.id);

    expect(details?.categoryIds).toEqual([]);
    expect(details?.categories.map((row) => row.id)).toEqual([category.id]);
  });

  it('returns readerSettings null without a stored row and the row once saved', async () => {
    const { work } = await createWorkWithFiles(1);
    expect((await loadWorkDetails(work.id))?.readerSettings).toBeNull();

    const values = await readerSettingsRepo.getForWork(work.id);
    const saved = await readerSettingsRepo.save(work.id, {
      ...values,
      visual: { ...values.visual, direction: 'rtl' },
    });

    const details = await loadWorkDetails(work.id);
    expect(details?.readerSettings).toEqual(saved);
    expect(details?.readerSettings?.visual.direction).toBe('rtl');
  });

  it('is null for a work emptied by a move, which also soft-deleted its settings', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const other = await workRepo.create(workInput({ title: 'Target', sortTitle: 'target' }));
    await readerSettingsRepo.save(work.id, await readerSettingsRepo.getForWork(work.id));
    await workRepo.moveFilesToWork([files[0]!.id], other.id);

    expect(await loadWorkDetails(work.id)).toBeNull();
    expect(await readerSettingsRepo.getByWork(work.id)).toBeUndefined();
  });

  it('shows the progress of moved files under their new work', async () => {
    const source = await createWorkWithFiles(2);
    const target = await createWorkWithFiles(1, { title: 'Target' });
    await progressRepo.markRead([source.files[0]!.id]);

    await workRepo.moveFilesToWork([source.files[0]!.id], target.work.id);

    const details = await loadWorkDetails(target.work.id);
    expect(details?.progress.map((row) => row.workFileId)).toEqual([source.files[0]!.id]);
    expect((await loadWorkDetails(source.work.id))?.progress).toEqual([]);
  });
});

describe('useWorkDetails', () => {
  type Seen = WorkDetails | null | undefined;

  /** Renders the hook and records the value of every render, in order. */
  function renderDetails(initialId: string) {
    const seen: Seen[] = [];
    const view = renderHook(
      ({ id }: { id: string }) => {
        const value = useWorkDetails(id);
        seen.push(value);
        return value;
      },
      { initialProps: { id: initialId } },
    );
    return { ...view, seen };
  }

  it('never returns the previous work after the id changes, then resolves to the new one', async () => {
    const a = await createWorkWithFiles(1, { title: 'Obra A' });
    const b = await createWorkWithFiles(1, { title: 'Obra B' });
    const { result, rerender, seen } = renderDetails(a.work.id);
    await waitFor(() => expect(result.current?.work.id).toBe(a.work.id));

    const renderedForA = seen.length;

    rerender({ id: b.work.id });
    // The very next render is "loading" for B, never A's details.
    expect(seen[renderedForA]).toBeUndefined();
    expect(result.current).toBeUndefined();

    await waitFor(() => expect(result.current?.work.id).toBe(b.work.id));
    expect(seen.slice(renderedForA).some((value) => value?.work.id === a.work.id)).toBe(false);
  });

  it('never returns null for the new id when the previous work was missing', async () => {
    const a = await createWorkWithFiles(1, { title: 'Obra A' });
    const b = await createWorkWithFiles(1, { title: 'Obra B' });
    await workRepo.softDeleteWork(a.work.id);
    const { result, rerender, seen } = renderDetails(a.work.id);
    await waitFor(() => expect(result.current).toBeNull());
    const renderedForA = seen.length;

    rerender({ id: b.work.id });
    expect(result.current).toBeUndefined();

    await waitFor(() => expect(result.current?.work.id).toBe(b.work.id));
    expect(seen.slice(renderedForA).includes(null)).toBe(false);
  });
});
