import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { nonEmptyString } from './validation';

export const categorySchema = baseRecordSchema.extend({
  name: nonEmptyString(),
  sortIndex: z.number(),
});

export type Category = z.infer<typeof categorySchema>;
