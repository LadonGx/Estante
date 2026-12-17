import { useLiveQuery } from 'dexie-react-hooks';
import type { Category, Progress, Work, WorkCategory, WorkFile } from '@estante/shared';
import { db } from '../db';
import { isActive } from './base-repo';

/** Everything the library screen needs, active rows only (spec 05). */
export interface LibrarySnapshot {
  works: Work[];
  files: WorkFile[];
  progress: Progress[];
  /** Ordered by `sortIndex` asc. */
  categories: Category[];
  links: WorkCategory[];
}

/** Reads the whole library in one read transaction, so the five lists are consistent. */
export async function loadLibrarySnapshot(): Promise<LibrarySnapshot> {
  return db.transaction(
    'r',
    [db.works, db.workFiles, db.progress, db.categories, db.workCategories],
    async () => {
      const [works, files, progress, categories, links] = await Promise.all([
        db.works.filter(isActive).toArray(),
        db.workFiles.filter(isActive).toArray(),
        db.progress.filter(isActive).toArray(),
        db.categories.filter(isActive).toArray(),
        db.workCategories.filter(isActive).toArray(),
      ]);
      categories.sort((a, b) => a.sortIndex - b.sortIndex);
      return { works, files, progress, categories, links };
    },
  );
}

/** Live library for the UI: `undefined` while the first read is pending, then re-runs on writes. */
export function useLibrarySnapshot(): LibrarySnapshot | undefined {
  return useLiveQuery(loadLibrarySnapshot, []);
}
