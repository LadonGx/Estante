import { parseComicFileNames } from '@estante/shared';

/**
 * What to search for a work. Works imported before the grouping by name are called after one file
 * ("Neblina #03"), which the source would not find.
 */
export function metadataSearchTerm(title: string): string {
  const [parsed] = parseComicFileNames([`${title}.cbz`], new Set());
  return parsed?.series ?? title;
}
