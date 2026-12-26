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
  status: z.enum(['ongoing', 'completed', 'hiatus', 'cancelled']).nullable(),
  themes: z.array(z.string()),
  altTitles: z.array(z.string()),
  externalIds: z.object({ anilist: z.number().nullable(), mal: z.number().nullable() }),
  metadataSource: z
    .object({
      provider: z.literal('anilist'),
      language: z.string(),
      fetchedAt: isoDateTimeString(),
    })
    .nullable(),
  // Cover chosen by the user: its own blob, never recalculated from the files.
  customCoverKey: z.string().nullable(),
});

export type Work = z.infer<typeof workSchema>;
