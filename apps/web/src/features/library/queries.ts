import {
  resolveCurrentWorkFile,
  toSortTitle,
  type Category,
  type CurrentWorkFileResult,
  type LibrarySort,
  type Progress,
  type ProgressState,
  type Work,
  type WorkFile,
  type WorkKind,
} from '@estante/shared';
import type { LibrarySnapshot } from '../../data/repos/library-repo';

export type { LibrarySort } from '@estante/shared';

export type LibraryTab =
  | { type: 'all' }
  | { type: 'reading' }
  | { type: 'completed' }
  | { type: 'kind'; kind: WorkKind }
  | { type: 'category'; categoryId: string };

export interface LibraryEntry {
  work: Work;
  /** Active files of the work. */
  fileCount: number;
  /** Active files whose progress is not `completed`. */
  unreadCount: number;
  current: CurrentWorkFileResult<WorkFile>;
  /** `Progress.fraction` of `current.file`, 0 without progress. */
  currentFraction: number;
  /** Progress row of `current.file`: the page is in its locator. */
  currentProgress: Progress | null;
  categoryIds: string[];
}

const CONTINUE_READING_LIMIT = 10;

/** One entry per active work that has at least one active file. */
export function buildLibraryEntries(snapshot: LibrarySnapshot): LibraryEntry[] {
  const filesByWorkId = new Map<string, WorkFile[]>();
  for (const file of snapshot.files) {
    const files = filesByWorkId.get(file.workId);
    if (files) {
      files.push(file);
    } else {
      filesByWorkId.set(file.workId, [file]);
    }
  }

  const progressByFileId = new Map<string, ProgressState>();
  const rowByFileId = new Map<string, Progress>();
  for (const row of snapshot.progress) {
    progressByFileId.set(row.workFileId, {
      completed: row.completed,
      lastReadAt: row.lastReadAt,
    });
    rowByFileId.set(row.workFileId, row);
  }

  const categoryIdsByWorkId = new Map<string, string[]>();
  for (const link of snapshot.links) {
    const categoryIds = categoryIdsByWorkId.get(link.workId);
    if (categoryIds) {
      categoryIds.push(link.categoryId);
    } else {
      categoryIdsByWorkId.set(link.workId, [link.categoryId]);
    }
  }

  const entries: LibraryEntry[] = [];
  for (const work of snapshot.works) {
    const files = filesByWorkId.get(work.id);
    if (!files || files.length === 0) {
      continue;
    }

    // Puts the files in reading order itself (`sortWorkFiles`).
    const current = resolveCurrentWorkFile(files, progressByFileId);
    if (current === null) {
      continue;
    }

    let unreadCount = 0;
    for (const file of files) {
      if (!(progressByFileId.get(file.id)?.completed ?? false)) {
        unreadCount += 1;
      }
    }

    const currentProgress = rowByFileId.get(current.file.id) ?? null;
    entries.push({
      work,
      fileCount: files.length,
      unreadCount,
      current,
      currentFraction: currentProgress?.fraction ?? 0,
      currentProgress,
      categoryIds: categoryIdsByWorkId.get(work.id) ?? [],
    });
  }

  return entries;
}

export interface SelectLibraryOptions {
  tab: LibraryTab;
  search: string;
  sort: LibrarySort;
}

/** Applies the tab rule, the title or author search and the sort; never mutates `entries`. */
export function selectLibrary(
  entries: LibraryEntry[],
  { tab, search, sort }: SelectLibraryOptions,
): LibraryEntry[] {
  const term = toSortTitle(search.trim());
  const filtered = entries.filter((entry) => {
    if (term !== '' && !matchesSearch(entry.work, term)) {
      return false;
    }
    return matchesTab(entry, tab);
  });

  return sortEntries(filtered, sort);
}

/**
 * Works in progress, most recently read first, max 10.
 * A work whose files were only marked read by hand is not listed (`isInProgressWork`).
 */
export function selectContinueReading(entries: LibraryEntry[]): LibraryEntry[] {
  return entries
    .filter(isEntryInProgress)
    .sort((a, b) => compareTimestampsDesc(a.work.lastReadAt, b.work.lastReadAt))
    .slice(0, CONTINUE_READING_LIMIT);
}

/** Maps the `aba` query param to a tab; unknown values and missing categories fall back to all. */
export function parseLibraryTab(aba: string | null, categories: Category[]): LibraryTab {
  if (aba === null || aba === '') {
    return { type: 'all' };
  }

  switch (aba) {
    case 'lendo':
      return { type: 'reading' };
    case 'concluidos':
      return { type: 'completed' };
    case 'manga':
    case 'comic':
    case 'book':
    case 'document':
      return { type: 'kind', kind: aba };
    default:
      break;
  }

  if (categories.some((category) => category.id === aba)) {
    return { type: 'category', categoryId: aba };
  }

  return { type: 'all' };
}

/**
 * `isInProgressWork` (shared) needs the work's files and progress; the entry already carries their
 * resolution in `current`, so the rule reduces to the same two conditions.
 */
function isEntryInProgress(entry: LibraryEntry): boolean {
  return entry.work.lastReadAt !== null && entry.current.mode !== 'reread';
}

/** `toSortTitle` drops case and accents from both sides. */
function matchesSearch(work: Work, term: string): boolean {
  return (
    toSortTitle(work.title).includes(term) ||
    work.authors.some((author) => toSortTitle(author).includes(term))
  );
}

function matchesTab(entry: LibraryEntry, tab: LibraryTab): boolean {
  switch (tab.type) {
    case 'all':
      return true;
    case 'reading':
      return isEntryInProgress(entry);
    case 'completed':
      return entry.unreadCount === 0;
    case 'kind':
      return entry.work.kind === tab.kind;
    case 'category':
      return entry.categoryIds.includes(tab.categoryId);
  }
}

function sortEntries(entries: LibraryEntry[], sort: LibrarySort): LibraryEntry[] {
  const sorted = [...entries];

  switch (sort) {
    case 'title':
      sorted.sort((a, b) => compareSortTitle(a.work.sortTitle, b.work.sortTitle));
      break;
    case 'lastRead':
      sorted.sort(
        (a, b) =>
          compareTimestampsDesc(a.work.lastReadAt, b.work.lastReadAt) ||
          compareSortTitle(a.work.sortTitle, b.work.sortTitle),
      );
      break;
    case 'added':
      sorted.sort(
        (a, b) =>
          compareTimestampsDesc(a.work.createdAt, b.work.createdAt) ||
          compareSortTitle(a.work.sortTitle, b.work.sortTitle),
      );
      break;
  }

  return sorted;
}

function compareSortTitle(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

/** Newest first; `null` sorts last; equal timestamps compare 0 so callers can break ties. */
function compareTimestampsDesc(a: string | null, b: string | null): number {
  if (a === null && b === null) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }

  const timeA = Date.parse(a);
  const timeB = Date.parse(b);
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
    return timeA > timeB ? -1 : 1;
  }
  if (a === b) {
    return 0;
  }
  return a > b ? -1 : 1;
}
