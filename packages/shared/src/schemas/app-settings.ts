import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { themeNameSchema } from './enums';

export const librarySortSchema = z.enum(['title', 'lastRead', 'added']);

export const appSettingsSchema = baseRecordSchema.extend({
  theme: themeNameSchema,
  sidebar: z.boolean(),
  gridDensity: z.enum(['comfortable', 'compact', 'list']),
  showContinueReading: z.boolean(),
  librarySort: librarySortSchema.default('title'),
});

export type LibrarySort = z.infer<typeof librarySortSchema>;
export type AppSettings = z.infer<typeof appSettingsSchema>;
