import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { guardDocumentFileDrop } from '../../../app/file-drop';
import { workPath } from '../../../app/routes';
import { EPUB_LABELS } from '../../../constants/labels';
import { getFileStore } from '../../../data/file-store';
import { useAppSettings, type ReaderSession, type ReaderSettingsValues } from '../../../data/repos';
import { isFullscreenEscape } from '../../../ui';
import type { EPUB } from '../../../vendor/foliate-js/epub.js';
import type {
  FoliateExternalLinkDetail,
  FoliateLoadDetail,
  FoliateRelocateDetail,
  View,
} from '../../../vendor/foliate-js/view.js';
import { MissingFileScreen } from '../missing-file-screen';
import { backdropOf } from '../reader-backdrop';
import { PageFailed, ReaderErrorScreen, RetryActions } from '../reader-error';
import type { ReaderEngineProps } from '../reader-route';
import { useReaderSettled, useReaderShell } from '../reader-shell';
import { toggleDocumentFullscreen } from '../shared/fullscreen';
import { guardPanelScrollKey } from '../shared/panel-keys';
import { escapeTarget } from '../shared/reader-escape';
import type { ReaderControlsPanel } from '../shared/reader-tool-rail';
import { useReaderFrame } from '../shared/use-reader-frame';
import { EndOfFileCard } from '../visual/end-of-file-card';
import { loadBookFonts, measureChWidthPx } from './book-fonts';
import { buildContents, NO_CONTENTS, type BookContents } from './contents';
import { EpubControls } from './hud/epub-controls';
import { ExternalLinkDialog } from './hud/external-link-dialog';
import { mapEpubKey, mapEpubTap, shouldIgnoreBookClick, tapPosition } from './input-handler';
import { createBookView, openEpub, type OpenedEpub } from './open-book';
import { createPassagePin, type PassagePin } from './same-passage';
import { orderSpreadMoves } from './spread-jump';
import { adjacentSection, guardSections, type SectionGuard } from './section-guard';
import { BOOK_THEMES, columnWidthPx, textSettingsToCss, type BookText } from './text-styles';
import type { BookFontUrls, EpubAction, EpubStatus } from './types';
import { useAskedEntry } from './use-asked-entry';
import {
  isAtBookEnd,
  lastLinearIndex,
  useEpubProgress,
  type EndProbe,
  type EpubRelocation,
} from './use-epub-progress';
import styles from './epub-reader.module.css';

/** What the reader keeps of the opened book while it is mounted. */
interface Engine {
  view: View;
  book: EPUB;
  fonts: BookFontUrls;
  pin: PassagePin;
  /** The text settings the view was last laid out with (`applyTextSettings` skips repeats). */
  appliedKey: string | null;
}

interface LocationState {
  /** `null` without progress information. */
  fraction: number | null;
  /** The contents entry the engine is in: the same object as in `book.toc`. */
  tocItem: object | null;
}

// Used when the fonts cannot be fetched: the `@font-face` rules point to nothing, and the book
// falls back to the generic serif / sans-serif family instead of failing to open.
const MISSING_FONTS: BookFontUrls = {
  literataNormal: 'data:,',
  literataItalic: 'data:,',
  jakartaNormal: 'data:,',
  jakartaItalic: 'data:,',
};

const OPENABLE_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:', 'tel:']);

const INTERACTIVE_SELECTOR =
  'button, a[href], summary, [role="button"], [role="menuitem"], [role="tab"], [role="link"]';

const ACTION_PANEL: Partial<Record<EpubAction, Exclude<ReaderControlsPanel, 'none'>>> = {
  toc: 'contents',
  files: 'files',
  appearance: 'settings',
  shortcuts: 'shortcuts',
};

/** A held key does not switch these on and off. */
const NON_REPEAT_ACTIONS: ReadonlySet<EpubAction> = new Set([
  'toc',
  'files',
  'appearance',
  'shortcuts',
  'toggleHud',
  'fullscreen',
  'escape',
]);

function isNotFoundError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

/** The saved position of the opened file; `null` for a new, finished or non-EPUB one. */
function savedEpubPosition(session: ReaderSession): { cfi: string; fraction: number } | null {
  const row = session.progress.find((progress) => progress.workFileId === session.file.id);
  const locator = row?.locator;
  return locator?.type === 'epub' && locator.cfi !== '' ? locator : null;
}

function nextFileOf(session: ReaderSession): ReaderSession['file'] | null {
  const index = session.files.findIndex((file) => file.id === session.file.id);
  return index < 0 ? null : (session.files[index + 1] ?? null);
}

/** Only links a browser can open safely: never `javascript:`, `data:` and the like. */
function isOpenableExternalHref(href: string): boolean {
  try {
    return OPENABLE_PROTOCOLS.has(new URL(href).protocol);
  } catch {
    return false;
  }
}

function clamp01(value: number): number {
  return Math.min(Math.max(value, 0), 1);
}

/** Sizes are what the progress of a book is counted with. */
function hasSizedSection(book: EPUB): boolean {
  return book.sections.some((section) => section.linear !== 'no' && (section.size ?? 0) > 0);
}

function fire(promise: Promise<unknown> | undefined): void {
  void Promise.resolve(promise).catch((error: unknown) => console.error(error));
}

/**
 * Column width, fonts and colors of the book (reflowable only: fixed layout has no paginator, so
 * only the stage background follows the theme). `max-inline-size` has to be in px, so the `ch`
 * width is measured in the parent document with the chosen font.
 */
function applyTextSettings(engine: Engine, text: BookText): void {
  const { view } = engine;
  if (view.isFixedLayout) return;
  const key = `${text.theme}|${text.font}|${text.fontSize}|${text.columnWidthCh}`;
  if (engine.appliedKey === key) return;
  engine.appliedKey = key;

  const { renderer } = view;
  const columnPx = columnWidthPx(text.columnWidthCh, measureChWidthPx(text.font, text.fontSize));
  renderer.setAttribute('max-column-count', '1');
  renderer.setAttribute('max-inline-size', `${columnPx}px`);
  renderer.setStyles?.(textSettingsToCss(text, engine.fonts));
}

/** Does the saved CFI point to a section of this book? (A stale one resolves to index -1.) */
function resolvesToSection(view: View, book: EPUB, cfi: string): boolean {
  try {
    // `null` (not `undefined`) for a string that is no CFI (`resolveHref` finds no item).
    const target = view.resolveNavigation(cfi);
    return target != null && target.index >= 0 && target.index < book.sections.length;
  } catch {
    return false;
  }
}

/**
 * Opens at the saved position, or at the start: no saved position, a CFI that does not resolve,
 * or a restore that throws. Never an error screen. True when the book is at the saved position.
 */
async function openAtSavedPosition(
  view: View,
  book: EPUB,
  cfi: string | null,
  failed: ReadonlySet<number>,
): Promise<boolean> {
  if (cfi === null || !resolvesToSection(view, book, cfi)) {
    await view.init({});
    return false;
  }
  try {
    await view.init({ lastLocation: cfi });
    return true;
  } catch (error) {
    console.warn('Could not restore the reading position', error);
    // The position cannot be found in a section that did not load: stay on that section.
    const saved = view.resolveNavigation(cfi)?.index;
    // The failed restore may have left a section on screen: go to the first one explicitly.
    await view.goTo(
      saved !== undefined && failed.has(saved)
        ? saved
        : Math.max(
            0,
            book.sections.findIndex((section) => section.linear !== 'no'),
          ),
    );
    return false;
  }
}

function goToEdge(engine: Engine, edge: 'first' | 'last'): Promise<unknown> | undefined {
  const { view, book } = engine;
  const { renderer } = view;
  const index =
    edge === 'first'
      ? book.sections.findIndex((section) => section.linear !== 'no')
      : lastLinearIndex(book.sections);

  if (!view.isFixedLayout) {
    if (edge === 'first') {
      const pending = renderer.firstSection?.();
      if (pending) return pending;
    } else if (index >= 0 && renderer.goTo) {
      // End = the last page of the last section: `lastSection()` would stop on its first page.
      // `anchor: () => 1` is what the paginator itself uses when it enters a section from the end.
      return renderer.goTo({ index, anchor: () => 1 });
    }
  }
  return view.goTo(Math.max(0, index));
}

export function EpubReader({ session }: ReaderEngineProps): ReactElement {
  const navigate = useNavigate();
  const workId = session.work.id;
  const { storageKey, sizeBytes } = session.file;
  const { retry } = useReaderShell();
  const appTheme = useAppSettings()?.theme;
  const stored = (session.readerSettings ?? DEFAULT_READER_SETTINGS).text;
  /** What a slider shows before it is written: only for the screen. */
  const [draft, setDraft] = useState<Partial<ReaderSettingsValues['text']> | null>(null);
  const { theme, font, fontSize, columnWidthCh } =
    draft === null ? stored : { ...stored, ...draft };

  // Computed once, when the reader mounts (the route remounts it per file).
  const [initialPosition] = useState(() => savedEpubPosition(session));
  const initialCfi = initialPosition?.cfi ?? null;

  const [status, setStatus] = useState<EpubStatus>('loading');
  const [contents, setContents] = useState<BookContents>(NO_CONTENTS);
  const [isFixedLayout, setIsFixedLayout] = useState(false);
  const [direction, setDirection] = useState<'ltr' | 'rtl'>('ltr');
  /** False once a book turns out to have no size to count its progress with. */
  const [sized, setSized] = useState(true);
  const [location, setLocation] = useState<LocationState>({ fraction: null, tocItem: null });
  const [controlsVisible, setControlsVisible] = useState(true);
  const [panel, setPanel] = useState<ReaderControlsPanel>('none');
  const [endCardOpen, setEndCardOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const sectionIndexRef = useRef<number | null>(null);
  // The section on screen that did not load; `null` when what is on screen is fine.
  const [failedSection, setFailedSection] = useState<number | null>(null);
  const lastCfiRef = useRef<string | null>(initialCfi);
  /** The page on screen, whoever brought it there. */
  const shownCfiRef = useRef<string | null>(null);
  const retryingRef = useRef(false);
  const barJumpRef = useRef(0);
  useReaderSettled(status !== 'loading');

  const getEndProbe = useCallback((): EndProbe | null => {
    const engine = engineRef.current;
    if (!engine) return null;
    return {
      isFixedLayout: engine.view.isFixedLayout,
      sections: engine.book.sections,
      renderer: engine.view.renderer,
    };
  }, []);
  const { report, reportEnd, release } = useEpubProgress({
    workFileId: session.file.id,
    getEndProbe,
  });

  const jumpToEntry = async (id: string): Promise<boolean> => {
    const entry = contents.entries.find((candidate) => candidate.id === id);
    const view = engineRef.current?.view;
    if (!entry || !view) return false;
    engineRef.current?.pin.cancel();
    return (await view.goTo(entry.href)) !== undefined;
  };
  const { asked, askedRef, ask, clear: clearAsked, isJumping } = useAskedEntry(jumpToEntry);

  const hasContents = contents.entries.length > 0;
  const currentEntry = contents.indexOf(location.tocItem);
  const askedEntry = asked === null ? -1 : contents.entries.findIndex(({ id }) => id === asked);
  const entryIndex = askedEntry >= 0 ? askedEntry : currentEntry;

  const multipleFiles = session.files.length >= 2;
  const isAvailable = (target: Exclude<ReaderControlsPanel, 'none'>): boolean =>
    target === 'contents'
      ? hasContents
      : target === 'files'
        ? multipleFiles
        : target !== 'settings' || !isFixedLayout;
  const activePanel: ReaderControlsPanel = panel !== 'none' && isAvailable(panel) ? panel : 'none';

  const fraction = sized ? location.fraction : null;
  const { layout, barPosition, railSide, drawerWidth } = useReaderFrame({
    // A fixed layout has no Aparência to choose a bar in: it follows the app.
    ownBar: isFixedLayout ? null : (session.readerSettings?.text.progressBar ?? null),
    panelInDrawer:
      activePanel === 'contents' || activePanel === 'files' || activePanel === 'settings',
    barHidden: !sized || (status === 'ready' && fraction === null),
  });

  // Only the drawer of the desktop leaves the page in reach: a sheet or a dialog covers it.
  const pageCovered =
    activePanel === 'shortcuts' || (activePanel !== 'none' && layout !== 'desktop');

  // The latest text settings, for the open flow (it runs once and outlives several renders).
  const textRef = useRef<BookText>({ theme, font, fontSize, columnWidthCh });
  // Listeners attached once (window, view, book documents) always run the latest closures.
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const onBookClickRef = useRef<(event: MouseEvent, doc: Document) => void>(() => undefined);
  const saverRef = useRef({ report, release });

  const togglePanel = (target: Exclude<ReaderControlsPanel, 'none'>): void => {
    if (isAvailable(target)) setPanel((current) => (current === target ? 'none' : target));
  };

  /** The person moves: whatever was still on its way for an earlier move is dropped. */
  const beginMove = (): void => {
    barJumpRef.current += 1;
    engineRef.current?.pin.cancel();
    if (isJumping()) clearAsked();
  };

  /** A jump of the contents or of a link: a bar key still on its way has no page left to turn. */
  const dropBarTurn = (): void => {
    barJumpRef.current += 1;
  };

  /** True when the book is at its end and the card took the place of a turn. */
  const askedPastTheEnd = (): boolean => {
    const probe = getEndProbe();
    if (!probe || !isAtBookEnd(probe, sectionIndexRef.current)) return false;
    // A new layout may have brought the end on screen without anyone reading it: now they did.
    engineRef.current?.pin.cancel();
    const shown = engineRef.current?.view.lastLocation;
    const failed = failedSection !== null;
    if (!failed && shown?.cfi && Number.isFinite(shown.fraction)) {
      lastCfiRef.current = shown.cfi;
      reportEnd({
        cfi: shown.cfi,
        fraction: shown.fraction as number,
        sectionIndex: sectionIndexRef.current,
      });
    }
    setEndCardOpen(true);
    return true;
  };

  // Going forward at the end of the book asks for the next file; going back closes that card.
  const turn = (forward: boolean, go: (view: View) => Promise<unknown>): void => {
    const view = engineRef.current?.view;
    if (!view) return;
    if (forward) {
      if (askedPastTheEnd()) return;
    } else if (endCardOpen) {
      setEndCardOpen(false);
      return;
    }
    beginMove();
    fire(go(view));
  };

  const turnSide = (side: 'left' | 'right'): void => {
    turn((side === 'right') === (direction === 'ltr'), (view) =>
      side === 'left' ? view.goLeft() : view.goRight(),
    );
  };

  const runAction = (action: EpubAction): void => {
    // Until the book is open there is nothing to control, except leaving.
    if (status !== 'ready' && action !== 'escape') return;

    const panelOfAction = ACTION_PANEL[action];
    if (panelOfAction !== undefined) {
      togglePanel(panelOfAction);
      return;
    }

    switch (action) {
      case 'escape': {
        const target = escapeTarget({ panelOpen: activePanel !== 'none', endCardOpen });
        if (target === 'panel') setPanel('none');
        else if (target === 'endCard') setEndCardOpen(false);
        else void navigate(workPath(workId));
        return;
      }
      case 'toggleHud':
        setControlsVisible((visible) => !visible);
        return;
      case 'fullscreen':
        toggleDocumentFullscreen();
        return;
      case 'left':
      case 'right':
        turnSide(action);
        return;
      case 'next':
        turn(true, (view) => view.next());
        return;
      case 'first':
      case 'last': {
        const engine = engineRef.current;
        if (!engine) return;
        setEndCardOpen(false);
        beginMove();
        fire(goToEdge(engine, action));
        return;
      }
    }
  };

  const stepEntry = (step: 1 | -1): void => {
    const from =
      askedRef.current === null
        ? currentEntry
        : contents.entries.findIndex(({ id }) => id === askedRef.current);
    const target = contents.entries[from + step];
    if (!target) return;
    setEndCardOpen(false);
    dropBarTurn();
    ask(target.id);
  };

  const selectEntry = (id: string): void => {
    setEndCardOpen(false);
    dropBarTurn();
    ask(id);
  };

  const jumpFromBar = (target: number, by: 'pointer' | 'key'): void => {
    const engine = engineRef.current;
    if (!engine) return;
    const { view } = engine;
    setEndCardOpen(false);
    beginMove();
    const jump = barJumpRef.current;
    const before = view.lastLocation;
    const from = Math.round((fraction ?? 0) * 100) / 100;
    const moved =
      target <= 0
        ? goToEdge(engine, 'first')
        : target >= 1
          ? goToEdge(engine, 'last')
          : view.goToFraction(target);
    if (by !== 'key') {
      fire(moved);
      return;
    }

    // One percent may be less than a page, and a jump lands on the page nearest to it, which may
    // be the one on screen or one the other way. A key still moves the way it points.
    // Near the end the bar already says 100%, with pages left: there the target says the way.
    const forward = target >= 1 || (target > 0 && target > from);
    const keepGoing = async (): Promise<void> => {
      await moved;
      if (jump !== barJumpRef.current) return;
      const after = view.lastLocation;
      const stayed = after?.cfi === before?.cfi;
      const change = (after?.fraction ?? 0) - (before?.fraction ?? 0);
      if (!stayed && (forward ? change >= 0 : change <= 0)) return;
      engine.pin.cancel();
      if (!stayed && before?.cfi) await view.goTo(before.cfi);
      if (jump !== barJumpRef.current) return;
      // Neither goes beyond an end of the book, nor opens the end card.
      engine.pin.cancel();
      await (forward ? view.next() : view.prev());
    };
    fire(keepGoing());
  };

  useLayoutEffect(() => {
    textRef.current = { theme, font, fontSize, columnWidthCh };
    saverRef.current = { report, release };

    onKeyDownRef.current = (event) => {
      // The bar, the dialogs and the form controls handle (and consume) their own keys.
      if (event.defaultPrevented) return;
      const action = mapEpubKey(event);
      // In full screen the press only leaves it, which the browser does by itself.
      if (action === 'escape' && (event.repeat || isFullscreenEscape())) return;
      if (pendingHref !== null) {
        // The dialog consumes its own Esc; with the focus still in the book frame it is ours.
        if (action === 'escape') {
          event.preventDefault();
          setPendingHref(null);
        }
        return;
      }
      if (action === null) {
        if (activePanel !== 'none') guardPanelScrollKey(event);
        return;
      }
      if (event.repeat && NON_REPEAT_ACTIONS.has(action)) return;
      const panelOfAction = ACTION_PANEL[action];
      if (panelOfAction !== undefined && !isAvailable(panelOfAction)) return;
      // With a panel open there is only Esc and the key of that panel.
      if (activePanel !== 'none' && action !== 'escape' && panelOfAction !== activePanel) {
        guardPanelScrollKey(event);
        return;
      }
      // Space on a focused button or link activates it: it must not turn the page too.
      if (event.key === ' ' && (event.target as Element | null)?.closest?.(INTERACTIVE_SELECTOR)) {
        return;
      }
      event.preventDefault();
      runAction(action);
    };

    onBookClickRef.current = (event, doc) => {
      if (pageCovered || pendingHref !== null || shouldIgnoreBookClick(event, doc)) return;
      const { x, width } = tapPosition(event, doc, engineRef.current?.view ?? null);
      runAction(mapEpubTap(x, width));
    };
  });

  // One window listener for the whole reader: keys pressed outside the book iframe.
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  // Open the book: file store → EPUB (security hooks installed) → view → saved position.
  useEffect(() => {
    const stageElement = stageRef.current;
    if (!stageElement) return;
    const stage: HTMLElement = stageElement;

    let cancelled = false;
    let opened: OpenedEpub | null = null;
    let view: View | null = null;
    let pin: PassagePin | null = null;
    let guard: SectionGuard | null = null;
    // The documents of the book sections that carry our key/click listeners.
    const attached = new Map<Document, () => void>();

    const detach = (doc: Document): void => {
      attached.get(doc)?.();
      attached.delete(doc);
    };

    const teardown = (): void => {
      for (const doc of [...attached.keys()]) detach(doc);
      engineRef.current = null;
      pin?.cancel();
      if (view) {
        try {
          view.close();
        } catch {
          // The paginator throws when it is closed before its first section was shown.
        }
        view.remove();
        view = null;
      }
      if (opened) {
        void opened.close();
        opened = null;
      }
      guard?.release();
    };

    /** An unmount while an `await` was pending: release what was created in the meantime. */
    const abandoned = (): boolean => {
      if (cancelled) teardown();
      return cancelled;
    };

    const onLoad = (event: Event): void => {
      const { doc } = (event as CustomEvent<FoliateLoadDetail>).detail;
      // Documents of sections that were left behind lost their window.
      for (const known of [...attached.keys()]) if (known.defaultView === null) detach(known);
      if (attached.has(doc)) return;

      const onKeyDown = (keyEvent: KeyboardEvent): void => onKeyDownRef.current(keyEvent);
      const onClick = (clickEvent: MouseEvent): void => onBookClickRef.current(clickEvent, doc);
      const unguardDrop = guardDocumentFileDrop(doc);
      doc.addEventListener('keydown', onKeyDown);
      doc.addEventListener('click', onClick);
      attached.set(doc, () => {
        doc.removeEventListener('keydown', onKeyDown);
        doc.removeEventListener('click', onClick);
        unguardDrop();
      });
    };

    // While the book goes to the saved position the paginator also reports the start of that section,
    // and then a page of a layout that is not final. Neither is where the reader stopped.
    let opening = true;
    let reached: EpubRelocation | null = null;

    const keepPosition = (position: EpubRelocation, settling = false): void => {
      if (position.cfi) lastCfiRef.current = position.cfi;
      saverRef.current.report(position, { settling });
    };

    /** The place on screen, when it is one to save. */
    const placeOf = (shown: View['lastLocation']): EpubRelocation | null => {
      if (!shown) return null;
      const sectionIndex = shown.section?.current ?? null;
      // A section that did not open is not where the reader is, nor is the neighbor a retry passes
      // through: the saved position stays.
      if (sectionIndex !== null && guard?.failed.has(sectionIndex)) return null;
      if (retryingRef.current) return null;
      // Before the first layout the paginator divides by zero pages and points to the start of the
      // section: that is not where the reader is.
      if (Number.isNaN(shown.fraction)) return null;
      return { cfi: shown.cfi, fraction: shown.fraction, sectionIndex };
    };

    /** Where a jump settles is where the person asked to go, whatever it showed on the way. */
    const jumpWatch = {
      layoutKey: (): string => {
        const size = view?.getBoundingClientRect();
        return `${size?.width}x${size?.height} ${engineRef.current?.appliedKey}`;
      },
      end: (settled: boolean): void => {
        const place = settled ? placeOf(view?.lastLocation) : null;
        if (place) keepPosition(place);
        saverRef.current.release();
      },
    };

    /**
     * Listens to the renderer, not to the view: only its event says why the book moved. The view
     * listened first, so `lastLocation` is already the new one.
     */
    const onRelocate = (event: Event): void => {
      const shown = view?.lastLocation;
      if (!shown) return;
      const { reason } = (event as CustomEvent<FoliateRelocateDetail>).detail;
      const sectionIndex = shown.section?.current ?? null;
      sectionIndexRef.current = sectionIndex;

      const position = Number.isFinite(shown.fraction) ? clamp01(shown.fraction as number) : null;
      setLocation((current) => ({
        fraction: position ?? current.fraction,
        tocItem: shown.tocItem ?? null,
      }));
      // The end card only makes sense while the reader is still at the end.
      const probe = getEndProbe();
      if (!probe || !isAtBookEnd(probe, sectionIndex)) setEndCardOpen(false);

      const failed = sectionIndex !== null && guard?.failed.has(sectionIndex) === true;
      setFailedSection(failed ? sectionIndex : null);
      const relocation = placeOf(shown);
      if (!relocation) return;

      // A tap makes the paginator snap back to the page it is on: nobody moved.
      const stayed = reason === 'snap' && shown.cfi === shownCfiRef.current;
      shownCfiRef.current = shown.cfi ?? null;
      if (opening) {
        reached = relocation;
        return;
      }
      // `anchor` is the layout keeping its place: a correction, never reading.
      if (reason === 'anchor' || stayed || pin?.pinning) return;

      if (!isJumping()) clearAsked();
      pin?.cancel();
      const jumped = reason === 'navigation';
      keepPosition(relocation, jumped);
      if (jumped) pin?.schedule();
    };

    const onExternalLink = (event: Event): void => {
      // Foliate opens the window itself unless the event is prevented: the reader asks first.
      event.preventDefault();
      const { href_: href } = (event as CustomEvent<FoliateExternalLinkDetail>).detail;
      if (isOpenableExternalHref(href)) setPendingHref(href);
    };

    async function run(): Promise<void> {
      let blob: Blob;
      try {
        blob = await getFileStore().get(storageKey);
      } catch (error) {
        if (!cancelled) setStatus(isNotFoundError(error) ? 'missing' : 'corrupt');
        return;
      }
      if (cancelled) return;
      // A write cut in the middle: the file counts as missing, so it can be imported again.
      if (blob.size < sizeBytes) {
        setStatus('missing');
        return;
      }

      try {
        // `openEpub` installs the security hooks: they exist before any section is loaded.
        opened = await openEpub(blob);
        if (abandoned()) return;
        const { book } = opened;
        guard = guardSections(book);

        const fonts = await loadBookFonts().catch((error: unknown) => {
          console.warn('Could not load the book fonts', error);
          return MISSING_FONTS;
        });
        if (abandoned()) return;

        const element = await createBookView();
        view = element;
        if (abandoned()) return;

        const passage = createPassagePin(element, jumpWatch);
        pin = passage;
        const engine: Engine = { view: element, book, fonts, pin: passage, appliedKey: null };
        engineRef.current = engine;
        element.addEventListener('load', onLoad);
        element.addEventListener('external-link', onExternalLink);
        element.addEventListener('link', () => {
          barJumpRef.current += 1;
        });
        stage.append(element);

        await element.open(book);
        if (abandoned()) return;
        orderSpreadMoves(element);
        element.renderer.addEventListener('relocate', onRelocate);

        setContents(buildContents(book.toc, book, element.getSectionFractions()));
        setIsFixedLayout(element.isFixedLayout);
        setDirection(book.dir === 'rtl' ? 'rtl' : 'ltr');
        setSized(hasSizedSection(book));
        // Before the first section loads: the paginator applies its styles to every section.
        applyTextSettings(engine, textRef.current);

        const restored = await openAtSavedPosition(element, book, initialCfi, guard.failed);
        if (abandoned()) return;
        opening = false;
        // Opening counts as reading, but it never moves the saved position, and a wider window that
        // makes the saved page the last one does not mark the book as read.
        if (reached) {
          keepPosition(restored ? { ...reached, ...initialPosition, reachedEnd: false } : reached);
        }
        setStatus('ready');
      } catch (error) {
        teardown();
        if (cancelled) return;
        console.error('Could not open the EPUB', error);
        setStatus('corrupt');
      }
    }

    void run();

    return () => {
      cancelled = true;
      teardown();
    };
  }, [storageKey, sizeBytes, initialCfi, initialPosition, getEndProbe, clearAsked, isJumping]);

  // Theme, font, size and column width apply live, without reopening the book.
  useEffect(() => {
    const engine = engineRef.current;
    if (status !== 'ready' || !engine) return;
    applyTextSettings(engine, { theme, font, fontSize, columnWidthCh });
  }, [status, theme, font, fontSize, columnWidthCh]);

  // Taps on the margins around the column never reach the book iframe: they land on the stage.
  // Same screen-thirds model as the taps inside the frame. Anything that is not the stage or the
  // view itself (an overlay, a control) is not a page tap.
  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    const view = engineRef.current?.view;
    if (!view || (event.target !== event.currentTarget && event.target !== view)) return;
    if (pageCovered || pendingHref !== null) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    runAction(mapEpubTap(event.clientX - left, width));
  };

  const confirmExternalLink = (): void => {
    if (pendingHref !== null) window.open(pendingHref, '_blank', 'noopener,noreferrer');
    setPendingHref(null);
  };

  /** Loads only the failed section again. */
  const retrySection = async (index: number): Promise<void> => {
    const engine = engineRef.current;
    if (!engine || retryingRef.current) return;
    const { view, book } = engine;
    const { renderer } = view;
    // The paginator only reloads a section it has left.
    const other =
      adjacentSection(book.sections, index, -1) ?? adjacentSection(book.sections, index, 1);
    // Fixed layout keeps whole spreads, and a book of one section has nowhere to go: reopen.
    if (view.isFixedLayout || other === null || !renderer.goTo) {
      retry();
      return;
    }

    const cfi = lastCfiRef.current;
    const saved = cfi === null ? null : view.resolveNavigation(cfi);
    retryingRef.current = true;
    try {
      await renderer.goTo({ index: other });
    } finally {
      retryingRef.current = false;
    }
    await renderer.goTo(saved && saved.index === index ? saved : { index, anchor: () => 0 });
  };

  const skipSection = (index: number): void => {
    const engine = engineRef.current;
    if (!engine) return;
    const { view, book } = engine;
    const next = adjacentSection(book.sections, index, 1);
    if (next === null) setEndCardOpen(true);
    // The next section of a fixed layout may share the spread: turn the page instead.
    else fire(view.isFixedLayout ? view.next() : view.goTo(next));
  };

  if (status === 'missing') {
    return <MissingFileScreen file={session.file} workId={workId} {...backdropOf(session)} />;
  }
  if (status === 'corrupt') {
    return (
      <ReaderErrorScreen
        kind="corrupt"
        actions={<RetryActions workId={workId} onRetry={retry} />}
        {...backdropOf(session)}
      />
    );
  }

  const ready = status === 'ready';
  const pageBackground = BOOK_THEMES[theme].background;
  const lightPage = theme === 'paper' || theme === 'sepia';

  return (
    <div
      className={styles.root}
      style={
        { backgroundColor: pageBackground, '--drawer-width': `${drawerWidth}px` } as CSSProperties
      }
      data-testid="epub-reader"
      aria-busy={!ready}
    >
      <div
        ref={stageRef}
        className={styles.stage}
        data-fixed={isFixedLayout ? 'true' : undefined}
        data-bar={barPosition ?? undefined}
        role="region"
        aria-label={EPUB_LABELS.book}
        onClick={handleStageClick}
      />

      {ready && failedSection !== null && !endCardOpen ? (
        <div
          className={styles.sectionFailed}
          data-theme={backdropOf(session).theme}
          style={{ backgroundColor: pageBackground }}
        >
          <PageFailed
            pageNumber={failedSection + 1}
            onRetry={() => fire(retrySection(failedSection))}
            onSkip={() => skipSection(failedSection)}
          />
        </div>
      ) : null}

      {ready && endCardOpen ? (
        <div className={styles.endOverlay}>
          <EndOfFileCard nextFile={nextFileOf(session)} workId={workId} autoFocus />
        </div>
      ) : null}

      {/* Outside the stage: clicks on the controls never turn pages. */}
      {ready ? (
        <EpubControls
          session={session}
          layout={layout}
          barPosition={barPosition}
          railSide={railSide}
          visible={controlsVisible}
          controlsTheme={appTheme === 'light' && lightPage ? 'matte' : undefined}
          panel={activePanel}
          contents={contents}
          entryIndex={entryIndex}
          fraction={fraction}
          direction={direction}
          isFixedLayout={isFixedLayout}
          onShowControls={() => setControlsVisible(true)}
          onTogglePanel={togglePanel}
          onClosePanel={() => setPanel('none')}
          onStepEntry={stepEntry}
          onSelectEntry={selectEntry}
          onTurn={turnSide}
          onJump={jumpFromBar}
          onTextDraft={setDraft}
        />
      ) : null}

      <ExternalLinkDialog
        href={pendingHref}
        onConfirm={confirmExternalLink}
        onCancel={() => setPendingHref(null)}
      />
    </div>
  );
}
