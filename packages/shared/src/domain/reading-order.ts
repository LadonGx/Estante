import { naturalCompare } from './natural-compare';

export interface ReadingOrderFile {
  id: string;
  sortIndex: number;
  volume: number | null;
  /** Chapter number. */
  number: number | null;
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

/** `compareWorkFiles` with the id as last word, so the input order never decides. */
function compareWorkFilesById(a: ReadingOrderFile, b: ReadingOrderFile): number {
  return compareWorkFiles(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

type LooseVolume<F extends ReadingOrderFile> = F & { volume: number; number: null };

/** A volume that is not one of the chapters. */
function isLooseVolume<F extends ReadingOrderFile>(file: F): file is LooseVolume<F> {
  return file.volume !== null && file.number === null;
}

/**
 * Reading order of all the files of one work, as a new array.
 *
 * Volume and chapter numbers share `sortIndex`, which would interleave them. In a work that has both,
 * each loose volume goes right after the last other file of its volume or of an earlier one, or to
 * the start when there is none. It depends on the whole list, so it is not a comparator.
 */
export function sortWorkFiles<F extends ReadingOrderFile>(files: readonly F[]): F[] {
  const sorted = [...files].sort(compareWorkFilesById);
  const loose = sorted.filter(isLooseVolume);
  if (loose.length === 0 || !sorted.some((file) => file.number !== null)) {
    return sorted;
  }

  // Stable sort: loose volumes of the same number keep the comparator order.
  loose.sort((a, b) => a.volume - b.volume);
  const others = sorted.filter((file) => !isLooseVolume(file));
  const placed = loose.map((file) => {
    let after = others.length - 1;
    while (after >= 0) {
      const volume = others[after]?.volume ?? null;
      if (volume !== null && volume <= file.volume) break;
      after -= 1;
    }
    return { file, after };
  });

  const volumesAfter = (index: number): F[] =>
    placed.filter((entry) => entry.after === index).map((entry) => entry.file);
  return [...volumesAfter(-1), ...others.flatMap((file, index) => [file, ...volumesAfter(index)])];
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
