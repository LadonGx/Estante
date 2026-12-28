import { z } from '@estante/shared';

/*
 * The answer comes from outside, so it is read as `unknown`. A field the work can do without is
 * `null` when missing or of the wrong type; lists are read item by item, so that one bad entry does
 * not take the others with it.
 */

const optionalText = z.string().nullish().catch(null);
const optionalList = z.array(z.unknown()).nullish().catch(null);

export const anilistResponseSchema = z.object({
  data: z.object({ Page: z.object({ media: z.array(z.unknown()) }) }),
  errors: z.array(z.unknown()).nullish(),
});

/** Broken without an id or a title object: there would be nothing to show or to store. */
export const anilistMediaSchema = z.object({
  id: z.number().int().positive(),
  idMal: z.number().int().positive().nullish().catch(null),
  title: z.object({ romaji: optionalText, english: optionalText, native: optionalText }),
  staff: z.object({ edges: optionalList }).nullish().catch(null),
  startDate: z
    .object({ year: z.number().int().min(0).max(9999).nullish().catch(null) })
    .nullish()
    .catch(null),
  status: optionalText,
  genres: optionalList,
  tags: optionalList,
  description: optionalText,
  coverImage: z.object({ extraLarge: optionalText, large: optionalText }).nullish().catch(null),
});

export const anilistStaffEdgeSchema = z.object({
  role: z.string(),
  node: z.object({ name: z.object({ full: z.string() }) }),
});

/** No fallback for the flags: a tag that may be a spoiler or adult is dropped whole. */
export const anilistTagSchema = z.object({
  name: z.string(),
  rank: z.number(),
  isAdult: z.boolean().nullish(),
  isGeneralSpoiler: z.boolean().nullish(),
  isMediaSpoiler: z.boolean().nullish(),
});
