import { useLiveQuery } from 'dexie-react-hooks';
import {
  compareWorkFiles,
  type Category,
  type Progress,
  type ReaderSettings,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { db } from '../db';
import { isActive } from './base-repo';

/** Everything the work details screen needs, active rows only (spec 06). */
export interface WorkDetails {
  work: Work;
  /** Ordered by `compareWorkFiles`. */
  files: WorkFile[];
  /** Active rows of `files`. */
  progress: Progress[];
  /** The stored row, `null` = defaults (03). */
  readerSettings: ReaderSettings | null;
  /** All active categories, ordered by `sortIndex` asc. */
  categories: Category[];
  /** Categories this work belongs to (active links). */
  categoryIds: string[];
}

/** Reads one work in a single read transaction. `null` when it is missing or soft-deleted. */
export async function loadWorkDetails(workId: string): Promise<WorkDetails | null> {
  return db.transaction(
    'r',
    [db.works, db.workFiles, db.progress, db.readerSettings, db.categories, db.workCategories],
    async () => {
      const work = await db.works.get(workId);
      if (!work || !isActive(work)) return null;

      const [files, settingsRows, categories, links] = await Promise.all([
        db.workFiles.where('workId').equals(workId).filter(isActive).toArray(),
        db.readerSettings.where('workId').equals(workId).filter(isActive).toArray(),
        db.categories.filter(isActive).toArray(),
        db.workCategories.where('workId').equals(workId).filter(isActive).toArray(),
      ]);
      const progress = await db.progress
        .where('workFileId')
        .anyOf(files.map((file) => file.id))
        .filter(isActive)
        .toArray();

      files.sort(compareWorkFiles);
      categories.sort((a, b) => a.sortIndex - b.sortIndex);

      return {
        work,
        files,
        progress,
        readerSettings: settingsRows[0] ?? null,
        categories,
        categoryIds: links.map((link) => link.categoryId),
      };
    },
  );
}

/**
 * Live details for the UI: `undefined` while the first read for this `workId` is pending, `null`
 * when the work is missing or deleted, then re-runs on writes.
 *
 * `useLiveQuery` keeps returning the previous subscription's result until the new query emits, so
 * the result is tagged with the id it was read for and one that belongs to another id is dropped.
 */
export function useWorkDetails(workId: string): WorkDetails | null | undefined {
  const result = useLiveQuery(
    async () => ({ workId, details: await loadWorkDetails(workId) }),
    [workId],
  );
  return result && result.workId === workId ? result.details : undefined;
}
