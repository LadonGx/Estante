import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_READER_SETTINGS,
  effectiveDirection,
  newId,
  type ReaderSettings,
} from '@estante/shared';
import { db, resetDbForTests } from '../db';
import { readerSettingsRepo } from './reader-settings-repo';
import { workRepo } from './work-repo';
import { workInput } from './test-fixtures';

beforeEach(async () => {
  await resetDbForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

const OLD_DATE = '2000-01-01T00:00:00.000Z';

/** A work with a stored row that differs from the defaults, dated in the past. */
async function workWithRow(): Promise<{ workId: string; row: ReaderSettings }> {
  const work = await workRepo.create(workInput());
  const defaults = await readerSettingsRepo.getForWork(work.id);
  const saved = await readerSettingsRepo.save(work.id, {
    visual: { ...defaults.visual, direction: 'ltr', progressBar: 'left', background: 'oled' },
    text: { ...defaults.text, fontSize: 130 },
  });
  const row = { ...saved, updatedAt: OLD_DATE };
  await db.readerSettings.put(row);
  return { workId: work.id, row };
}

const storedRows = (): Promise<ReaderSettings[]> => db.readerSettings.toArray();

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

describe('readerSettingsRepo.updateFields', () => {
  it('writes only the changed field and returns what was stored before and after', async () => {
    const { workId, row } = await workWithRow();

    const { before, after } = await readerSettingsRepo.updateFields(workId, {
      visual: { mode: 'longStrip' },
    });

    expect(before).toEqual({ visual: row.visual, text: row.text });
    expect(after).toEqual({ visual: { ...row.visual, mode: 'longStrip' }, text: row.text });
    expect(await readerSettingsRepo.getForWork(workId)).toEqual(after);
    const [stored] = await storedRows();
    expect(stored).toMatchObject({ id: row.id, createdAt: row.createdAt, deletedAt: null });
    expect(stored!.updatedAt).not.toBe(OLD_DATE);
  });

  it('keeps both changes of two writers of different fields', async () => {
    const work = await workRepo.create(workInput());

    await Promise.all([
      readerSettingsRepo.updateFields(work.id, { visual: { mode: 'longStrip' } }),
      readerSettingsRepo.updateFields(work.id, { visual: { background: 'white' } }),
      readerSettingsRepo.updateFields(work.id, { text: { fontSize: 120 } }),
    ]);

    const stored = await readerSettingsRepo.getForWork(work.id);
    expect(stored.visual).toMatchObject({ mode: 'longStrip', background: 'white' });
    expect(stored.text.fontSize).toBe(120);
    expect(await db.readerSettings.count()).toBe(1);
  });

  it('keeps the last value of two writers of the same field', async () => {
    const { workId } = await workWithRow();

    await Promise.all([
      readerSettingsRepo.updateFields(workId, { visual: { background: 'white' } }),
      readerSettingsRepo.updateFields(workId, { visual: { background: 'default' } }),
    ]);

    expect((await readerSettingsRepo.getForWork(workId)).visual.background).toBe('default');
  });

  it('gives the function form what the previous write stored', async () => {
    const work = await workRepo.create(workInput());
    const bigger = () =>
      readerSettingsRepo.updateFields(work.id, (current) => ({
        text: { fontSize: current.text.fontSize + 10 },
      }));

    const [first, second] = await Promise.all([bigger(), bigger()]);

    expect(first.after.text.fontSize).toBe(110);
    expect(second.before.text.fontSize).toBe(110);
    expect((await readerSettingsRepo.getForWork(work.id)).text.fontSize).toBe(120);
  });

  it('does not let the function form change `before`', async () => {
    const { workId } = await workWithRow();

    const { before } = await readerSettingsRepo.updateFields(workId, (current) => {
      current.visual.background = 'white';
      return { visual: { mode: 'longStrip' } };
    });

    expect(before.visual.background).toBe('oled');
    expect((await readerSettingsRepo.getForWork(workId)).visual.background).toBe('oled');
  });

  it('creates the row of a work without one, over the defaults', async () => {
    const work = await workRepo.create(workInput());

    const { before, after } = await readerSettingsRepo.updateFields(work.id, {
      visual: { progressBar: 'bottom' },
    });

    expect(before).toEqual({
      visual: DEFAULT_READER_SETTINGS.visual,
      text: DEFAULT_READER_SETTINGS.text,
    });
    // The same position as the app's becomes a choice of the work.
    expect(after.visual).toEqual({ ...DEFAULT_READER_SETTINGS.visual, progressBar: 'bottom' });
    expect((await readerSettingsRepo.getForWork(work.id)).visual.progressBar).toBe('bottom');
  });

  it('revives a deleted row from the defaults, not from its old values', async () => {
    const { workId, row } = await workWithRow();
    await readerSettingsRepo.softDelete(row.id);

    const { before, after } = await readerSettingsRepo.updateFields(workId, {
      visual: { mode: 'longStrip' },
    });

    expect(before).toEqual({
      visual: DEFAULT_READER_SETTINGS.visual,
      text: DEFAULT_READER_SETTINGS.text,
    });
    expect(after).toEqual({
      visual: { ...DEFAULT_READER_SETTINGS.visual, mode: 'longStrip' },
      text: DEFAULT_READER_SETTINGS.text,
    });
    expect(await readerSettingsRepo.getByWork(workId)).toMatchObject({
      id: row.id,
      deletedAt: null,
      ...after,
    });
  });

  it('takes null as a value and ignores undefined', async () => {
    const { workId } = await workWithRow();

    const { after } = await readerSettingsRepo.updateFields(workId, {
      visual: { progressBar: null, direction: null, background: undefined },
    });

    expect(after.visual).toMatchObject({
      progressBar: null,
      direction: null,
      background: 'oled',
    });
    expect(await readerSettingsRepo.getForWork(workId)).toEqual(after);
  });

  it.each([
    ['an empty patch', {}],
    ['empty sections', { visual: {}, text: {} }],
    ['only undefined', { visual: { mode: undefined }, text: undefined }],
    ['the stored values', { visual: { progressBar: 'left' as const }, text: { fontSize: 130 } }],
  ])('writes nothing for %s', async (_case, patch) => {
    const { workId, row } = await workWithRow();

    const { before, after } = await readerSettingsRepo.updateFields(workId, patch);

    expect(after).toEqual(before);
    expect(await storedRows()).toEqual([row]);
  });

  it('writes nothing for a change to nothing without a row, or with a deleted one', async () => {
    const work = await workRepo.create(workInput());
    await readerSettingsRepo.updateFields(work.id, { visual: { mode: 'single' } });
    expect(await db.readerSettings.count()).toBe(0);

    const { workId, row } = await workWithRow();
    await readerSettingsRepo.softDelete(row.id);
    const deleted = await storedRows();
    await readerSettingsRepo.updateFields(workId, {});
    expect(await storedRows()).toEqual(deleted);
  });

  it('writes nothing when the work does not exist', async () => {
    const missingWorkId = newId();
    const rawBefore = await storedRows();

    const result = await readerSettingsRepo.updateFields(missingWorkId, {
      visual: { mode: 'longStrip' },
    });

    expect(result).toEqual({
      before: {
        visual: DEFAULT_READER_SETTINGS.visual,
        text: DEFAULT_READER_SETTINGS.text,
      },
      after: {
        visual: DEFAULT_READER_SETTINGS.visual,
        text: DEFAULT_READER_SETTINGS.text,
      },
    });
    expect(await storedRows()).toEqual(rawBefore);
  });

  it('writes nothing after the work is deleted: "Desfazer" of a restore neither revives nor changes the row', async () => {
    const { workId, row } = await workWithRow();
    const defaults = DEFAULT_READER_SETTINGS;
    await readerSettingsRepo.updateFields(workId, {
      visual: { ...defaults.visual },
    });
    await workRepo.softDeleteWork(workId);
    const rawBefore = await storedRows();
    expect(rawBefore).toHaveLength(1);
    expect(rawBefore[0]!.deletedAt).not.toBeNull();

    const result = await readerSettingsRepo.updateFields(workId, () => ({
      visual: { ...row.visual },
    }));

    expect(result.before).toEqual({ visual: defaults.visual, text: defaults.text });
    expect(result.after).toEqual(result.before);
    expect(await storedRows()).toEqual(rawBefore);
  });

  it('fills the fields that a row of an old version lacks', async () => {
    const { workId, row } = await workWithRow();
    await db.readerSettings.put({
      ...row,
      visual: { mode: 'longStrip', direction: 'rtl', background: 'white', fit: 'width' },
      text: { theme: 'sepia', font: 'sans', fontSize: 90, columnWidthCh: 60 },
    } as unknown as ReaderSettings);

    const { before, after } = await readerSettingsRepo.updateFields(workId, {
      visual: { progressBar: 'top' },
    });

    const old = { mode: 'longStrip', direction: 'rtl', background: 'white', fit: 'width' } as const;
    expect(before.visual).toEqual({ ...DEFAULT_READER_SETTINGS.visual, ...old });
    expect(after.visual).toEqual({ ...before.visual, progressBar: 'top' });
    expect(after.text).toEqual({
      ...DEFAULT_READER_SETTINGS.text,
      theme: 'sepia',
      font: 'sans',
      fontSize: 90,
      columnWidthCh: 60,
    });
    const raw = await db.readerSettings.where(':id').equals(row.id).raw().first();
    expect({ visual: raw!.visual, text: raw!.text }).toEqual(after);
  });

  it.each([
    ['an invalid value', { text: { fontSize: 5 } }],
    [
      'a change that throws',
      () => {
        throw new Error('invented');
      },
    ],
  ])('leaves the row untouched after %s', async (_case, change) => {
    const { workId, row } = await workWithRow();
    await expect(readerSettingsRepo.updateFields(workId, change)).rejects.toThrow();
    expect(await storedRows()).toEqual([row]);
  });

  it('leaves the row untouched when the write fails', async () => {
    const { workId, row } = await workWithRow();
    vi.spyOn(db.readerSettings, 'put').mockRejectedValueOnce(new Error('invented'));

    await expect(
      readerSettingsRepo.updateFields(workId, { visual: { mode: 'longStrip' } }),
    ).rejects.toThrow('invented');

    expect(await storedRows()).toEqual([row]);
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
