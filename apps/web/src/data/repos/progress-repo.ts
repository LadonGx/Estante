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

export type ProgressValues = Pick<Progress, 'locator' | 'fraction' | 'completed' | 'lastReadAt'>;

export interface ProgressUndo {
  entries: { workFileId: string; before: ProgressValues | null; writtenAt: string }[];
}

/** Active files among `workFileIds` (deduplicated; missing and deleted ids are skipped). */
async function loadActiveFiles(workFileIds: readonly string[]): Promise<WorkFile[]> {
  const rows = await db.workFiles.bulkGet([...new Set(workFileIds)]);
  return rows.filter((row): row is WorkFile => row !== undefined && isActive(row));
}

function progressValues(row: Progress): ProgressValues {
  return {
    locator: row.locator,
    fraction: row.fraction,
    completed: row.completed,
    lastReadAt: row.lastReadAt,
  };
}

function reviveOrBuildProgress(
  file: WorkFile,
  existing: Progress | undefined,
  now: string,
): Progress {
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

/**
 * The (not yet written) active progress row of a file: the stored one, revived when it was
 * soft-deleted, or a fresh "unread" one. `workFileId` is unique, so there is never a second row.
 */
async function loadOrBuildProgress(file: WorkFile, now: string): Promise<Progress> {
  const existing = await db.progress.where('workFileId').equals(file.id).first();
  return reviveOrBuildProgress(file, existing, now);
}

/** Active values stored for a file, read before a mark so an undo can restore them exactly. */
async function loadBeforeMark(file: WorkFile): Promise<{
  existing: Progress | undefined;
  before: ProgressValues | null;
}> {
  const existing = await db.progress.where('workFileId').equals(file.id).first();
  return {
    existing,
    before: existing && isActive(existing) ? progressValues(existing) : null,
  };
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

  /**
   * Manual mark. Never touches `lastReadAt`: manual marks do not feed History or "Continuar lendo".
   * Returns what each active file had before, so the caller can undo the mark.
   */
  async markRead(workFileIds: string[]): Promise<ProgressUndo> {
    return db.transaction('rw', [db.progress, db.workFiles], async () => {
      const now = nowIso();
      const entries: ProgressUndo['entries'] = [];
      for (const file of await loadActiveFiles(workFileIds)) {
        const { existing, before } = await loadBeforeMark(file);
        const current = reviveOrBuildProgress(file, existing, now);
        const next = applyPatch(
          progressSchema,
          current,
          { completed: true, fraction: 1, locator: null },
          now,
        );
        await db.progress.put(next);
        entries.push({ workFileId: file.id, before, writtenAt: next.updatedAt });
      }
      return { entries };
    });
  },

  /**
   * Resets the files, then recomputes `Work.lastReadAt` from the files that remain read. Returns
   * what each active file had before, so the caller can undo the mark.
   */
  async markUnread(workFileIds: string[]): Promise<ProgressUndo> {
    return db.transaction('rw', [db.progress, db.workFiles, db.works], async () => {
      const now = nowIso();
      const entries: ProgressUndo['entries'] = [];
      const files = await loadActiveFiles(workFileIds);
      for (const file of files) {
        const { existing, before } = await loadBeforeMark(file);
        const current = reviveOrBuildProgress(file, existing, now);
        const next = applyPatch(
          progressSchema,
          current,
          { completed: false, fraction: 0, locator: null, lastReadAt: null },
          now,
        );
        await db.progress.put(next);
        entries.push({ workFileId: file.id, before, writtenAt: next.updatedAt });
      }

      for (const workId of new Set(files.map((file) => file.workId))) {
        const work = await db.works.get(workId);
        if (!work || !isActive(work)) continue;
        const lastReadAt = await maxProgressLastReadAt(workId);
        if (lastReadAt !== work.lastReadAt) {
          await db.works.put(applyPatch(workSchema, work, { lastReadAt }, now));
        }
      }
      return { entries };
    });
  },

  /**
   * Restores the exact values each mark replaced, in one transaction. Skips a file deleted since,
   * a file with no active progress row, and a row read again since the mark (`updatedAt` moved).
   */
  async undoMark(undo: ProgressUndo): Promise<void> {
    await db.transaction('rw', [db.progress, db.workFiles, db.works], async () => {
      const now = nowIso();
      const restoredWorkIds = new Set<string>();

      for (const entry of undo.entries) {
        const file = await db.workFiles.get(entry.workFileId);
        if (!file || !isActive(file)) continue;

        const row = await db.progress.where('workFileId').equals(entry.workFileId).first();
        if (!row || !isActive(row) || row.updatedAt !== entry.writtenAt) continue;

        const values: ProgressValues = entry.before ?? {
          locator: null,
          fraction: 0,
          completed: false,
          lastReadAt: null,
        };
        await db.progress.put(
          applyPatch(progressSchema, row, { workId: file.workId, ...values }, now),
        );
        restoredWorkIds.add(file.workId);
      }

      for (const workId of restoredWorkIds) {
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
