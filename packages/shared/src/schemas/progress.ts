import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { locatorSchema } from './locator';
import { isoDateTimeString, uuidV7String } from './validation';

export const progressSchema = baseRecordSchema.extend({
  workId: uuidV7String(),
  workFileId: uuidV7String(),
  locator: locatorSchema.nullable(),
  fraction: z.number().min(0).max(1),
  completed: z.boolean(),
  lastReadAt: isoDateTimeString().nullable(),
});

export type Progress = z.infer<typeof progressSchema>;
