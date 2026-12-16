import {
  compareWorkFiles,
  progressSchema,
  readerSettingsSchema,
  workCategorySchema,
  workFileSchema,
  workSchema,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { db } from '../db';
import { nowIso } from '../clock';
import { getFileStore } from '../file-store';
import {
  applyPatch,
  applySoftDelete,
  createRepo,
  isActive,
  type NewRecord,
  type ReadOptions,
} from './base-repo';
import { maxProgressLastReadAt } from './progress-repo';

const { create, update: updateWork, get, list } = createRepo(db.works, workSchema);

/** `lastReadAt` and `hiddenFromHistoryAt` are written only by `progressRepo` / `hideFromHistory`. */
export type WorkPatch = Partial<Omit<NewRecord<Work>, 'lastReadAt' | 'hiddenFromHistoryAt'>>;

const CASCADE_TABLES = [db.works, db.workFiles, db.progress, db.readerSettings, db.workCategories];

/** Soft-deletes the work with its category links and reader settings. Runs inside a transaction. */
async function softDeleteWorkRecords(work: Work, now: string): Promise<void> {
  await db.works.put(applySoftDelete(workSchema, work, now));

  const links = await db.workCategories.where('workId').equals(work.id).filter(isActive).toArray();
  for (const link of links) {
    await db.workCategories.put(applySoftDelete(workCategorySchema, link, now));
  }

  const settings = await db.readerSettings
    .where('workId')
    .equals(work.id)
    .filter(isActive)
    .toArray();
  for (const row of settings) {
    await db.readerSettings.put(applySoftDelete(readerSettingsSchema, row, now));
  }
}

/**
 * Soft-deletes files and everything that hangs off them, inside the caller's transaction.
 * Returns the FileStore keys (blobs and covers) to delete AFTER the transaction commits.
 */
async function softDeleteFilesCascade(files: readonly WorkFile[], now: string): Promise<string[]> {
  const blobKeys = new Set<string>();

  for (const file of files) {
    await db.workFiles.put(applySoftDelete(workFileSchema, file, now));
    blobKeys.add(file.storageKey);
    if (file.coverKey !== null) blobKeys.add(file.coverKey);
  }

  const progressRows = await db.progress
    .where('workFileId')
    .anyOf(files.map((file) => file.id))
    .filter(isActive)
    .toArray();
  for (const row of progressRows) {
    await db.progress.put(applySoftDelete(progressSchema, row, now));
  }

  for (const workId of new Set(files.map((file) => file.workId))) {
    const work = await db.works.get(workId);
    if (!work || !isActive(work)) continue;

    const remaining = (await db.workFiles.where('workId').equals(workId).toArray())
      .filter(isActive)
      .sort(compareWorkFiles);
    const first = remaining[0];

    if (!first) {
      await softDeleteWorkRecords(work, now);
      continue;
    }

    const coverKey = first.coverKey;
    const lastReadAt = await maxProgressLastReadAt(workId);
    if (coverKey !== work.coverKey || lastReadAt !== work.lastReadAt) {
      await db.works.put(applyPatch(workSchema, work, { coverKey, lastReadAt }, now));
    }
  }

  return [...blobKeys];
}

/**
 * Deletes blobs and covers. Runs after the Dexie transaction committed; a failing delete leaves
 * an orphan blob (accepted in Phase 1) and never rejects the caller.
 */
async function deleteBlobs(keys: readonly string[]): Promise<void> {
  await Promise.all(
    keys.map(async (key) => {
      try {
        await getFileStore().delete(key);
      } catch {
        // Orphaned blob: no cleanup sweep in Phase 1.
      }
    }),
  );
}

export const workRepo = {
  create,
  get,
  list,

  /**
   * Runs `fn` in one read-write transaction over works and work files, so a `Work` and its new
   * `WorkFile` are written together or not at all (import, spec 04). Repo calls inside join it.
   */
  async inWorkTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return db.transaction('rw', db.works, db.workFiles, fn);
  },

  async update(id: string, patch: WorkPatch): Promise<Work> {
    return updateWork(id, patch);
  },

  async listBySeriesKey(seriesKey: string, options: ReadOptions = {}): Promise<Work[]> {
    const works = await db.works.where('seriesKey').equals(seriesKey).toArray();
    return options.includeDeleted ? works : works.filter(isActive);
  },

  /** Hides the work from History (10). Reading it again clears the flag. */
  async hideFromHistory(workId: string): Promise<void> {
    await db.transaction('rw', db.works, async () => {
      const work = await db.works.get(workId);
      if (!work || !isActive(work)) return;
      const now = nowIso();
      await db.works.put(applyPatch(workSchema, work, { hiddenFromHistoryAt: now }, now));
    });
  },

  /**
   * Soft-deletes files, their progress and, when no active file is left, the work with its
   * category links and reader settings. Blobs and covers go only after the commit.
   */
  async softDeleteFiles(workFileIds: string[]): Promise<void> {
    const blobKeys = await db.transaction('rw', CASCADE_TABLES, async () => {
      const rows = await db.workFiles.bulkGet([...new Set(workFileIds)]);
      const files = rows.filter((row): row is WorkFile => row !== undefined && isActive(row));
      if (files.length === 0) return [];
      return softDeleteFilesCascade(files, nowIso());
    });
    await deleteBlobs(blobKeys);
  },

  /** Soft-deletes the work, every one of its files and everything attached to them. */
  async softDeleteWork(workId: string): Promise<void> {
    const blobKeys = await db.transaction('rw', CASCADE_TABLES, async () => {
      const now = nowIso();
      const files = (await db.workFiles.where('workId').equals(workId).toArray()).filter(isActive);
      const keys = files.length > 0 ? await softDeleteFilesCascade(files, now) : [];

      const work = await db.works.get(workId);
      if (work && isActive(work)) await softDeleteWorkRecords(work, now);
      return keys;
    });
    await deleteBlobs(blobKeys);
  },
};
