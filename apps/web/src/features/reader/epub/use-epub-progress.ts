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
}

export function lastLinearIndex(sections: ReadonlyArray<{ linear?: string }>): number {
  // (`findLastIndex` is ES2023: not in this project's TypeScript lib.)
  for (let index = sections.length - 1; index >= 0; index -= 1) {
    if (sections[index]?.linear !== 'no') return index;
  }
  return -1;
}

/** Foliate's own rule (`fixed-layout.js` `#render`): one page at a time on a tall viewport. */
function isPortrait(renderer: EndProbe['renderer']): boolean {
  if (renderer?.spread === 'both' || renderer?.spread === 'portrait') return false;
  const size = renderer?.getBoundingClientRect?.();
  return size !== undefined && size.height > size.width;
}

/**
 * True on the last page of the last linear section. Reflowable: the paginator's `atEnd`. Fixed
 * layout: the current section is the last linear one, or shares its spread when both pages of the
 * spread are on screen (a two-page spread reports one of its two sections). In portrait foliate
 * shows one page of the spread at a time and reports that page's section, so only the last
 * section itself is the end. Never a fraction threshold.
 */
export function isAtBookEnd(probe: EndProbe, sectionIndex: number | null): boolean {
  const { renderer } = probe;
  if (!probe.isFixedLayout) return renderer?.atEnd === true;

  const last = lastLinearIndex(probe.sections);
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
  sectionIndex: number | null;
}

interface SaverState {
  /** The first valid `report` of this file was saved already (opening counts as reading). */
  opened: boolean;
  /** The CFI the last save wrote. */
  savedCfi: string | null;
  pending: PendingSave | null;
  timer: ReturnType<typeof setTimeout> | null;
}

function freshState(): SaverState {
  return { opened: false, savedCfi: null, pending: null, timer: null };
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

/**
 * `reachedEnd` is read at the first run of the write and kept: a retry may happen after the view is
 * gone, when it can no longer say.
 */
function writeOf(save: PendingSave, getReachedEnd: () => boolean): ProgressWrite {
  let reachedEnd: boolean | undefined;
  return async () => {
    reachedEnd ??= getReachedEnd();
    try {
      await progressRepo.recordReadingSession({
        workFileId: save.workFileId,
        locator: { type: 'epub', cfi: save.cfi, fraction: save.fraction },
        fraction: save.fraction,
        reachedEnd,
      });
    } catch (error) {
      console.error('Could not save the reading progress', error);
      throw error;
    }
  };
}

/**
 * Saves the EPUB reading position through `progressRepo.recordReadingSession` only. The first
 * `report` saves at once; later ones are debounced ~1 s. Everything pending is flushed on unmount,
 * when `workFileId` changes (with the old id) and on `pagehide` / `visibilitychange: hidden`.
 * `reachedEnd` is read from `getEndProbe()` at the moment the save happens. A failed save is told
 * to the person by `progress-saver` and is not considered saved.
 */
export function useEpubProgress({
  workFileId,
  getEndProbe,
}: {
  workFileId: string;
  getEndProbe: () => EndProbe | null;
}): { report(relocation: EpubRelocation): void } {
  const stateRef = useRef<SaverState>(freshState());
  const probeRef = useRef(getEndProbe);
  useLayoutEffect(() => {
    probeRef.current = getEndProbe;
  });

  const toast = useToast();

  const writeFor = useCallback(
    (pending: PendingSave): ProgressWrite =>
      writeOf(pending, () => evaluateReachedEnd(probeRef.current, pending.sectionIndex)),
    [],
  );

  const save = useCallback(
    (pending: PendingSave): void => {
      const state = stateRef.current;
      saveProgress(pending.workFileId, writeFor(pending), toast, () => {
        if (state.savedCfi === pending.cfi) state.savedCfi = null;
      });
    },
    [toast, writeFor],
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
    save(pending);
  }, [save]);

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
    ({ cfi, fraction, sectionIndex }: EpubRelocation): void => {
      if (!cfi) return;
      const state = stateRef.current;
      const next: PendingSave = {
        workFileId,
        cfi,
        fraction: clampFraction(fraction),
        sectionIndex,
      };

      if (!state.opened) {
        state.opened = true;
        state.savedCfi = cfi;
        save(next);
        return;
      }

      noteProgress(workFileId, writeFor(next));

      if (cfi === state.savedCfi) {
        // Back on the saved position: whatever was waiting for another one is moot.
        if (state.timer !== null) clearTimeout(state.timer);
        state.timer = null;
        state.pending = null;
        return;
      }

      state.pending = next;
      if (state.timer !== null) clearTimeout(state.timer);
      state.timer = setTimeout(flush, EPUB_PROGRESS_DEBOUNCE_MS);
    },
    [workFileId, flush, save, writeFor],
  );

  return { report };
}
