// The one Zod of the workspace: the web app validates outside answers with it (spec 16).
export { z } from 'zod';
export { newId } from './ids';
export { baseRecordSchema, type BaseRecord } from './schemas/base-record';
export {
  fileFormatSchema,
  originalFormatSchema,
  progressBarPositionSchema,
  readingDirectionSchema,
  themeNameSchema,
  workKindSchema,
  type FileFormat,
  type OriginalFormat,
  type ProgressBarPosition,
  type ReadingDirection,
  type ThemeName,
  type WorkKind,
} from './schemas/enums';
export { workSchema, type Work } from './schemas/work';
export { workFileSchema, type WorkFile } from './schemas/work-file';
export { locatorSchema, type Locator } from './schemas/locator';
export { progressSchema, type Progress } from './schemas/progress';
export { readerSettingsSchema, type ReaderSettings } from './schemas/reader-settings';
export { categorySchema, type Category } from './schemas/category';
export { workCategorySchema, type WorkCategory } from './schemas/work-category';
export {
  appSettingsSchema,
  librarySortSchema,
  type AppSettings,
  type LibrarySort,
} from './schemas/app-settings';
export * from './domain';
