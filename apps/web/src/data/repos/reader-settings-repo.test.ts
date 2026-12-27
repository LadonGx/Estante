import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_READER_SETTINGS, effectiveDirection } from '@estante/shared';
import { db, resetDbForTests } from '../db';
import { readerSettingsRepo } from './reader-settings-repo';
import { workRepo } from './work-repo';
import { workInput } from './test-fixtures';

beforeEach(async () => {
  await resetDbForTests();
});

describe('readerSettingsRepo.getForWork', () => {
  it('returns the defaults when none exist, without writing', async () => {
    const work = await workRepo.create(workInput());
    const settings = await readerSettingsRepo.getForWork(work.id);

    expect(settings).toEqual({
      visual: {
        ...DEFAULT_READER_SETTINGS.visual,
        mode: 'single',
        direction: null,
        background: 'default',
        fit: 'screen',
      },
      text: {
        ...DEFAULT_READER_SETTINGS.text,
        theme: 'dark',
        font: 'serif',
        fontSize: 100,
        columnWidthCh: 66,
      },
    });
    expect(settings).toEqual({
      visual: DEFAULT_READER_SETTINGS.visual,
      text: DEFAULT_READER_SETTINGS.text,
    });
    expect(await db.readerSettings.count()).toBe(0);
  });

  it('returns a copy that callers may change without affecting the defaults', async () => {
    const work = await workRepo.create(workInput());
    const settings = await readerSettingsRepo.getForWork(work.id);
    settings.visual.mode = 'longStrip';
    expect((await readerSettingsRepo.getForWork(work.id)).visual.mode).toBe('single');
    expect(DEFAULT_READER_SETTINGS.visual.mode).toBe('single');
  });

  it('follows the work kind for the direction until the user picks one', async () => {
    const manga = await workRepo.create(workInput({ kind: 'manga' }));
    const book = await workRepo.create(workInput({ kind: 'book' }));

    expect(effectiveDirection(await readerSettingsRepo.getForWork(manga.id), 'manga')).toBe('rtl');
    expect(effectiveDirection(await readerSettingsRepo.getForWork(book.id), 'book')).toBe('ltr');

    // Changing the kind changes the direction while none was set explicitly.
    expect(effectiveDirection(await readerSettingsRepo.getForWork(manga.id), 'comic')).toBe('ltr');

    const defaults = await readerSettingsRepo.getForWork(manga.id);
    await readerSettingsRepo.save(manga.id, {
      ...defaults,
      visual: { ...defaults.visual, direction: 'ltr' },
    });
    expect(effectiveDirection(await readerSettingsRepo.getForWork(manga.id), 'manga')).toBe('ltr');
  });
});

describe('readerSettingsRepo.save', () => {
  it('upserts a single row per work', async () => {
    const work = await workRepo.create(workInput());
    const defaults = await readerSettingsRepo.getForWork(work.id);

    const first = await readerSettingsRepo.save(work.id, {
      ...defaults,
      visual: { ...defaults.visual, mode: 'longStrip' },
    });
    const second = await readerSettingsRepo.save(work.id, {
      ...defaults,
      text: { ...defaults.text, fontSize: 120 },
    });

    expect(second.id).toBe(first.id);
    expect(await db.readerSettings.count()).toBe(1);
    const stored = await readerSettingsRepo.getForWork(work.id);
    expect(stored.visual.mode).toBe('single');
    expect(stored.text.fontSize).toBe(120);
  });

  it('rejects invalid values before writing', async () => {
    const work = await workRepo.create(workInput());
    const defaults = await readerSettingsRepo.getForWork(work.id);
    await expect(
      readerSettingsRepo.save(work.id, { ...defaults, text: { ...defaults.text, fontSize: 5 } }),
    ).rejects.toThrow();
    expect(await db.readerSettings.count()).toBe(0);
  });

  it('revives a soft-deleted row instead of violating the unique workId index', async () => {
    const work = await workRepo.create(workInput());
    const defaults = await readerSettingsRepo.getForWork(work.id);
    const row = await readerSettingsRepo.save(work.id, defaults);
    await readerSettingsRepo.softDelete(row.id);
    expect(await readerSettingsRepo.getByWork(work.id)).toBeUndefined();

    const revived = await readerSettingsRepo.save(work.id, defaults);
    expect(revived.id).toBe(row.id);
    expect(revived.deletedAt).toBeNull();
    expect(await readerSettingsRepo.getByWork(work.id)).toBeDefined();
  });
});
