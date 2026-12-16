import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Locator } from '@estante/shared';
import { resetDbForTests } from '../db';
import { progressRepo } from './progress-repo';
import { workRepo } from './work-repo';
import { createWorkWithFiles, requireProgress } from './test-fixtures';

const T1 = '2026-03-01T10:00:00.000Z';
const T2 = '2026-03-02T10:00:00.000Z';
const T3 = '2026-03-03T10:00:00.000Z';

function at(iso: string): void {
  vi.setSystemTime(new Date(iso));
}

function cbzLocator(pageIndex: number): Locator {
  return { type: 'cbz', pageIndex, total: 20 };
}

beforeEach(async () => {
  await resetDbForTests();
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T1);
});

afterEach(() => {
  vi.useRealTimers();
});

async function currentWork(workId: string) {
  const work = await workRepo.get(workId);
  if (!work) throw new Error('work missing');
  return work;
}

describe('progress uniqueness', () => {
  it('allows one Progress per file: a second create for the same workFileId fails', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    const input = {
      workId: work.id,
      workFileId: file.id,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
    };
    await progressRepo.create(input);
    await expect(progressRepo.create(input)).rejects.toThrow();
  });

  it('rejects invalid progress before writing', async () => {
    const { work, files } = await createWorkWithFiles(1);
    await expect(
      progressRepo.create({
        workId: work.id,
        workFileId: files[0]!.id,
        locator: null,
        fraction: 2,
        completed: false,
        lastReadAt: null,
      }),
    ).rejects.toThrow();
    expect(await progressRepo.list()).toEqual([]);
  });
});

describe('recordReadingSession', () => {
  it('creates the progress, stamps the work and clears hiddenFromHistoryAt', async () => {
    const { work, files } = await createWorkWithFiles(2);
    const file = files[0]!;
    await workRepo.hideFromHistory(work.id);
    expect((await currentWork(work.id)).hiddenFromHistoryAt).toBe(T1);

    at(T2);
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: cbzLocator(4),
      fraction: 0.25,
      reachedEnd: false,
    });

    const progress = await requireProgress(file.id);
    expect(progress).toMatchObject({
      workId: work.id,
      locator: cbzLocator(4),
      fraction: 0.25,
      completed: false,
      lastReadAt: T2,
      updatedAt: T2,
    });
    const after = await currentWork(work.id);
    expect(after.lastReadAt).toBe(T2);
    expect(after.hiddenFromHistoryAt).toBeNull();
    expect(after.updatedAt).toBe(T2);
  });

  it('updates the same progress row on the next session', async () => {
    const { files } = await createWorkWithFiles(1);
    const file = files[0]!;
    const base = { workFileId: file.id, reachedEnd: false };
    await progressRepo.recordReadingSession({ ...base, locator: cbzLocator(1), fraction: 0.1 });
    const first = await requireProgress(file.id);

    at(T2);
    await progressRepo.recordReadingSession({ ...base, locator: cbzLocator(9), fraction: 0.5 });
    const second = await requireProgress(file.id);

    expect(second.id).toBe(first.id);
    expect(second.locator).toEqual(cbzLocator(9));
    expect(second.lastReadAt).toBe(T2);
    expect(await progressRepo.list()).toHaveLength(1);
  });

  it('reachedEnd stores locator null, fraction 1 and completed true', async () => {
    const { files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: cbzLocator(19),
      fraction: 0.99,
      reachedEnd: true,
    });
    expect(await requireProgress(file.id)).toMatchObject({
      locator: null,
      fraction: 1,
      completed: true,
      lastReadAt: T1,
    });
  });

  it('keeps completed sticky when rereading, and stores a locator again', async () => {
    const { files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: cbzLocator(19),
      fraction: 1,
      reachedEnd: true,
    });

    at(T2);
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: cbzLocator(3),
      fraction: 0.15,
      reachedEnd: false,
    });

    expect(await requireProgress(file.id)).toMatchObject({
      locator: cbzLocator(3),
      fraction: 0.15,
      completed: true,
      lastReadAt: T2,
    });
  });

  it('rejects an invalid locator or fraction without writing', async () => {
    const { work, files } = await createWorkWithFiles(1);
    await expect(
      progressRepo.recordReadingSession({
        workFileId: files[0]!.id,
        locator: cbzLocator(1),
        fraction: 1.5,
        reachedEnd: false,
      }),
    ).rejects.toThrow();
    expect(await progressRepo.getByWorkFileId(files[0]!.id)).toBeUndefined();
    expect((await currentWork(work.id)).lastReadAt).toBeNull();
  });

  it('throws for an unknown file', async () => {
    await expect(
      progressRepo.recordReadingSession({
        workFileId: '0190a000-0000-7000-8000-000000000000',
        locator: cbzLocator(0),
        fraction: 0,
        reachedEnd: false,
      }),
    ).rejects.toThrow();
  });
});

describe('markRead', () => {
  it('creates missing progress rows as completed and never sets lastReadAt', async () => {
    const { work, files } = await createWorkWithFiles(2);
    await progressRepo.markRead(files.map((file) => file.id));

    for (const file of files) {
      expect(await requireProgress(file.id)).toMatchObject({
        completed: true,
        fraction: 1,
        locator: null,
        lastReadAt: null,
      });
    }
    expect((await currentWork(work.id)).lastReadAt).toBeNull();
  });

  it('keeps an existing lastReadAt untouched and resets the locator', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: cbzLocator(5),
      fraction: 0.3,
      reachedEnd: false,
    });

    at(T2);
    await progressRepo.markRead([file.id]);

    expect(await requireProgress(file.id)).toMatchObject({
      completed: true,
      fraction: 1,
      locator: null,
      lastReadAt: T1,
    });
    expect((await currentWork(work.id)).lastReadAt).toBe(T1);
  });

  it('ignores unknown ids and duplicates', async () => {
    const { files } = await createWorkWithFiles(1);
    const file = files[0]!;
    await progressRepo.markRead([file.id, file.id, '0190a000-0000-7000-8000-000000000000']);
    expect(await progressRepo.list()).toHaveLength(1);
  });
});

describe('markUnread', () => {
  it('resets the files and recomputes Work.lastReadAt from the remaining ones', async () => {
    const { work, files } = await createWorkWithFiles(3);
    const [a, b, c] = [files[0]!, files[1]!, files[2]!];
    for (const [file, when] of [
      [a, T1],
      [b, T3],
      [c, T2],
    ] as const) {
      at(when);
      await progressRepo.recordReadingSession({
        workFileId: file.id,
        locator: cbzLocator(2),
        fraction: 0.2,
        reachedEnd: false,
      });
    }
    expect((await currentWork(work.id)).lastReadAt).toBe(T2);

    // b (the latest read) goes unread: the max of the remaining files is c's T2.
    await progressRepo.markUnread([b.id]);
    expect(await requireProgress(b.id)).toMatchObject({
      completed: false,
      fraction: 0,
      locator: null,
      lastReadAt: null,
    });
    expect((await currentWork(work.id)).lastReadAt).toBe(T2);

    await progressRepo.markUnread([c.id]);
    expect((await currentWork(work.id)).lastReadAt).toBe(T1);

    await progressRepo.markUnread([a.id]);
    expect((await currentWork(work.id)).lastReadAt).toBeNull();
  });

  it('creates the progress row when missing and leaves the work untouched', async () => {
    const { work, files } = await createWorkWithFiles(1);
    const before = await currentWork(work.id);
    await progressRepo.markUnread([files[0]!.id]);

    expect(await requireProgress(files[0]!.id)).toMatchObject({
      completed: false,
      fraction: 0,
      locator: null,
      lastReadAt: null,
    });
    expect(await currentWork(work.id)).toEqual(before);
  });

  it('clears completed', async () => {
    const { files } = await createWorkWithFiles(1);
    await progressRepo.markRead([files[0]!.id]);
    await progressRepo.markUnread([files[0]!.id]);
    expect((await requireProgress(files[0]!.id)).completed).toBe(false);
  });
});

describe('hideFromHistory', () => {
  it('sets hiddenFromHistoryAt and updatedAt, and ignores unknown works', async () => {
    const { work } = await createWorkWithFiles(1);
    at(T2);
    await workRepo.hideFromHistory(work.id);
    const hidden = await currentWork(work.id);
    expect(hidden.hiddenFromHistoryAt).toBe(T2);
    expect(hidden.updatedAt).toBe(T2);

    await expect(
      workRepo.hideFromHistory('0190a000-0000-7000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });
});
