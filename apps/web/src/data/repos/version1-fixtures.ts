import Dexie from 'dexie';
import { newId } from '@estante/shared';

// Test helpers only: the database as the version 1 app left it, written and read with plain Dexie.
// Never imports `db.ts`, and the old schema is copied here as literals. Self-made data, no
// copyrighted works.

export const VERSION_1_STORES = {
  works: 'id, seriesKey, kind, lastReadAt, updatedAt',
  workFiles: 'id, workId, sha256, sourceSha256, importedAt',
  progress: 'id, &workFileId, workId, lastReadAt, updatedAt',
  readerSettings: 'id, &workId',
  categories: 'id',
  workCategories: 'id, &[workId+categoryId], categoryId',
  appSettings: 'id',
};

export type TableName = keyof typeof VERSION_1_STORES;
export type Row = Record<string, unknown> & { id: string };
export type Tables = Record<TableName, Row[]>;

const TABLE_NAMES = Object.keys(VERSION_1_STORES) as TableName[];

/** Creates the version 1 database with these rows. The database must not exist. */
export async function seedVersion1(seed: Partial<Tables>): Promise<void> {
  const old = new Dexie('estante');
  old.version(1).stores(VERSION_1_STORES);
  await old.open();
  for (const name of TABLE_NAMES) await old.table(name).bulkAdd(seed[name] ?? []);
  old.close();
}

/** Every stored row, in whatever version the database is, without any hook. */
export async function readRawTables(): Promise<Tables> {
  const plain = new Dexie('estante');
  await plain.open();
  const entries: [TableName, Row[]][] = [];
  for (const name of TABLE_NAMES) entries.push([name, await plain.table<Row>(name).toArray()]);
  plain.close();
  return Object.fromEntries(entries) as Tables;
}

/** Saves rows as a tab running the previous version would: whatever shape they have. */
export async function putRaw(name: TableName, rows: Row[]): Promise<void> {
  const plain = new Dexie('estante');
  await plain.open();
  await plain.table(name).bulkPut(rows);
  plain.close();
}

/** A connection of the previous version that ignores `versionchange`, so it blocks the upgrade. */
export function openStubbornConnection(version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('estante', version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Native version, stores and indexes: the shape of the database. */
export async function describeDatabase(): Promise<unknown> {
  const connection = await openStubbornConnection();
  const names = [...connection.objectStoreNames].sort();
  const transaction = connection.transaction(names, 'readonly');
  const stores = names.map((name) => {
    const store = transaction.objectStore(name);
    const indexes = [...store.indexNames].sort().map((indexName) => {
      const index = store.index(indexName);
      return {
        name: indexName,
        keyPath: index.keyPath,
        unique: index.unique,
        multiEntry: index.multiEntry,
      };
    });
    return { name, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes };
  });
  const shape = { version: connection.version, stores };
  connection.close();
  return shape;
}

const CREATED_AT = '2026-05-01T10:00:00.000Z';

function record(updatedAt = '2026-06-01T10:00:00.000Z') {
  return { id: newId(), createdAt: CREATED_AT, updatedAt, deletedAt: null, ownerId: null };
}

export function v1Work(overrides: Record<string, unknown> = {}): Row {
  return {
    ...record(),
    title: 'Test Work',
    sortTitle: 'test work',
    seriesKey: 'test work',
    kind: 'manga',
    authors: ['Test Author'],
    description: 'A made-up description.',
    genres: ['Test Genre'],
    year: 2020,
    coverKey: 'covers/first-file',
    lastReadAt: '2026-06-02T10:00:00.000Z',
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...overrides,
  };
}

export function v1ReaderSettings(overrides: Record<string, unknown> = {}): Row {
  return {
    ...record(),
    workId: newId(),
    visual: { mode: 'longStrip', direction: 'rtl', background: 'oled', fit: 'width' },
    text: { theme: 'sepia', font: 'sans', fontSize: 120, columnWidthCh: 60 },
    ...overrides,
  };
}

export function v1AppSettings(overrides: Record<string, unknown> = {}): Row {
  return {
    ...record(),
    theme: 'oled',
    sidebar: true,
    gridDensity: 'compact',
    showContinueReading: false,
    librarySort: 'lastRead',
    ...overrides,
  };
}

/** Two works (one deleted) with everything a version 1 library can hold. */
export function v1Library(): Tables {
  const deletedAt = '2026-07-01T10:00:00.000Z';
  const live = v1Work();
  const deleted = v1Work({ ...record(deletedAt), deletedAt, title: 'Deleted Work' });
  const files = [live, deleted].map((work, index) => ({
    ...record(),
    deletedAt: work['deletedAt'],
    workId: work.id,
    fileName: 'chapter-1.cbz',
    format: 'cbz',
    originalFormat: 'cbr',
    sizeBytes: 10,
    sourceSha256: String(index + 1).repeat(64),
    sha256: String(index + 3).repeat(64),
    storageKey: `files/${index}.cbz`,
    coverKey: `covers/${index}`,
    label: 'Cap. 1',
    title: null,
    number: 1,
    volume: null,
    sortIndex: 1,
    pageCount: 20,
    importedAt: CREATED_AT,
  }));
  const progress = files.map((file) => ({
    ...record(),
    workId: file.workId,
    workFileId: file.id,
    locator: { type: 'cbz', pageIndex: 3, total: 20 },
    fraction: 0.2,
    completed: false,
    lastReadAt: CREATED_AT,
  }));
  const category = { ...record(), name: 'Favoritos', sortIndex: 0 };
  return {
    works: [live, deleted],
    workFiles: files,
    progress,
    readerSettings: [
      v1ReaderSettings({ workId: live.id }),
      v1ReaderSettings({ workId: deleted.id, deletedAt }),
    ],
    categories: [category],
    workCategories: [{ ...record(), workId: live.id, categoryId: category.id }],
    appSettings: [v1AppSettings(), v1AppSettings({ deletedAt })],
  };
}
