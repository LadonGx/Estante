import { z } from 'zod';
import { baseRecordSchema } from './base-record';
import { workKindSchema } from './enums';
import { isoDateTimeString, nonEmptyString } from './validation';

const workSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('local') }),
  z.object({
    type: z.literal('group'),
    groupId: nonEmptyString(),
    state: z.enum(['active', 'closed']),
  }),
]);

export const workSchema = baseRecordSchema.extend({
  title: nonEmptyString(),
  sortTitle: z.string(),
  seriesKey: z.string().nullable(),
  kind: workKindSchema,
  authors: z.array(nonEmptyString()),
  description: z.string().nullable(),
  genres: z.array(nonEmptyString()),
  year: z.number().int().min(0).max(9999).nullable(),
  coverKey: z.string().nullable(),
  lastReadAt: isoDateTimeString().nullable(),
  hiddenFromHistoryAt: isoDateTimeString().nullable(),
  source: workSourceSchema,
});

export type Work = z.infer<typeof workSchema>;
