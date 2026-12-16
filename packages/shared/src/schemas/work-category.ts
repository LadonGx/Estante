import type { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { uuidV7String } from './validation';

export const workCategorySchema = baseRecordSchema.extend({
  workId: uuidV7String(),
  categoryId: uuidV7String(),
});

export type WorkCategory = z.infer<typeof workCategorySchema>;
