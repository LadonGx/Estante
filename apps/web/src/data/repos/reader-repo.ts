import { useLiveQuery } from 'dexie-react-hooks';
import {
  sortWorkFiles,
  type Progress,
  type ReaderSettings,
  type Work,
  type WorkFile,
} from '@estante/shared';
import { db } from '../db';
import { isActive } from './base-repo';

/** Everything a reader needs to open one file, active rows only (spec 07). */
export interface ReaderSession {
  /** The opened file (active). */
  file: WorkFile;
  /** Its work (active). */
  work: Work;
  /** Active files of the work, in reading order (`sortWorkFiles`). */
  files: WorkFile[];
  /** Active rows of those files. */
  progress: Progress[];
  /** The stored row, `null` = defaults (03). */
  readerSettings: ReaderSettings | null;
}

/** Reads one reader session in a single read transaction. `null` when the file or its work is missing or soft-deleted. */
export async function loadReaderSession(workFileId: string): Promise<ReaderSession | null> {
  return db.transaction('r', [db.workFiles, db.works, db.progress, db.readerSettings], async () => {
    const file = await db.workFiles.get(workFileId);
    if (!file || !isActive(file)) return null;
    const work = await db.works.get(file.workId);
    if (!work || !isActive(work)) return null;

    const [files, settingsRows] = await Promise.all([
      db.workFiles.where('workId').equals(work.id).filter(isActive).toArray(),
      db.readerSettings.where('workId').equals(work.id).filter(isActive).toArray(),
    ]);
    const progress = await db.progress
      .where('workFileId')
      .anyOf(files.map((row) => row.id))
      .filter(isActive)
      .toArray();

    return {
      file,
      work,
      files: sortWorkFiles(files),
      progress,
      readerSettings: settingsRows[0] ?? null,
    };
  });
}

/**
 * Live session for the reader: `undefined` while the first read for this `workFileId` is pending,
 * `null` when the file or its work is missing or deleted, then re-runs on writes.
 *
 * Same stale-id guard as `useWorkDetails`: `useLiveQuery` keeps returning the previous
 * subscription's result until the new query emits, so the result is tagged with the id it was read
 * for and one that belongs to another id is dropped.
 */
export function useReaderSession(workFileId: string): ReaderSession | null | undefined {
  const result = useLiveQuery(
    async () => ({ workFileId, session: await loadReaderSession(workFileId) }),
    [workFileId],
  );
  return result && result.workFileId === workFileId ? result.session : undefined;
}
