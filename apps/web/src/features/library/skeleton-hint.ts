import type { GridDensity } from './library-toolbar';

export const LIBRARY_SKELETON_HINT_KEY = 'estante:library-skeleton-hint';

export interface LibrarySkeletonHint {
  empty: boolean;
  hasContinue: boolean;
  density: GridDensity;
}

export const DEFAULT_LIBRARY_SKELETON_HINT: LibrarySkeletonHint = {
  empty: false,
  hasContinue: true,
  density: 'comfortable',
};

function isGridDensity(value: unknown): value is GridDensity {
  return value === 'comfortable' || value === 'compact' || value === 'list';
}

function parseLibrarySkeletonHint(raw: string | null): LibrarySkeletonHint {
  if (raw === null) {
    return { ...DEFAULT_LIBRARY_SKELETON_HINT };
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_LIBRARY_SKELETON_HINT };
    }
    const candidate = parsed as Record<string, unknown>;
    if (
      typeof candidate.empty !== 'boolean' ||
      typeof candidate.hasContinue !== 'boolean' ||
      !isGridDensity(candidate.density)
    ) {
      return { ...DEFAULT_LIBRARY_SKELETON_HINT };
    }
    return {
      empty: candidate.empty,
      hasContinue: candidate.hasContinue,
      density: candidate.density,
    };
  } catch {
    return { ...DEFAULT_LIBRARY_SKELETON_HINT };
  }
}

export function readLibrarySkeletonHint(): LibrarySkeletonHint {
  try {
    return parseLibrarySkeletonHint(window.localStorage.getItem(LIBRARY_SKELETON_HINT_KEY));
  } catch {
    return { ...DEFAULT_LIBRARY_SKELETON_HINT };
  }
}

export function writeLibrarySkeletonHint(hint: LibrarySkeletonHint): void {
  try {
    window.localStorage.setItem(LIBRARY_SKELETON_HINT_KEY, JSON.stringify(hint));
  } catch {
    // Storage may be disabled or full: the hint is only an optimization for the skeleton.
  }
}
