import { compareWorkFiles, workFileSchema, type WorkFile } from '@estante/shared';
import { db } from '../db';
import { createRepo, isActive, type ReadOptions } from './base-repo';

const { create, update, get, list } = createRepo(db.workFiles, workFileSchema);

/**
 * Deleting goes through `workRepo.softDeleteFiles` / `softDeleteWork`, which cascade to progress,
 * covers and the work itself, so no plain `softDelete` is exposed here.
 */
export const workFileRepo = {
  create,
  update,
  get,
  list,

  /** Files of a work in reading order (`compareWorkFiles`). */
  async listByWork(workId: string, options: ReadOptions = {}): Promise<WorkFile[]> {
    const files = await db.workFiles.where('workId').equals(workId).toArray();
    return (options.includeDeleted ? files : files.filter(isActive)).sort(compareWorkFiles);
  },

  /** Dedup lookup used at import: an active file whose picked bytes have this SHA-256. */
  async findActiveBySourceSha256(sha256: string): Promise<WorkFile | undefined> {
    return db.workFiles.where('sourceSha256').equals(sha256).filter(isActive).first();
  },
};
