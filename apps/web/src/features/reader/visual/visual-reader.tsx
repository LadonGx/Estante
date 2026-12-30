import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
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
import {
  READER_CONTROLS_LABELS,
  READER_CONTROLS_SHORTCUTS,
  READER_STRIP_SHORTCUTS,
} from '../../../constants/labels';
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
import { ReaderShortcutsDialog, type ReaderShortcut } from '../shared/reader-shortcuts-dialog';
import { ReaderToolRail } from '../shared/reader-tool-rail';
import { ReaderTopBar } from '../shared/reader-top-bar';
import {
  PHONE_TOOL_ROW_GAP,
  PHONE_TOOL_ROW_HEIGHT,
  useReaderChrome,
} from '../shared/use-reader-chrome';
import { CropServiceContext, useCropService } from './crop-service';
import { EndOfFileCard } from './end-of-file-card';
import { DoublePageView } from './double-page-view';
import { mapKey, SPACE_CONTROL_SELECTOR } from './input-map';
import { BOTTOM_SCROLL_EPSILON_PX } from './long-strip-metrics';
import { LongStripView } from './long-strip-view';
import { pageFilter } from './page-filter';
import { nextMode, shownMode } from './reader-options';
import { SinglePageView } from './single-page-view';
import type {
  DoublePageHandle,
  LongStripHandle,
  PageViewOptions,
  PageSource,
  ReaderAction,
  ReaderDirection,
  ReaderMode,
  ReaderPanel,
} from './types';
import { useAutoReading, type AutoReadingKind } from './use-auto-reading';
import { useCbzDocument } from './use-cbz-document';
import { useReadingProgress } from './use-reading-progress';
import styles from './visual-reader.module.css';
import { MIN_ZOOM, stepZoom } from './zoom';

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
  'autoRead',
]);

/** Pressed alone they are not a command: they do not stop `Contínua`. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock']);

const PANEL_SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  ' ',
  'Home',
  'End',
]);

/** The tools that open a panel: Capítulos (rail and top bar), Configurações and Atalhos. */
const PANEL_TOOL_SELECTOR = '[data-reader-chrome] button[aria-expanded]';

/** Enter or Space on a button: what counts is the click that follows. */
function presses(event: KeyboardEvent, selector: string): boolean {
  return (
    (event.key === 'Enter' || event.key === ' ') &&
    event.target instanceof Element &&
    event.target.closest(selector) !== null
  );
}

function documentHeight(): number {
  return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
}

/** Nothing below to read: the strip does not scroll, or its last page is there and was reached. */
function hasNothingBelow(total: number, strip: LongStripHandle | null): boolean {
  if (documentHeight() <= window.innerHeight + BOTTOM_SCROLL_EPSILON_PX) return true;
  // A page that failed is as far as the strip goes, too.
  const waiting = `[data-index="${total - 1}"][data-settled="false"]`;
  return strip?.isAutoScrollDone() === true && document.querySelector(waiting) === null;
}

/** Tells when the end of the strip may have come or gone. */
function subscribeToStripEnd(onChange: () => void): () => void {
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onChange);
  observer?.observe(document.body);
  // A page may settle without changing any height. Attributes only: scrolling adds and removes
  // pages all the time.
  const settling = new MutationObserver(onChange);
  settling.observe(document.body, { subtree: true, attributeFilter: ['data-settled'] });
  window.addEventListener('scroll', onChange, { passive: true });
  window.addEventListener('resize', onChange, { passive: true });
  return () => {
    observer?.disconnect();
    settling.disconnect();
    window.removeEventListener('scroll', onChange);
    window.removeEventListener('resize', onChange);
  };
}

/**
 * The double view reports turns only, and a file may open on the last spread: what is on screen is
 * read from the screen.
 */
function isLastSpreadShown(total: number): boolean {
  const slot = `[data-testid="paged-stage"] [data-page="${total - 1}"][data-shown="true"]`;
  return document.querySelector(slot) !== null;
}

function subscribeToShownPages(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ['data-shown', 'data-page'],
  });
  return () => observer.disconnect();
}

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
  if (event.key === ' ' && targetEl?.closest(SPACE_CONTROL_SELECTOR) !== null) {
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

/** `chapters` is `null` for a work of one file, which has no list to open. */
function visualShortcuts(
  longStrip: boolean,
  chapters: 'chapters' | 'volumes' | null,
): readonly ReaderShortcut[] {
  const rows = READER_CONTROLS_SHORTCUTS.filter(
    (item) =>
      (chapters !== null || item.action !== 'chapters') && !(longStrip && item.action === 'pages'),
  ).map((item) =>
    item.action === 'chapters' && chapters === 'volumes'
      ? { ...item, description: READER_CONTROLS_LABELS.volumes }
      : item,
  );
  return longStrip ? [...READER_STRIP_SHORTCUTS, ...rows] : rows;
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
  const areaRef = useRef<HTMLDivElement>(null);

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

  const cropService = useCropService(source, settings.cropBorders);

  /** What the view on screen last said about itself; another mode's view does not count. */
  const readyRef = useRef<{ mode: ReaderMode | null; ready: boolean }>({
    mode: null,
    ready: false,
  });
  const handleReady = useCallback(
    (ready: boolean): void => {
      readyRef.current = { mode, ready };
    },
    [mode],
  );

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

  /** Of the reading area: unlike `innerWidth`, without a classic scrollbar. 0 until measured. */
  const [areaWidth, setAreaWidth] = useState(0);
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (area === null) return undefined;
    const measure = (): void => setAreaWidth(area.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, [drawerWidth]);
  const stageWidth =
    areaWidth || (document.documentElement.clientWidth || viewportWidth) - drawerWidth;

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

  const autoKind: AutoReadingKind =
    mode !== 'longStrip' ? 'turn' : settings.autoScrollMode === 'step' ? 'step' : 'continuous';
  const lastSpreadShown = useSyncExternalStore(
    subscribeToShownPages,
    () => mode === 'double' && isLastSpreadShown(total),
  );
  const pagedDone = mode !== 'longStrip' && (pageIndex >= total - 1 || lastSpreadShown);
  const stripDone = useSyncExternalStore(
    subscribeToStripEnd,
    () => mode === 'longStrip' && hasNothingBelow(total, stripRef.current),
  );
  const autoReading = useAutoReading({
    mode,
    kind: autoKind,
    finished: pagedDone,
    seconds: settings.autoTurnSeconds,
    speed: settings.autoScrollSpeed,
    paused: activePanel !== 'none',
    isReady: () => readyRef.current.mode === mode && readyRef.current.ready,
    // Never the end card nor the next file: it only goes as far as the last page.
    advance: () => {
      if (mode === 'longStrip') {
        stripRef.current?.autoScrollStep();
        return stripRef.current !== null;
      }
      if (mode === 'double') return doubleRef.current?.turn(1) ?? false;
      if (pageIndex >= total - 1) return false;
      goToPage(pageIndex + 1);
      return true;
    },
    atEnd: () => stripRef.current?.isAtAutoScrollEnd() ?? false,
    autoScrollBy: (pixels) => stripRef.current?.autoScrollBy(pixels) ?? false,
  });
  const autoReadDisabled = !autoReading.running && (pagedDone || stripDone);

  // Outside the desktop layout the controls would stay over a page that moves by itself. Only the
  // change counts: what the person does with them in between is left alone.
  const hideForReading = layout !== 'desktop' && autoKind === 'continuous' && autoReading.running;
  const [wasHiddenForReading, setWasHiddenForReading] = useState(false);
  if (wasHiddenForReading !== hideForReading) {
    setWasHiddenForReading(hideForReading);
    setHudVisible(!hideForReading);
  }

  const toggleAutoReading = (): void => {
    if (autoReading.running) autoReading.stop();
    else if (!autoReadDisabled) autoReading.start();
  };

  /** A tap that stopped `Contínua` does nothing else. */
  const stoppedByTapRef = useRef(false);
  /**
   * The browser targets the click of a tap after the controls came back, so it may land on one that
   * was not there when the finger touched.
   */
  const lateClickRef = useRef(false);
  const toggleHudFromStrip = (): void => {
    if (stoppedByTapRef.current) stoppedByTapRef.current = false;
    else setHudVisible((visible) => !visible);
  };

  /**
   * The bar moves one page per arrow key, which in a spread of two may be a page already on screen:
   * there the arrow turns the spread. A click on that same page moves nothing.
   */
  const barKeyRef = useRef(false);
  const jumpFromBar = (index: number): void => {
    autoReading.stop();
    // Good for this jump only: a drag released after an arrow key is still a drag.
    const byKey = barKeyRef.current;
    barKeyRef.current = false;
    const step = index - pageIndex;
    if (mode === 'double' && byKey && Math.abs(step) === 1) {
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

  /** What the person asked for; `held`: by a key that repeats. */
  const runAction = (action: Exclude<ReaderAction, null>, held = false): void => {
    // Turning a page or scrolling by hand ends the automatic reading.
    if (['next', 'prev', 'first', 'last', 'scrollUp', 'scrollDown'].includes(action)) {
      autoReading.stop();
    }
    switch (action) {
      case 'files':
      case 'settings':
      case 'shortcuts':
        togglePanel(action);
        return;
      case 'autoRead':
        toggleAutoReading();
        return;
      case 'zoomIn':
        setZoom((current) => stepZoom(current, 1));
        return;
      case 'zoomOut':
        setZoom((current) => stepZoom(current, -1));
        return;
      case 'scrollDown':
        stripRef.current?.scrollStep(1, held);
        return;
      case 'scrollUp':
        stripRef.current?.scrollStep(-1, held);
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
          autoReading: autoReading.running,
          endCardOpen: mode !== 'longStrip' && endCardOpen,
          zoomed: zoom > MIN_ZOOM,
        });
        if (target === 'panel') setPanel('none');
        else if (target === 'autoReading') autoReading.stop();
        else if (target === 'endCard') setEndCardOpen(false);
        else if (target === 'zoom') setZoom(MIN_ZOOM);
        else void navigate(workPath(session.work.id));
        return;
      }
    }
  };

  // One window listener for the whole reader; it always runs the latest closure.
  const onKeyDownRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useLayoutEffect(() => {
    onKeyDownRef.current = (event) => {
      const action = mapKey(event, { mode, direction });
      // What opens a panel only pauses `Contínua`.
      const opensPanel =
        !event.defaultPrevented &&
        (action === 'settings' ||
          action === 'shortcuts' ||
          (action === 'files' && hasChapters) ||
          presses(event, PANEL_TOOL_SELECTOR));
      // Any other key stops it and still does what it does. Esc only stops it, in its own turn
      // below; a repeating key is the one that started it.
      const stopped =
        autoKind === 'continuous' &&
        autoReading.running &&
        activePanel === 'none' &&
        !event.repeat &&
        event.key !== 'Escape' &&
        !MODIFIER_KEYS.has(event.key) &&
        !presses(event, '[data-auto-read]') &&
        !opensPanel;
      if (stopped) autoReading.stop();
      // The bar, segmented controls and open modal dialogs consume their own keys.
      if (event.defaultPrevented) return;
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
      // This press already stopped it: `P` does not start it again.
      if (action === 'autoRead' && stopped) return;
      runAction(action, event.repeat);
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
    filter: pageFilter(settings),
    zoom,
    onZoomChange: setZoom,
    drawerWidth,
    onReadyChange: handleReady,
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
        lateClickRef.current = false;
      }}
      onClickCapture={(event) => {
        if (!lateClickRef.current) return;
        lateClickRef.current = false;
        if ((event.target as Element).closest('[data-reader-chrome]') === null) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onPointerDownCapture={(event) => {
        barKeyRef.current = false;
        stoppedByTapRef.current = false;
        lateClickRef.current = false;
        // Any tap stops `Contínua`; ▶ stops it by its click, and what opens a panel, like a tap
        // inside one, only pauses it.
        if (autoKind !== 'continuous' || !autoReading.running || activePanel !== 'none') return;
        const target = event.target as Element;
        const spared = `[data-auto-read], [role="dialog"], dialog, ${PANEL_TOOL_SELECTOR}`;
        if (target.closest(spared) !== null) return;
        autoReading.stop();
        stoppedByTapRef.current = target.closest('[data-reader-chrome]') === null;
        lateClickRef.current = hideForReading && stoppedByTapRef.current;
      }}
    >
      <div ref={areaRef} className={styles.area}>
        <CropServiceContext value={cropService}>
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
              onToggleHud={toggleHudFromStrip}
              onUserScroll={autoReading.stop}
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
        </CropServiceContext>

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
                autoRead={{
                  running: autoReading.running,
                  disabled: autoReadDisabled,
                  seconds: autoReading.secondsLeft,
                  onToggle: toggleAutoReading,
                }}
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
        stageWidth={stageWidth}
        zoom={zoomTool}
        onDraft={setDraft}
        onClose={closePanel}
      />

      <ReaderShortcutsDialog
        open={activePanel === 'shortcuts'}
        items={visualShortcuts(mode === 'longStrip', chapters?.noun ?? null)}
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
