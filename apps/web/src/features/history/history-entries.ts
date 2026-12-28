import {
  compareWorkFiles,
  resolveCurrentWorkFile,
  type Progress,
  type Work,
  type WorkFile,
} from '@estante/shared';
import type { HistorySnapshot } from '../../data/repos';

export interface HistoryEntry {
  work: Work;
  /** The file actually read last: what the row shows. */
  lastFile: WorkFile;
  lastProgress: Progress;
  /** Active files of the work in the snapshot. */
  fileCount: number;
  /** The file the row opens. */
  destination: WorkFile;
  /** Second line of the row: where it goes when that is not the last file. */
  destinationNote: 'next' | 'reread' | null;
}

function groupByWorkId<T extends { workId: string }>(rows: readonly T[]): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const group = groups.get(row.workId);
    if (group) {
      group.push(row);
    } else {
      groups.set(row.workId, [row]);
    }
  }
  return groups;
}

/**
 * The file of a work with the latest `Progress.lastReadAt`, ties going to the first in reading
 * order. `null` when no file has a progress row that was ever read (inconsistent data).
 */
function findLastRead(
  orderedFiles: readonly WorkFile[],
  progressByFileId: ReadonlyMap<string, Progress>,
): { file: WorkFile; progress: Progress } | null {
  let best: { file: WorkFile; progress: Progress; time: number } | null = null;
  for (const file of orderedFiles) {
    const progress = progressByFileId.get(file.id);
    if (progress === undefined || progress.lastReadAt === null) continue;
    // Parsed like `resolveCurrentWorkFile` does, so both agree on any valid ISO form.
    const time = Date.parse(progress.lastReadAt);
    if (best === null || time > best.time) {
      best = { file, progress, time };
    }
  }
  return best;
}

/**
 * One entry per work, in `snapshot.works` order. The row shows the file read last and opens it
 * while it is unfinished; otherwise it opens what `resolveCurrentWorkFile` picks (spec 10).
 * Works without a read file are skipped; rows of inactive or absent files are ignored.
 */
export function buildHistoryEntries(snapshot: HistorySnapshot): HistoryEntry[] {
  const filesByWork = groupByWorkId(snapshot.files.filter((file) => file.deletedAt === null));
  const progressByWork = groupByWorkId(snapshot.progress.filter((row) => row.deletedAt === null));

  const entries: HistoryEntry[] = [];
  for (const work of snapshot.works) {
    const files = [...(filesByWork.get(work.id) ?? [])].sort(compareWorkFiles);
    const fileIds = new Set(files.map((file) => file.id));
    const progressByFileId = new Map<string, Progress>();
    for (const row of progressByWork.get(work.id) ?? []) {
      if (fileIds.has(row.workFileId)) progressByFileId.set(row.workFileId, row);
    }

    const last = findLastRead(files, progressByFileId);
    if (last === null) continue;

    if (!last.progress.completed) {
      entries.push({
        work,
        lastFile: last.file,
        lastProgress: last.progress,
        fileCount: files.length,
        destination: last.file,
        destinationNote: null,
      });
      continue;
    }

    const resolved = resolveCurrentWorkFile(files, progressByFileId);
    if (resolved === null) continue;
    const destinationNote =
      resolved.file.id === last.file.id ? null : resolved.mode === 'reread' ? 'reread' : 'next';
    entries.push({
      work,
      lastFile: last.file,
      lastProgress: last.progress,
      fileCount: files.length,
      destination: resolved.file,
      destinationNote,
    });
  }
  return entries;
}
