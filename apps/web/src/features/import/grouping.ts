import {
  cleanFileName,
  compareWorkFiles,
  toSortTitle,
  type ReadingOrderFile,
  type Work,
  type WorkKind,
} from '@estante/shared';
import type { ImportFormat } from './messages';

export type BatchComicKind = Extract<WorkKind, 'manga' | 'comic'>;

export type WorkFillableFields = Pick<Work, 'authors' | 'description' | 'genres' | 'year'>;

export interface ResolveKindInput {
  format: ImportFormat;
  comicInfoKind: BatchComicKind | null;
  batchKind: BatchComicKind;
}

export interface WorkTitleInput {
  series: string | null | undefined;
  metadataTitle: string | null | undefined;
  fileName: string;
}

const UNTITLED_FALLBACK = 'Sem título';

/**
 * Normalizes a series name for grouping (`seriesKey`):
 * trim, collapse spaces, lowercase, strip accents (NFD + remove combining marks).
 * Returns `null` when empty after normalization.
 */
export function normalizeSeriesKey(name: string | null | undefined): string | null {
  if (name === null || name === undefined) {
    return null;
  }
  const normalized = toSortTitle(name);
  return normalized.length > 0 ? normalized : null;
}

/**
 * Derives a non-empty display title from a file name:
 * strips extension and replaces `_` with spaces via `cleanFileName`,
 * falling back to the raw name without extension, then `'Sem título'`.
 */
export function titleFromFileName(fileName: string): string {
  const cleaned = cleanFileName(fileName);
  if (cleaned.length > 0) {
    return cleaned;
  }

  const trimmed = fileName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  const rawWithoutExtension = (lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed).trim();
  return rawWithoutExtension.length > 0 ? rawWithoutExtension : UNTITLED_FALLBACK;
}

/**
 * Resolves the display title for a single file: trimmed non-empty metadata title,
 * else `titleFromFileName(fileName)`. Never includes the file extension when derived from the file name.
 */
export function fileTitle(metadataTitle: string | null | undefined, fileName: string): string {
  const trimmed = metadataTitle?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : titleFromFileName(fileName);
}

/**
 * Resolves the display title for a new `Work`:
 * series name when present (trimmed, non-empty), else `fileTitle(metadataTitle, fileName)`.
 */
export function workTitle(input: WorkTitleInput): string {
  const series = input.series?.trim() ?? '';
  if (series.length > 0) {
    return series;
  }
  return fileTitle(input.metadataTitle, input.fileName);
}

/**
 * Resolves `Work.kind` from the detected format, ComicInfo `Manga` tag and the batch selector.
 * EPUB always stays `book`; PDF always stays `document`; CBZ/CBR use `comicInfoKind ?? batchKind`.
 */
export function resolveKind(input: ResolveKindInput): WorkKind {
  switch (input.format) {
    case 'epub':
      return 'book';
    case 'pdf':
      return 'document';
    case 'cbz':
    case 'cbr':
      return input.comicInfoKind ?? input.batchKind;
  }
}

function cleanStringList(values: readonly string[]): string[] {
  const cleaned: string[] = [];
  for (const value of values) {
    const trimmed = value.trim();
    if (trimmed.length > 0) {
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

/**
 * Returns only the work fields that are currently empty (`[]`, `null`, or blank string)
 * and non-empty in `incoming`. Never overwrites an existing non-empty value.
 */
export function fillMissingWorkFields(
  existing: WorkFillableFields,
  incoming: WorkFillableFields,
): Partial<WorkFillableFields> {
  const patch: Partial<WorkFillableFields> = {};

  if (existing.authors.length === 0) {
    const authors = cleanStringList(incoming.authors);
    if (authors.length > 0) {
      patch.authors = authors;
    }
  }

  if (existing.description === null || existing.description.trim().length === 0) {
    const description = incoming.description?.trim() ?? '';
    if (description.length > 0) {
      patch.description = description;
    }
  }

  if (existing.genres.length === 0) {
    const genres = cleanStringList(incoming.genres);
    if (genres.length > 0) {
      patch.genres = genres;
    }
  }

  if (existing.year === null && incoming.year !== null) {
    if (Number.isInteger(incoming.year) && incoming.year >= 0 && incoming.year <= 9999) {
      patch.year = incoming.year;
    }
  }

  return patch;
}

/**
 * Returns the `coverKey` of the first file in reading order (`compareWorkFiles`),
 * or `null` when the list is empty.
 */
export function workCoverKey(
  files: readonly (ReadingOrderFile & { coverKey: string | null })[],
): string | null {
  let first: (ReadingOrderFile & { coverKey: string | null }) | undefined;
  for (const file of files) {
    if (first === undefined || compareWorkFiles(file, first) < 0) {
      first = file;
    }
  }
  return first?.coverKey ?? null;
}
