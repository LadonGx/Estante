import { compareWorkFiles, type ReadingOrderFile } from './reading-order';

export interface ProgressState {
  completed: boolean;
  lastReadAt: string | null;
}

export type ProgressByFileId = ReadonlyMap<string, ProgressState>;

export type CurrentWorkFileMode = 'start' | 'continue' | 'reread';

export interface CurrentWorkFileResult<F extends ReadingOrderFile = ReadingOrderFile> {
  file: F;
  mode: CurrentWorkFileMode;
}

/**
 * Resolves which file of a work should open next and in what mode:
 * 1. If any file is in progress (`lastReadAt !== null && !completed`), pick the latest `lastReadAt` -> `continue`.
 * 2. Else, if any file is not completed, anchor on the last completed file in reading order and pick
 *    the first not-completed file after it (or the first not-completed file overall).
 *    Mode is `start` only when no file has `completed` or `lastReadAt`, otherwise `continue`.
 * 3. Else (all completed), pick the first file in reading order -> `reread`.
 */
export function resolveCurrentWorkFile<F extends ReadingOrderFile>(
  files: readonly F[],
  progressByFileId: ProgressByFileId,
): CurrentWorkFileResult<F> | null {
  if (files.length === 0) {
    return null;
  }

  const ordered = [...files].sort(compareWorkFiles);

  // Rule 1: in progress (`lastReadAt !== null && !completed`), latest `lastReadAt` wins.
  let latestInProgress: F | null = null;
  let latestTime = -Infinity;

  for (const file of ordered) {
    const progress = progressByFileId.get(file.id);
    if (progress !== undefined && !progress.completed && progress.lastReadAt !== null) {
      const time = Date.parse(progress.lastReadAt);
      if (latestInProgress === null || time > latestTime) {
        latestInProgress = file;
        latestTime = time;
      }
    }
  }

  if (latestInProgress !== null) {
    return { file: latestInProgress, mode: 'continue' };
  }

  // Rule 2: at least one file is not completed.
  let lastCompletedIndex = -1;
  let hasAnyProgress = false;
  let firstUncompleted: F | null = null;

  for (let i = 0; i < ordered.length; i += 1) {
    const file = ordered[i];
    if (file === undefined) {
      continue;
    }

    const progress = progressByFileId.get(file.id);
    const completed = progress?.completed ?? false;
    const hasLastRead = progress !== undefined && progress.lastReadAt !== null;

    if (completed || hasLastRead) {
      hasAnyProgress = true;
    }

    if (completed) {
      lastCompletedIndex = i;
    } else if (firstUncompleted === null) {
      firstUncompleted = file;
    }
  }

  if (firstUncompleted !== null) {
    let nextAfterAnchor: F | null = null;
    for (let i = lastCompletedIndex + 1; i < ordered.length; i += 1) {
      const file = ordered[i];
      if (file === undefined) {
        continue;
      }
      const completed = progressByFileId.get(file.id)?.completed ?? false;
      if (!completed) {
        nextAfterAnchor = file;
        break;
      }
    }

    return {
      file: nextAfterAnchor ?? firstUncompleted,
      mode: hasAnyProgress ? 'continue' : 'start',
    };
  }

  // Rule 3: all files are completed -> first file in reading order, mode `reread`.
  const firstFile = ordered[0];
  if (firstFile === undefined) {
    return null;
  }
  return { file: firstFile, mode: 'reread' };
}

/**
 * Returns whether a work counts as actively in progress for "Continuar lendo" and the "Lendo" tab.
 */
export function isInProgressWork(
  work: { lastReadAt: string | null },
  files: readonly ReadingOrderFile[],
  progressByFileId: ProgressByFileId,
): boolean {
  if (work.lastReadAt === null) {
    return false;
  }
  const resolved = resolveCurrentWorkFile(files, progressByFileId);
  return resolved !== null && resolved.mode !== 'reread';
}
