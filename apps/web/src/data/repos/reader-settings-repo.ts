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

/** The fields to change. A key with value `undefined` is ignored; `null` is a value. */
export interface ReaderSettingsPatch {
  visual?: Partial<ReaderSettingsValues['visual']>;
  text?: Partial<ReaderSettingsValues['text']>;
}

const base = createRepo(db.readerSettings, readerSettingsSchema);

function mergeSection<T extends object>(current: T, patch: Partial<T> | undefined): T {
  const given = Object.entries(patch ?? {}).filter(([, value]) => value !== undefined);
  return { ...current, ...Object.fromEntries(given) };
}

function sameSection<T extends object>(a: T, b: T): boolean {
  return (Object.keys(b) as (keyof T)[]).every((key) => Object.is(a[key], b[key]));
}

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

  /**
   * Reads the stored row and writes only the changed fields, in one transaction, so that two places
   * writing different fields keep both. `change` may be a function of what is stored at that moment
   * (synchronous). Returns what the screen showed before and what it shows after: without a row, or
   * with a deleted one, `before` is the defaults. A change to nothing writes nothing. When the work
   * no longer exists or was deleted, nothing is written and `after` equals `before`.
   */
  async updateFields(
    workId: string,
    change: ReaderSettingsPatch | ((current: ReaderSettingsValues) => ReaderSettingsPatch),
  ): Promise<{ before: ReaderSettingsValues; after: ReaderSettingsValues }> {
    return db.transaction('rw', [db.readerSettings, db.works], async () => {
      const existing = await db.readerSettings.where('workId').equals(workId).first();
      const before: ReaderSettingsValues =
        existing && isActive(existing)
          ? { visual: { ...existing.visual }, text: { ...existing.text } }
          : defaultValues();
      const work = await db.works.get(workId);
      if (!work || !isActive(work)) {
        return { before, after: before };
      }
      const patch =
        typeof change === 'function'
          ? change({ visual: { ...before.visual }, text: { ...before.text } })
          : change;
      const merged: ReaderSettingsValues = {
        visual: mergeSection(before.visual, patch.visual),
        text: mergeSection(before.text, patch.text),
      };
      if (sameSection(before.visual, merged.visual) && sameSection(before.text, merged.text)) {
        return { before, after: merged };
      }

      const now = nowIso();
      const next = existing
        ? applyPatch(readerSettingsSchema, { ...existing, deletedAt: null }, merged, now)
        : buildRecord(readerSettingsSchema, { workId, ...merged }, now);
      await db.readerSettings.put(next);
      return { before, after: { visual: next.visual, text: next.text } };
    });
  },
};
