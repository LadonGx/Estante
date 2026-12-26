import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Work } from '@estante/shared';
import { resetDbForTests } from '../db';
import { workRepo } from './work-repo';
import { createWorkWithFiles } from './test-fixtures';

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

beforeEach(async () => {
  await resetDbForTests();
  vi.useFakeTimers({ toFake: ['Date'] });
  at(T1);
});

afterEach(() => {
  vi.useRealTimers();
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
