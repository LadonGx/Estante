import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { guardDocumentFileDrop } from '../../../app/file-drop';
import { workPath } from '../../../app/routes';
import { EPUB_LABELS } from '../../../constants/labels';
import { getFileStore } from '../../../data/file-store';
import type { ReaderSession } from '../../../data/repos';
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
import { EndOfFileCard } from '../visual/end-of-file-card';
import { loadBookFonts, measureChWidthPx } from './book-fonts';
import { EpubHud } from './hud/epub-hud';
import { ExternalLinkDialog } from './hud/external-link-dialog';
import { mapEpubKey, mapEpubTap, shouldIgnoreBookClick, tapPosition } from './input-handler';
import { createBookView, openEpub, type OpenedEpub } from './open-book';
import { adjacentSection, guardSections, type SectionGuard } from './section-guard';
import { BOOK_THEMES, columnWidthPx, textSettingsToCss, type BookText } from './text-styles';
import type { BookFontUrls, EpubAction, EpubPanel, EpubStatus, EpubTocItem } from './types';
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
  /** The text settings the view was last laid out with (`applyTextSettings` skips repeats). */
  appliedKey: string | null;
}

interface LocationState {
  fraction: number;
  chapterLabel: string | null;
  tocHref: string | null;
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

const ACTION_PANEL: Partial<Record<EpubAction, Exclude<EpubPanel, 'none'>>> = {
  toc: 'toc',
  files: 'files',
  appearance: 'appearance',
  shortcuts: 'shortcuts',
};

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

function clamp01(value: number | undefined): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

function fire(promise: Promise<unknown> | undefined): void {
  void Promise.resolve(promise).catch((error: unknown) => console.error(error));
}

/** Fullscreen API on the document; a refusal (no user gesture, policy) is swallowed. */
function toggleDocumentFullscreen(): void {
  if (!document.fullscreenEnabled) return;
  void (async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      // Not allowed right now: the reader just stays as it is.
    }
  })();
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
  const { theme, font, fontSize, columnWidthCh } = (
    session.readerSettings ?? DEFAULT_READER_SETTINGS
  ).text;

  // Computed once, when the reader mounts (the route remounts it per file).
  const [initialPosition] = useState(() => savedEpubPosition(session));
  const initialCfi = initialPosition?.cfi ?? null;

  const [status, setStatus] = useState<EpubStatus>('loading');
  const [toc, setToc] = useState<EpubTocItem[]>([]);
  const [isFixedLayout, setIsFixedLayout] = useState(false);
  const [location, setLocation] = useState<LocationState>({
    fraction: 0,
    chapterLabel: null,
    tocHref: null,
  });
  const [hudVisible, setHudVisible] = useState(true);
  const [panel, setPanel] = useState<EpubPanel>('none');
  const [endCardOpen, setEndCardOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));

  const stageRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const sectionIndexRef = useRef<number | null>(null);
  // The section on screen that did not load; `null` when what is on screen is fine.
  const [failedSection, setFailedSection] = useState<number | null>(null);
  const lastCfiRef = useRef<string | null>(initialCfi);
  const retryingRef = useRef(false);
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
  const { report } = useEpubProgress({ workFileId: session.file.id, getEndProbe });

  // The latest text settings, for the open flow (it runs once and outlives several renders).
  const textRef = useRef<BookText>({ theme, font, fontSize, columnWidthCh });
  // Listeners attached once (window, view, book documents) always run the latest closures.
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  const onBookClickRef = useRef<(event: MouseEvent, doc: Document) => void>(() => undefined);
  const reportRef = useRef(report);

  const runAction = (action: EpubAction): void => {
    // Until the book is open there is nothing to control, except leaving.
    if (status !== 'ready' && action !== 'escape') return;

    const panelOfAction = ACTION_PANEL[action];
    if (panelOfAction !== undefined) {
      if (panelOfAction === 'files' && session.files.length < 2) return;
      if (panelOfAction === 'appearance' && isFixedLayout) return;
      setPanel((current) => (current === panelOfAction ? 'none' : panelOfAction));
      return;
    }

    if (action === 'escape') {
      // Closes the topmost thing: panel → end card → back to the work.
      if (panel !== 'none') setPanel('none');
      else if (endCardOpen) setEndCardOpen(false);
      else void navigate(workPath(workId));
      return;
    }

    const engine = engineRef.current;
    if (!engine) return;
    const { view, book } = engine;
    const rtl = book.dir === 'rtl';

    // Going forward at the end of the book asks for the next file; going back closes that card.
    const move = (forward: boolean, go: () => Promise<unknown>): void => {
      if (forward) {
        const probe = getEndProbe();
        if (probe && isAtBookEnd(probe, sectionIndexRef.current)) {
          setEndCardOpen(true);
          return;
        }
      } else if (endCardOpen) {
        setEndCardOpen(false);
        return;
      }
      fire(go());
    };

    switch (action) {
      case 'toggleHud':
        setHudVisible((visible) => !visible);
        return;
      case 'fullscreen':
        toggleDocumentFullscreen();
        return;
      case 'left':
        move(rtl, () => view.goLeft());
        return;
      case 'right':
        move(!rtl, () => view.goRight());
        return;
      case 'next':
        move(true, () => view.next());
        return;
      case 'first':
      case 'last':
        setEndCardOpen(false);
        fire(goToEdge(engine, action));
        return;
    }
  };

  useLayoutEffect(() => {
    textRef.current = { theme, font, fontSize, columnWidthCh };
    reportRef.current = report;

    onKeyDownRef.current = (event) => {
      // The dialog and the form controls handle (and consume) their own keys.
      if (event.defaultPrevented) return;
      if (pendingHref !== null) {
        // The dialog consumes its own Esc; with the focus still in the book frame it is ours.
        if (event.key === 'Escape') {
          event.preventDefault();
          setPendingHref(null);
        }
        return;
      }
      const action = mapEpubKey(event);
      if (action === null) return;
      if (panel !== 'none' && action !== 'escape') return;
      // Space on a focused button or link activates it: it must not turn the page too.
      if (event.key === ' ' && (event.target as Element | null)?.closest?.(INTERACTIVE_SELECTOR)) {
        return;
      }
      event.preventDefault();
      runAction(action);
    };

    onBookClickRef.current = (event, doc) => {
      if (panel !== 'none' || pendingHref !== null) return;
      if (shouldIgnoreBookClick(event, doc)) return;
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

  useEffect(() => {
    const sync = (): void => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  // Open the book: file store → EPUB (security hooks installed) → view → saved position.
  useEffect(() => {
    const stageElement = stageRef.current;
    if (!stageElement) return;
    const stage: HTMLElement = stageElement;

    let cancelled = false;
    let opened: OpenedEpub | null = null;
    let view: View | null = null;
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

    const keepPosition = (position: EpubRelocation): void => {
      if (position.cfi) lastCfiRef.current = position.cfi;
      reportRef.current(position);
    };

    const onRelocate = (event: Event): void => {
      const detail = (event as CustomEvent<FoliateRelocateDetail>).detail;
      const sectionIndex = detail.section?.current ?? null;
      sectionIndexRef.current = sectionIndex;

      setLocation({
        fraction: clamp01(detail.fraction),
        chapterLabel: detail.tocItem?.label ?? null,
        tocHref: detail.tocItem?.href ?? null,
      });
      // The end card only makes sense while the reader is still at the end.
      const probe = getEndProbe();
      if (!probe || !isAtBookEnd(probe, sectionIndex)) setEndCardOpen(false);

      const failed = sectionIndex !== null && guard?.failed.has(sectionIndex) === true;
      setFailedSection(failed ? sectionIndex : null);
      // A section that did not open is not where the reader is, nor is the neighbor a retry passes
      // through: the saved position stays.
      if (failed || retryingRef.current) return;
      // Before the first layout the paginator divides by zero pages and points to the start of the
      // section: that is not where the reader is.
      if (Number.isNaN(detail.fraction)) return;
      const position = { cfi: detail.cfi, fraction: detail.fraction, sectionIndex };
      if (opening) {
        reached = position;
        return;
      }
      keepPosition(position);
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

        const engine: Engine = { view: element, book, fonts, appliedKey: null };
        engineRef.current = engine;
        element.addEventListener('load', onLoad);
        element.addEventListener('relocate', onRelocate);
        element.addEventListener('external-link', onExternalLink);
        stage.append(element);

        await element.open(book);
        if (abandoned()) return;

        setToc(book.toc ?? []);
        setIsFixedLayout(element.isFixedLayout);
        // Before the first section loads: the paginator applies its styles to every section.
        applyTextSettings(engine, textRef.current);

        const restored = await openAtSavedPosition(element, book, initialCfi, guard.failed);
        if (abandoned()) return;
        opening = false;
        // Opening counts as reading, but it never moves the saved position.
        if (reached) keepPosition(restored ? { ...reached, ...initialPosition } : reached);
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
  }, [storageKey, sizeBytes, initialCfi, initialPosition, getEndProbe]);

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
    if (panel !== 'none' || pendingHref !== null) return;
    const { left, width } = event.currentTarget.getBoundingClientRect();
    runAction(mapEpubTap(event.clientX - left, width));
  };

  const selectToc = (href: string): void => {
    setEndCardOpen(false);
    fire(engineRef.current?.view.goTo(href));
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

  return (
    <div
      className={styles.root}
      style={{ backgroundColor: BOOK_THEMES[theme].background }}
      data-testid="epub-reader"
      aria-busy={!ready}
    >
      <div
        ref={stageRef}
        className={styles.stage}
        role="region"
        aria-label={EPUB_LABELS.book}
        onClick={handleStageClick}
      />

      {ready && failedSection !== null && !endCardOpen ? (
        <div
          className={styles.sectionFailed}
          data-theme={backdropOf(session).theme}
          style={{ backgroundColor: BOOK_THEMES[theme].background }}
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

      {/* Outside the stage: HUD clicks never turn pages. */}
      {ready ? (
        <EpubHud
          visible={hudVisible}
          session={session}
          toc={toc}
          currentTocHref={location.tocHref}
          chapterLabel={location.chapterLabel}
          fraction={location.fraction}
          isFixedLayout={isFixedLayout}
          panel={panel}
          onPanelChange={setPanel}
          onTocSelect={selectToc}
          isFullscreen={isFullscreen}
          fullscreenSupported={Boolean(document.fullscreenEnabled)}
          onToggleFullscreen={toggleDocumentFullscreen}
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
