import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appSettingsSchema,
  categorySchema,
  DEFAULT_APP_SETTINGS,
  DEFAULT_READER_SETTINGS,
  defaultWorkFields,
  newId,
  progressSchema,
  readerSettingsSchema,
  workCategorySchema,
  workFileSchema,
  workSchema,
} from '@estante/shared';
import { initAppSettings } from './app-settings-init';
import { db, resetDbForTests } from './db';
import { appSettingsRepo } from './repos/app-settings-repo';
import { readerSettingsRepo } from './repos/reader-settings-repo';
import {
  describeDatabase,
  putRaw,
  readRawTables,
  seedVersion1,
  v1AppSettings,
  v1Library,
  v1ReaderSettings,
  v1Work,
  type Row,
  type TableName,
} from './repos/version1-fixtures';
import { workRepo } from './repos/work-repo';

const SCHEMAS = {
  works: workSchema,
  workFiles: workFileSchema,
  progress: progressSchema,
  readerSettings: readerSettingsSchema,
  categories: categorySchema,
  workCategories: workCategorySchema,
  appSettings: appSettingsSchema,
};

const NEW_APP_FIELDS = {
  metadataLanguage: 'pt-BR',
  organizeByFileName: true,
  progressBar: 'bottom',
  defaultComicKind: 'comic',
};

const byId = (rows: Row[]) => [...rows].sort((a, b) => a.id.localeCompare(b.id));

function sections(row: Row): { visual: object; text: object } {
  return { visual: row['visual'] as object, text: row['text'] as object };
}

/** What the upgrade must make of a valid version 1 row: the same row plus the new defaults. */
function upgraded(table: TableName, row: Row): Row {
  if (table === 'works') return { ...row, ...defaultWorkFields() };
  if (table === 'appSettings') return { ...row, ...NEW_APP_FIELDS };
  if (table === 'readerSettings') {
    const { visual, text } = sections(row);
    return {
      ...row,
      visual: { ...DEFAULT_READER_SETTINGS.visual, ...visual },
      text: { ...DEFAULT_READER_SETTINGS.text, ...text },
    };
  }
  return row;
}

function spyOnWarn() {
  return vi.spyOn(console, 'warn').mockImplementation(() => {});
}

function upgradeWarnings(warn: ReturnType<typeof spyOnWarn>): string[] {
  return warn.mock.calls
    .filter((call) => String(call[0]).startsWith('Database upgrade:'))
    .map((call) => call.map(String).join(' '))
    .sort();
}

async function storedRow(table: TableName, id: string): Promise<Row | undefined> {
  return (await readRawTables())[table].find((row) => row.id === id);
}

beforeEach(async () => {
  window.localStorage.clear();
  await db.delete();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('upgrade from version 1', () => {
  it('keeps every row, id and updatedAt, fills the new fields and passes the new schemas', async () => {
    const library = v1Library();
    await seedVersion1(library);
    const warn = spyOnWarn();

    await db.open();
    const stored = await readRawTables();

    for (const table of Object.keys(SCHEMAS) as TableName[]) {
      // Old values are exactly as before; soft-deleted rows are included.
      expect(byId(stored[table])).toEqual(byId(library[table].map((row) => upgraded(table, row))));
      for (const row of stored[table]) {
        expect(SCHEMAS[table].safeParse(row).success, `${table} ${row.id}`).toBe(true);
      }
    }
    expect(upgradeWarnings(warn)).toEqual([]);
  });

  it('writes only works, reader settings and app settings', async () => {
    await seedVersion1(v1Library());
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const add = vi.spyOn(IDBObjectStore.prototype, 'add');
    const remove = vi.spyOn(IDBObjectStore.prototype, 'delete');

    await db.open();

    const written = put.mock.contexts.map((store) => (store as IDBObjectStore).name);
    expect([...new Set(written)].sort()).toEqual(['appSettings', 'readerSettings', 'works']);
    expect(add).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('does not rewrite a row that has nothing to change', async () => {
    const complete = v1Work({ ...defaultWorkFields(), status: 'hiatus', themes: ['Test'] });
    const old = v1Work();
    await seedVersion1({ works: [complete, old] });
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');

    await db.open();

    expect(put.mock.calls.map((call) => (call[0] as Row).id)).toEqual([old.id]);
  });

  it('gives a row from before feature 05 the librarySort default and keeps the rest', async () => {
    const legacy = v1AppSettings();
    delete legacy['librarySort'];
    await seedVersion1({ appSettings: [legacy] });
    const warn = spyOnWarn();

    await db.open();

    expect(await storedRow('appSettings', legacy.id)).toEqual({
      ...legacy,
      ...NEW_APP_FIELDS,
      librarySort: 'title',
    });
    expect(upgradeWarnings(warn)).toEqual([]);
  });

  it('runs once, even when the database is opened again', async () => {
    // A row the upgrade only reports, so every run of it would warn.
    await seedVersion1({ works: [v1Work({ title: 42 })] });
    const warn = spyOnWarn();

    await db.open();
    db.close();
    await db.open();

    expect(upgradeWarnings(warn)).toHaveLength(1);
  });

  it('ends in the same shape as a fresh install, with the same settings row', async () => {
    // Everything but what differs between two installs: the id and the dates.
    const userFields = (row: Row | undefined) =>
      Object.entries(row ?? {}).filter(([key]) => !['id', 'createdAt', 'updatedAt'].includes(key));
    await db.open();
    await initAppSettings();
    const freshShape = await describeDatabase();
    const [freshSettings] = (await readRawTables()).appSettings;

    await db.delete();
    // The row a first run of the version 1 app created.
    await seedVersion1({
      appSettings: [
        v1AppSettings({
          theme: 'matte',
          sidebar: false,
          gridDensity: 'comfortable',
          showContinueReading: true,
          librarySort: 'title',
        }),
      ],
    });
    await db.open();
    await initAppSettings();

    expect(await describeDatabase()).toEqual(freshShape);
    const rows = (await readRawTables()).appSettings;
    expect(rows).toHaveLength(1);
    expect(Object.fromEntries(userFields(rows[0]))).toEqual(
      Object.fromEntries(userFields(freshSettings)),
    );
  });
});

interface Malformed {
  name: string;
  table: 'works' | 'readerSettings' | 'appSettings';
  bad: () => Row;
  expected: (bad: Row) => Row;
  warns: string[];
}

const reader = (visual: object, text: object = {}) => {
  const base = v1ReaderSettings();
  const old = sections(base);
  return { ...base, visual: { ...old.visual, ...visual }, text: { ...old.text, ...text } };
};

const MALFORMED: Malformed[] = [
  {
    name: 'works: invalid new fields get the default',
    table: 'works',
    bad: () =>
      v1Work({ status: 'paused', themes: 'x', altTitles: [1], externalIds: { anilist: '1' } }),
    expected: (bad) => ({ ...bad, ...defaultWorkFields() }),
    warns: [],
  },
  {
    name: 'reader settings: invalid new fields get the default',
    table: 'readerSettings',
    bad: () => reader({ brightness: 999, doubleOffset: 'yes' }, { progressBar: 'middle' }),
    expected: (bad) => ({
      ...bad,
      visual: {
        ...DEFAULT_READER_SETTINGS.visual,
        ...sections(bad).visual,
        brightness: 100,
        doubleOffset: false,
      },
      text: { ...sections(bad).text, progressBar: null },
    }),
    warns: [],
  },
  {
    name: 'app settings: invalid new fields get the default',
    table: 'appSettings',
    bad: () => v1AppSettings({ progressBar: 'middle', metadataLanguage: 'fr' }),
    expected: (bad) => ({ ...bad, ...NEW_APP_FIELDS }),
    warns: [],
  },
  {
    name: 'reader settings: invalid old settings get the default of each field',
    table: 'readerSettings',
    bad: () => reader({ mode: 'spread', fit: undefined }, { fontSize: 9999 }),
    expected: (bad) => ({
      ...bad,
      visual: {
        ...DEFAULT_READER_SETTINGS.visual,
        ...sections(bad).visual,
        mode: 'single',
        fit: 'screen',
      },
      text: { ...sections(bad).text, fontSize: 100, progressBar: null },
    }),
    warns: ['text.fontSize', 'visual.fit', 'visual.mode'],
  },
  {
    name: 'reader settings: a section that is not an object gets the default section',
    table: 'readerSettings',
    bad: () => v1ReaderSettings({ visual: 'broken', text: null }),
    expected: (bad) => ({
      ...bad,
      visual: { ...DEFAULT_READER_SETTINGS.visual },
      text: { ...DEFAULT_READER_SETTINGS.text },
    }),
    warns: ['text', 'visual'],
  },
  {
    name: 'app settings: invalid old settings get the default of each field',
    table: 'appSettings',
    bad: () => v1AppSettings({ theme: 'neon', sidebar: 'yes', librarySort: 'size' }),
    expected: (bad) => ({
      ...bad,
      ...NEW_APP_FIELDS,
      theme: DEFAULT_APP_SETTINGS.theme,
      sidebar: false,
      librarySort: 'title',
    }),
    warns: ['librarySort', 'sidebar', 'theme'],
  },
  {
    name: 'works: an invalid year becomes null and invalid entries are dropped',
    table: 'works',
    bad: () => v1Work({ year: 1999.5, authors: ['Kept', '', 5], genres: ['  ', 'Kept'] }),
    expected: (bad) => ({
      ...bad,
      ...defaultWorkFields(),
      year: null,
      authors: ['Kept'],
      genres: ['Kept'],
    }),
    warns: ['authors', 'genres', 'year'],
  },
  {
    name: 'works: other invalid old fields are left alone',
    table: 'works',
    bad: () =>
      v1Work({
        title: '',
        kind: 'magazine',
        createdAt: 'yesterday',
        authors: 'Private Author',
        source: { type: 'cloud' },
      }),
    expected: (bad) => ({ ...bad, ...defaultWorkFields() }),
    warns: ['authors', 'createdAt', 'kind', 'source', 'title'],
  },
  {
    name: 'reader settings: invalid ids and dates are left alone',
    table: 'readerSettings',
    bad: () => v1ReaderSettings({ workId: 'not-an-id', updatedAt: 'never' }),
    expected: (bad) => upgraded('readerSettings', bad),
    warns: ['updatedAt', 'workId'],
  },
  {
    name: 'app settings: an invalid date is left alone',
    table: 'appSettings',
    bad: () => v1AppSettings({ createdAt: 'yesterday' }),
    expected: (bad) => ({ ...bad, ...NEW_APP_FIELDS }),
    warns: ['createdAt'],
  },
  {
    name: 'unknown fields are left alone',
    table: 'works',
    bad: () => v1Work({ rating: 5, source: { type: 'local', extra: true } }),
    expected: (bad) => ({ ...bad, ...defaultWorkFields() }),
    warns: [],
  },
  {
    name: 'a row with several problems at once, soft-deleted',
    table: 'works',
    bad: () =>
      v1Work({
        deletedAt: '2026-07-01T10:00:00.000Z',
        title: 'Private Title',
        kind: 'magazine',
        year: 'soon',
        genres: [null],
        status: 'paused',
      }),
    expected: (bad) => ({ ...bad, ...defaultWorkFields(), year: null, genres: [] }),
    warns: ['genres', 'kind', 'year'],
  },
];

describe('malformed rows', () => {
  it.each(MALFORMED)('$name', async ({ table, bad, expected, warns }) => {
    const broken = bad();
    const good = { works: v1Work, readerSettings: v1ReaderSettings, appSettings: v1AppSettings }[
      table
    ]();
    await seedVersion1({ [table]: [broken, good] });
    const warn = spyOnWarn();

    await db.open();

    // `expected` starts from the seeded row, so `updatedAt` is checked too.
    expect(await storedRow(table, broken.id)).toEqual(expected(broken));
    expect(await storedRow(table, good.id)).toEqual(upgraded(table, good));
    // Exact messages: table, id and field, never a value.
    expect(upgradeWarnings(warn)).toEqual(
      warns.map((field) => `Database upgrade: invalid "${field}" in ${table} ${broken.id}`),
    );
  });
});

describe('a row that cannot be handled', () => {
  const rows = () => [v1Work(), v1Work({ title: 'Private Title' }), v1Work()];

  async function expectOnlyThisRowLeft(seeded: Row[], left: Row, warnings: string[]) {
    const stored = (await readRawTables()).works;
    expect(byId(stored)).toEqual(
      byId(seeded.map((row) => (row === left ? row : upgraded('works', row)))),
    );
    expect(db.verno).toBe(2);
    expect(db.isOpen()).toBe(true);
    expect(warnings).toEqual([expect.stringContaining(`works ${left.id} left as it was`)]);
    expect(warnings[0]).not.toContain('Private Title');
  }

  it('survives a real IndexedDB request error on its write', async () => {
    const seeded = rows();
    const failing = seeded[1] as Row;
    await seedVersion1({ works: seeded });
    const warn = spyOnWarn();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      // `add` on an existing key fails like any request: asynchronously, with an error event.
      if ((args[0] as Row).id === failing.id) return this.add(...args);
      return put.apply(this, args);
    });

    await db.open();

    await expectOnlyThisRowLeft(seeded, failing, upgradeWarnings(warn));
    expect(upgradeWarnings(warn)[0]).toContain('ConstraintError');
  });

  it('survives a write that throws', async () => {
    const seeded = rows();
    const failing = seeded[1] as Row;
    await seedVersion1({ works: seeded });
    const warn = spyOnWarn();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      if ((args[0] as Row).id === failing.id) throw new DOMException('x', 'DataCloneError');
      return put.apply(this, args);
    });

    await db.open();

    await expectOnlyThisRowLeft(seeded, failing, upgradeWarnings(warn));
  });

  it('survives a read that fails', async () => {
    const seeded = rows();
    const failing = seeded[1] as Row;
    await seedVersion1({ works: seeded });
    const warn = spyOnWarn();
    const getAll = IDBObjectStore.prototype.getAll;
    let failed = 0;
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      // Dexie passes an options object; the key range is its `query`.
      const [options] = args as unknown as [{ query?: IDBKeyRange } | undefined];
      if (options?.query?.lower === failing.id) {
        failed += 1;
        throw new DOMException('x', 'DataError');
      }
      return getAll.apply(this, args);
    });

    await db.open();
    vi.mocked(IDBObjectStore.prototype.getAll).mockRestore();

    expect(failed).toBe(1);
    await expectOnlyThisRowLeft(seeded, failing, upgradeWarnings(warn));
  });
});

describe('after the upgrade', () => {
  it('saves a migrated work and reader setting that had an invalid year and setting', async () => {
    const work = v1Work({ year: -1 });
    const settings = v1ReaderSettings({
      workId: work.id,
      visual: { mode: 'spread', direction: 'up', background: 'oled', fit: 'width' },
    });
    await seedVersion1({ works: [work], readerSettings: [settings] });
    spyOnWarn();
    await db.open();

    await expect(workRepo.update(work.id, { title: 'Edited' })).resolves.toMatchObject({
      title: 'Edited',
      year: null,
    });
    const current = await readerSettingsRepo.getForWork(work.id);
    await expect(
      readerSettingsRepo.save(work.id, {
        ...current,
        visual: { ...current.visual, brightness: 50 },
      }),
    ).resolves.toMatchObject({ visual: { mode: 'single', background: 'oled', brightness: 50 } });
  });

  it('reads and edits rows the previous version saved without the new fields', async () => {
    await resetDbForTests();
    const work = v1Work();
    const settings = v1ReaderSettings({ workId: work.id });
    const app = v1AppSettings();
    await putRaw('works', [work]);
    await putRaw('readerSettings', [settings]);
    await putRaw('appSettings', [app]);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    const add = vi.spyOn(IDBObjectStore.prototype, 'add');
    const filled = upgraded('works', work);

    expect(await db.works.get(work.id)).toEqual(filled);
    expect(await db.works.toArray()).toEqual([filled]);
    expect(await db.works.where('kind').equals('manga').first()).toEqual(filled);
    expect(await db.works.bulkGet([work.id, newId()])).toEqual([filled, undefined]);
    expect(await db.works.get(newId())).toBeUndefined();
    expect(await readerSettingsRepo.getByWork(work.id)).toEqual(
      upgraded('readerSettings', settings),
    );
    expect(await appSettingsRepo.get()).toEqual(upgraded('appSettings', app));
    // Reading writes nothing.
    expect(put).not.toHaveBeenCalled();
    expect(add).not.toHaveBeenCalled();
    expect(await storedRow('works', work.id)).toEqual(work);

    await workRepo.update(work.id, { title: 'Edited' });
    const current = await readerSettingsRepo.getForWork(work.id);
    await readerSettingsRepo.save(work.id, current);
    await appSettingsRepo.update({ sidebar: false });

    for (const [table, id] of [
      ['works', work.id],
      ['readerSettings', settings.id],
      ['appSettings', app.id],
    ] as const) {
      expect(SCHEMAS[table].safeParse(await storedRow(table, id)).success, table).toBe(true);
    }
  });
});
