import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { themeNameSchema } from './enums';

export const appSettingsSchema = baseRecordSchema.extend({
  theme: themeNameSchema,
  sidebar: z.boolean(),
  gridDensity: z.enum(['comfortable', 'compact', 'list']),
  showContinueReading: z.boolean(),
});

export type AppSettings = z.infer<typeof appSettingsSchema>;
