import {
  DEFAULT_READER_SETTINGS,
  readerSettingsSchema,
  type ReaderSettings,
} from '@estante/shared';
import { db } from '../db';
import { applyPatch, buildRecord, createRepo, isActive, type ReadOptions } from './base-repo';
import { nowIso } from '../clock';

/** The user-editable part of `ReaderSettings`. */
export type ReaderSettingsValues = Pick<ReaderSettings, 'visual' | 'text'>;

const base = createRepo(db.readerSettings, readerSettingsSchema);

function defaultValues(): ReaderSettingsValues {
  return {
    visual: { ...DEFAULT_READER_SETTINGS.visual },
    text: { ...DEFAULT_READER_SETTINGS.text },
  };
}

export const readerSettingsRepo = {
  ...base,

  /** The stored row of a work (unique per work), if any. */
  async getByWork(workId: string, options: ReadOptions = {}): Promise<ReaderSettings | undefined> {
    const row = await db.readerSettings.where('workId').equals(workId).first();
    if (!row) return undefined;
    return options.includeDeleted || isActive(row) ? row : undefined;
  },

  /** The stored settings, or the defaults when none exist. Never writes. */
  async getForWork(workId: string): Promise<ReaderSettingsValues> {
    const row = await readerSettingsRepo.getByWork(workId);
    return row ? { visual: row.visual, text: row.text } : defaultValues();
  },

  /** Upsert: creates the row of the work, or replaces its values (reviving a deleted row). */
  async save(workId: string, settings: ReaderSettingsValues): Promise<ReaderSettings> {
    return db.transaction('rw', db.readerSettings, async () => {
      const existing = await db.readerSettings.where('workId').equals(workId).first();
      const now = nowIso();
      const next = existing
        ? applyPatch(
            readerSettingsSchema,
            { ...existing, deletedAt: null },
            { visual: settings.visual, text: settings.text },
            now,
          )
        : buildRecord(
            readerSettingsSchema,
            { workId, visual: settings.visual, text: settings.text },
            now,
          );
      await db.readerSettings.put(next);
      return next;
    });
  },
};
