import {
  progressSchema,
  workSchema,
  type Locator,
  type Progress,
  type WorkFile,
} from '@estante/shared';
import { db } from '../db';
import { nowIso } from '../clock';
import { applyPatch, buildRecord, createRepo, isActive, type ReadOptions } from './base-repo';

const { create, get, list } = createRepo(db.progress, progressSchema);

export interface RecordReadingSessionInput {
  workFileId: string;
  locator: Locator;
  fraction: number;
  reachedEnd: boolean;
}

/** Active files among `workFileIds` (deduplicated; missing and deleted ids are skipped). */
async function loadActiveFiles(workFileIds: readonly string[]): Promise<WorkFile[]> {
  const rows = await db.workFiles.bulkGet([...new Set(workFileIds)]);
  return rows.filter((row): row is WorkFile => row !== undefined && isActive(row));
}

/**
 * The (not yet written) active progress row of a file: the stored one, revived when it was
 * soft-deleted, or a fresh "unread" one. `workFileId` is unique, so there is never a second row.
 */
async function loadOrBuildProgress(file: WorkFile, now: string): Promise<Progress> {
  const existing = await db.progress.where('workFileId').equals(file.id).first();
  if (existing) return { ...existing, deletedAt: null };
  return buildRecord(
    progressSchema,
    {
      workId: file.workId,
      workFileId: file.id,
      locator: null,
      fraction: 0,
      completed: false,
      lastReadAt: null,
    },
    now,
  );
}

/** Latest `lastReadAt` among the active progress rows of a work, or `null`. */
export async function maxProgressLastReadAt(workId: string): Promise<string | null> {
  const rows = await db.progress.where('workId').equals(workId).filter(isActive).toArray();
  let best: string | null = null;
  for (const row of rows) {
    if (row.lastReadAt === null) continue;
    if (best === null || Date.parse(row.lastReadAt) > Date.parse(best)) best = row.lastReadAt;
  }
  return best;
}

export const progressRepo = {
  create,
  get,
  list,

  async getByWorkFileId(
    workFileId: string,
    options: ReadOptions = {},
  ): Promise<Progress | undefined> {
    const row = await db.progress.where('workFileId').equals(workFileId).first();
    if (!row) return undefined;
    return options.includeDeleted || isActive(row) ? row : undefined;
  },

  async listByWork(workId: string, options: ReadOptions = {}): Promise<Progress[]> {
    const rows = await db.progress.where('workId').equals(workId).toArray();
    return options.includeDeleted ? rows : rows.filter(isActive);
  },

  /**
   * Called by the readers only. One transaction: saves the position (a finished file stores
   * `locator: null`, `fraction: 1`; `completed` is sticky) and stamps the work as read just now.
   */
  async recordReadingSession(input: RecordReadingSessionInput): Promise<void> {
    await db.transaction('rw', [db.progress, db.workFiles, db.works], async () => {
      const now = nowIso();
      const [file] = await loadActiveFiles([input.workFileId]);
      if (!file) throw new Error(`WorkFile not found: ${input.workFileId}`);
      const work = await db.works.get(file.workId);
      if (!work || !isActive(work)) throw new Error(`Work not found: ${file.workId}`);

      const current = await loadOrBuildProgress(file, now);
      const next = applyPatch(
        progressSchema,
        current,
        {
          locator: input.reachedEnd ? null : input.locator,
          fraction: input.reachedEnd ? 1 : input.fraction,
          completed: current.completed || input.reachedEnd,
          lastReadAt: now,
        },
        now,
      );
      await db.progress.put(next);
      await db.works.put(
        applyPatch(workSchema, work, { lastReadAt: now, hiddenFromHistoryAt: null }, now),
      );
    });
  },

  /** Manual mark. Never touches `lastReadAt`: manual marks do not feed History or "Continuar lendo". */
  async markRead(workFileIds: string[]): Promise<void> {
    await db.transaction('rw', [db.progress, db.workFiles], async () => {
      const now = nowIso();
      for (const file of await loadActiveFiles(workFileIds)) {
        const current = await loadOrBuildProgress(file, now);
        await db.progress.put(
          applyPatch(progressSchema, current, { completed: true, fraction: 1, locator: null }, now),
        );
      }
    });
  },

  /** Resets the files, then recomputes `Work.lastReadAt` from the files that remain read. */
  async markUnread(workFileIds: string[]): Promise<void> {
    await db.transaction('rw', [db.progress, db.workFiles, db.works], async () => {
      const now = nowIso();
      const files = await loadActiveFiles(workFileIds);
      for (const file of files) {
        const current = await loadOrBuildProgress(file, now);
        await db.progress.put(
          applyPatch(
            progressSchema,
            current,
            { completed: false, fraction: 0, locator: null, lastReadAt: null },
            now,
          ),
        );
      }

      for (const workId of new Set(files.map((file) => file.workId))) {
        const work = await db.works.get(workId);
        if (!work || !isActive(work)) continue;
        const lastReadAt = await maxProgressLastReadAt(workId);
        if (lastReadAt !== work.lastReadAt) {
          await db.works.put(applyPatch(workSchema, work, { lastReadAt }, now));
        }
      }
    });
  },
};
