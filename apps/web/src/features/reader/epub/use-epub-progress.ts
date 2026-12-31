import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { progressRepo } from '../../../data/repos';
import { useToast } from '../../../ui';
import { noteProgress, openProgress, saveProgress, type ProgressWrite } from '../progress-saver';

/** Quiet period after a page change before it is saved (spec 07 / 08). */
export const EPUB_PROGRESS_DEBOUNCE_MS = 1000;

/** What `reachedEnd` is read from when a save happens. */
export interface EndProbe {
  isFixedLayout: boolean;
  /** `book.sections`: `linear === 'no'` marks the non-linear ones. */
  sections: ReadonlyArray<{ linear?: string }>;
  renderer: {
    /** Paginator: last page of the last linear section. */
    readonly atEnd?: boolean;
    /** Fixed layout: the spread a section is shown in. */
    getSpreadOf?(section: { linear?: string }): { index: number } | undefined;
    /** Fixed layout: `rendition:spread`, one of the inputs of foliate's portrait rule. */
    readonly spread?: string;
    getBoundingClientRect?(): { width: number; height: number };
  } | null;
}

/** The part of foliate's `relocate` payload the reader saves. */
export interface EpubRelocation {
  /** Empty or missing: nothing is saved. */
  cfi: string | null | undefined;
  /** Foliate's `fraction` (it can exceed 1 on the last page); clamped to 0..1 when saved. */
  fraction: number | null | undefined;
  /** `detail.section.current`; `null` when foliate has no section progress. */
  sectionIndex: number | null;
  /**
   * Given only when the place does not say it by itself; read from the probe otherwise.
   * `false`: a saved position just opened, which nobody has read on to its end.
   */
  reachedEnd?: boolean;
}

export function lastLinearIndex(sections: ReadonlyArray<{ linear?: string }>): number {
  // (`findLastIndex` is ES2023: not in this project's TypeScript lib.)
  for (let index = sections.length - 1; index >= 0; index -= 1) {
    if (sections[index]?.linear !== 'no') return index;
  }
  return -1;
}

/** Foliate's own rule (`fixed-layout.js` `#render`): one page at a time on a tall viewport. */
export function isPortrait(renderer: EndProbe['renderer']): boolean {
  if (renderer?.spread === 'both' || renderer?.spread === 'portrait') return false;
  const size = renderer?.getBoundingClientRect?.();
  return size !== undefined && size.height > size.width;
}

/**
 * True on the last page of the last linear section. Reflowable: the paginator's `atEnd`, which is
 * also true at the end of notes kept after that section, outside the reading order: those are not
 * the end of the book. Fixed
 * layout: the current section is the last linear one, or shares its spread when both pages of the
 * spread are on screen (a two-page spread reports one of its two sections). In portrait foliate
 * shows one page of the spread at a time and reports that page's section, so only the last
 * section itself is the end. Never a fraction threshold.
 */
export function isAtBookEnd(probe: EndProbe, sectionIndex: number | null): boolean {
  const { renderer } = probe;
  const last = lastLinearIndex(probe.sections);
  if (!probe.isFixedLayout) {
    const outsideOrder = sectionIndex !== null && probe.sections[sectionIndex]?.linear === 'no';
    if (last >= 0 && outsideOrder) return false;
    return renderer?.atEnd === true;
  }

  if (sectionIndex === null || last < 0) return false;
  if (sectionIndex === last) return true;
  if (isPortrait(renderer)) return false;

  const current = probe.sections[sectionIndex];
  const lastSection = probe.sections[last];
  if (!current || !lastSection || !renderer?.getSpreadOf) return false;
  const currentSpread = renderer.getSpreadOf(current);
  const lastSpread = renderer.getSpreadOf(lastSection);
  return currentSpread !== undefined && currentSpread.index === lastSpread?.index;
}

function clampFraction(value: number | null | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

interface PendingSave {
  /** Captured when the save was scheduled: a pending save never lands on another file. */
  workFileId: string;
  cfi: string;
  fraction: number;
  /** Read at the turn: a layout that changes before the write must not answer for it. */
  reachedEnd: boolean;
}

interface SaverState {
  /** The first valid `report` of this file was saved already (opening counts as reading). */
  opened: boolean;
  /** What the last save wrote. */
  savedCfi: string | null;
  savedReachedEnd: boolean;
  pending: PendingSave | null;
  timer: ReturnType<typeof setTimeout> | null;
}

function freshState(): SaverState {
  return { opened: false, savedCfi: null, savedReachedEnd: false, pending: null, timer: null };
}

function evaluateReachedEnd(
  getEndProbe: () => EndProbe | null,
  sectionIndex: number | null,
): boolean {
  try {
    const probe = getEndProbe();
    return probe !== null && isAtBookEnd(probe, sectionIndex);
  } catch {
    // The view is already torn down: it cannot say it is at the end.
    return false;
  }
}

function writeOf(save: PendingSave): ProgressWrite {
  return async () => {
    try {
      await progressRepo.recordReadingSession({
        workFileId: save.workFileId,
        locator: { type: 'epub', cfi: save.cfi, fraction: save.fraction },
        fraction: save.fraction,
        reachedEnd: save.reachedEnd,
      });
    } catch (error) {
      console.error('Could not save the reading progress', error);
      throw error;
    }
  };
}

/**
 * Saves the EPUB reading position through `progressRepo.recordReadingSession` only. Call it only
 * for what the person read: the reader keeps corrections of the layout away from here.
 * The first `report` saves at once; later ones are debounced ~1 s. One made while a jump is still
 * `settling` is not written by itself: it waits for the next report or for `release`, so a layout
 * that is not final never marks the book as read. Everything pending, that one too, is flushed on
 * unmount, when `workFileId` changes (with the old id) and on `pagehide` / `visibilitychange:
 * hidden`. `reachedEnd` is read from `getEndProbe()` when `report` is called and travels with the
 * save, also into a retry. `reportEnd` is the person asking to go past the end: the place is saved
 * as read at once. A failed save is told by `progress-saver` and is not considered saved.
 */
export function useEpubProgress({
  workFileId,
  getEndProbe,
}: {
  workFileId: string;
  getEndProbe: () => EndProbe | null;
}): {
  report(relocation: EpubRelocation, options?: { settling?: boolean }): void;
  reportEnd(relocation: EpubRelocation): void;
  /** The jump is over and nothing replaced what it reported. */
  release(): void;
} {
  const stateRef = useRef<SaverState>(freshState());
  const probeRef = useRef(getEndProbe);
  useLayoutEffect(() => {
    probeRef.current = getEndProbe;
  });

  const toast = useToast();

  const save = useCallback(
    (pending: PendingSave): void => {
      const state = stateRef.current;
      saveProgress(pending.workFileId, writeOf(pending), toast, () => {
        if (state.savedCfi === pending.cfi) state.savedCfi = null;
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
    state.savedCfi = pending.cfi;
    state.savedReachedEnd = pending.reachedEnd;
    save(pending);
  }, [save]);

  const arm = useCallback((): void => {
    stateRef.current.timer = setTimeout(flush, EPUB_PROGRESS_DEBOUNCE_MS);
  }, [flush]);

  const release = useCallback((): void => {
    const { pending, timer } = stateRef.current;
    if (pending && timer === null) arm();
  }, [arm]);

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

  const note = useCallback(
    (
      { cfi, fraction, sectionIndex, reachedEnd }: EpubRelocation,
      when: 'later' | 'now' | 'settling',
    ): void => {
      if (!cfi) return;
      const state = stateRef.current;
      const next: PendingSave = {
        workFileId,
        cfi,
        fraction: clampFraction(fraction),
        reachedEnd: reachedEnd ?? evaluateReachedEnd(probeRef.current, sectionIndex),
      };
      const isSaved = cfi === state.savedCfi && next.reachedEnd === state.savedReachedEnd;
      const first = !state.opened;
      state.opened = true;
      if (!first) noteProgress(workFileId, writeOf(next));

      // Back on the saved position: whatever was waiting for another one is moot.
      if (state.timer !== null) clearTimeout(state.timer);
      state.timer = null;
      state.pending = null;
      if (isSaved) return;

      state.pending = next;
      if (when === 'settling') return;
      if (first || when === 'now') flush();
      else arm();
    },
    [workFileId, flush, arm],
  );

  const report = useCallback(
    (relocation: EpubRelocation, options?: { settling?: boolean }): void =>
      note(relocation, options?.settling ? 'settling' : 'later'),
    [note],
  );
  const reportEnd = useCallback(
    (relocation: EpubRelocation): void => note({ ...relocation, reachedEnd: true }, 'now'),
    [note],
  );

  return { report, reportEnd, release };
}
