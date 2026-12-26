import { useCallback, useEffect, useRef } from 'react';
import { progressRepo } from '../../../data/repos';
import { useToast } from '../../../ui';
import { noteProgress, openProgress, saveProgress, type ProgressWrite } from '../progress-saver';

/** Quiet period after a page change before it is saved (spec 07). */
export const PROGRESS_DEBOUNCE_MS = 1000;

interface PendingSave {
  /** Captured when the save was scheduled: a pending save never lands on another file. */
  workFileId: string;
  pageIndex: number;
  total: number;
}

interface SaverState {
  /** The first `report` of this file was saved already (opening counts as reading). */
  opened: boolean;
  /** The page the last save wrote. */
  savedPage: number | null;
  pending: PendingSave | null;
  timer: ReturnType<typeof setTimeout> | null;
}

function freshState(): SaverState {
  return { opened: false, savedPage: null, pending: null, timer: null };
}

function writeOf({ workFileId, pageIndex, total }: PendingSave): ProgressWrite {
  return async () => {
    try {
      await progressRepo.recordReadingSession({
        workFileId,
        locator: { type: 'cbz', pageIndex, total },
        fraction: (pageIndex + 1) / total,
        reachedEnd: pageIndex === total - 1,
      });
    } catch (error) {
      console.error('Could not save the reading progress', error);
      throw error;
    }
  };
}

/**
 * Saves the reading position through `progressRepo.recordReadingSession` only. The first `report`
 * saves at once; later page changes are debounced ~1 s. Everything pending is flushed on unmount,
 * when `workFileId` changes (with the old id) and on `pagehide` / `visibilitychange: hidden`.
 * `reachedEnd` is true for every save made while the last page is current. A failed save is told
 * to the person by `progress-saver` and is not considered saved.
 */
export function useReadingProgress({ workFileId, total }: { workFileId: string; total: number }): {
  report(pageIndex: number): void;
} {
  const stateRef = useRef<SaverState>(freshState());
  const toast = useToast();

  const persist = useCallback(
    (save: PendingSave): void => {
      const state = stateRef.current;
      saveProgress(save.workFileId, writeOf(save), toast, () => {
        if (state.savedPage === save.pageIndex) state.savedPage = null;
      });
    },
    [toast],
  );

  const flush = useCallback((): void => {
    const state = stateRef.current;
    if (state.timer !== null) {
      clearTimeout(state.timer);
      state.timer = null;
    }
    const pending = state.pending;
    if (!pending) return;
    state.pending = null;
    state.savedPage = pending.pageIndex;
    persist(pending);
  }, [persist]);

  useEffect(() => openProgress(workFileId), [workFileId]);

  useEffect(() => {
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      // Unmount or another file: write what is pending (with its own id) before anything else.
      flush();
      stateRef.current = freshState();
    };
  }, [workFileId, flush]);

  const report = useCallback(
    (pageIndex: number): void => {
      if (total < 1) return;
      const state = stateRef.current;

      if (!state.opened) {
        state.opened = true;
        state.savedPage = pageIndex;
        persist({ workFileId, pageIndex, total });
        return;
      }

      noteProgress(workFileId, writeOf({ workFileId, pageIndex, total }));

      if (pageIndex === state.savedPage) {
        // Back on the saved page: whatever was waiting for another page is moot.
        if (state.timer !== null) clearTimeout(state.timer);
        state.timer = null;
        state.pending = null;
        return;
      }

      state.pending = { workFileId, pageIndex, total };
      if (state.timer !== null) clearTimeout(state.timer);
      state.timer = setTimeout(flush, PROGRESS_DEBOUNCE_MS);
    },
    [workFileId, total, flush, persist],
  );

  return { report };
}
