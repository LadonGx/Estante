import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetDbForTests } from '../db';
import { categoryRepo } from './category-repo';
import { workCategoryRepo } from './work-category-repo';
import { workRepo } from './work-repo';
import { workInput } from './test-fixtures';

beforeEach(async () => {
  await resetDbForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('workCategoryRepo.setCategoriesForWork', () => {
  it('adds, removes and re-adds categories without ConstraintError', async () => {
    const work = await workRepo.create(workInput());
    const first = await categoryRepo.create('Primeira');
    const second = await categoryRepo.create('Segunda');

    await workCategoryRepo.setCategoriesForWork(work.id, [first.id, second.id]);
    expect((await workCategoryRepo.listByWork(work.id)).map((l) => l.categoryId).sort()).toEqual(
      [first.id, second.id].sort(),
    );

    await workCategoryRepo.setCategoriesForWork(work.id, [first.id]);
    expect((await workCategoryRepo.listByWork(work.id)).map((l) => l.categoryId)).toEqual([
      first.id,
    ]);
    const all = await workCategoryRepo.listByWork(work.id, { includeDeleted: true });
    expect(all).toHaveLength(2);
    expect(all.find((l) => l.categoryId === second.id)?.deletedAt).not.toBeNull();

    // Re-adding revives the same row (the unique pair index never sees a second add).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'));
    await workCategoryRepo.setCategoriesForWork(work.id, [first.id, second.id]);

    const active = await workCategoryRepo.listByWork(work.id);
    expect(active.map((l) => l.categoryId).sort()).toEqual([first.id, second.id].sort());
    const revived = active.find((l) => l.categoryId === second.id);
    expect(revived?.deletedAt).toBeNull();
    expect(revived?.updatedAt).toBe('2026-03-01T12:00:00.000Z');
    expect(await workCategoryRepo.listByWork(work.id, { includeDeleted: true })).toHaveLength(2);
    expect(await db.workCategories.count()).toBe(2);
  });

  it('puts a work in 2+ categories and lists it under each', async () => {
    const work = await workRepo.create(workInput());
    const first = await categoryRepo.create('Primeira');
    const second = await categoryRepo.create('Segunda');
    const third = await categoryRepo.create('Terceira');

    await workCategoryRepo.setCategoriesForWork(work.id, [first.id, second.id, third.id]);

    for (const category of [first, second, third]) {
      const links = await workCategoryRepo.listByCategory(category.id);
      expect(links.map((link) => link.workId)).toEqual([work.id]);
    }
  });

  it('deduplicates repeated ids and leaves other works untouched', async () => {
    const work = await workRepo.create(workInput());
    const other = await workRepo.create(
      workInput({ title: 'Other Work', sortTitle: 'other work' }),
    );
    const category = await categoryRepo.create('Primeira');
    await workCategoryRepo.setCategoriesForWork(other.id, [category.id]);

    await workCategoryRepo.setCategoriesForWork(work.id, [category.id, category.id]);

    expect(await workCategoryRepo.listByWork(work.id)).toHaveLength(1);
    expect(await workCategoryRepo.listByWork(other.id)).toHaveLength(1);
  });

  it('clears all links when given an empty list', async () => {
    const work = await workRepo.create(workInput());
    const category = await categoryRepo.create('Primeira');
    await workCategoryRepo.setCategoriesForWork(work.id, [category.id]);

    await workCategoryRepo.setCategoriesForWork(work.id, []);

    expect(await workCategoryRepo.listByWork(work.id)).toEqual([]);
    expect(await workRepo.get(work.id)).toBeDefined();
  });

  it('cascade-soft-deletes links when the category is deleted', async () => {
    const work = await workRepo.create(workInput());
    const keep = await categoryRepo.create('Mantida');
    const remove = await categoryRepo.create('Removida');
    await workCategoryRepo.setCategoriesForWork(work.id, [keep.id, remove.id]);

    await categoryRepo.softDelete(remove.id);

    expect(await workRepo.get(work.id)).toBeDefined();
    expect(await workCategoryRepo.listByCategory(remove.id)).toEqual([]);
    expect(await workCategoryRepo.listByCategory(remove.id, { includeDeleted: true })).toHaveLength(
      1,
    );
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      keep.id,
    ]);
  });
});
