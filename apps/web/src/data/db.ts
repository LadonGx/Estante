import Dexie, { type Table } from 'dexie';
import type {
  AppSettings,
  Category,
  Progress,
  ReaderSettings,
  Work,
  WorkCategory,
  WorkFile,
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
  }
}

export const db = new EstanteDatabase();

/** Test helper: wipes every table by deleting and reopening the database. */
export async function resetDbForTests(): Promise<void> {
  await db.delete();
  await db.open();
}
