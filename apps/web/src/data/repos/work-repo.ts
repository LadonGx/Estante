import {
  computeSortIndex,
  defaultWorkFields,
  progressSchema,
  readerSettingsSchema,
  sortWorkFiles,
  toSortTitle,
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
  buildRecord,
  createRepo,
  isActive,
  type NewRecord,
  type ReadOptions,
} from './base-repo';
import { maxProgressLastReadAt } from './progress-repo';

const { create, update: updateWork, get, list } = createRepo(db.works, workSchema);

/**
 * `lastReadAt` and `hiddenFromHistoryAt` are written only by `progressRepo`, `hideFromHistory`,
 * `unhideFromHistory` and `clearHistory`; `sortTitle` is derived from `title` by `update`.
 */
export type WorkPatch = Partial<
  Omit<NewRecord<Work>, 'lastReadAt' | 'hiddenFromHistoryAt' | 'sortTitle'>
>;

const CASCADE_TABLES = [db.works, db.workFiles, db.progress, db.readerSettings, db.workCategories];

/**
 * Soft-deletes the work with its category links and reader settings. Runs inside a transaction.
 * Its custom cover goes into `blobKeys`: no file owns that blob.
 */
async function softDeleteWorkRecords(
  work: Work,
  now: string,
  blobKeys: Set<string>,
): Promise<void> {
  await db.works.put(applySoftDelete(workSchema, work, now));
  if (work.customCoverKey !== null) blobKeys.add(work.customCoverKey);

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
 * The FileStore keys to delete AFTER the commit (blobs and covers) go into `blobKeys`.
 */
async function softDeleteFilesCascade(
  files: readonly WorkFile[],
  now: string,
  blobKeys: Set<string>,
): Promise<void> {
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
    await refreshWorkAggregates(workId, now, blobKeys);
  }
}

/**
 * Re-derives what a work keeps from its files, inside the caller's transaction: `coverKey` points
 * to the first active file (`sortWorkFiles`) and `lastReadAt` follows the active progress rows.
 * A work left with no active file is soft-deleted with its category links and reader settings.
 * Must run after every file and progress write of the operation. Returns `true` when the work
 * was soft-deleted; a missing or already deleted work is left alone (`false`).
 */
async function refreshWorkAggregates(
  workId: string,
  now: string,
  blobKeys: Set<string>,
): Promise<boolean> {
  const work = await db.works.get(workId);
  if (!work || !isActive(work)) return false;

  const remaining = (await db.workFiles.where('workId').equals(workId).toArray()).filter(isActive);
  const first = sortWorkFiles(remaining)[0];

  if (!first) {
    await softDeleteWorkRecords(work, now, blobKeys);
    return true;
  }

  const coverKey = first.coverKey;
  const lastReadAt = await maxProgressLastReadAt(workId);
  if (coverKey !== work.coverKey || lastReadAt !== work.lastReadAt) {
    await db.works.put(applyPatch(workSchema, work, { coverKey, lastReadAt }, now));
  }
  return false;
}

export interface MoveFilesResult {
  /** Distinct works the moved files came from (the target is never listed). */
  sourceWorkIds: string[];
  /** The sources that were soft-deleted because no active file was left. */
  emptiedWorkIds: string[];
}

async function requireActiveWork(workId: string): Promise<Work> {
  const work = await db.works.get(workId);
  if (!work || !isActive(work)) throw new Error(`Work not found: ${workId}`);
  return work;
}

/** Active files among `workFileIds` in reading order (unknown and deleted ids skipped). */
async function loadActiveFilesInOrder(workFileIds: readonly string[]): Promise<WorkFile[]> {
  const rows = await db.workFiles.bulkGet([...new Set(workFileIds)]);
  return sortWorkFiles(rows.filter((row): row is WorkFile => row !== undefined && isActive(row)));
}

/**
 * Moves `files` (already active, in reading order, none in the target yet) into `targetId`, inside
 * the caller's transaction: `workId`, `sortIndex` and the progress rows follow, then the
 * aggregates of the target and of every source are refreshed. The files keep their blobs: only the
 * custom cover of an emptied source goes into `blobKeys`.
 */
async function moveFilesInTransaction(
  files: readonly WorkFile[],
  targetId: string,
  now: string,
  blobKeys: Set<string>,
): Promise<MoveFilesResult> {
  const targetIndexes = (await db.workFiles.where('workId').equals(targetId).toArray())
    .filter(isActive)
    .map((file) => file.sortIndex);

  for (const file of files) {
    // Structured files keep `number ?? volume`; the others queue up after the last file already
    // in the target, counting the files moved before them so reading order is kept.
    const sortIndex = computeSortIndex({
      number: file.number,
      volume: file.volume,
      existingSortIndexes: targetIndexes,
    });
    targetIndexes.push(sortIndex);
    await db.workFiles.put(applyPatch(workFileSchema, file, { workId: targetId, sortIndex }, now));
  }

  // Without this the progress vanishes from the target and `maxProgressLastReadAt` is wrong.
  const progressRows = await db.progress
    .where('workFileId')
    .anyOf(files.map((file) => file.id))
    .toArray();
  for (const row of progressRows) {
    if (row.workId === targetId) continue;
    await db.progress.put(applyPatch(progressSchema, row, { workId: targetId }, now));
  }

  const sourceWorkIds = [...new Set(files.map((file) => file.workId))];
  await refreshWorkAggregates(targetId, now, blobKeys);
  const emptiedWorkIds: string[] = [];
  for (const workId of sourceWorkIds) {
    if (await refreshWorkAggregates(workId, now, blobKeys)) emptiedWorkIds.push(workId);
  }
  return { sourceWorkIds, emptiedWorkIds };
}

/** Title of the work created by "Separar" (spec 06, rule 5). */
function splitWorkTitle(source: Work, file: WorkFile): string {
  const fileTitle = file.title?.trim() ?? '';
  if (fileTitle.length > 0) return fileTitle;
  if (file.number !== null || file.volume !== null) return `${source.title} — ${file.label}`;
  return file.label;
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

/**
 * Runs `write` in one cascade transaction, then deletes the keys it collected: only after the
 * commit, so a failed transaction deletes nothing.
 */
async function cascadeThenDeleteBlobs<T>(write: (blobKeys: Set<string>) => Promise<T>): Promise<T> {
  const blobKeys = new Set<string>();
  // The scope must be `async`: Dexie only tracks native awaits of async scope functions.
  const result = await db.transaction('rw', CASCADE_TABLES, async () => write(blobKeys));
  await deleteBlobs([...blobKeys]);
  return result;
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

  /**
   * A `title` in the patch is trimmed (empty throws) and keeps `sortTitle` in sync. `seriesKey`
   * is never touched by a rename, so later imports of the same series still group here.
   */
  async update(id: string, patch: WorkPatch): Promise<Work> {
    if (patch.title === undefined) return updateWork(id, patch);
    const title = patch.title.trim();
    if (title.length === 0) throw new Error('Work title must not be empty');
    return updateWork(id, { ...patch, title, sortTitle: toSortTitle(title) });
  },

  /**
   * Reads the work and writes the patch built from that same row, in one transaction, so nothing
   * can change it in between. `build` must be synchronous; an empty patch writes nothing. Returns
   * the rows before and after. Throws when the work does not exist or was deleted.
   */
  async updateFromCurrent(
    id: string,
    build: (current: Work) => Omit<WorkPatch, 'title'>,
  ): Promise<{ before: Work; after: Work }> {
    return db.transaction('rw', db.works, async () => {
      const before = await requireActiveWork(id);
      const patch = build(before);
      if (Object.keys(patch).length === 0) return { before, after: before };
      const after = applyPatch(workSchema, before, patch);
      await db.works.put(after);
      return { before, after };
    });
  },

  /**
   * Moves active files into another active work in one transaction (spec 06). Files already in
   * the target and unknown or deleted ids are skipped. Progress follows the files; a source left
   * without files is soft-deleted. File blobs and covers stay where they are; only the custom
   * cover of an emptied source is deleted.
   */
  async moveFilesToWork(workFileIds: string[], targetWorkId: string): Promise<MoveFilesResult> {
    return cascadeThenDeleteBlobs(async (blobKeys) => {
      const target = await requireActiveWork(targetWorkId);
      const files = (await loadActiveFilesInOrder(workFileIds)).filter(
        (file) => file.workId !== target.id,
      );
      if (files.length === 0) return { sourceWorkIds: [], emptiedWorkIds: [] };
      return moveFilesInTransaction(files, target.id, nowIso(), blobKeys);
    });
  },

  /**
   * Creates one new work from the source of the first selected file and moves the files into it,
   * in one transaction. Throws (creating nothing) when no selected file is active.
   */
  async splitFilesToNewWork(
    workFileIds: string[],
  ): Promise<{ newWork: Work; emptiedWorkIds: string[] }> {
    return cascadeThenDeleteBlobs(async (blobKeys) => {
      const files = await loadActiveFilesInOrder(workFileIds);
      const first = files[0];
      if (!first) throw new Error('No active files to split');

      const source = await requireActiveWork(first.workId);
      const now = nowIso();
      const title = splitWorkTitle(source, first);
      const newWork = buildRecord(
        workSchema,
        {
          title,
          sortTitle: toSortTitle(title),
          seriesKey: null,
          kind: source.kind,
          authors: source.authors,
          description: null,
          genres: source.genres,
          year: source.year,
          coverKey: null,
          lastReadAt: null,
          hiddenFromHistoryAt: null,
          source: { type: 'local' },
          ...defaultWorkFields(),
        },
        now,
      );
      await db.works.add(newWork);

      const { emptiedWorkIds } = await moveFilesInTransaction(files, newWork.id, now, blobKeys);
      // The move refreshed the new work's cover and `lastReadAt`: return what was stored.
      return { newWork: (await db.works.get(newWork.id)) ?? newWork, emptiedWorkIds };
    });
  },

  async listBySeriesKey(seriesKey: string, options: ReadOptions = {}): Promise<Work[]> {
    const works = await db.works.where('seriesKey').equals(seriesKey).toArray();
    return options.includeDeleted ? works : works.filter(isActive);
  },

  /**
   * `seriesKey` of every active work with an active `.cbz` file: the series a loose comic file may
   * be matched against (spec 15). A book never captures a comic.
   */
  async listComicSeriesKeys(): Promise<Set<string>> {
    return db.transaction('r', db.works, db.workFiles, async () => {
      const files = await db.workFiles
        .filter((file) => isActive(file) && file.format === 'cbz')
        .toArray();
      const works = await db.works.bulkGet([...new Set(files.map((file) => file.workId))]);
      const keys = new Set<string>();
      for (const work of works) {
        if (work && isActive(work) && work.seriesKey !== null) keys.add(work.seriesKey);
      }
      return keys;
    });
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

  /** Undoes hiding a work from History. Leaves it untouched when it is already visible or gone. */
  async unhideFromHistory(workId: string): Promise<void> {
    await db.transaction('rw', db.works, async () => {
      const work = await db.works.get(workId);
      if (!work || !isActive(work) || work.hiddenFromHistoryAt === null) return;
      await db.works.put(applyPatch(workSchema, work, { hiddenFromHistoryAt: null }, nowIso()));
    });
  },

  /**
   * Hides every work still visible in History, not only the 200 shown on the page (spec 14), in
   * one transaction over all of them. Nothing is deleted and no other field changes.
   */
  async clearHistory(): Promise<void> {
    await db.transaction('rw', db.works, async () => {
      const works = await db.works
        .filter(
          (work) => isActive(work) && work.lastReadAt !== null && work.hiddenFromHistoryAt === null,
        )
        .toArray();
      if (works.length === 0) return;
      // One timestamp for the whole clear, so every hidden work shares the same edit time.
      const now = nowIso();
      for (const work of works) {
        await db.works.put(applyPatch(workSchema, work, { hiddenFromHistoryAt: now }, now));
      }
    });
  },

  /**
   * Soft-deletes files, their progress and, when no active file is left, the work with its
   * category links and reader settings. Blobs and covers go only after the commit.
   */
  async softDeleteFiles(workFileIds: string[]): Promise<void> {
    await cascadeThenDeleteBlobs(async (blobKeys) => {
      const rows = await db.workFiles.bulkGet([...new Set(workFileIds)]);
      const files = rows.filter((row): row is WorkFile => row !== undefined && isActive(row));
      if (files.length === 0) return;
      await softDeleteFilesCascade(files, nowIso(), blobKeys);
    });
  },

  /** Soft-deletes the work, every one of its files and everything attached to them. */
  async softDeleteWork(workId: string): Promise<void> {
    await cascadeThenDeleteBlobs(async (blobKeys) => {
      const now = nowIso();
      const files = (await db.workFiles.where('workId').equals(workId).toArray()).filter(isActive);
      if (files.length > 0) await softDeleteFilesCascade(files, now, blobKeys);

      const work = await db.works.get(workId);
      if (work && isActive(work)) await softDeleteWorkRecords(work, now, blobKeys);
    });
  },
};
