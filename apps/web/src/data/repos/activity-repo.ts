import { useLiveQuery } from 'dexie-react-hooks';
import { compareWorkFiles, type Progress, type Work, type WorkFile } from '@estante/shared';
import { db } from '../db';
import { isActive } from './base-repo';

/** Most rows the History and "Novos" pages ever load (spec 10). */
export const ACTIVITY_LIMIT = 200;

/** What `/historico` needs, active rows only. */
export interface HistorySnapshot {
  /** Visible in the history, by `lastReadAt` desc, at most `ACTIVITY_LIMIT`. */
  works: Work[];
  /** Active files of those works only. */
  files: WorkFile[];
  /** Active progress rows of those works only. */
  progress: Progress[];
}

/** What `/novos` needs, active rows only. */
export interface NewFilesSnapshot {
  /** The most recent files by `importedAt` desc, at most `ACTIVITY_LIMIT`. */
  files: WorkFile[];
  /** The active works of those files, each once. */
  works: Work[];
  /**
   * The id of the first file ever imported to each work of the snapshot: the smallest
   * `importedAt` by whole second, ties going to the first in reading order. One id per work,
   * even when that file is older than the page.
   */
  firstFileIds: ReadonlySet<string>;
}

/**
 * The works shown in the history with what is needed to build their rows, in one read transaction.
 * The cap is applied after the filters, so hidden or deleted works never use up a slot.
 */
export async function loadHistorySnapshot(): Promise<HistorySnapshot> {
  return db.transaction('r', [db.works, db.workFiles, db.progress], async () => {
    // Rows with a `null` `lastReadAt` are not in the index, so they never show up here.
    const works = await db.works
      .orderBy('lastReadAt')
      .reverse()
      .filter(
        (work) => isActive(work) && work.lastReadAt !== null && work.hiddenFromHistoryAt === null,
      )
      .limit(ACTIVITY_LIMIT)
      .toArray();
    const workIds = works.map((work) => work.id);
    const [files, progress] = await Promise.all([
      db.workFiles.where('workId').anyOf(workIds).filter(isActive).toArray(),
      db.progress.where('workId').anyOf(workIds).filter(isActive).toArray(),
    ]);
    return { works, files, progress };
  });
}

/** Live history for the UI: `undefined` while the first read is pending, then re-runs on writes. */
export function useHistorySnapshot(): HistorySnapshot | undefined {
  return useLiveQuery(loadHistorySnapshot, []);
}

/** First file in reading order and import time: smallest whole-second `importedAt`, then `compareWorkFiles`. */
function compareFirstFile(a: WorkFile, b: WorkFile): number {
  const byTime =
    Math.floor(Date.parse(a.importedAt) / 1000) - Math.floor(Date.parse(b.importedAt) / 1000);
  return byTime !== 0 ? byTime : compareWorkFiles(a, b);
}

/**
 * The most recent imported files whose work is active, with those works, in one read transaction.
 * A file of a missing or deleted work never counts toward the cap.
 */
export async function loadNewFilesSnapshot(): Promise<NewFilesSnapshot> {
  return db.transaction('r', [db.works, db.workFiles], async () => {
    const activeWorkIds = new Set(await db.works.filter(isActive).primaryKeys());
    const files = await db.workFiles
      .orderBy('importedAt')
      .reverse()
      .filter((file) => isActive(file) && activeWorkIds.has(file.workId))
      .limit(ACTIVITY_LIMIT)
      .toArray();
    const rows = await db.works.bulkGet([...new Set(files.map((file) => file.workId))]);
    const works = rows.filter((row): row is Work => row !== undefined);
    const firstFileIds = new Set<string>();
    if (works.length > 0) {
      const workIds = works.map((work) => work.id);
      // Read every active file of those works by workId: the page holds only the newest 200.
      const activeFiles = await db.workFiles
        .where('workId')
        .anyOf(workIds)
        .filter(isActive)
        .toArray();
      const firstByWork = new Map<string, WorkFile>();
      for (const file of activeFiles) {
        const current = firstByWork.get(file.workId);
        if (current === undefined || compareFirstFile(file, current) < 0) {
          firstByWork.set(file.workId, file);
        }
      }
      for (const file of firstByWork.values()) firstFileIds.add(file.id);
    }
    return { files, works, firstFileIds };
  });
}

/** Live "Novos" for the UI: `undefined` while the first read is pending, then re-runs on writes. */
export function useNewFilesSnapshot(): NewFilesSnapshot | undefined {
  return useLiveQuery(loadNewFilesSnapshot, []);
}
