import { useLiveQuery } from 'dexie-react-hooks';
import { appSettingsSchema, type AppSettings } from '@estante/shared';
import { db } from '../db';
import { nowIso } from '../clock';
import { writeThemeMirror } from '../theme-mirror';
import { applyPatch, buildRecord, isActive, type NewRecord, type RecordPatch } from './base-repo';

export type AppSettingsValues = NewRecord<AppSettings>;
export type AppSettingsPatch = RecordPatch<AppSettings>;

async function getActive(): Promise<AppSettings | undefined> {
  return db.appSettings.filter(isActive).first();
}

export const appSettingsRepo = {
  /** The single settings row, if it exists. */
  get: getActive,

  /**
   * Creates the single row when none exists; otherwise returns the existing one untouched.
   * Atomic, so concurrent callers never create two rows.
   */
  async createIfMissing(values: AppSettingsValues): Promise<AppSettings> {
    const { record, created } = await db.transaction('rw', db.appSettings, async () => {
      const existing = await getActive();
      if (existing) return { record: existing, created: false };
      const next = buildRecord(appSettingsSchema, values);
      await db.appSettings.add(next);
      return { record: next, created: true };
    });
    // After the commit: the mirror must never reflect a rolled-back write.
    if (created) writeThemeMirror(record.theme);
    return record;
  },

  /** Updates the single row. Throws when it does not exist yet (see `initAppSettings`). */
  async update(patch: AppSettingsPatch): Promise<AppSettings> {
    const next = await db.transaction('rw', db.appSettings, async () => {
      const existing = await getActive();
      if (!existing) {
        throw new Error('AppSettings row not found: run initAppSettings() first');
      }
      const updated = applyPatch(appSettingsSchema, existing, patch, nowIso());
      await db.appSettings.put(updated);
      return updated;
    });
    // Whenever the theme is written, mirror it for the pre-paint script.
    if (patch.theme !== undefined) writeThemeMirror(next.theme);
    return next;
  },
};

/**
 * Live settings for the UI. `undefined` while the first read is pending, `null` when no row exists
 * yet, the row afterwards.
 */
export function useAppSettings(): AppSettings | null | undefined {
  return useLiveQuery(async () => (await getActive()) ?? null, []);
}
