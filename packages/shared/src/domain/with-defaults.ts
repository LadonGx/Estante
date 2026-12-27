/**
 * Fills the fields that a stored row may lack (written before the field existed, or by a tab
 * running the previous version). Used when reading and by the database upgrade. Pure, and it
 * never throws: whatever the row holds, a read must not fail because of it.
 */
import { appSettingsSchema, type AppSettings } from '../schemas/app-settings';
import { readerSettingsSchema, type ReaderSettings } from '../schemas/reader-settings';
import { workSchema, type Work } from '../schemas/work';
import { DEFAULT_APP_SETTINGS } from './app-settings-defaults';
import { DEFAULT_READER_SETTINGS } from './reader-settings-defaults';
import { defaultWorkFields } from './work-defaults';

type FieldSchemas = Readonly<Record<string, { safeParse(input: unknown): { success: boolean } }>>;

const NEW_APP_SETTINGS_FIELDS = {
  metadataLanguage: DEFAULT_APP_SETTINGS.metadataLanguage,
  organizeByFileName: DEFAULT_APP_SETTINGS.organizeByFileName,
  progressBar: DEFAULT_APP_SETTINGS.progressBar,
  defaultComicKind: DEFAULT_APP_SETTINGS.defaultComicKind,
};

// The new fields are all primitives, so these defaults are safe to share between rows.
const OLD_VISUAL_FIELDS: ReadonlySet<string> = new Set(['mode', 'direction', 'background', 'fit']);
const NEW_VISUAL_FIELDS = Object.fromEntries(
  Object.entries(DEFAULT_READER_SETTINGS.visual).filter(([key]) => !OLD_VISUAL_FIELDS.has(key)),
);

const NEW_TEXT_FIELDS = { progressBar: DEFAULT_READER_SETTINGS.text.progressBar };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  // Not compared with `Object.prototype`: a row cloned by IndexedDB may come from another realm.
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}

/** Returns `target` itself when every field in `defaults` is present and valid. */
function fillFields<T extends object>(target: T, schemas: FieldSchemas, defaults: object): T {
  const values = target as Record<string, unknown>;
  const missing = Object.entries(defaults).filter(
    ([key]) => schemas[key]?.safeParse(values[key]).success !== true,
  );
  return missing.length === 0 ? target : { ...target, ...Object.fromEntries(missing) };
}

export function withWorkDefaults(row: Work): Work;
export function withWorkDefaults(row: Work | undefined): Work | undefined;
export function withWorkDefaults(row: Work | undefined): Work | undefined {
  if (!isPlainObject(row)) return row;
  return fillFields(row, workSchema.shape, defaultWorkFields());
}

export function withAppSettingsDefaults(row: AppSettings): AppSettings;
export function withAppSettingsDefaults(row: AppSettings | undefined): AppSettings | undefined;
export function withAppSettingsDefaults(row: AppSettings | undefined): AppSettings | undefined {
  if (!isPlainObject(row)) return row;
  return fillFields(row, appSettingsSchema.shape, NEW_APP_SETTINGS_FIELDS);
}

/** A section that is not a plain object is replaced by the complete default one. */
function fillSection(
  section: unknown,
  schemas: FieldSchemas,
  newFields: object,
  complete: object,
): unknown {
  return isPlainObject(section) ? fillFields(section, schemas, newFields) : { ...complete };
}

export function withReaderSettingsDefaults(row: ReaderSettings): ReaderSettings;
export function withReaderSettingsDefaults(
  row: ReaderSettings | undefined,
): ReaderSettings | undefined;
export function withReaderSettingsDefaults(
  row: ReaderSettings | undefined,
): ReaderSettings | undefined {
  if (!isPlainObject(row)) return row;
  const visual = fillSection(
    row.visual,
    readerSettingsSchema.shape.visual.shape,
    NEW_VISUAL_FIELDS,
    DEFAULT_READER_SETTINGS.visual,
  );
  const text = fillSection(
    row.text,
    readerSettingsSchema.shape.text.shape,
    NEW_TEXT_FIELDS,
    DEFAULT_READER_SETTINGS.text,
  );
  if (visual === row.visual && text === row.text) return row;
  return { ...row, visual, text } as ReaderSettings;
}
