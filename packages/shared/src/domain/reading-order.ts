import { naturalCompare } from './natural-compare';

export interface ReadingOrderFile {
  id: string;
  sortIndex: number;
  volume: number | null;
  fileName: string;
  importedAt: string;
}

export interface ComputeSortIndexInput {
  number: number | null;
  volume: number | null;
  existingSortIndexes: readonly number[];
}

function compareIsoTimestampsAsc(a: string, b: string): number {
  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
    return timeA < timeB ? -1 : 1;
  }
  if (a !== b) {
    return a < b ? -1 : 1;
  }
  return 0;
}

/**
 * Comparator for files within a work:
 * `sortIndex` asc -> `volume` asc (nulls last) -> `naturalCompare(fileName)` -> `importedAt` asc.
 */
export function compareWorkFiles(a: ReadingOrderFile, b: ReadingOrderFile): number {
  if (a.sortIndex !== b.sortIndex) {
    return a.sortIndex < b.sortIndex ? -1 : 1;
  }

  if (a.volume !== b.volume) {
    if (a.volume === null) {
      return 1;
    }
    if (b.volume === null) {
      return -1;
    }
    return a.volume < b.volume ? -1 : 1;
  }

  const nameCmp = naturalCompare(a.fileName, b.fileName);
  if (nameCmp !== 0) {
    return nameCmp;
  }

  return compareIsoTimestampsAsc(a.importedAt, b.importedAt);
}

/**
 * Computes the `sortIndex` for a file being added to a work:
 * `number ?? volume ?? (max(existingSortIndexes) + 1, or 0 when empty)`.
 */
export function computeSortIndex(input: ComputeSortIndexInput): number {
  if (input.number !== null) {
    return input.number;
  }
  if (input.volume !== null) {
    return input.volume;
  }
  if (input.existingSortIndexes.length === 0) {
    return 0;
  }

  let max = -Infinity;
  for (const value of input.existingSortIndexes) {
    if (value > max) {
      max = value;
    }
  }
  return max + 1;
}
