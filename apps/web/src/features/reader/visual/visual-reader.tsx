import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { useNavigate } from 'react-router';
import { DEFAULT_READER_SETTINGS, effectiveDirection } from '@estante/shared';
import { readerPath, workPath } from '../../../app/routes';
import {
  LANDSCAPE_QUERY,
  REDUCED_MOTION_QUERY,
  useMediaQuery,
  useReaderLayout,
} from '../../../app/use-media-query';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { useAppSettings, type ReaderSession, type ReaderSettingsValues } from '../../../data/repos';
import { isFullscreenEscape, useToast } from '../../../ui';
import { MissingFileScreen } from '../missing-file-screen';
import { backdropOf } from '../reader-backdrop';
import { ReaderErrorScreen, RetryActions } from '../reader-error';
import type { ReaderEngineProps } from '../reader-route';
import { useReaderSettled, useReaderShell } from '../reader-shell';
import { saveReaderSettings } from '../settings-panel/save-reader-settings';
import { chapterLabels } from '../shared/chapter-label';
import { knownProgressBar, railSide } from '../shared/controls-placement';
import { ReaderProgressBar } from '../shared/progress-bar';
import { ReaderChaptersPanel } from '../shared/reader-chapters-panel';
import { escapeTarget } from '../shared/reader-escape';
import { ReaderSettingsPanel } from '../shared/reader-settings-panel';
import { ReaderShortcutsDialog } from '../shared/reader-shortcuts-dialog';
import { ReaderToolRail } from '../shared/reader-tool-rail';
import { ReaderTopBar } from '../shared/reader-top-bar';
import {
  PHONE_TOOL_ROW_GAP,
  PHONE_TOOL_ROW_HEIGHT,
  useReaderChrome,
} from '../shared/use-reader-chrome';
import { EndOfFileCard } from './end-of-file-card';
import { DoublePageView } from './double-page-view';
import { mapKey } from './input-map';
import { LongStripView } from './long-strip-view';
import { nextMode, shownMode } from './reader-options';
import { SinglePageView } from './single-page-view';
import type {
  DoublePageHandle,
  LongStripHandle,
  PageViewOptions,
  PageSource,
  ReaderAction,
  ReaderDirection,
  ReaderPanel,
} from './types';
import { useCbzDocument } from './use-cbz-document';
import { useReadingProgress } from './use-reading-progress';
import styles from './visual-reader.module.css';
import { MIN_ZOOM } from './zoom';

type VisualSettings = ReaderSettingsValues['visual'];
type ReaderBackground = VisualSettings['background'];

const MAX_DRAWER_WIDTH = 420;
const DRAWER_VIEWPORT_FRACTION = 0.45;
const PHONE_TOP_CLEARANCE = 56;
const WIDE_TOP_CLEARANCE = 60;

const NON_REPEAT_ACTIONS = new Set<ReaderAction>([
  'files',
  'settings',
  'shortcuts',
  'toggleHud',
  'fullscreen',
  'escape',
]);

const PANEL_SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  ' ',
  'Home',
  'End',
]);

const INTERACTIVE_SPACE_SELECTOR =
  'button, a[href], summary, input, [role="button"], [role="radio"], [role="checkbox"], [role="switch"]';

function isTextEntryElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = target.getAttribute('type')?.toLowerCase() ?? 'text';
    return !['checkbox', 'radio', 'range', 'button'].includes(type);
  }
  return false;
}

function findScrollableInPanel(target: EventTarget | null, panelEl: Element): HTMLElement | null {
  let node = target instanceof Element ? target : null;
  while (node && node !== panelEl) {
    if (node instanceof HTMLElement) {
      const overflowY = window.getComputedStyle(node).overflowY;
      if (
        (overflowY === 'auto' || overflowY === 'scroll') &&
        node.scrollHeight > node.clientHeight + 1
      ) {
        return node;
      }
    }
    node = node.parentElement;
  }
  return null;
}

function findPanelBody(panelEl: Element): HTMLElement | null {
  const explicit = panelEl.querySelector<HTMLElement>('[data-panel-body]');
  if (explicit) return explicit;
  for (const candidate of panelEl.querySelectorAll<HTMLElement>('div')) {
    const overflowY = window.getComputedStyle(candidate).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return candidate;
  }
  return null;
}

/**
 * Keeps scroll keys from scrolling the reading document while any panel is open, while preserving
 * native text editing, button/control activation and scrolling inside the panel's own scroll box.
 */
function guardPanelScrollKey(event: KeyboardEvent): boolean {
  if (!PANEL_SCROLL_KEYS.has(event.key)) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isTextEntryElement(event.target)) return false;

  const targetEl = event.target instanceof Element ? event.target : null;
  const panelEl = targetEl?.closest('[role="dialog"], dialog[open]') ?? null;

  // Focus is outside any open panel (e.g. on the reading page behind the desktop drawer).
  if (!panelEl) {
    event.preventDefault();
    return true;
  }

  // Space activates focused interactive controls inside the panel.
  if (event.key === ' ' && targetEl?.closest(INTERACTIVE_SPACE_SELECTOR) !== null) {
    return false;
  }

  const scroller = findScrollableInPanel(event.target, panelEl);
  const movesUp =
    event.key === 'ArrowUp' ||
    event.key === 'PageUp' ||
    event.key === 'Home' ||
    (event.key === ' ' && event.shiftKey);
  const movesDown =
    event.key === 'ArrowDown' ||
    event.key === 'PageDown' ||
    event.key === 'End' ||
    (event.key === ' ' && !event.shiftKey);

  if (scroller) {
    const atTop = scroller.scrollTop <= 0;
    const atBottom = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
    if ((movesUp && atTop) || (movesDown && atBottom)) {
      event.preventDefault();
    }
    return true;
  }

  // Focus is on the panel header/title or inside a non-overflowing body: never scroll the document.
  event.preventDefault();
  const body = findPanelBody(panelEl);
  if (body && body.scrollHeight > body.clientHeight + 1) {
    const step = Math.round(body.clientHeight * 0.85);
    switch (event.key) {
      case 'ArrowDown':
        body.scrollTop += 48;
        break;
      case 'ArrowUp':
        body.scrollTop -= 48;
        break;
      case 'PageDown':
        body.scrollTop += step;
        break;
      case 'PageUp':
        body.scrollTop -= step;
        break;
      case ' ':
        body.scrollTop += event.shiftKey ? -step : step;
        break;
      case 'Home':
        body.scrollTop = 0;
        break;
      case 'End':
        body.scrollTop = body.scrollHeight;
        break;
      default:
        break;
    }
  }
  return true;
}

const BACKGROUND_CLASS: Readonly<Record<ReaderBackground, string>> = {
  default: styles.bgDefault ?? '',
  oled: styles.bgOled ?? '',
  white: styles.bgWhite ?? '',
};

function rootClassName(background: ReaderBackground): string {
  return `${styles.root} ${BACKGROUND_CLASS[background]}`;
}

function clampPage(pageIndex: number, total: number): number {
  return Math.min(Math.max(pageIndex, 0), total - 1);
}

/** The saved page of the opened file (`cbz` locator only), clamped into the page list; else 0. */
function savedPageIndex(session: ReaderSession, total: number): number {
  const row = session.progress.find((progress) => progress.workFileId === session.file.id);
  const locator = row?.locator;
  return locator?.type === 'cbz' ? clampPage(locator.pageIndex, total) : 0;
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

function readViewportWidth(): number {
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return 1440;
}

interface ReadyReaderProps {
  session: ReaderSession;
  source: PageSource;
  total: number;
  /** As stored: `mode` may be a `double` that this window cannot show. */
  settings: VisualSettings;
  direction: ReaderDirection;
}

/** The reader once the `.cbz` is open: page state, input, controls and the two views. */
function ReadyReader({
  session,
  source,
  total,
  settings: stored,
  direction,
}: ReadyReaderProps): ReactElement {
  /** What a slider shows before it is written: only for the screen. */
  const [draft, setDraft] = useState<Partial<VisualSettings> | null>(null);
  const settings = draft === null ? stored : { ...stored, ...draft };
  const { background, fit } = settings;
  const canShowDouble = useMediaQuery(LANDSCAPE_QUERY);
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const mode = shownMode(settings.mode, canShowDouble);
  const navigate = useNavigate();
  const toast = useToast();
  const layout = useReaderLayout();
  const appSettings = useAppSettings();
  const stripRef = useRef<LongStripHandle>(null);
  const doubleRef = useRef<DoublePageHandle>(null);
  const chromeControlsRef = useRef<HTMLDivElement>(null);

  // Computed once, when the document became ready (this component mounts at that moment).
  const [pageIndex, setPageIndex] = useState(() => savedPageIndex(session, total));
  const [hudVisible, setHudVisible] = useState(true);
  const [panel, setPanel] = useState<ReaderPanel>('none');
  const [endCardOpen, setEndCardOpen] = useState(false);
  /** Never stored: 1.0× on every open. */
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [isFullscreen, setIsFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [viewportWidth, setViewportWidth] = useState(readViewportWidth);

  // The end card belongs to the paged views: changing the mode closes the card.
  const [previousMode, setPreviousMode] = useState(mode);
  if (previousMode !== mode) {
    setPreviousMode(mode);
    setEndCardOpen(false);
  }

  const chapters = useMemo(
    () => chapterLabels(session.files, session.file.id),
    [session.files, session.file.id],
  );
  const hasChapters = chapters !== null;
  const chaptersNoun = chapters?.noun ?? 'chapters';
  const activePanel: ReaderPanel = panel === 'files' && !hasChapters ? 'none' : panel;

  const ownProgressBar = session.readerSettings?.visual.progressBar ?? null;
  const barPosition = knownProgressBar(ownProgressBar, appSettings);
  const currentRailSide = barPosition !== null ? railSide(barPosition) : 'right';

  const desktopDrawerOpen =
    layout === 'desktop' && (activePanel === 'files' || activePanel === 'settings');
  const drawerWidth = desktopDrawerOpen
    ? Math.min(MAX_DRAWER_WIDTH, Math.floor(viewportWidth * DRAWER_VIEWPORT_FRACTION))
    : 0;

  useReaderChrome({
    layout,
    bar: barPosition,
    railSide: currentRailSide,
    drawerWidth,
  });

  useEffect(() => {
    const syncWidth = (): void => {
      const next = readViewportWidth();
      setViewportWidth((current) => (current === next ? current : next));
    };
    window.addEventListener('resize', syncWidth, { passive: true });
    return () => window.removeEventListener('resize', syncWidth);
  }, []);

  // Hiding makes the controls inert: a control inside them must not keep the focus.
  useLayoutEffect(() => {
    if (hudVisible) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && chromeControlsRef.current?.contains(focused)) {
      focused.blur();
    }
  }, [hudVisible]);

  const { report } = useReadingProgress({ workFileId: session.file.id, total });
  useEffect(() => {
    report(pageIndex);
  }, [pageIndex, report]);

  useEffect(() => {
    const sync = (): void => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  /** Written at once, not after a render: the strip may tell its last page while it unmounts. */
  const readStripPage = useCallback(
    (index: number): void => {
      setPageIndex(index);
      report(index);
    },
    [report],
  );

  const goToPage = useCallback(
    (index: number): void => {
      setEndCardOpen(false);
      setPageIndex(clampPage(index, total));
    },
    [total],
  );

  const jumpTo = useCallback(
    (index: number): void => {
      const page = clampPage(index, total);
      if (mode === 'longStrip') {
        stripRef.current?.scrollToPage(page);
      } else if (mode === 'double') {
        setEndCardOpen(false);
        doubleRef.current?.goTo(page);
      } else {
        goToPage(page);
      }
    },
    [mode, total, goToPage],
  );

  /**
   * The bar moves one page per arrow key, which in a spread of two may be a page already on screen:
   * there the arrow turns the spread. A click on that same page moves nothing.
   */
  const barKeyRef = useRef(false);
  const jumpFromBar = (index: number): void => {
    const step = index - pageIndex;
    if (mode === 'double' && barKeyRef.current && Math.abs(step) === 1) {
      setEndCardOpen(false);
      doubleRef.current?.turn(step > 0 ? 1 : -1);
    } else {
      jumpTo(index);
    }
  };

  const closePanel = useCallback((): void => setPanel('none'), []);

  const togglePanel = useCallback(
    (target: Exclude<ReaderPanel, 'none'>): void => {
      if (target === 'files' && !hasChapters) return;
      setPanel((current) => (current === target ? 'none' : target));
    },
    [hasChapters],
  );

  const cycleReadingMode = useCallback((): void => {
    void saveReaderSettings(
      session.work.id,
      (current) => ({
        visual: {
          mode: nextMode(shownMode(current.visual.mode, canShowDouble), canShowDouble),
        },
      }),
      toast,
    );
  }, [session.work.id, toast, canShowDouble]);

  const runAction = (action: Exclude<ReaderAction, null>): void => {
    switch (action) {
      case 'files':
      case 'settings':
      case 'shortcuts':
        togglePanel(action);
        return;
      case 'toggleHud':
        setHudVisible((visible) => !visible);
        return;
      case 'fullscreen':
        toggleDocumentFullscreen();
        return;
      case 'first':
        jumpTo(0);
        return;
      case 'last':
        jumpTo(total - 1);
        return;
      case 'next':
        if (mode === 'longStrip') return;
        if (mode === 'double') {
          if (doubleRef.current?.turn(1) === false) setEndCardOpen(true);
        } else if (pageIndex >= total - 1) setEndCardOpen(true);
        else goToPage(pageIndex + 1);
        return;
      case 'prev':
        if (mode === 'longStrip') return;
        if (endCardOpen) setEndCardOpen(false);
        else if (mode === 'double') doubleRef.current?.turn(-1);
        else if (pageIndex > 0) goToPage(pageIndex - 1);
        return;
      case 'escape': {
        const target = escapeTarget({
          panelOpen: activePanel !== 'none',
          endCardOpen: mode !== 'longStrip' && endCardOpen,
        });
        if (target === 'panel') setPanel('none');
        else if (target === 'endCard') setEndCardOpen(false);
        else void navigate(workPath(session.work.id));
        return;
      }
    }
  };

  // One window listener for the whole reader; it always runs the latest closure.
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useLayoutEffect(() => {
    onKeyDownRef.current = (event) => {
      // The bar, segmented controls and open modal dialogs consume their own keys.
      if (event.defaultPrevented) return;
      const action = mapKey(event, { mode, direction });
      if (action === null) {
        if (activePanel !== 'none') guardPanelScrollKey(event);
        return;
      }
      if (event.repeat && NON_REPEAT_ACTIONS.has(action)) return;
      if (action === 'files' && !hasChapters) return;

      if (action === 'escape') {
        if (isFullscreenEscape()) return;
        event.preventDefault();
        runAction('escape');
        return;
      }

      if (activePanel !== 'none') {
        if (action === activePanel) {
          event.preventDefault();
          setPanel('none');
          return;
        }
        guardPanelScrollKey(event);
        return;
      }

      event.preventDefault();
      runAction(action);
    };
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKeyDownRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const currentFileIndex = session.files.findIndex((file) => file.id === session.file.id);
  const previousFile = currentFileIndex > 0 ? (session.files[currentFileIndex - 1] ?? null) : null;
  const nextFile = currentFileIndex >= 0 ? (session.files[currentFileIndex + 1] ?? null) : null;
  const previousFileHref = previousFile ? readerPath(previousFile.id) : null;
  const nextFileHref = nextFile ? readerPath(nextFile.id) : null;

  const settingsValue = useMemo<ReaderSettingsValues>(
    () =>
      session.readerSettings
        ? {
            visual: session.readerSettings.visual,
            text: session.readerSettings.text,
          }
        : {
            visual: { ...DEFAULT_READER_SETTINGS.visual },
            text: { ...DEFAULT_READER_SETTINGS.text },
          },
    [session.readerSettings],
  );

  const labelInsets = useMemo(
    () =>
      layout === 'phone'
        ? { start: PHONE_TOP_CLEARANCE, end: PHONE_TOOL_ROW_GAP + PHONE_TOOL_ROW_HEIGHT }
        : { start: WIDE_TOP_CLEARANCE, end: 0 },
    [layout],
  );

  const modeTool = useMemo(
    () => ({
      current: mode,
      label: {
        single: READER_CONTROLS_LABELS.modeSingle,
        double: READER_CONTROLS_LABELS.modeDouble,
        longStrip: READER_CONTROLS_LABELS.modeLongStrip,
      }[mode],
      onCycle: cycleReadingMode,
    }),
    [mode, cycleReadingMode],
  );

  const zoomTool = useMemo(() => ({ value: zoom, onChange: setZoom }), [zoom]);

  const viewOptions: PageViewOptions = {
    fit,
    stretch: settings.stretchSmall,
    cropBorders: settings.cropBorders,
    zoom,
    onZoomChange: setZoom,
    drawerWidth,
  };

  const canFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);
  const rootStyle = { '--drawer-width': `${drawerWidth}px` } as CSSProperties;
  const controlsClassName = hudVisible
    ? styles.controlsLayer
    : `${styles.controlsLayer} ${styles.controlsHidden}`;

  return (
    <div
      className={rootClassName(background)}
      style={rootStyle}
      data-background={background}
      data-testid="visual-reader"
      onKeyDownCapture={(event) => {
        barKeyRef.current = event.key.startsWith('Arrow');
      }}
      onPointerDownCapture={() => {
        barKeyRef.current = false;
      }}
    >
      <div className={styles.area}>
        {mode === 'longStrip' ? (
          <LongStripView
            {...viewOptions}
            ref={stripRef}
            source={source}
            total={total}
            initialPageIndex={pageIndex}
            stripWidth={settings.stripWidth}
            gap={settings.stripGap}
            scrollStep={settings.scrollStep}
            scrollStyle={reducedMotion ? 'instant' : settings.scrollStyle}
            onPageChange={readStripPage}
            onToggleHud={() => setHudVisible((visible) => !visible)}
            endCard={
              <EndOfFileCard
                nextFile={nextFile}
                workId={session.work.id}
                onLeave={() => report(total - 1)}
              />
            }
          />
        ) : (
          <>
            {mode === 'double' ? (
              <DoublePageView
                {...viewOptions}
                ref={doubleRef}
                source={source}
                total={total}
                pageIndex={pageIndex}
                direction={direction}
                offset={settings.doubleOffset}
                swipeToTurn={settings.swipeToTurn}
                onAction={runAction}
                onPageChange={goToPage}
              />
            ) : (
              <SinglePageView
                {...viewOptions}
                source={source}
                total={total}
                pageIndex={pageIndex}
                direction={direction}
                swipeToTurn={settings.swipeToTurn}
                onAction={runAction}
              />
            )}
            {endCardOpen ? (
              <div className={styles.endOverlay}>
                <EndOfFileCard nextFile={nextFile} workId={session.work.id} autoFocus />
              </div>
            ) : null}
          </>
        )}

        {/* Fixed chrome aligned with the reading area while the document scrolls. */}
        <div className={styles.chromeFrame} data-reader-chrome="true">
          <div
            ref={chromeControlsRef}
            className={controlsClassName}
            inert={!hudVisible}
            aria-hidden={!hudVisible}
            data-testid="reader-controls"
          >
            <ReaderTopBar
              workHref={workPath(session.work.id)}
              workTitle={session.work.title}
              chapters={chapters}
              previousFileHref={previousFileHref}
              nextFileHref={nextFileHref}
              layout={layout}
              barPosition={barPosition}
              chaptersOpen={activePanel === 'files'}
              onOpenChapters={() => togglePanel('files')}
            />

            {barPosition !== null ? (
              <ReaderToolRail
                layout={layout}
                railSide={currentRailSide}
                barPosition={barPosition}
                hasChapters={hasChapters}
                chaptersNoun={chaptersNoun}
                previousFileHref={previousFileHref}
                nextFileHref={nextFileHref}
                mode={modeTool}
                activePanel={activePanel}
                onTogglePanel={togglePanel}
                isFullscreen={isFullscreen}
                canFullscreen={canFullscreen}
                onToggleFullscreen={toggleDocumentFullscreen}
              />
            ) : null}
          </div>

          {barPosition !== null ? (
            <ReaderProgressBar
              position={barPosition}
              direction={direction}
              pageIndex={pageIndex}
              total={total}
              controlsVisible={hudVisible}
              labelInsets={labelInsets}
              onJump={jumpFromBar}
              onShowControls={() => setHudVisible(true)}
            />
          ) : null}
        </div>
      </div>

      {hasChapters ? (
        <ReaderChaptersPanel
          open={activePanel === 'files'}
          layout={layout}
          noun={chaptersNoun}
          workTitle={session.work.title}
          files={session.files}
          currentFileId={session.file.id}
          progress={session.progress}
          currentProgressText={READER_CONTROLS_LABELS.pageShort(pageIndex + 1, total)}
          onClose={closePanel}
        />
      ) : null}

      <ReaderSettingsPanel
        open={activePanel === 'settings'}
        layout={layout}
        workId={session.work.id}
        sections={['visual']}
        value={settingsValue}
        zoom={zoomTool}
        onDraft={setDraft}
        onClose={closePanel}
      />

      <ReaderShortcutsDialog
        open={activePanel === 'shortcuts'}
        hasChapters={hasChapters}
        chaptersNoun={chaptersNoun}
        onClose={closePanel}
      />
    </div>
  );
}

export function VisualReader({ session }: ReaderEngineProps): ReactElement {
  const cbz = useCbzDocument(session.file);
  const settings: VisualSettings = session.readerSettings?.visual ?? DEFAULT_READER_SETTINGS.visual;
  const direction = effectiveDirection(session.readerSettings, session.work.kind);
  const { retry } = useReaderShell();
  // A ready document is still waiting for its first page: the views report that one.
  useReaderSettled(cbz.status !== 'loading' && cbz.status !== 'ready');

  if (cbz.status === 'loading') {
    // A quiet stage: no spinner, the page is about to appear.
    return (
      <div
        className={rootClassName(settings.background)}
        data-background={settings.background}
        aria-busy="true"
      />
    );
  }

  if (cbz.status === 'ready' && cbz.source !== null) {
    return (
      <ReadyReader
        session={session}
        source={cbz.source}
        total={cbz.total}
        settings={settings}
        direction={direction}
      />
    );
  }

  if (cbz.status === 'missing') {
    return (
      <MissingFileScreen file={session.file} workId={session.work.id} {...backdropOf(session)} />
    );
  }

  return (
    <ReaderErrorScreen
      kind="corrupt"
      actions={<RetryActions workId={session.work.id} onRetry={retry} />}
      {...backdropOf(session)}
    />
  );
}
