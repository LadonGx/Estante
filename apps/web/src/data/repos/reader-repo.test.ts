import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../db';
import { progressRepo } from './progress-repo';
import { readerSettingsRepo } from './reader-settings-repo';
import { loadReaderSession, useReaderSession, type ReaderSession } from './reader-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';
import { createWorkWithFiles, workFileInput } from './test-fixtures';

beforeEach(async () => {
  await resetDbForTests();
});

describe('loadReaderSession', () => {
  it('returns the file, its work, the ordered files, their progress and the settings', async () => {
    const { work, files } = await createWorkWithFiles(3);
    const other = await createWorkWithFiles(1, { title: 'Other' });
    await progressRepo.markRead([files[0]!.id, other.files[0]!.id]);

    const session = await loadReaderSession(files[1]!.id);

    expect(session?.file.id).toBe(files[1]!.id);
    expect(session?.work.id).toBe(work.id);
    expect(session?.files.map((file) => file.id)).toEqual(files.map((file) => file.id));
    // Progress of the other work is left out.
    expect(session?.progress.map((row) => row.workFileId)).toEqual([files[0]!.id]);
    expect(session?.readerSettings).toBeNull();
  });

  it('orders the files by compareWorkFiles, not by insertion', async () => {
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

    const session = await loadReaderSession(third.id);

    expect(session?.files.map((file) => file.id)).toEqual([first.id, second.id, third.id]);
  });

  it('keeps the loose volumes of a mixed work together, ahead of the later chapters', async () => {
    const { work } = await createWorkWithFiles(0);
    const add = (label: string, sortIndex: number, volume: number | null, number: number | null) =>
      workFileRepo.create(
        workFileInput(work.id, { fileName: `${label}.cbz`, label, sortIndex, volume, number }),
      );
    // Stored like the import does it: `sortIndex` alone would give Vol. 1, Cap. 1, Vol. 2, Cap. 2.
    const chapter2 = await add('Cap. 2', 2, null, 2);
    const volume2 = await add('Vol. 2', 2, 2, null);
    const chapter1 = await add('Cap. 1', 1, null, 1);
    const volume1 = await add('Vol. 1', 1, 1, null);
    const expected = [volume1.id, volume2.id, chapter1.id, chapter2.id];

    const session = await loadReaderSession(chapter1.id);

    expect(session?.files.map((file) => file.id)).toEqual(expected);
    expect((await workFileRepo.listByWork(work.id)).map((file) => file.id)).toEqual(expected);
  });

  it('leaves out soft-deleted sibling files and their progress', async () => {
    const { files } = await createWorkWithFiles(3);
    await progressRepo.markRead([files[1]!.id]);
    await workRepo.softDeleteFiles([files[1]!.id]);

    const session = await loadReaderSession(files[0]!.id);

    expect(session?.files.map((file) => file.id)).toEqual([files[0]!.id, files[2]!.id]);
    expect(session?.progress).toEqual([]);
  });

  it('returns the stored reader settings row once saved', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const values = await readerSettingsRepo.getForWork(work.id);
    const saved = await readerSettingsRepo.save(work.id, {
      ...values,
      visual: { ...values.visual, direction: 'rtl' },
    });

    const session = await loadReaderSession(files[0]!.id);

    expect(session?.readerSettings).toEqual(saved);
  });

  it('is null for a file that does not exist', async () => {
    expect(await loadReaderSession('0190a000-0000-7000-8000-000000000000')).toBeNull();
  });

  it('is null for a soft-deleted file', async () => {
    const { files } = await createWorkWithFiles(2);
    await workRepo.softDeleteFiles([files[0]!.id]);

    expect(await loadReaderSession(files[0]!.id)).toBeNull();
    expect((await loadReaderSession(files[1]!.id))?.files.map((file) => file.id)).toEqual([
      files[1]!.id,
    ]);
  });

  it('is null when the work is soft-deleted', async () => {
    const { work, files } = await createWorkWithFiles(1);
    await workRepo.softDeleteWork(work.id);

    expect(await loadReaderSession(files[0]!.id)).toBeNull();
  });
});

describe('useReaderSession', () => {
  type Seen = ReaderSession | null | undefined;

  /** Renders the hook and records the value of every render, in order. */
  function renderSession(initialId: string) {
    const seen: Seen[] = [];
    const view = renderHook(
      ({ id }: { id: string }) => {
        const value = useReaderSession(id);
        seen.push(value);
        return value;
      },
      { initialProps: { id: initialId } },
    );
    return { ...view, seen };
  }

  it('never returns the previous file after the id changes, then resolves to the new one', async () => {
    const a = await createWorkWithFiles(1, { title: 'Obra A' });
    const b = await createWorkWithFiles(1, { title: 'Obra B' });
    const { result, rerender, seen } = renderSession(a.files[0]!.id);
    await waitFor(() => expect(result.current?.file.id).toBe(a.files[0]!.id));

    const renderedForA = seen.length;

    rerender({ id: b.files[0]!.id });
    // The very next render is "loading" for B, never A's session.
    expect(seen[renderedForA]).toBeUndefined();
    expect(result.current).toBeUndefined();

    await waitFor(() => expect(result.current?.file.id).toBe(b.files[0]!.id));
    expect(seen.slice(renderedForA).some((value) => value?.file.id === a.files[0]!.id)).toBe(false);
  });

  it('never returns null for the new id when the previous file was missing', async () => {
    const a = await createWorkWithFiles(1, { title: 'Obra A' });
    const b = await createWorkWithFiles(1, { title: 'Obra B' });
    await workRepo.softDeleteWork(a.work.id);
    const { result, rerender, seen } = renderSession(a.files[0]!.id);
    await waitFor(() => expect(result.current).toBeNull());
    const renderedForA = seen.length;

    rerender({ id: b.files[0]!.id });
    expect(result.current).toBeUndefined();

    await waitFor(() => expect(result.current?.file.id).toBe(b.files[0]!.id));
    expect(seen.slice(renderedForA).includes(null)).toBe(false);
  });

  it('updates live when the reader settings change', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const { result } = renderSession(files[0]!.id);
    await waitFor(() => expect(result.current?.file.id).toBe(files[0]!.id));
    expect(result.current?.readerSettings).toBeNull();

    const values = await readerSettingsRepo.getForWork(work.id);
    await act(async () => {
      await readerSettingsRepo.save(work.id, {
        ...values,
        visual: { ...values.visual, direction: 'rtl' },
      });
    });

    await waitFor(() => expect(result.current?.readerSettings?.visual.direction).toBe('rtl'));
  });
});
