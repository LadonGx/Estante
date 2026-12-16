import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, resetDbForTests } from '../db';
import { categoryRepo } from './category-repo';
import { workCategoryRepo } from './work-category-repo';
import { workFileRepo } from './work-file-repo';
import { workRepo } from './work-repo';
import { categoryInput, workFileInput, workInput } from './test-fixtures';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

beforeEach(async () => {
  await resetDbForTests();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('database schema', () => {
  it('is named estante, version 1, with the seven tables', () => {
    expect(db.name).toBe('estante');
    expect(db.verno).toBe(1);
    expect(db.tables.map((table) => table.name).sort()).toEqual([
      'appSettings',
      'categories',
      'progress',
      'readerSettings',
      'workCategories',
      'workFiles',
      'works',
    ]);
  });

  it('has the indexes of the spec', () => {
    const schema = (name: string) => db.table(name).schema;
    expect(
      schema('works')
        .indexes.map((index) => index.name)
        .sort(),
    ).toEqual(['kind', 'lastReadAt', 'seriesKey', 'updatedAt'].sort());
    expect(schema('progress').indexes.find((index) => index.name === 'workFileId')?.unique).toBe(
      true,
    );
    expect(schema('readerSettings').indexes.find((index) => index.name === 'workId')?.unique).toBe(
      true,
    );
    expect(
      schema('workCategories').indexes.find((index) => index.name === '[workId+categoryId]')
        ?.unique,
    ).toBe(true);
    expect(schema('appSettings').indexes).toEqual([]);
  });
});

describe('create', () => {
  it('generates a UUID v7 id, timestamps, deletedAt null and ownerId null', async () => {
    const work = await workRepo.create(workInput());
    expect(work.id).toMatch(UUID_V7);
    expect(work.createdAt).toBe(work.updatedAt);
    expect(Number.isNaN(Date.parse(work.createdAt))).toBe(false);
    expect(work.deletedAt).toBeNull();
    expect(work.ownerId).toBeNull();
    expect(await workRepo.get(work.id)).toEqual(work);
  });

  it('ignores ids and dates supplied by the caller', async () => {
    const input = {
      ...workInput(),
      id: 'not-an-id',
      createdAt: '2000-01-01T00:00:00.000Z',
      deletedAt: '2000-01-01T00:00:00.000Z',
    };
    const work = await workRepo.create(input);
    expect(work.id).toMatch(UUID_V7);
    expect(work.createdAt).not.toBe('2000-01-01T00:00:00.000Z');
    expect(work.deletedAt).toBeNull();
  });

  it('rejects invalid records before writing anything', async () => {
    await expect(workRepo.create(workInput({ title: '   ' }))).rejects.toThrow();
    await expect(workRepo.create(workInput({ year: 12345 }))).rejects.toThrow();
    await expect(
      workFileRepo.create(workFileInput('not-a-uuid', { sourceSha256: 'xyz' })),
    ).rejects.toThrow();
    await expect(categoryRepo.create(categoryInput({ name: '' }))).rejects.toThrow();

    expect(await db.works.count()).toBe(0);
    expect(await db.workFiles.count()).toBe(0);
    expect(await db.categories.count()).toBe(0);
  });

  it('gives every record its own id', async () => {
    const first = await categoryRepo.create(categoryInput());
    const second = await categoryRepo.create(categoryInput({ name: 'Lidos', sortIndex: 1 }));
    expect(first.id).not.toBe(second.id);
  });

  it('accepts a reserved UUID v7 id through options and rejects any other id', async () => {
    const id = '0190f5b2-1c3d-7e4f-8a5b-6c7d8e9f0a1b';
    const record = await categoryRepo.create(categoryInput(), { id });
    expect(record.id).toBe(id);
    expect((await categoryRepo.get(id))?.id).toBe(id);
    await expect(
      categoryRepo.create(categoryInput(), { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301' }),
    ).rejects.toThrow();
  });
});

describe('update', () => {
  it('merges the patch and moves updatedAt', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
    const category = await categoryRepo.create(categoryInput());

    vi.setSystemTime(new Date('2026-03-01T10:05:00.000Z'));
    const updated = await categoryRepo.update(category.id, { name: 'Lidos' });

    expect(updated.name).toBe('Lidos');
    expect(updated.sortIndex).toBe(category.sortIndex);
    expect(updated.id).toBe(category.id);
    expect(updated.createdAt).toBe('2026-03-01T10:00:00.000Z');
    expect(updated.updatedAt).toBe('2026-03-01T10:05:00.000Z');
    expect(await categoryRepo.get(category.id)).toEqual(updated);
  });

  it('validates the merged record and keeps the stored one when invalid', async () => {
    const category = await categoryRepo.create(categoryInput());
    await expect(categoryRepo.update(category.id, { name: '' })).rejects.toThrow();
    expect((await categoryRepo.get(category.id))?.name).toBe('Favoritos');
  });

  it('cannot change id, createdAt or deletedAt through a patch', async () => {
    const category = await categoryRepo.create(categoryInput());
    const patch = { name: 'Outro', id: 'x', deletedAt: '2026-01-01T00:00:00.000Z' };
    const updated = await categoryRepo.update(category.id, patch);
    expect(updated.id).toBe(category.id);
    expect(updated.deletedAt).toBeNull();
  });

  it('throws for a missing or soft-deleted record', async () => {
    await expect(categoryRepo.update('0190a000-0000-7000-8000-000000000000', {})).rejects.toThrow();
    const category = await categoryRepo.create(categoryInput());
    await categoryRepo.softDelete(category.id);
    await expect(categoryRepo.update(category.id, { name: 'Outro' })).rejects.toThrow();
  });
});

describe('soft delete and read filters', () => {
  it('sets deletedAt and updatedAt, keeps the row, and hides it from default reads', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'));
    const category = await categoryRepo.create(categoryInput());

    vi.setSystemTime(new Date('2026-03-01T11:00:00.000Z'));
    await categoryRepo.softDelete(category.id);

    expect(await categoryRepo.get(category.id)).toBeUndefined();
    expect(await categoryRepo.list()).toEqual([]);

    const tombstone = await categoryRepo.get(category.id, { includeDeleted: true });
    expect(tombstone?.deletedAt).toBe('2026-03-01T11:00:00.000Z');
    expect(tombstone?.updatedAt).toBe('2026-03-01T11:00:00.000Z');
    expect(await categoryRepo.list({ includeDeleted: true })).toHaveLength(1);
    expect(await db.categories.count()).toBe(1);
  });

  it('is idempotent and ignores unknown ids', async () => {
    const category = await categoryRepo.create(categoryInput());
    await categoryRepo.softDelete(category.id);
    const first = await categoryRepo.get(category.id, { includeDeleted: true });
    await categoryRepo.softDelete(category.id);
    expect(await categoryRepo.get(category.id, { includeDeleted: true })).toEqual(first);
    await expect(
      categoryRepo.softDelete('0190a000-0000-7000-8000-000000000000'),
    ).resolves.toBeUndefined();
  });

  it('filters soft-deleted rows from every query helper unless includeDeleted is set', async () => {
    const work = await workRepo.create(workInput({ seriesKey: 'serie' }));
    const file = await workFileRepo.create(workFileInput(work.id));
    const link = await workCategoryRepo.create({
      workId: work.id,
      categoryId: (await categoryRepo.create(categoryInput())).id,
    });

    await workRepo.softDeleteWork(work.id);
    expect(await workCategoryRepo.get(link.id)).toBeUndefined();

    expect(await workRepo.list()).toEqual([]);
    expect(await workRepo.listBySeriesKey('serie')).toEqual([]);
    expect(await workRepo.listBySeriesKey('serie', { includeDeleted: true })).toHaveLength(1);
    expect(await workFileRepo.listByWork(work.id)).toEqual([]);
    expect(await workFileRepo.listByWork(work.id, { includeDeleted: true })).toHaveLength(1);
    expect(await workFileRepo.get(file.id)).toBeUndefined();
    expect(await workFileRepo.get(file.id, { includeDeleted: true })).toBeDefined();
    expect(await workCategoryRepo.listByWork(work.id)).toEqual([]);
    expect(await workCategoryRepo.listByWork(work.id, { includeDeleted: true })).toHaveLength(1);
  });
});

describe('workFileRepo', () => {
  it('lists the files of a work in reading order', async () => {
    const work = await workRepo.create(workInput());
    const second = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'b.cbz', sortIndex: 2 }),
    );
    const first = await workFileRepo.create(
      workFileInput(work.id, { fileName: 'a.cbz', sortIndex: 1 }),
    );
    expect((await workFileRepo.listByWork(work.id)).map((file) => file.id)).toEqual([
      first.id,
      second.id,
    ]);
  });

  it('finds an active file by the SHA-256 of the picked bytes', async () => {
    const work = await workRepo.create(workInput());
    const sha = 'f'.repeat(64);
    const file = await workFileRepo.create(
      workFileInput(work.id, { sourceSha256: sha, sha256: 'e'.repeat(64) }),
    );

    expect((await workFileRepo.findActiveBySourceSha256(sha))?.id).toBe(file.id);
    expect(await workFileRepo.findActiveBySourceSha256('0'.repeat(64))).toBeUndefined();

    await workRepo.softDeleteFiles([file.id]);
    expect(await workFileRepo.findActiveBySourceSha256(sha)).toBeUndefined();
  });
});

describe('workCategoryRepo', () => {
  it('rejects a duplicated work/category pair', async () => {
    const work = await workRepo.create(workInput());
    const category = await categoryRepo.create(categoryInput());
    await workCategoryRepo.create({ workId: work.id, categoryId: category.id });
    await expect(
      workCategoryRepo.create({ workId: work.id, categoryId: category.id }),
    ).rejects.toThrow();
  });
});

describe('workRepo.inWorkTransaction', () => {
  it('commits the work and its file together', async () => {
    const workFile = await workRepo.inWorkTransaction(async () => {
      const work = await workRepo.create(workInput());
      return workFileRepo.create(workFileInput(work.id));
    });
    expect(await workFileRepo.get(workFile.id)).toBeDefined();
    expect(await workRepo.list()).toHaveLength(1);
  });

  it('rolls back every write when the callback fails', async () => {
    await expect(
      workRepo.inWorkTransaction(async () => {
        const work = await workRepo.create(workInput());
        await workFileRepo.create(workFileInput(work.id));
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await workRepo.list()).toHaveLength(0);
    expect(await workFileRepo.list()).toHaveLength(0);
  });
});
