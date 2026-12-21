import { compareWorkFiles, type Work, type WorkFile } from '@estante/shared';
import type { NewFilesSnapshot } from '../../data/repos';

export interface NewEntry {
  file: WorkFile;
  work: Work;
}

function compareSortTitle(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/**
 * Newest first, by whole second: a batch stamps each file a few milliseconds apart, and files
 * imported in the same second must tie so the tie-breakers decide their order (spec 10).
 */
function compareImportedAtDesc(a: string, b: string): number {
  return Math.floor(Date.parse(b) / 1000) - Math.floor(Date.parse(a) / 1000);
}

/**
 * One entry per file whose work is in the snapshot, newest import first. A batch imported in the
 * same second is ordered by work `sortTitle`, then by reading order, so the list never reshuffles.
 */
export function buildNewEntries(snapshot: NewFilesSnapshot): NewEntry[] {
  const worksById = new Map(snapshot.works.map((work) => [work.id, work]));
  const entries: NewEntry[] = [];
  for (const file of snapshot.files) {
    const work = worksById.get(file.workId);
    if (work !== undefined) entries.push({ file, work });
  }
  return entries.sort(
    (a, b) =>
      compareImportedAtDesc(a.file.importedAt, b.file.importedAt) ||
      compareSortTitle(a.work.sortTitle, b.work.sortTitle) ||
      compareWorkFiles(a.file, b.file),
  );
}
