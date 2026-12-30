import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import {
  BOTTOM_SCROLL_EPSILON_PX,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  TAP_MOVEMENT_THRESHOLD_PX,
  anchorAt,
  clampPageIndex,
  computeOverscanCount,
  isAtDocumentEnd,
  isInteractiveTarget,
  isTapGesture,
  measureDocumentTop,
  offsetForAnchor,
  pageIndexAt,
  resolveCurrentPageIndex,
} from './long-strip-metrics';
import type { PointerOrigin, ViewportAnchor } from './long-strip-metrics';
import { computeStripLayout, sameCrop, sameSizes } from './long-strip-view.layout';
import type { KnownPage, StripLayout, StripOptions } from './long-strip-view.layout';
import { LongStripPage } from './long-strip-view.page';
import type { CropRect, Size } from './page-size';
import type { LongStripViewProps, PageSource } from './types';
import { useZoomGestures } from './use-zoom-gestures';
import styles from './long-strip-view.module.css';

export type { LongStripViewProps } from './types';

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ']);
/** Window during which momentum/autoscroll events after user input still count as active scroll. */
const USER_SCROLL_ACTIVE_MS = 300;
const STEP_ANIMATION_MS = 200;
/** A wheel zoom after this pause, or this far from the last one, starts a new gesture. */
const GESTURE_IDLE_MS = 300;
const GESTURE_MOVE_PX = 10;
const NON_PAGE_SCROLL_SELECTOR =
  '[role="dialog"], dialog, [data-reader-chrome], [role="toolbar"], [role="slider"]';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** The point of the strip that stays where it is. */
interface HeldAnchor extends ViewportAnchor {
  /** Where in the window it goes; `null` = the middle. */
  readonly y: number | null;
}

/** The same across the strip, when it is wider than the stage. */
interface SideAnchor {
  readonly pageIndex: number;
  readonly fraction: number;
  /** Where in the stage it goes; `null` = the middle. */
  readonly x: number | null;
}

interface ZoomGesture {
  readonly zoom: number;
  readonly at: number;
  readonly point: Point;
  readonly pinch: boolean;
  ended: boolean;
}

interface StepAnimation {
  readonly total: number;
  readonly start: number;
  moved: number;
  frame: number;
}

interface Drag {
  readonly pointerId: number;
  x: number;
  y: number;
  active: boolean;
  /** Where the drag wants the column, and where the browser said it is: it may round. */
  left: number;
  seen: number;
}

function isNonPageScrollTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NON_PAGE_SCROLL_SELECTOR) !== null;
}

function isTextEntry(target: EventTarget | null): boolean {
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

function getDocumentHeight(): number {
  if (typeof document === 'undefined') return 0;
  return Math.max(
    document.documentElement.scrollHeight,
    document.body ? document.body.scrollHeight : 0,
  );
}

/**
 * Syncs TanStack Virtual's cached `scrollOffset` right after a programmatic scroll so the very
 * next render keeps the same virtual window instead of unmounting and reloading pages for one
 * frame while waiting for the async `scroll` event.
 */
function syncVirtualizerScrollOffset(
  instance: { scrollOffset: number | null },
  offset: number,
): void {
  instance.scrollOffset = offset;
}

function getFallbackWidth(): number {
  if (typeof window !== 'undefined' && window.innerWidth > 0) {
    return window.innerWidth;
  }
  return FALLBACK_VIEWPORT_WIDTH;
}

function getViewportHeight(): number {
  if (typeof window !== 'undefined' && window.innerHeight > 0) {
    return window.innerHeight;
  }
  return FALLBACK_VIEWPORT_HEIGHT;
}

function readStageWidth(column: HTMLElement | null, stage: HTMLElement | null): number {
  if (column && column.clientWidth > 0) return column.clientWidth;
  if (stage && stage.clientWidth > 0) return stage.clientWidth;
  return getFallbackWidth();
}

export function LongStripView({
  source,
  total,
  initialPageIndex,
  fit,
  stretch,
  stripWidth,
  gap,
  cropBorders,
  filter,
  zoom,
  onZoomChange,
  scrollStep,
  scrollStyle,
  drawerWidth = 0,
  onPageChange,
  onToggleHud,
  onReadyChange,
  onUserScroll,
  endCard,
  ref,
}: LongStripViewProps): ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const endCardRef = useRef<HTMLDivElement | null>(null);

  const options: StripOptions = { fit, stripWidth, stretch, zoom, gap, cropBorders };
  const [layout, setLayout] = useState<StripLayout>(() =>
    computeStripLayout(total, new Map(), getFallbackWidth(), options),
  );
  const [viewportHeight, setViewportHeight] = useState<number>(getViewportHeight);
  const [scrollMargin, setScrollMargin] = useState<number>(0);
  /** Renders again after a jump made by the code, without waiting for its scroll event. */
  const [, setJumps] = useState(0);

  const layoutRef = useRef<StripLayout>(layout);
  const optionsRef = useRef<StripOptions>(options);
  const stepOptionsRef = useRef({ scrollStep, scrollStyle });
  const scrollMarginRef = useRef(0);
  /** Numbers only: a long file costs no memory here. */
  const knownRef = useRef<Map<number, KnownPage>>(new Map());
  const settledRef = useRef<Set<number>>(new Set());
  const prevViewportHeightRef = useRef<number>(viewportHeight);
  const prevDocHeightRef = useRef<number>(0);
  const prevScrollYRef = useRef<number>(0);
  const prevSourceRef = useRef<PageSource>(source);
  const didInitialScrollRef = useRef<boolean>(false);
  const layoutMountedRef = useRef<boolean>(false);

  // One rule for who owns the scroll:
  // - `pinnedPageRef`: mount or imperative jump (`scrollToPage`); real image sizes re-align the
  //   page's start without reporting any page change until the person scrolls.
  // - `holdingAnchorRef`: the sizes of the pages changed (width, gap, zoom, crop, late image); the
  //   point at the middle of the window (or under the pointer of a zoom gesture) is held across
  //   further changes until the person scrolls. Outside of that an old `anchorRef` is stale: every
  //   new sequence of changes captures what is on screen at that moment.
  // - `suppressHeightClampRef`: a height-only resize happened while the person was not scrolling,
  //   so a browser clamp at the bottom must not report.
  // - `lastCodeScrollYRef`: exact scrollY landed on by our code.
  const pinnedPageRef = useRef<number | null>(null);
  const anchorRef = useRef<HeldAnchor | null>(null);
  const holdingAnchorRef = useRef<boolean>(false);
  const suppressHeightClampRef = useRef<boolean>(false);
  const lastCodeScrollYRef = useRef<number | null>(null);
  const sideRef = useRef<SideAnchor | null>(null);
  const lastCodeXRef = useRef(0);
  const gestureRef = useRef<ZoomGesture | null>(null);
  /**
   * Where reading by our code wants to be, and where the browser said it is: it may round, and the
   * next pixel must add to the first, not to the second.
   */
  const readingRef = useRef<{ wanted: number; seen: number } | null>(null);
  const stepRef = useRef<StepAnimation | null>(null);
  const dragRef = useRef<Drag | null>(null);

  // Active person-initiated scroll tracking (wheel, touch drag + momentum, scroll keys, scrollbar
  // drag, middle-click autoscroll) outside controls and panels. Opening this window never clears
  // `pinnedPageRef`, `holdingAnchorRef` or `lastCodeScrollYRef` on its own.
  const touchStartRef = useRef<{ x: number; y: number; ignored: boolean } | null>(null);
  const touchActiveRef = useRef<boolean>(false);
  const scrollbarDragRef = useRef<boolean>(false);
  const userScrollActiveUntilRef = useRef<number>(Number.NEGATIVE_INFINITY);

  const lastReportedPageRef = useRef<number>(clampPageIndex(initialPageIndex, total));
  const readyRef = useRef<boolean | null>(null);
  /**
   * Reading got to the last page, or to the end, before that page arrived: it is owed it. Says which
   * end it was going to: the automatic scroll stops at the `strip`'s, above the end card.
   */
  const arrivedRef = useRef<'document' | 'strip' | null>(null);
  /** Evaluates the scroll still waiting for its frame, if there is one. */
  const flushScrollRef = useRef<(measure: boolean) => void>(() => undefined);
  const onPageChangeRef = useRef(onPageChange);
  const onToggleHudRef = useRef(onToggleHud);
  const onReadyChangeRef = useRef(onReadyChange);
  const onUserScrollRef = useRef(onUserScroll);
  const onZoomChangeRef = useRef(onZoomChange);
  const pointerOriginRef = useRef<PointerOrigin | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());
  const scrolledDuringGestureRef = useRef<boolean>(false);

  // Declared before every other effect: the ones below read these.
  useLayoutEffect(() => {
    onPageChangeRef.current = onPageChange;
    onToggleHudRef.current = onToggleHud;
    onReadyChangeRef.current = onReadyChange;
    onUserScrollRef.current = onUserScroll;
    onZoomChangeRef.current = onZoomChange;
    optionsRef.current = { fit, stripWidth, stretch, zoom, gap, cropBorders };
    stepOptionsRef.current = { scrollStep, scrollStyle };
  });

  const handleZoomRef = useRef<(next: number, point: Point) => void>(() => undefined);
  const zoomGestures = useZoomGestures({
    areaRef: columnRef,
    zoom,
    onZoom: (next, point) => handleZoomRef.current(next, point),
  });

  const isUserScrollActive = useCallback((): boolean => {
    if (touchActiveRef.current || scrollbarDragRef.current) return true;
    return performance.now() <= userScrollActiveUntilRef.current;
  }, []);

  const estimateSize = useCallback(
    (pageIndex: number) =>
      layoutRef.current.heights[pageIndex] ?? layoutRef.current.estimatedHeight,
    [],
  );

  const virtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: total,
    estimateSize,
    gap: layout.gap,
    overscan: computeOverscanCount(viewportHeight, layout.estimatedHeight),
    scrollMargin,
    initialRect: { width: layout.stageWidth, height: viewportHeight },
  });

  /** The page at `y` of the window, with the window at `scrollY`. */
  const pageAtWindow = useCallback(
    (scrollY: number, y: number): number =>
      pageIndexAt(layoutRef.current, scrollY + y - scrollMarginRef.current),
    [],
  );

  const updateReady = useCallback((): void => {
    const ready = settledRef.current.has(pageAtWindow(window.scrollY, getViewportHeight() / 2));
    if (ready === readyRef.current) return;
    readyRef.current = ready;
    onReadyChangeRef.current?.(ready);
  }, [pageAtWindow]);

  /** Where the last page ends, in the document: the end card comes after it. */
  const getStripBottom = useCallback(
    (): number =>
      Math.min(getDocumentHeight(), scrollMarginRef.current + layoutRef.current.totalHeight),
    [],
  );

  /**
   * Reading brought the window to `scrollY`, `movement` px down (negative: up). `documentHeight` is
   * where that reading ends: the automatic scroll gives the bottom of the last page (`toStripEnd`).
   *
   * The last page marks the file as read, so reading does not report it before it arrived (loaded
   * or failed): the page before it is reported, and `handleSettled` owes it. One already reported
   * stays. Once it arrived, the end of the document stands for it only for a movement down.
   */
  const report = useCallback(
    (
      scrollY: number,
      height: number,
      documentHeight: number,
      movement: number,
      toStripEnd = false,
    ): void => {
      if (total <= 0) return;
      const last = total - 1;
      const { offsets, heights } = layoutRef.current;
      const index = pageAtWindow(scrollY, height / 2);
      const start = scrollMarginRef.current + (offsets[index] ?? 0);
      const alreadyLast = lastReportedPageRef.current === last;
      const lastArrived = settledRef.current.has(last);
      let page = resolveCurrentPageIndex({
        items: [{ index, start, end: start + (heights[index] ?? 0) }],
        total,
        scrollY,
        viewportHeight: height,
        // A document of no height has no end: only the middle of the window is left.
        documentHeight: alreadyLast || (lastArrived && movement > 0) ? documentHeight : 0,
      });

      const held = !lastArrived && !alreadyLast;
      const atEnd = isAtDocumentEnd(scrollY, height, documentHeight);
      // Owed to a reading that moved onto the last page or down to the end, for as long as it
      // stays on either.
      if (!held || (index !== last && (!atEnd || movement < 0))) arrivedRef.current = null;
      else if ((index === last && movement !== 0) || (atEnd && movement > 0)) {
        arrivedRef.current = toStripEnd ? 'strip' : 'document';
      }
      if (held && page === last) page = last - 1;
      // The automatic scroll rests with the end card still below: going on into it, a short last
      // page may never reach the middle of the window, and stays the page.
      if (alreadyLast && movement > 0 && scrollY + height >= getStripBottom()) page = last;

      if (page >= 0 && page !== lastReportedPageRef.current) {
        lastReportedPageRef.current = page;
        onPageChangeRef.current(page);
      }
    },
    [getStripBottom, pageAtWindow, total],
  );

  /** Whether the window is where the last page is: its middle on it, or at the end it goes to. */
  const isOnLastPage = useCallback(
    (end: 'document' | 'strip'): boolean => {
      const height = getViewportHeight();
      const bottom = end === 'strip' ? getStripBottom() : getDocumentHeight();
      return (
        pageAtWindow(window.scrollY, height / 2) === total - 1 ||
        isAtDocumentEnd(window.scrollY, height, bottom)
      );
    },
    [getStripBottom, pageAtWindow, total],
  );

  /** Makes the anchor the point at the middle of the window, `scrollY` being where the page is. */
  const captureAnchor = useCallback((scrollY: number, height: number): void => {
    const y = scrollY + height / 2 - scrollMarginRef.current;
    anchorRef.current = { ...anchorAt(layoutRef.current, y), y: null };
  }, []);

  /** Keeps the sideways point, unless the person moved away from where the code left the strip. */
  const captureSide = useCallback((pageIndex: number, x: number | null): void => {
    const column = columnRef.current;
    if (!column) return;
    const { widths, stageWidth, columnWidth } = layoutRef.current;
    const left = column.scrollLeft;
    const width = widths[pageIndex] ?? 0;
    const pageLeft = (Math.max(stageWidth, columnWidth) - width) / 2;
    const fraction = width > 0 ? (left + (x ?? stageWidth / 2) - pageLeft) / width : 0.5;
    sideRef.current = { pageIndex, fraction, x };
    lastCodeXRef.current = left;
  }, []);

  const applySide = useCallback((): void => {
    const column = columnRef.current;
    const side = sideRef.current;
    if (!column || !side) return;
    const { widths, stageWidth, columnWidth } = layoutRef.current;
    const range = columnWidth - stageWidth;
    let left = 0;
    if (range > 0) {
      const width = widths[side.pageIndex] ?? 0;
      const x = side.x ?? stageWidth / 2;
      left = (columnWidth - width) / 2 + side.fraction * width - x;
      left = Math.min(range, Math.max(0, left));
    }
    column.scrollLeft = left;
    lastCodeXRef.current = column.scrollLeft;
  }, []);

  const codeScrollTo = useCallback((targetY: number): void => {
    window.scrollTo({ top: Math.max(0, targetY), behavior: 'instant' as ScrollBehavior });
    lastCodeScrollYRef.current = window.scrollY;
    prevScrollYRef.current = window.scrollY;
    prevDocHeightRef.current = getDocumentHeight();
  }, []);

  /**
   * A correction or a jump: the pages for the new place are drawn at once. The virtualizer then
   * takes the scroll event for an echo, so a scroll it is not told to draw here (reading) must not
   * go through this.
   */
  const placeAt = useCallback(
    (targetY: number): void => {
      codeScrollTo(targetY);
      syncVirtualizerScrollOffset(virtualizer, window.scrollY);
      setJumps((count) => count + 1);
    },
    [codeScrollTo, virtualizer],
  );

  /** Puts the held point (or the pinned page) back where it belongs. A correction, not reading. */
  const applyCodePosition = useCallback((): void => {
    if (total <= 0) return;
    applySide();
    const current = layoutRef.current;
    const margin = scrollMarginRef.current;
    const held = holdingAnchorRef.current ? anchorRef.current : null;
    let target: number;
    if (held !== null) {
      target = margin + offsetForAnchor(current, held) - (held.y ?? getViewportHeight() / 2);
    } else if (pinnedPageRef.current !== null) {
      target = margin + (current.offsets[clampPageIndex(pinnedPageRef.current, total)] ?? 0);
    } else {
      return;
    }
    // Already there: writing would only stop a momentum scroll.
    if (Math.abs(Math.max(0, target) - window.scrollY) < 0.5) {
      // Still where the person left it: it is not the code's, and their next pixel must count.
      const persons =
        lastCodeScrollYRef.current === null && window.scrollY === prevScrollYRef.current;
      if (!persons) lastCodeScrollYRef.current = window.scrollY;
      prevScrollYRef.current = window.scrollY;
      prevDocHeightRef.current = getDocumentHeight();
      // The browser may have got there by itself (a shorter document), before its scroll event.
      if (virtualizer.scrollOffset !== window.scrollY) {
        syncVirtualizerScrollOffset(virtualizer, window.scrollY);
        setJumps((count) => count + 1);
      }
      return;
    }
    placeAt(target);
  }, [applySide, placeAt, total, virtualizer]);

  /**
   * Prepares the anchor right before the pages move. A scroll of the person whose frame has not run
   * yet is reported first; returns whether there was one.
   */
  const renewAnchor = useCallback((): boolean => {
    const codeY = lastCodeScrollYRef.current;
    const scrollY = window.scrollY;
    const previousHeight = prevViewportHeightRef.current;
    const leftCodePosition = codeY === null || Math.abs(scrollY - codeY) > 2;
    const unseenScroll = leftCodePosition && scrollY !== prevScrollYRef.current;
    const documentHeight = getDocumentHeight();
    // Up, and yet at the end: the browser pushed the scroll there because the document got shorter
    // or the window taller, even right after a scroll of the person.
    const clamped =
      unseenScroll &&
      scrollY < prevScrollYRef.current &&
      scrollY + getViewportHeight() >= documentHeight - BOTTOM_SCROLL_EPSILON_PX;
    const scrolledByPerson = unseenScroll && !clamped && isUserScrollActive();
    if (anchorRef.current !== null) {
      if (holdingAnchorRef.current && !scrolledByPerson) return false;
      // A late image already moved the pages: the last place the person was seen at is still good.
      if (clamped && documentHeight < prevDocHeightRef.current) return false;
    }

    captureAnchor(clamped ? prevScrollYRef.current : scrollY, previousHeight);
    if (!scrolledByPerson) return false;

    // The scroll waiting for its frame will look like one of ours after this: report it now.
    // At the end only when it was the end before the change too.
    const movement = scrollY - prevScrollYRef.current;
    report(scrollY, previousHeight, Math.max(prevDocHeightRef.current, documentHeight), movement);
    // Seen: from here on it is where the person left the window.
    prevScrollYRef.current = scrollY;
    lastCodeScrollYRef.current = null;
    return true;
  }, [captureAnchor, isUserScrollActive, report]);

  /** Forgets the point under the pointer: from here on the middle of the window is what counts. */
  const dropGesture = useCallback((): void => {
    gestureRef.current = null;
    sideRef.current = null;
    if (anchorRef.current !== null && anchorRef.current.y !== null) {
      anchorRef.current = null;
      holdingAnchorRef.current = false;
    }
  }, []);

  /**
   * The one path of every correction (width, fit, column, gap, zoom, crop, a late image): capture,
   * size the pages again, put the place back, all before React paints. Never reports a page on its
   * own. `page` = one image arrived, which keeps a pinned page pinned.
   */
  const commitLayout = useCallback(
    (cause: 'layout' | 'page', stageWidth: number): boolean => {
      const previous = layoutRef.current;
      const next = computeStripLayout(total, knownRef.current, stageWidth, optionsRef.current);
      const sizesChanged = !sameSizes(previous, next);
      if (!sizesChanged && previous.stageWidth === next.stageWidth) return false;

      const live = didInitialScrollRef.current && total > 0;
      if (live) {
        const gesture = gestureRef.current;
        if (gesture !== null) {
          const current =
            zoomGestures.isPinching() || performance.now() - gesture.at < GESTURE_IDLE_MS;
          const fromElsewhere = cause === 'layout' && optionsRef.current.zoom !== gesture.zoom;
          if (!current || fromElsewhere) dropGesture();
        }
        const column = columnRef.current;
        if (
          column &&
          (sideRef.current === null || Math.abs(column.scrollLeft - lastCodeXRef.current) > 1)
        ) {
          captureSide(pageAtWindow(window.scrollY, getViewportHeight() / 2), null);
        }
        if (sizesChanged) {
          const scrolled = renewAnchor();
          if (cause === 'layout' || scrolled) pinnedPageRef.current = null;
          holdingAnchorRef.current = pinnedPageRef.current === null;
          suppressHeightClampRef.current = false;
        }
      }

      layoutRef.current = next;
      virtualizer.measure();
      // Before the scroll: with the old size of the list the browser would stop the scroll short,
      // and the pages on screen would be unmounted and reloaded.
      if (listRef.current) {
        listRef.current.style.height = `${next.totalHeight}px`;
        listRef.current.style.width = `${next.columnWidth}px`;
      }
      if (live) applyCodePosition();
      // A new option or window took the reading away from the last page. A size that arrives says
      // nothing yet, with the last one still to come: `handleSettled` decides with its real height.
      if (cause === 'layout' && arrivedRef.current && !isOnLastPage(arrivedRef.current)) {
        arrivedRef.current = null;
      }
      setLayout(next);
      updateReady();
      return sizesChanged;
    },
    [
      applyCodePosition,
      captureSide,
      dropGesture,
      isOnLastPage,
      pageAtWindow,
      renewAnchor,
      total,
      updateReady,
      virtualizer,
      zoomGestures,
    ],
  );

  const commitLayoutRef = useRef(commitLayout);
  useLayoutEffect(() => {
    commitLayoutRef.current = commitLayout;
  }, [commitLayout]);

  const handleMeasured = useCallback(
    (pageIndex: number, natural: Size, crop: CropRect | null): void => {
      const previous = knownRef.current.get(pageIndex);
      // A page shown again reports before its crop is found again: keep the one already known.
      const next: KnownPage = { natural, crop: crop ?? previous?.crop ?? null };
      if (
        previous &&
        previous.natural.width === natural.width &&
        previous.natural.height === natural.height &&
        sameCrop(previous.crop, next.crop)
      ) {
        return;
      }
      knownRef.current.set(pageIndex, next);
      commitLayoutRef.current('page', layoutRef.current.stageWidth);
    },
    [],
  );

  const handleSettled = useCallback(
    (pageIndex: number, settled: boolean): void => {
      if (settled) settledRef.current.add(pageIndex);
      else settledRef.current.delete(pageIndex);
      updateReady();

      // The last page reached a reading that was waiting for it. Its size is already applied.
      const end = arrivedRef.current;
      if (!settled || pageIndex !== total - 1 || end === null) return;
      arrivedRef.current = null;
      if (isOnLastPage(end)) {
        const toStripEnd = end === 'strip';
        const bottom = toStripEnd ? getStripBottom() : getDocumentHeight();
        report(window.scrollY, getViewportHeight(), bottom, 1, toStripEnd);
      }
    },
    [getStripBottom, isOnLastPage, report, total, updateReady],
  );

  const measureLayout = useCallback(
    (reanchor = true): void => {
      const nextViewportHeight = getViewportHeight();
      const heightChanged = nextViewportHeight !== prevViewportHeightRef.current;
      const moved = commitLayout('layout', readStageWidth(columnRef.current, stageRef.current));

      if (heightChanged) {
        prevViewportHeightRef.current = nextViewportHeight;
        // Height-only changes (e.g. mobile address bar) NEVER scroll or fight the user.
        // When the person is not actively scrolling, suppress any browser clamp report.
        if (!moved && reanchor && !isUserScrollActive()) {
          suppressHeightClampRef.current = true;
          lastCodeScrollYRef.current = window.scrollY;
        }
        // The page stays still, so the middle of the window is now another point of it.
        if (!moved && holdingAnchorRef.current) {
          captureAnchor(window.scrollY, nextViewportHeight);
        }
        setViewportHeight(nextViewportHeight);
      }

      if (listRef.current && listRef.current.getBoundingClientRect().width > 0) {
        const nextScrollMargin = measureDocumentTop(listRef.current);
        scrollMarginRef.current = nextScrollMargin;
        setScrollMargin(nextScrollMargin);
      }
    },
    [captureAnchor, commitLayout, isUserScrollActive],
  );

  useLayoutEffect(() => {
    if (prevSourceRef.current === source) return;
    prevSourceRef.current = source;
    knownRef.current.clear();
    anchorRef.current = null;
    holdingAnchorRef.current = false;
    pinnedPageRef.current = null;
    sideRef.current = null;
    gestureRef.current = null;
    readingRef.current = null;
    arrivedRef.current = null;
  }, [source]);

  useLayoutEffect(() => {
    // The very first measurement only corrects the initial estimate: nothing to re-anchor yet.
    measureLayout(layoutMountedRef.current);
    layoutMountedRef.current = true;
  }, [fit, stripWidth, stretch, gap, cropBorders, zoom, drawerWidth, source, measureLayout]);

  useLayoutEffect(() => {
    const stageNode = stageRef.current;
    const columnNode = columnRef.current;
    const listNode = listRef.current;

    // Outside of React's own cycle: the pages must move in the same frame as the scroll.
    const remeasure = (): void => flushSync(() => measureLayout(true));
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(remeasure);
      if (stageNode) observer.observe(stageNode);
      if (columnNode) observer.observe(columnNode);
      if (listNode) observer.observe(listNode);
    }

    window.addEventListener('resize', remeasure, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', remeasure);
    };
  }, [measureLayout]);

  // Re-apply the held anchor or pinned page once React has drawn the new sizes.
  // Never runs on viewportHeight alone.
  useLayoutEffect(() => {
    if (!didInitialScrollRef.current || total <= 0) return;
    if (holdingAnchorRef.current || pinnedPageRef.current !== null) {
      applyCodePosition();
    }
  }, [layout, scrollMargin, total, applyCodePosition]);

  useLayoutEffect(() => {
    if (didInitialScrollRef.current || total <= 0) return;
    const clamped = clampPageIndex(initialPageIndex, total);
    lastReportedPageRef.current = clamped;
    didInitialScrollRef.current = true;
    pinnedPageRef.current = clamped;
    const target = scrollMarginRef.current + (layoutRef.current.offsets[clamped] ?? 0);
    if (target !== window.scrollY) {
      placeAt(target);
    } else {
      prevScrollYRef.current = window.scrollY;
      prevDocHeightRef.current = getDocumentHeight();
    }
    updateReady();
  }, [initialPageIndex, total, placeAt, updateReady]);

  const cancelStep = useCallback((): void => {
    if (stepRef.current === null) return;
    window.cancelAnimationFrame(stepRef.current.frame);
    stepRef.current = null;
  }, []);

  useEffect(() => cancelStep, [cancelStep]);

  /** The person is reading on: nothing is pinned or held anymore. */
  const releaseHold = useCallback((): void => {
    pinnedPageRef.current = null;
    holdingAnchorRef.current = false;
    suppressHeightClampRef.current = false;
    gestureRef.current = null;
  }, []);

  /**
   * A scroll made by our code that is reading (step, automatic scroll, drag): it releases the pinned
   * page and the held anchor, and reports from the position it produced, also below the 2 px that
   * mean "still where the code left it". What it answers is the contract of `autoScrollBy`.
   * `automatic`: it ends with the last page, never going down into the end card.
   */
  const readingScrollBy = useCallback(
    (pixels: number, automatic = false): boolean => {
      if (total <= 0 || !didInitialScrollRef.current) return false;
      // A frame of the automatic scroll with no whole pixel yet: it says nothing about the end.
      if (pixels === 0) return true;
      const height = getViewportHeight();
      // Only going down: a way up from the end card must not jump to the last page first.
      const toStripEnd = automatic && pixels > 0;
      const readingBottom = (): number => (toStripEnd ? getStripBottom() : getDocumentHeight());
      const end = Math.max(0, readingBottom() - height);
      const before = window.scrollY;
      const own = readingRef.current;
      const from = own !== null && Math.abs(before - own.seen) <= 0.5 ? own.wanted : before;
      if (pixels < 0 && from <= 0) return false;
      if (pixels > 0 && from >= end - 0.5) {
        // Asking to go further down at the end is reading the last page: a late image may have
        // brought the end here by itself. A strip that cannot scroll is only marked by the end card.
        if (end <= 0) return false;
        // A page still behind its placeholder has not been seen: reading is owed it, and the
        // caller asks again. The pinned page stays, which keeps the window at the end.
        if (!settledRef.current.has(total - 1)) {
          report(before, height, readingBottom(), pixels, toStripEnd);
          return true;
        }
        releaseHold();
        lastCodeScrollYRef.current = before;
        prevScrollYRef.current = before;
        prevDocHeightRef.current = getDocumentHeight();
        captureAnchor(before, height);
        report(before, height, readingBottom(), pixels, toStripEnd);
        return false;
      }

      releaseHold();
      const wanted = Math.min(end, Math.max(0, from + pixels));
      codeScrollTo(wanted);
      const scrollY = window.scrollY;
      readingRef.current = { wanted, seen: scrollY };
      // Our own movement does not turn a tap into a scroll.
      const origin = pointerOriginRef.current;
      if (origin) {
        pointerOriginRef.current = { ...origin, scrollY: origin.scrollY + scrollY - before };
      }
      captureAnchor(scrollY, height);
      report(scrollY, height, readingBottom(), pixels, toStripEnd);
      updateReady();
      return true;
    },
    [captureAnchor, codeScrollTo, getStripBottom, releaseHold, report, total, updateReady],
  );

  const stepScroll = useCallback(
    (direction: 1 | -1, held = false, automatic = false): void => {
      const { scrollStep: percent, scrollStyle: style } = stepOptionsRef.current;
      const running = stepRef.current;
      const pending = running ? running.total - running.moved : 0;
      cancelStep();
      const distance = pending + direction * Math.round((getViewportHeight() * percent) / 100);
      if (held || style === 'instant') {
        readingScrollBy(distance, automatic);
        return;
      }

      const animation: StepAnimation = {
        total: distance,
        start: performance.now(),
        moved: 0,
        frame: 0,
      };
      // Adds what is left to wherever the strip is, so a correction in the middle is kept.
      const tick = (): void => {
        const progress = Math.min(1, (performance.now() - animation.start) / STEP_ANIMATION_MS);
        const reached = animation.total * (1 - (1 - progress) ** 2);
        const delta = reached - animation.moved;
        animation.moved = reached;
        const moving = delta === 0 || readingScrollBy(delta, automatic);
        if (!moving || progress >= 1) {
          stepRef.current = null;
          return;
        }
        animation.frame = window.requestAnimationFrame(tick);
      };
      stepRef.current = animation;
      animation.frame = window.requestAnimationFrame(tick);
    },
    [cancelStep, readingScrollBy],
  );

  const scrollToPage = useCallback(
    (pageIndex: number) => {
      if (total <= 0) return;
      const clamped = clampPageIndex(pageIndex, total);
      cancelStep();
      holdingAnchorRef.current = false;
      suppressHeightClampRef.current = false;
      userScrollActiveUntilRef.current = Number.NEGATIVE_INFINITY;
      pinnedPageRef.current = clamped;
      anchorRef.current = null;
      gestureRef.current = null;
      readingRef.current = null;
      arrivedRef.current = null;

      if (clamped !== lastReportedPageRef.current) {
        lastReportedPageRef.current = clamped;
        onPageChangeRef.current(clamped);
      }

      placeAt(scrollMarginRef.current + (layoutRef.current.offsets[clamped] ?? 0));
      updateReady();
    },
    [cancelStep, placeAt, total, updateReady],
  );

  const isAtAutoScrollEnd = useCallback(
    (): boolean =>
      window.scrollY + getViewportHeight() >= getStripBottom() - BOTTOM_SCROLL_EPSILON_PX,
    [getStripBottom],
  );

  useImperativeHandle(
    ref,
    () => ({
      scrollToPage,
      scrollStep: stepScroll,
      autoScrollStep: () => stepScroll(1, false, true),
      autoScrollBy: (pixels) => readingScrollBy(pixels, true),
      isAtAutoScrollEnd,
      // Pages that all fit leave nothing to read, reported or not.
      isAutoScrollDone: () =>
        isAtAutoScrollEnd() &&
        (getStripBottom() <= getViewportHeight() + BOTTOM_SCROLL_EPSILON_PX ||
          lastReportedPageRef.current === total - 1),
    }),
    [scrollToPage, stepScroll, readingScrollBy, isAtAutoScrollEnd, getStripBottom, total],
  );

  /** Ctrl + wheel and the pinch: the point under the pointer or the fingers is the one that stays. */
  const handleZoom = useCallback(
    (next: number, point: Point): void => {
      const column = columnRef.current;
      const now = performance.now();
      const pinch = zoomGestures.isPinching();
      const last = gestureRef.current;
      const continues =
        last !== null &&
        !last.ended &&
        last.pinch === pinch &&
        anchorRef.current !== null &&
        anchorRef.current.y !== null &&
        (pinch ||
          (now - last.at < GESTURE_IDLE_MS &&
            Math.hypot(point.x - last.point.x, point.y - last.point.y) < GESTURE_MOVE_PX));

      if (column && didInitialScrollRef.current && total > 0) {
        cancelStep();
        const x = point.x - column.getBoundingClientRect().left;
        const held = anchorRef.current;
        if (continues && held !== null) {
          anchorRef.current = { ...held, y: point.y };
          if (sideRef.current) sideRef.current = { ...sideRef.current, x };
        } else {
          renewAnchor();
          const y = window.scrollY + point.y - scrollMarginRef.current;
          anchorRef.current = { ...anchorAt(layoutRef.current, y), y: point.y };
          captureSide(anchorRef.current.pageIndex, x);
        }
        holdingAnchorRef.current = true;
        pinnedPageRef.current = null;
        suppressHeightClampRef.current = false;
      }
      gestureRef.current = { zoom: next, at: now, point, pinch, ended: false };
      onZoomChangeRef.current(next);
    },
    [cancelStep, captureSide, renewAnchor, total, zoomGestures],
  );

  useLayoutEffect(() => {
    handleZoomRef.current = handleZoom;
  }, [handleZoom]);

  const skipPage = useCallback(
    (pageIndex: number) => {
      if (pageIndex + 1 < total) scrollToPage(pageIndex + 1);
      else endCardRef.current?.scrollIntoView?.({ block: 'start' });
    },
    [total, scrollToPage],
  );

  useEffect(() => {
    let rafId: number | null = null;

    function isCodeScroll(): boolean {
      const codeY = lastCodeScrollYRef.current;
      return codeY !== null && Math.abs(window.scrollY - codeY) <= 2;
    }

    // Intents only open the active window; they NEVER release `pinnedPageRef`, `holdingAnchorRef`,
    // `suppressHeightClampRef` or `lastCodeScrollYRef`. Only a real scroll away from `codeY` does.
    function openUserScrollWindow(): void {
      userScrollActiveUntilRef.current = performance.now() + USER_SCROLL_ACTIVE_MS;
    }

    /** A scroll by hand: it takes over from a step still moving. */
    function takeOver(): void {
      cancelStep();
      onUserScrollRef.current?.();
    }

    function onWheel(event: WheelEvent): void {
      if (event.ctrlKey || event.metaKey || isNonPageScrollTarget(event.target)) return;
      openUserScrollWindow();
      if (event.deltaX !== 0 || event.deltaY !== 0) takeOver();
    }

    function onTouchStart(event: TouchEvent): void {
      const touch = event.touches[0];
      if (!touch) return;
      // A `touchstart` alone, a tap, or a touch starting on reader controls opens nothing.
      touchStartRef.current = {
        x: touch.clientX,
        y: touch.clientY,
        ignored: isNonPageScrollTarget(event.target),
      };
    }

    function onTouchMove(event: TouchEvent): void {
      const start = touchStartRef.current;
      const touch = event.touches[0];
      if (!touch || !start || start.ignored || isNonPageScrollTarget(event.target)) return;
      if (zoomGestures.isPinching()) return;
      if (!touchActiveRef.current) {
        const distance = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
        if (distance < TAP_MOVEMENT_THRESHOLD_PX) return;
        takeOver();
      }
      touchActiveRef.current = true;
      openUserScrollWindow();
    }

    function onTouchEnd(event: Event): void {
      touchStartRef.current = null;
      const touches = (event as Partial<TouchEvent>).touches;
      if (gestureRef.current?.pinch && !touches?.length) gestureRef.current.ended = true;
      if (!touchActiveRef.current) return;
      touchActiveRef.current = false;
      // Keep reporting through post-touch momentum scrolling.
      openUserScrollWindow();
    }

    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isNonPageScrollTarget(event.target) || isTextEntry(event.target)) return;
      if (document.querySelector('[role="dialog"], dialog[open]') !== null) return;
      if (SCROLL_KEYS.has(event.key)) {
        openUserScrollWindow();
      }
    }

    function onPointerDown(event: PointerEvent): void {
      if (isNonPageScrollTarget(event.target)) return;
      const onScrollbar =
        event.clientX >= document.documentElement.clientWidth ||
        event.clientY >= document.documentElement.clientHeight;
      if (onScrollbar || event.button === 1) {
        if (onScrollbar) scrollbarDragRef.current = true;
        openUserScrollWindow();
        takeOver();
      }
    }

    function onPointerEnd(): void {
      if (!scrollbarDragRef.current) return;
      scrollbarDragRef.current = false;
      openUserScrollWindow();
    }

    /** `measure`: whether a change of width found on the way may still be applied. */
    function evaluateCurrentPage(measure: boolean): void {
      rafId = null;
      if (!didInitialScrollRef.current || total <= 0) return;

      // Even inside a user scroll window, a scroll still where the code left it changes nothing.
      if (isCodeScroll()) return;

      const activeUser = isUserScrollActive();
      const currentWidth = readStageWidth(columnRef.current, stageRef.current);
      const currentViewportHeight = getViewportHeight();
      const documentHeight = getDocumentHeight();
      const atDocumentEnd =
        documentHeight > currentViewportHeight &&
        window.scrollY + currentViewportHeight >= documentHeight - BOTTOM_SCROLL_EPSILON_PX;

      if (
        prevDocHeightRef.current > 0 &&
        documentHeight < prevDocHeightRef.current &&
        atDocumentEnd &&
        (!activeUser || window.scrollY <= prevScrollYRef.current)
      ) {
        // A late image shrank the document and pushed scroll to the end: never mark as read.
        prevDocHeightRef.current = documentHeight;
        prevScrollYRef.current = window.scrollY;
        lastCodeScrollYRef.current = window.scrollY;
        return;
      }

      if (!activeUser) {
        if (currentWidth !== layoutRef.current.stageWidth) {
          if (measure) flushSync(() => measureLayout(true));
          return;
        }
        if (currentViewportHeight !== prevViewportHeightRef.current) {
          prevViewportHeightRef.current = currentViewportHeight;
          suppressHeightClampRef.current = true;
          lastCodeScrollYRef.current = window.scrollY;
          prevScrollYRef.current = window.scrollY;
          if (holdingAnchorRef.current) captureAnchor(window.scrollY, currentViewportHeight);
          setViewportHeight(currentViewportHeight);
          return;
        }
        if (suppressHeightClampRef.current) {
          suppressHeightClampRef.current = false;
          return;
        }
        if (prevDocHeightRef.current > 0 && documentHeight !== prevDocHeightRef.current) {
          if (pinnedPageRef.current !== null) {
            prevDocHeightRef.current = documentHeight;
            applyCodePosition();
            return;
          }
          if (atDocumentEnd) {
            prevDocHeightRef.current = documentHeight;
            prevScrollYRef.current = window.scrollY;
            lastCodeScrollYRef.current = window.scrollY;
            return;
          }
        }
      } else {
        // Extend the active window while momentum or autoscroll is still moving.
        openUserScrollWindow();
      }

      pinnedPageRef.current = null;
      holdingAnchorRef.current = false;
      suppressHeightClampRef.current = false;
      lastCodeScrollYRef.current = null;
      const movement = window.scrollY - prevScrollYRef.current;
      prevScrollYRef.current = window.scrollY;
      prevDocHeightRef.current = documentHeight;
      captureAnchor(window.scrollY, currentViewportHeight);
      report(window.scrollY, currentViewportHeight, documentHeight, movement);
    }

    function flushPendingScroll(measure: boolean): void {
      if (rafId === null) return;
      window.cancelAnimationFrame(rafId);
      evaluateCurrentPage(measure);
    }
    flushScrollRef.current = flushPendingScroll;

    const flushOnPageHide = (): void => flushPendingScroll(true);
    const flushOnHidden = (): void => {
      if (document.visibilityState === 'hidden') flushPendingScroll(true);
    };

    function handleScroll(): void {
      const own = readingRef.current;
      const ours = own !== null && Math.abs(window.scrollY - own.seen) <= 0.5;
      if (pointerOriginRef.current !== null && !ours) {
        scrolledDuringGestureRef.current = true;
      }
      updateReady();
      if (isCodeScroll()) return;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => evaluateCurrentPage(true));
    }

    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });
    // Capture: before the listeners that write the progress, which are not.
    window.addEventListener('pagehide', flushOnPageHide, true);
    window.addEventListener('visibilitychange', flushOnHidden, true);
    return () => {
      window.removeEventListener('pagehide', flushOnPageHide, true);
      window.removeEventListener('visibilitychange', flushOnHidden, true);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('scroll', handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    applyCodePosition,
    cancelStep,
    captureAnchor,
    isUserScrollActive,
    measureLayout,
    report,
    total,
    updateReady,
    zoomGestures,
  ]);

  // A layout effect: it runs before the pages leave the document, and before the reader's effects
  // that write the progress are cleaned up.
  useLayoutEffect(() => () => flushScrollRef.current(false), []);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const button = event.button ?? 0;
    if (button !== 0) return;

    const pointerId = event.pointerId ?? 0;
    activePointersRef.current.add(pointerId);

    if (activePointersRef.current.size > 1 || isInteractiveTarget(event.target)) {
      pointerOriginRef.current = null;
      dragRef.current = null;
      return;
    }

    scrolledDuringGestureRef.current = false;
    pointerOriginRef.current = {
      pointerId,
      x: event.clientX ?? 0,
      y: event.clientY ?? 0,
      scrollY: window.scrollY,
    };
    // A mouse drags a strip wider than the stage; a finger scrolls it by itself.
    const { columnWidth, stageWidth } = layoutRef.current;
    dragRef.current =
      event.pointerType === 'mouse' &&
      columnWidth > stageWidth &&
      columnRef.current?.contains(event.target as Node)
        ? {
            pointerId,
            x: event.clientX,
            y: event.clientY,
            active: false,
            left: columnRef.current.scrollLeft,
            seen: columnRef.current.scrollLeft,
          }
        : null;
  }, []);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      const column = columnRef.current;
      if (!drag || !column || drag.pointerId !== (event.pointerId ?? 0)) return;
      // Released outside of the window.
      if (event.buttons === 0) {
        dragRef.current = null;
        return;
      }
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!drag.active) {
        if (Math.hypot(dx, dy) < TAP_MOVEMENT_THRESHOLD_PX) return;
        drag.active = true;
        scrolledDuringGestureRef.current = true;
        column.setPointerCapture?.(drag.pointerId);
        cancelStep();
        onUserScrollRef.current?.();
      }
      drag.x = event.clientX;
      drag.y = event.clientY;
      // As in the vertical scroll: the browser may round what it stores, so keep the exact value.
      const from = Math.abs(column.scrollLeft - drag.seen) <= 0.5 ? drag.left : column.scrollLeft;
      column.scrollLeft = from - dx;
      drag.seen = column.scrollLeft;
      drag.left = Math.abs(drag.seen - (from - dx)) <= 1 ? from - dx : drag.seen;
      if (dy !== 0) readingScrollBy(-dy);
    },
    [cancelStep, readingScrollBy],
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const pointerId = event.pointerId ?? 0;
      activePointersRef.current.delete(pointerId);
      dragRef.current = null;

      const origin = pointerOriginRef.current;
      pointerOriginRef.current = null;
      if (!origin || origin.pointerId !== pointerId) return;
      if (isInteractiveTarget(event.target) || zoomGestures.isPinching()) return;

      if (
        isTapGesture(
          origin,
          event.clientX ?? 0,
          event.clientY ?? 0,
          window.scrollY,
          scrolledDuringGestureRef.current,
        )
      ) {
        onToggleHudRef.current();
      }
    },
    [zoomGestures],
  );

  const handlePointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointerId = event.pointerId ?? 0;
    activePointersRef.current.delete(pointerId);
    pointerOriginRef.current = null;
    dragRef.current = null;
    scrolledDuringGestureRef.current = false;
  }, []);

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <div
        ref={columnRef}
        className={styles.column}
        data-pannable={layout.columnWidth > layout.stageWidth}
      >
        <div
          ref={listRef}
          className={styles.list}
          style={{ width: `${layout.columnWidth}px`, height: `${layout.totalHeight}px` }}
        >
          {virtualizer.getVirtualItems().map(({ index }) => {
            const width = layout.widths[index] ?? 0;
            return (
              <LongStripPage
                key={index}
                source={source}
                pageIndex={index}
                total={total}
                left={(layout.columnWidth - width) / 2}
                offsetY={layout.offsets[index] ?? 0}
                width={width}
                height={layout.heights[index] ?? 0}
                crop={layout.crops[index] ?? null}
                cropBorders={cropBorders}
                filter={filter}
                onMeasured={handleMeasured}
                onSettled={handleSettled}
                onSkip={skipPage}
              />
            );
          })}
        </div>
      </div>
      {endCard ? (
        <div ref={endCardRef} className={styles.endCard}>
          {endCard}
        </div>
      ) : null}
    </div>
  );
}
