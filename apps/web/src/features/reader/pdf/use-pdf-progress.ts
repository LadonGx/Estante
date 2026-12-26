import { useCallback, useEffect, useRef } from 'react';
import type { Locator } from '@estante/shared';
import { progressRepo } from '../../../data/repos';
import { useToast } from '../../../ui';
import { noteProgress, openProgress, saveProgress, type ProgressWrite } from '../progress-saver';

/** Quiet period after a page change before it is saved (spec 09). */
export const PDF_PROGRESS_DEBOUNCE_MS = 1000;

/** 1-based page number of a saved PDF locator; `null` for any other locator or an invalid page. */
export function savedPdfPage(locator: Locator | null | undefined): number | null {
  if (locator === null || locator === undefined || locator.type !== 'pdf') return null;
  const { pageNumber } = locator;
  return Number.isInteger(pageNumber) && pageNumber >= 1 ? pageNumber : null;
}

/**
 * `pageNumber` as an integer inside `1..numPages`. Non-finite values (`NaN`, infinities) become 1;
 * a non-positive or non-finite `numPages` also falls back to 1.
 */
export function clampPageNumber(pageNumber: number, numPages: number): number {
  if (!Number.isFinite(numPages) || numPages < 1) return 1;
  const max = Math.floor(numPages);
  if (!Number.isFinite(pageNumber)) return 1;
  return Math.min(Math.max(Math.trunc(pageNumber), 1), max);
}

export interface UsePdfProgressArgs {
  workFileId: string;
  numPages: number;
  pageNumber: number;
  ready: boolean;
}

interface SavePayload {
  workFileId: string;
  pageNumber: number;
  numPages: number;
}

interface SaverState {
  /** The first save of the current file happened already (opening counts as reading). */
  opened: boolean;
  /** The payload the last save wrote; a save identical to it is skipped. */
  lastSaved: SavePayload | null;
  pending: SavePayload | null;
  timer: ReturnType<typeof setTimeout> | null;
}

function freshState(): SaverState {
  return { opened: false, lastSaved: null, pending: null, timer: null };
}

function sameSave(a: SavePayload | null, b: SavePayload): boolean {
  return (
    a !== null &&
    a.workFileId === b.workFileId &&
    a.pageNumber === b.pageNumber &&
    a.numPages === b.numPages
  );
}

function writeOf({ workFileId, pageNumber, numPages }: SavePayload): ProgressWrite {
  return async () => {
    try {
      await progressRepo.recordReadingSession({
        workFileId,
        locator: { type: 'pdf', pageNumber, total: numPages },
        fraction: pageNumber / numPages,
        reachedEnd: pageNumber === numPages,
      });
    } catch (error) {
      console.warn('Could not save the reading progress', error);
      throw error;
    }
  };
}

/**
 * Saves the PDF reading position through `progressRepo.recordReadingSession` only. Nothing is
 * written while `ready` is false (the list is still jumping to the restored page). When `ready`
 * turns true the current page is saved immediately (opening counts as reading); after that every
 * `pageNumber` change is debounced ~1 s and only the latest page is written. A save identical to
 * the last one written is skipped. A pending save is flushed on unmount, when `workFileId` changes
 * (with the id and page captured when it was scheduled) and on `pagehide` /
 * `visibilitychange: hidden`. A failed save is told to the person by `progress-saver` and is not
 * considered saved.
 */
export function usePdfProgress({
  workFileId,
  numPages,
  pageNumber,
  ready,
}: UsePdfProgressArgs): void {
  const stateRef = useRef<SaverState>(freshState());
  const toast = useToast();

  const persist = useCallback(
    (save: SavePayload): void => {
      const state = stateRef.current;
      saveProgress(save.workFileId, writeOf(save), toast, () => {
        if (sameSave(state.lastSaved, save)) state.lastSaved = null;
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
    if (pending === null) return;
    state.pending = null;
    if (sameSave(state.lastSaved, pending)) return;
    state.lastSaved = pending;
    persist(pending);
  }, [persist]);

  useEffect(() => openProgress(workFileId), [workFileId]);

  useEffect(() => {
    const state = stateRef.current;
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
      // `lastSaved` is kept: StrictMode re-runs the effects of a new mount and the same page must
      // not be written twice. It carries the workFileId, so another file still saves right away.
      state.opened = false;
    };
  }, [workFileId, flush]);

  useEffect(() => {
    if (!ready) return;
    if (!Number.isFinite(numPages) || numPages < 1) return;
    const total = Math.floor(numPages);
    const state = stateRef.current;
    const next: SavePayload = {
      workFileId,
      pageNumber: clampPageNumber(pageNumber, total),
      numPages: total,
    };

    if (!state.opened) {
      state.opened = true;
      if (!sameSave(state.lastSaved, next)) {
        state.lastSaved = next;
        persist(next);
      }
      return;
    }

    noteProgress(workFileId, writeOf(next));

    if (sameSave(state.lastSaved, next)) {
      // Back on the page already saved: whatever was waiting for another page is moot.
      if (state.timer !== null) clearTimeout(state.timer);
      state.timer = null;
      state.pending = null;
      return;
    }

    if (state.pending !== null && sameSave(state.pending, next)) return;

    state.pending = next;
    if (state.timer !== null) clearTimeout(state.timer);
    state.timer = setTimeout(flush, PDF_PROGRESS_DEBOUNCE_MS);
  }, [ready, numPages, pageNumber, workFileId, flush, persist]);
}
