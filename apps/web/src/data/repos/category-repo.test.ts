import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, type Category } from '@estante/shared';
import { categoryRepo, CategoryNameError, validateCategoryName } from './category-repo';
import { db, resetDbForTests } from '../db';
import { workCategoryRepo } from './work-category-repo';
import { workRepo } from './work-repo';
import { workInput } from './test-fixtures';

beforeEach(async () => {
  await resetDbForTests();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Raw row: bypasses `create`, so reserved or otherwise invalid names can exist from before. */
async function addRawCategory(name: string, sortIndex = 0): Promise<Category> {
  const now = '2026-01-01T00:00:00.000Z';
  const category: Category = {
    id: newId(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    ownerId: null,
    name,
    sortIndex,
  };
  await db.categories.add(category);
  return category;
}

describe('categoryRepo.create', () => {
  it('stores the trimmed name and assigns sortIndex max + 1, starting at 0', async () => {
    const first = await categoryRepo.create('  Favoritos  ');
    expect(first.name).toBe('Favoritos');
    expect(first.sortIndex).toBe(0);

    const second = await categoryRepo.create('Lidos');
    expect(second.sortIndex).toBe(1);

    const third = await categoryRepo.create('Raros');
    expect(third.sortIndex).toBe(2);
  });

  it('rejects invalid names with CategoryNameError before writing anything', async () => {
    const cases: Array<[string, CategoryNameError['reason']]> = [
      ['', 'empty'],
      ['   ', 'empty'],
      ['a'.repeat(41), 'too-long'],
      ['Todos', 'reserved'],
      ['concluidos', 'reserved'],
    ];
    for (const [name, reason] of cases) {
      await expect(categoryRepo.create(name)).rejects.toMatchObject({
        name: 'CategoryNameError',
        reason,
      });
    }
    expect(await db.categories.count()).toBe(0);
  });

  it('rejects duplicates case- and accent-insensitively', async () => {
    await categoryRepo.create('Mangá');

    await expect(categoryRepo.create('Manga')).rejects.toBeInstanceOf(CategoryNameError);
    await expect(categoryRepo.create('Manga')).rejects.toMatchObject({ reason: 'duplicate' });
    await expect(categoryRepo.create('MANGA')).rejects.toMatchObject({ reason: 'duplicate' });
    expect(await db.categories.count()).toBe(1);
  });

  it('frees the name of a soft-deleted category', async () => {
    const first = await categoryRepo.create('Favoritos');
    await categoryRepo.softDelete(first.id);

    const second = await categoryRepo.create('Favoritos');
    expect(second.id).not.toBe(first.id);
    expect(await categoryRepo.listOrdered()).toEqual([second]);
  });
});

describe('categoryRepo.rename', () => {
  it('stores the trimmed name and moves updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
    const category = await categoryRepo.create('Favoritos');

    vi.setSystemTime(new Date('2026-03-01T10:05:00.000Z'));
    const renamed = await categoryRepo.rename(category.id, '  Preferidos  ');

    expect(renamed.name).toBe('Preferidos');
    expect(renamed.sortIndex).toBe(category.sortIndex);
    expect(renamed.createdAt).toBe('2026-03-01T10:00:00.000Z');
    expect(renamed.updatedAt).toBe('2026-03-01T10:05:00.000Z');
  });

  it('allows renaming to its own name (case/accent variant included)', async () => {
    const category = await categoryRepo.create('Favoritos');
    expect(validateCategoryName('Favoritos', [category], category.id)).toBeNull();

    const same = await categoryRepo.rename(category.id, 'Favoritos');
    expect(same.name).toBe('Favoritos');

    const variant = await categoryRepo.rename(category.id, 'FAVORITOS');
    expect(variant.name).toBe('FAVORITOS');
  });

  it('rejects a duplicate of another active category without writing', async () => {
    const first = await categoryRepo.create('Mangá');
    const second = await categoryRepo.create('Outros');

    await expect(categoryRepo.rename(second.id, 'Manga')).rejects.toMatchObject({
      name: 'CategoryNameError',
      reason: 'duplicate',
    });
    expect((await categoryRepo.get(second.id))?.name).toBe('Outros');
    expect((await categoryRepo.get(first.id))?.name).toBe('Mangá');
  });

  it('rejects reserved, empty and too-long names', async () => {
    const category = await categoryRepo.create('Outros');
    await expect(categoryRepo.rename(category.id, 'Lendo')).rejects.toMatchObject({
      reason: 'reserved',
    });
    await expect(categoryRepo.rename(category.id, '  ')).rejects.toMatchObject({ reason: 'empty' });
    await expect(categoryRepo.rename(category.id, 'x'.repeat(41))).rejects.toMatchObject({
      reason: 'too-long',
    });
    expect((await categoryRepo.get(category.id))?.name).toBe('Outros');
  });

  it('throws for a missing or soft-deleted category', async () => {
    await expect(
      categoryRepo.rename('0190a000-0000-7000-8000-000000000000', 'Outro'),
    ).rejects.toThrow();

    const category = await categoryRepo.create('Outros');
    await categoryRepo.softDelete(category.id);
    await expect(categoryRepo.rename(category.id, 'Outro')).rejects.toThrow();
  });
});

describe('categoryRepo.update', () => {
  it('rejects reserved, empty and too-long names without writing', async () => {
    const category = await categoryRepo.create('Outros');

    await expect(categoryRepo.update(category.id, { name: 'Todos' })).rejects.toMatchObject({
      name: 'CategoryNameError',
      reason: 'reserved',
    });
    await expect(categoryRepo.update(category.id, { name: '  ' })).rejects.toMatchObject({
      reason: 'empty',
    });
    await expect(categoryRepo.update(category.id, { name: 'x'.repeat(41) })).rejects.toMatchObject({
      reason: 'too-long',
    });
    expect((await categoryRepo.get(category.id))?.name).toBe('Outros');
  });

  it('rejects a duplicate of another active category case- and accent-insensitively', async () => {
    const first = await categoryRepo.create('Mangá');
    const second = await categoryRepo.create('Outros');

    await expect(categoryRepo.update(second.id, { name: 'Manga' })).rejects.toMatchObject({
      name: 'CategoryNameError',
      reason: 'duplicate',
    });
    await expect(categoryRepo.update(second.id, { name: 'MANGA' })).rejects.toMatchObject({
      reason: 'duplicate',
    });
    expect((await categoryRepo.get(second.id))?.name).toBe('Outros');
    expect((await categoryRepo.get(first.id))?.name).toBe('Mangá');
  });

  it('stores the trimmed name on a valid rename and keeps the base update behavior', async () => {
    const category = await categoryRepo.create('Outros');

    const renamed = await categoryRepo.update(category.id, { name: '  Preferidos  ' });
    expect(renamed.name).toBe('Preferidos');
    expect(renamed.id).toBe(category.id);
    expect(renamed.sortIndex).toBe(category.sortIndex);

    const reordered = await categoryRepo.update(category.id, { sortIndex: 7 });
    expect(reordered.name).toBe('Preferidos');
    expect(reordered.sortIndex).toBe(7);
  });
});

describe('validateCategoryName', () => {
  it('validates length, reserved names and duplicates', () => {
    const existing = [
      { ...categoryStub, id: 'a', name: 'Mangá' },
      { ...categoryStub, id: 'b', name: 'Apagada', deletedAt: '2026-01-01T00:00:00.000Z' },
    ];

    expect(validateCategoryName('', existing)).toBe('empty');
    expect(validateCategoryName('   ', existing)).toBe('empty');
    expect(validateCategoryName('a'.repeat(40), existing)).toBeNull();
    expect(validateCategoryName('a'.repeat(41), existing)).toBe('too-long');
    expect(validateCategoryName('Manga', existing)).toBe('duplicate');
    expect(validateCategoryName('MANGA', existing)).toBe('duplicate');
    expect(validateCategoryName('  Mangá  ', existing)).toBe('duplicate');
    expect(validateCategoryName('Mangá', existing, 'a')).toBeNull();
    expect(validateCategoryName('todos', existing)).toBe('reserved');
    expect(validateCategoryName('TODOS', existing)).toBe('reserved');
    expect(validateCategoryName('concluidos', existing)).toBe('reserved');
    expect(validateCategoryName('Concluídos', existing)).toBe('reserved');
    expect(validateCategoryName('leitura', existing)).toBeNull();
    // Deleted categories do not hold their name.
    expect(validateCategoryName('Apagada', existing)).toBeNull();
  });
});

const categoryStub = {
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  deletedAt: null,
  ownerId: null,
  sortIndex: 0,
};

describe('categoryRepo.listOrdered', () => {
  it('returns active categories by sortIndex asc', async () => {
    const first = await categoryRepo.create('Primeira');
    const second = await categoryRepo.create('Segunda');
    const third = await categoryRepo.create('Terceira');
    await categoryRepo.softDelete(second.id);

    const ordered = await categoryRepo.listOrdered();
    expect(ordered.map((category) => category.id)).toEqual([first.id, third.id]);
  });
});

describe('categoryRepo.reorder', () => {
  it('rewrites sortIndex to each position in one transaction', async () => {
    const a = await categoryRepo.create('A');
    const b = await categoryRepo.create('B');
    const c = await categoryRepo.create('C');

    await categoryRepo.reorder([c.id, a.id, b.id]);

    const ordered = await categoryRepo.listOrdered();
    expect(ordered.map((category) => category.name)).toEqual(['C', 'A', 'B']);
    expect(ordered.map((category) => category.sortIndex)).toEqual([0, 1, 2]);
  });

  it('rolls back every position when a write fails', async () => {
    const a = await categoryRepo.create('A');
    const b = await categoryRepo.create('B');
    const c = await categoryRepo.create('C');
    const originalPut = db.categories.put.bind(db.categories);
    let calls = 0;
    vi.spyOn(db.categories, 'put').mockImplementation((record) => {
      calls += 1;
      if (calls === 2) throw new Error('boom');
      return originalPut(record);
    });

    await expect(categoryRepo.reorder([c.id, a.id, b.id])).rejects.toThrow('boom');
    vi.restoreAllMocks();

    const ordered = await categoryRepo.listOrdered();
    expect(ordered.map((category) => category.name)).toEqual(['A', 'B', 'C']);
    expect(ordered.map((category) => category.sortIndex)).toEqual([0, 1, 2]);
  });
});

describe('categoryRepo.softDelete', () => {
  it('soft-deletes the category and its links in one transaction, keeping the work', async () => {
    const work = await workRepo.create(workInput());
    const keep = await categoryRepo.create('Mantida');
    const remove = await categoryRepo.create('Removida');
    await workCategoryRepo.setCategoriesForWork(work.id, [keep.id, remove.id]);

    await categoryRepo.softDelete(remove.id);

    expect(await categoryRepo.get(remove.id)).toBeUndefined();
    expect(await workRepo.get(work.id)).toBeDefined();
    expect(await workCategoryRepo.listByCategory(remove.id)).toEqual([]);
    const tombstones = await workCategoryRepo.listByCategory(remove.id, { includeDeleted: true });
    expect(tombstones).toHaveLength(1);
    expect(tombstones[0]?.deletedAt).not.toBeNull();
    expect((await workCategoryRepo.listByWork(work.id)).map((link) => link.categoryId)).toEqual([
      keep.id,
    ]);
  });

  it('is idempotent and ignores unknown ids', async () => {
    const category = await categoryRepo.create('Favoritos');
    await categoryRepo.softDelete(category.id);
    const first = await categoryRepo.get(category.id, { includeDeleted: true });
    await categoryRepo.softDelete(category.id);
    expect(await categoryRepo.get(category.id, { includeDeleted: true })).toEqual(first);
    await expect(
      categoryRepo.softDelete('0190a000-0000-7000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });
});

describe('unchanged stored names and the reserved Documentos name', () => {
  it('accepts saving, updating and reordering an existing category named Documentos', async () => {
    const category = await addRawCategory('Documentos');
    const work = await workRepo.create(workInput({ title: 'Com Documentos' }));
    await workCategoryRepo.setCategoriesForWork(work.id, [category.id]);

    expect(validateCategoryName('Documentos', [category], category.id)).toBeNull();
    expect(validateCategoryName('  Documentos  ', [category], category.id)).toBeNull();

    const renamed = await categoryRepo.rename(category.id, '  Documentos  ');
    expect(renamed.name).toBe('Documentos');
    const updated = await categoryRepo.update(category.id, { name: 'Documentos' });
    expect(updated.name).toBe('Documentos');

    const other = await categoryRepo.create('Outros');
    await categoryRepo.reorder([other.id, category.id]);
    const ordered = await categoryRepo.listOrdered();
    expect(ordered.map((row) => row.name)).toEqual(['Outros', 'Documentos']);
    expect(ordered.map((row) => row.sortIndex)).toEqual([0, 1]);

    const links = await workCategoryRepo.listByCategory(category.id);
    expect(links.map((link) => link.workId)).toEqual([work.id]);
  });

  it('refuses renaming an existing Documentos category to a reserved name variant', async () => {
    const category = await addRawCategory('Documentos');

    await expect(categoryRepo.rename(category.id, 'documentos')).rejects.toMatchObject({
      name: 'CategoryNameError',
      reason: 'reserved',
    });
    await expect(categoryRepo.update(category.id, { name: 'DOCUMENTOS' })).rejects.toMatchObject({
      reason: 'reserved',
    });
    expect((await categoryRepo.get(category.id))?.name).toBe('Documentos');
  });

  it('refuses renaming or updating another category to Documentos', async () => {
    await addRawCategory('Documentos');
    const other = await categoryRepo.create('Outros');

    await expect(categoryRepo.rename(other.id, 'Documentos')).rejects.toMatchObject({
      reason: 'reserved',
    });
    await expect(categoryRepo.update(other.id, { name: 'documentos' })).rejects.toMatchObject({
      reason: 'reserved',
    });
    expect((await categoryRepo.get(other.id))?.name).toBe('Outros');
  });

  it('accepts PDFs as a new category and refuses Documentos in create', async () => {
    const pdfs = await categoryRepo.create('PDFs');
    expect(pdfs.name).toBe('PDFs');

    await expect(categoryRepo.create('Documentos')).rejects.toMatchObject({
      name: 'CategoryNameError',
      reason: 'reserved',
    });
    await expect(categoryRepo.create('documentos')).rejects.toMatchObject({ reason: 'reserved' });
  });

  it('accepts an unchanged stored name that breaks another rule', async () => {
    const longName = 'x'.repeat(41);
    const longCategory = await addRawCategory(longName);
    expect((await categoryRepo.rename(longCategory.id, longName)).name).toBe(longName);
    expect((await categoryRepo.update(longCategory.id, { name: `  ${longName}  ` })).name).toBe(
      longName,
    );

    const first = await addRawCategory('Repetida', 1);
    const second = await addRawCategory('Repetida', 2);
    expect(validateCategoryName('Repetida', [first, second], second.id)).toBeNull();
    expect((await categoryRepo.rename(second.id, 'Repetida')).name).toBe('Repetida');
    expect((await categoryRepo.update(second.id, { name: 'Repetida' })).name).toBe('Repetida');
  });
});
