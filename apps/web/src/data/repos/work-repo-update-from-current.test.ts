import { beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests } from '../db';
import { createWorkWithFiles, workInput } from './test-fixtures';
import { workRepo } from './work-repo';

beforeEach(async () => {
  await resetDbForTests();
});

describe('updateFromCurrent', () => {
  it('builds the patch from the stored row and returns it before and after', async () => {
    const { work } = await createWorkWithFiles(1, { genres: ['a'] });
    await workRepo.update(work.id, { genres: ['b'] });

    const { before, after } = await workRepo.updateFromCurrent(work.id, (current) => ({
      genres: [...current.genres, 'c'],
    }));

    expect(before.genres).toEqual(['b']);
    expect(after).toEqual({ ...before, genres: ['b', 'c'], updatedAt: after.updatedAt });
    expect(await workRepo.get(work.id)).toEqual(after);
  });

  it('lets nothing in between the read and the write', async () => {
    const work = await workRepo.create(workInput());
    const add = (genre: string) =>
      workRepo.updateFromCurrent(work.id, (current) => ({ genres: [...current.genres, genre] }));

    await Promise.all([add('a'), add('b')]);

    expect((await workRepo.get(work.id))!.genres).toEqual(['a', 'b']);
  });

  it('writes nothing for an empty patch', async () => {
    const work = await workRepo.create(workInput());

    const { before, after } = await workRepo.updateFromCurrent(work.id, () => ({}));

    expect(after).toEqual(before);
    expect(await workRepo.get(work.id)).toEqual(work);
  });

  it('writes nothing for a patch the schema refuses', async () => {
    const work = await workRepo.create(workInput());

    await expect(workRepo.updateFromCurrent(work.id, () => ({ genres: [''] }))).rejects.toThrow();

    expect(await workRepo.get(work.id)).toEqual(work);
  });

  it('throws for a missing or deleted work without building anything', async () => {
    const work = await workRepo.create(workInput());
    await workRepo.softDeleteWork(work.id);
    const deleted = await workRepo.get(work.id, { includeDeleted: true });
    const build = vi.fn(() => ({ genres: ['a'] }));

    await expect(workRepo.updateFromCurrent(work.id, build)).rejects.toThrow();
    await expect(workRepo.updateFromCurrent('missing', build)).rejects.toThrow();

    expect(build).not.toHaveBeenCalled();
    expect(await workRepo.get(work.id, { includeDeleted: true })).toEqual(deleted);
  });
});
