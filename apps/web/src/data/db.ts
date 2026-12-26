import Dexie, { type Table, type Transaction } from 'dexie';
import {
  appSettingsSchema,
  DEFAULT_APP_SETTINGS,
  DEFAULT_READER_SETTINGS,
  readerSettingsSchema,
  withAppSettingsDefaults,
  withReaderSettingsDefaults,
  withWorkDefaults,
  workSchema,
  type AppSettings,
  type Category,
  type Progress,
  type ReaderSettings,
  type Work,
  type WorkCategory,
  type WorkFile,
} from '@estante/shared';

/**
 * Local database. Imported only by the repositories in `data/repos/`: nothing else may touch it.
 * Every table is keyed by a client-generated UUID v7 `id`.
 */
export class EstanteDatabase extends Dexie {
  declare works: Table<Work, string>;
  declare workFiles: Table<WorkFile, string>;
  declare progress: Table<Progress, string>;
  declare readerSettings: Table<ReaderSettings, string>;
  declare categories: Table<Category, string>;
  declare workCategories: Table<WorkCategory, string>;
  declare appSettings: Table<AppSettings, string>;

  constructor() {
    super('estante');
    this.version(1).stores({
      works: 'id, seriesKey, kind, lastReadAt, updatedAt',
      workFiles: 'id, workId, sha256, sourceSha256, importedAt',
      progress: 'id, &workFileId, workId, lastReadAt, updatedAt',
      readerSettings: 'id, &workId',
      categories: 'id',
      workCategories: 'id, &[workId+categoryId], categoryId',
      appSettings: 'id',
    });
    // Same indexes: only the content of the rows changes.
    this.version(2)
      .stores({})
      .upgrade(async (trans) => {
        await upgradeTable(trans, 'works', upgradeWork);
        await upgradeTable(trans, 'readerSettings', upgradeReaderSettings);
        await upgradeTable(trans, 'appSettings', upgradeAppSettings);
      });

    // A tab still running the previous version can save rows without the new fields after the
    // upgrade, so reads fill them too. Nothing is written back.
    this.works.hook('reading', withWorkDefaults);
    this.readerSettings.hook('reading', withReaderSettingsDefaults);
    this.appSettings.hook('reading', withAppSettingsDefaults);
  }
}

type Row = Record<string, unknown>;
type Warn = (field: string) => void;
type Shape = Readonly<Record<string, { safeParse(input: unknown): { success: boolean } }>>;

/**
 * Upgrades one table row by row. A row that fails stays as it was and the others go on: an error
 * here must never abort the upgrade, which would keep the whole library closed.
 */
async function upgradeTable(
  trans: Transaction,
  name: string,
  upgradeRow: (row: Row, warn: Warn) => Row,
): Promise<void> {
  const table = trans.table<Row, string>(name);
  for (const id of await table.toCollection().primaryKeys()) {
    try {
      // `raw()` skips the `reading` hook: what has to be filled is the stored row.
      const row = await table.where(':id').equals(id).raw().first();
      if (!row) continue;
      // Never log a value: titles and the like are private.
      const next = upgradeRow(row, (field) =>
        console.warn(`Database upgrade: invalid "${field}" in ${name} ${id}`),
      );
      if (next !== row) await table.put(next);
    } catch (error) {
      console.warn(
        `Database upgrade: ${name} ${id} left as it was`,
        error instanceof Error ? error.name : typeof error,
      );
    }
  }
}

/**
 * Reports every invalid field. It is replaced only when `defaults` has a value for it; otherwise
 * it stays as stored, because guessing would destroy user data.
 */
function checkFields(row: Row, shape: Shape, warn: Warn, defaults: Row = {}): Row {
  let next = row;
  for (const [field, schema] of Object.entries(shape)) {
    if (schema.safeParse(next[field]).success) continue;
    if (field in defaults) next = { ...next, [field]: defaults[field] };
    warn(field);
  }
  return next;
}

function upgradeWork(row: Row, warn: Warn): Row {
  let next: Row = withWorkDefaults(row as Work);
  const { year, authors, genres } = workSchema.shape;
  if (!year.safeParse(next.year).success) {
    next = { ...next, year: null };
    warn('year');
  }
  for (const [field, list] of [
    ['authors', authors],
    ['genres', genres],
  ] as const) {
    const entries = next[field];
    // Not an array: an old field like any other, reported and left alone below.
    if (!Array.isArray(entries)) continue;
    const kept = entries.filter((entry) => list.element.safeParse(entry).success);
    if (kept.length === entries.length) continue;
    next = { ...next, [field]: kept };
    warn(field);
  }
  return checkFields(next, workSchema.shape, warn);
}

function isSection(value: unknown): boolean {
  return Object.prototype.toString.call(value) === '[object Object]';
}

function upgradeReaderSettings(row: Row, warn: Warn): Row {
  let next: Row = withReaderSettingsDefaults(row as ReaderSettings);
  for (const section of ['visual', 'text'] as const) {
    if (!isSection(row[section])) {
      // Already replaced by the complete default section.
      warn(section);
      continue;
    }
    const values = next[section] as Row;
    const checked = checkFields(
      values,
      readerSettingsSchema.shape[section].shape,
      (field) => warn(`${section}.${field}`),
      DEFAULT_READER_SETTINGS[section],
    );
    if (checked !== values) next = { ...next, [section]: checked };
  }
  return checkFields(next, readerSettingsSchema.shape, warn);
}

function upgradeAppSettings(row: Row, warn: Warn): Row {
  let next: Row = withAppSettingsDefaults(row as AppSettings);
  // Rows from before feature 05 lack it. Checked apart: the schema's `.default()` accepts that.
  if (next.librarySort === undefined) {
    next = { ...next, librarySort: DEFAULT_APP_SETTINGS.librarySort };
  }
  return checkFields(next, appSettingsSchema.shape, warn, DEFAULT_APP_SETTINGS);
}

export const db = new EstanteDatabase();

/** Test helper: wipes every table by deleting and reopening the database. */
export async function resetDbForTests(): Promise<void> {
  await db.delete();
  await db.open();
}
