import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement, ReactNode, Ref } from 'react';
import { useWindowVirtualizer, windowScroll } from '@tanstack/react-virtual';
import { LOADING_LABELS, READER_LABELS } from '../../../constants/labels';
import { Skeleton, useDelayedLoading } from '../../../ui';
import { PageFailed } from '../reader-error';
import { useReaderSettled } from '../reader-shell';
import {
  BOTTOM_SCROLL_EPSILON_PX,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  LONG_STRIP_MAX_WIDTH,
  TAP_MOVEMENT_THRESHOLD_PX,
  captureViewportAnchor,
  clampPageIndex,
  computeColumnWidth,
  computeOverscanCount,
  estimateDefaultPageHeight,
  getEstimatedPageHeight,
  isInteractiveTarget,
  isTapGesture,
  measureDocumentTop,
  readElementHeight,
  recordMeasuredHeight,
  resolveCurrentPageIndex,
  scrollYForViewportAnchor,
  syncHeightMapForWidth,
} from './long-strip-metrics';
import type { PageSpan, PointerOrigin, ViewportAnchor } from './long-strip-metrics';
import { usePageImage } from './use-page-image';
import type { LongStripHandle, PageSource, ReaderFit } from './types';
import styles from './long-strip-view.module.css';

export interface LongStripViewProps {
  source: PageSource;
  total: number;
  initialPageIndex: number;
  fit: ReaderFit;
  /** Width of the desktop drawer currently open (0 when closed); triggers synchronous re-anchoring. */
  drawerWidth?: number;
  onPageChange(pageIndex: number): void;
  onToggleHud(): void;
  endCard: ReactNode;
  ref?: Ref<LongStripHandle>;
}

const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ']);
/** Window during which momentum/autoscroll events after user input still count as active scroll. */
const USER_SCROLL_ACTIVE_MS = 300;
const NON_PAGE_SCROLL_SELECTOR =
  '[role="dialog"], dialog, [data-reader-chrome], [role="toolbar"], [role="slider"]';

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

function readColumnWidth(
  columnNode: HTMLElement | null,
  stageNode: HTMLElement | null,
  fit: ReaderFit,
): number {
  if (columnNode && columnNode.clientWidth > 0) {
    return columnNode.clientWidth;
  }
  if (stageNode && stageNode.clientWidth > 0) {
    return computeColumnWidth(stageNode.clientWidth, fit);
  }
  return computeColumnWidth(getFallbackWidth(), fit);
}

interface LongStripPageItemProps {
  source: PageSource;
  pageIndex: number;
  total: number;
  estimatedHeight: number;
  offsetY: number;
  measureElement: (node: HTMLDivElement | null) => void;
  onSkip(pageIndex: number): void;
}

function LongStripPageItem({
  source,
  pageIndex,
  total,
  estimatedHeight,
  offsetY,
  measureElement,
  onSkip,
}: LongStripPageItemProps): ReactElement {
  const [attempt, setAttempt] = useState(0);
  const { url, failed } = usePageImage(source, pageIndex, true, attempt);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [errorUrl, setErrorUrl] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  const isFailed = failed || (url !== null && errorUrl === url);
  const imageReady = url !== null && !isFailed && loadedUrl === url;
  const placeholder = useDelayedLoading(!imageReady && !isFailed) && !isFailed;
  // The page takes its real height only once the placeholder is allowed to leave.
  const isLoaded = imageReady && !placeholder;
  useReaderSettled(url !== null || isFailed);

  const setWrapperRef = useCallback(
    (node: HTMLDivElement | null) => {
      wrapperRef.current = node;
      measureElement(node);
    },
    [measureElement],
  );

  useLayoutEffect(() => {
    if (isLoaded && wrapperRef.current) {
      measureElement(wrapperRef.current);
    }
  }, [isLoaded, measureElement]);

  return (
    <div
      ref={setWrapperRef}
      data-index={pageIndex}
      data-loaded={isLoaded ? 'true' : 'false'}
      className={styles.pageItem}
      style={{
        transform: `translateY(${offsetY}px)`,
        height: isLoaded ? undefined : `${estimatedHeight}px`,
      }}
      aria-busy={placeholder || undefined}
    >
      {placeholder ? (
        <>
          <span className="visually-hidden">{LOADING_LABELS.page(pageIndex + 1)}</span>
          <Skeleton className={styles.pagePlaceholder} radius={0} />
        </>
      ) : null}
      {isFailed ? (
        <PageFailed
          className={styles.pageFailed}
          pageNumber={pageIndex + 1}
          onRetry={() => setAttempt((current) => current + 1)}
          onSkip={() => onSkip(pageIndex)}
        />
      ) : url !== null ? (
        <img
          src={url}
          alt={READER_LABELS.pageAlt(pageIndex + 1, total)}
          className={isLoaded ? styles.pageImage : styles.pageImagePending}
          decoding="async"
          draggable={false}
          onLoad={() => setLoadedUrl(url)}
          onError={() => setErrorUrl(url)}
        />
      ) : null}
    </div>
  );
}

export function LongStripView({
  source,
  total,
  initialPageIndex,
  fit,
  drawerWidth = 0,
  onPageChange,
  onToggleHud,
  endCard,
  ref,
}: LongStripViewProps): ReactElement {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const columnRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const [columnWidth, setColumnWidth] = useState<number>(() =>
    computeColumnWidth(getFallbackWidth(), fit),
  );
  const [viewportHeight, setViewportHeight] = useState<number>(getViewportHeight);
  const [scrollMargin, setScrollMargin] = useState<number>(0);

  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const columnWidthRef = useRef<number>(columnWidth);
  const prevWidthRef = useRef<number>(columnWidth);
  const prevViewportHeightRef = useRef<number>(viewportHeight);
  const prevDocHeightRef = useRef<number>(0);
  const prevScrollYRef = useRef<number>(0);
  const lastMeasuredWidthRef = useRef<number>(columnWidth);
  const prevSourceRef = useRef<PageSource>(source);
  const didInitialScrollRef = useRef<boolean>(false);
  const layoutMountedRef = useRef<boolean>(false);

  // One rule for who owns the scroll:
  // - `pinnedPageRef`: mount or imperative jump (`scrollToPage`); real image heights re-align the
  //   page's start without reporting any page change until the person scrolls.
  // - `holdingAnchorRef`: column width changed; the user's middle-of-window anchor is held across
  //   re-measurements until the person scrolls. Outside of that an old `anchorRef` is stale: every
  //   new sequence of width changes captures what is on screen at that moment.
  // - `suppressHeightClampRef`: a height-only resize happened while the person was not scrolling,
  //   so a browser clamp at the bottom must not report.
  // - `lastCodeScrollYRef`: exact scrollY landed on by our code / virtualizer.
  const pinnedPageRef = useRef<number | null>(null);
  const anchorRef = useRef<ViewportAnchor | null>(null);
  const holdingAnchorRef = useRef<boolean>(false);
  const suppressHeightClampRef = useRef<boolean>(false);
  const lastCodeScrollYRef = useRef<number | null>(null);
  const reanchorQueuedRef = useRef<boolean>(false);

  // Active person-initiated scroll tracking (wheel, touch drag + momentum, scroll keys, scrollbar
  // drag, middle-click autoscroll) outside controls and panels. Opening this window never clears
  // `pinnedPageRef`, `holdingAnchorRef` or `lastCodeScrollYRef` on its own.
  const touchStartRef = useRef<{ x: number; y: number; ignored: boolean } | null>(null);
  const touchActiveRef = useRef<boolean>(false);
  const scrollbarDragRef = useRef<boolean>(false);
  const userScrollActiveUntilRef = useRef<number>(Number.NEGATIVE_INFINITY);

  const lastReportedPageRef = useRef<number>(clampPageIndex(initialPageIndex, total));
  const onPageChangeRef = useRef(onPageChange);
  const onToggleHudRef = useRef(onToggleHud);
  const pointerOriginRef = useRef<PointerOrigin | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());
  const scrolledDuringGestureRef = useRef<boolean>(false);
  const applyCodePositionRef = useRef<() => void>(() => undefined);

  useLayoutEffect(() => {
    onPageChangeRef.current = onPageChange;
    onToggleHudRef.current = onToggleHud;
  }, [onPageChange, onToggleHud]);

  const isUserScrollActive = useCallback((): boolean => {
    if (touchActiveRef.current || scrollbarDragRef.current) return true;
    return performance.now() <= userScrollActiveUntilRef.current;
  }, []);

  const defaultPageHeight = estimateDefaultPageHeight(Math.min(columnWidth, LONG_STRIP_MAX_WIDTH));
  const overscan = computeOverscanCount(viewportHeight, defaultPageHeight);

  const estimateSize = useCallback(
    (pageIndex: number) =>
      getEstimatedPageHeight(measuredHeightsRef.current, pageIndex, columnWidthRef.current),
    [],
  );

  const scheduleCodePosition = useCallback(() => {
    if (reanchorQueuedRef.current) return;
    reanchorQueuedRef.current = true;
    queueMicrotask(() => {
      reanchorQueuedRef.current = false;
      if (holdingAnchorRef.current || pinnedPageRef.current !== null) {
        applyCodePositionRef.current();
      }
    });
  }, []);

  const scrollToFn = useCallback<typeof windowScroll>((offset, options, instance) => {
    const beforeY = window.scrollY;
    windowScroll(offset, options, instance);
    if (window.scrollY !== beforeY || pinnedPageRef.current !== null || holdingAnchorRef.current) {
      lastCodeScrollYRef.current = window.scrollY;
    }
  }, []);

  const virtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: total,
    estimateSize,
    overscan,
    scrollMargin,
    scrollToFn,
    initialRect: { width: columnWidth, height: viewportHeight },
    measureElement: (element, entry, instance) => {
      const index = instance.indexFromElement(element);
      const measured = readElementHeight(element, entry);
      if (measured > 0) {
        if (element.dataset.loaded === 'true') {
          const changed = recordMeasuredHeight(measuredHeightsRef.current, index, measured);
          if (changed && (holdingAnchorRef.current || pinnedPageRef.current !== null)) {
            scheduleCodePosition();
          }
        }
        return measured;
      }
      return getEstimatedPageHeight(measuredHeightsRef.current, index, columnWidthRef.current);
    },
  });

  const locatePage = useCallback(
    (pageIndex: number, width: number): { start: number; height: number } => {
      const clampedPage = clampPageIndex(pageIndex, total);
      const hit = virtualizer.getVirtualItems().find((item) => item.index === clampedPage);
      if (hit) {
        return { start: hit.start, height: hit.size };
      }
      const offset = virtualizer.getOffsetForIndex(clampedPage, 'start')?.[0];
      const height = getEstimatedPageHeight(measuredHeightsRef.current, clampedPage, width);
      if (offset !== undefined) {
        return { start: offset, height };
      }
      let start = scrollMargin;
      for (let i = 0; i < clampedPage; i += 1) {
        start += getEstimatedPageHeight(measuredHeightsRef.current, i, width);
      }
      return { start, height };
    },
    [scrollMargin, total, virtualizer],
  );

  const codeScrollTo = useCallback(
    (targetY: number): void => {
      window.scrollTo({ top: Math.max(0, targetY), behavior: 'instant' as ScrollBehavior });
      lastCodeScrollYRef.current = window.scrollY;
      prevScrollYRef.current = window.scrollY;
      syncVirtualizerScrollOffset(virtualizer, window.scrollY);
      prevDocHeightRef.current = getDocumentHeight();
    },
    [virtualizer],
  );

  const applyCodePosition = useCallback(() => {
    if (total <= 0) return;
    if (holdingAnchorRef.current && anchorRef.current !== null) {
      const clampedPage = clampPageIndex(anchorRef.current.pageIndex, total);
      const { start, height } = locatePage(clampedPage, columnWidthRef.current);
      const targetY = scrollYForViewportAnchor(
        { pageIndex: clampedPage, fraction: anchorRef.current.fraction },
        start,
        height,
        getViewportHeight(),
      );
      codeScrollTo(targetY);
      return;
    }
    if (pinnedPageRef.current !== null) {
      const { start } = locatePage(pinnedPageRef.current, columnWidthRef.current);
      codeScrollTo(start);
    }
  }, [codeScrollTo, locatePage, total]);

  useLayoutEffect(() => {
    applyCodePositionRef.current = applyCodePosition;
  }, [applyCodePosition]);

  /** Makes the anchor the point at the middle of the window, `scrollY` being where the page is. */
  const captureAnchor = useCallback(
    (scrollY: number, height: number): readonly PageSpan[] => {
      // A scroll whose event has not arrived yet: the items must be the ones around it.
      syncVirtualizerScrollOffset(virtualizer, scrollY);
      const items = virtualizer.getVirtualItems();
      anchorRef.current = captureViewportAnchor(items, scrollY, height) ?? {
        pageIndex: lastReportedPageRef.current,
        fraction: 0,
      };
      return items;
    },
    [virtualizer],
  );

  /** Prepares the anchor right before a width change moves the pages. */
  const renewAnchorForWidthChange = useCallback((): void => {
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
      if (holdingAnchorRef.current && !scrolledByPerson) return;
      // A late image already moved the pages: the last place the person was seen at is still good.
      if (clamped && documentHeight < prevDocHeightRef.current) return;
    }

    const items = captureAnchor(clamped ? prevScrollYRef.current : scrollY, previousHeight);
    if (!scrolledByPerson) return;

    // The scroll waiting for its frame will look like one of ours after this: report it now.
    const page = resolveCurrentPageIndex({
      items,
      total,
      scrollY,
      viewportHeight: previousHeight,
      // At the end only when it was the end before the change too.
      documentHeight: Math.max(prevDocHeightRef.current, documentHeight),
    });
    if (page !== lastReportedPageRef.current) {
      lastReportedPageRef.current = page;
      onPageChangeRef.current(page);
    }
  }, [captureAnchor, isUserScrollActive, total]);

  const measureLayout = useCallback(
    (reanchor = true): void => {
      const nextWidth = readColumnWidth(columnRef.current, stageRef.current, fit);
      const nextViewportHeight = getViewportHeight();
      const widthChanged = nextWidth > 0 && nextWidth !== prevWidthRef.current;
      const heightChanged = nextViewportHeight !== prevViewportHeightRef.current;

      if (widthChanged && reanchor && didInitialScrollRef.current && total > 0) {
        renewAnchorForWidthChange();
        pinnedPageRef.current = null;
        holdingAnchorRef.current = true;
        suppressHeightClampRef.current = false;
      }

      if (syncHeightMapForWidth(measuredHeightsRef.current, prevWidthRef.current, nextWidth)) {
        prevWidthRef.current = nextWidth;
        columnWidthRef.current = nextWidth;
        // Move window.scrollY AND sync the virtualizer's scrollOffset + measurements BEFORE
        // React re-renders so the virtual window never renders a mismatched frame that would
        // unmount and reload pages.
        if (
          holdingAnchorRef.current &&
          anchorRef.current &&
          didInitialScrollRef.current &&
          total > 0
        ) {
          const clampedPage = clampPageIndex(anchorRef.current.pageIndex, total);
          let pageStart = scrollMargin;
          for (let i = 0; i < clampedPage; i += 1) {
            pageStart += getEstimatedPageHeight(measuredHeightsRef.current, i, nextWidth);
          }
          const pageHeight = getEstimatedPageHeight(
            measuredHeightsRef.current,
            clampedPage,
            nextWidth,
          );
          const targetY = scrollYForViewportAnchor(
            { pageIndex: clampedPage, fraction: anchorRef.current.fraction },
            pageStart,
            pageHeight,
            nextViewportHeight,
          );
          virtualizer.measure();
          // The list still has the height of the old width: near the end of the file the browser
          // would stop the scroll there, and the pages on screen would be unmounted and reloaded.
          if (listRef.current) listRef.current.style.height = `${virtualizer.getTotalSize()}px`;
          codeScrollTo(targetY);
        } else {
          virtualizer.measure();
        }
        lastMeasuredWidthRef.current = nextWidth;
        setColumnWidth(nextWidth);
      }

      if (heightChanged) {
        prevViewportHeightRef.current = nextViewportHeight;
        // Height-only changes (e.g. mobile address bar) NEVER scroll or fight the user.
        // When the person is not actively scrolling, suppress any browser clamp report.
        if (!widthChanged && reanchor && !isUserScrollActive()) {
          suppressHeightClampRef.current = true;
          lastCodeScrollYRef.current = window.scrollY;
        }
        // The page stays still, so the middle of the window is now another point of it.
        if (!widthChanged && holdingAnchorRef.current) {
          captureAnchor(window.scrollY, nextViewportHeight);
        }
        setViewportHeight(nextViewportHeight);
      }

      if (listRef.current && listRef.current.getBoundingClientRect().width > 0) {
        const nextScrollMargin = measureDocumentTop(listRef.current);
        setScrollMargin((prev) => (prev === nextScrollMargin ? prev : nextScrollMargin));
      }
    },
    [
      captureAnchor,
      codeScrollTo,
      fit,
      isUserScrollActive,
      renewAnchorForWidthChange,
      scrollMargin,
      total,
      virtualizer,
    ],
  );

  useLayoutEffect(() => {
    const stageNode = stageRef.current;
    const columnNode = columnRef.current;
    const listNode = listRef.current;

    // The very first measurement only corrects the initial estimate: nothing to re-anchor yet.
    measureLayout(layoutMountedRef.current);
    layoutMountedRef.current = true;

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureLayout(true);
      });
      if (stageNode) observer.observe(stageNode);
      if (columnNode && columnNode !== stageNode) observer.observe(columnNode);
      if (listNode && listNode !== columnNode && listNode !== stageNode) observer.observe(listNode);
    }

    const onResize = (): void => measureLayout(true);
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [fit, drawerWidth, measureLayout]);

  const totalSize = virtualizer.getTotalSize();

  useLayoutEffect(() => {
    const widthChanged = lastMeasuredWidthRef.current !== columnWidth;
    const sourceChanged = prevSourceRef.current !== source;
    if (!widthChanged && !sourceChanged) return;

    if (sourceChanged) {
      measuredHeightsRef.current.clear();
      anchorRef.current = null;
      holdingAnchorRef.current = false;
      pinnedPageRef.current = null;
      prevSourceRef.current = source;
    }
    lastMeasuredWidthRef.current = columnWidth;
    virtualizer.measure();

    if (widthChanged && holdingAnchorRef.current && didInitialScrollRef.current && total > 0) {
      applyCodePosition();
    }
  }, [columnWidth, source, virtualizer, total, applyCodePosition]);

  // Re-apply the held width anchor or pinned page when scrollMargin or real heights settle.
  // Never runs on viewportHeight alone.
  useLayoutEffect(() => {
    if (!didInitialScrollRef.current || total <= 0) return;
    if (holdingAnchorRef.current || pinnedPageRef.current !== null) {
      applyCodePosition();
    }
  }, [scrollMargin, totalSize, total, applyCodePosition]);

  useLayoutEffect(() => {
    if (didInitialScrollRef.current || total <= 0) return;
    const clamped = clampPageIndex(initialPageIndex, total);
    lastReportedPageRef.current = clamped;
    didInitialScrollRef.current = true;
    pinnedPageRef.current = clamped;
    const beforeY = window.scrollY;
    virtualizer.scrollToIndex(clamped, { align: 'start' });
    if (window.scrollY !== beforeY) {
      lastCodeScrollYRef.current = window.scrollY;
    }
    prevScrollYRef.current = window.scrollY;
    prevDocHeightRef.current = getDocumentHeight();
  }, [initialPageIndex, total, virtualizer]);

  const scrollToPage = useCallback(
    (pageIndex: number) => {
      if (total <= 0) return;
      const clamped = clampPageIndex(pageIndex, total);
      holdingAnchorRef.current = false;
      suppressHeightClampRef.current = false;
      userScrollActiveUntilRef.current = Number.NEGATIVE_INFINITY;
      pinnedPageRef.current = clamped;
      anchorRef.current = null;

      if (clamped !== lastReportedPageRef.current) {
        lastReportedPageRef.current = clamped;
        onPageChangeRef.current(clamped);
      }

      virtualizer.scrollToIndex(clamped, { align: 'start' });
      lastCodeScrollYRef.current = window.scrollY;
      prevScrollYRef.current = window.scrollY;
      prevDocHeightRef.current = getDocumentHeight();
    },
    [total, virtualizer],
  );

  useImperativeHandle(ref, () => ({ scrollToPage }), [scrollToPage]);

  const endCardRef = useRef<HTMLDivElement | null>(null);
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

    function onWheel(event: WheelEvent): void {
      if (event.ctrlKey || isNonPageScrollTarget(event.target)) return;
      openUserScrollWindow();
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
      if (
        !touchActiveRef.current &&
        Math.hypot(touch.clientX - start.x, touch.clientY - start.y) < TAP_MOVEMENT_THRESHOLD_PX
      ) {
        return;
      }
      touchActiveRef.current = true;
      openUserScrollWindow();
    }

    function onTouchEnd(): void {
      touchStartRef.current = null;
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
      }
    }

    function onPointerEnd(): void {
      if (!scrollbarDragRef.current) return;
      scrollbarDragRef.current = false;
      openUserScrollWindow();
    }

    function evaluateCurrentPage(): void {
      rafId = null;
      if (!didInitialScrollRef.current || total <= 0) return;

      // Even inside a user scroll window, a scroll still where the code left it changes nothing.
      if (isCodeScroll()) return;

      const activeUser = isUserScrollActive();
      const currentWidth = readColumnWidth(columnRef.current, stageRef.current, fit);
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
        if (currentWidth > 0 && currentWidth !== prevWidthRef.current) {
          measureLayout(true);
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
            applyCodePositionRef.current();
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
      prevScrollYRef.current = window.scrollY;
      prevDocHeightRef.current = documentHeight;

      const items = virtualizer.getVirtualItems();
      const captured = captureViewportAnchor(items, window.scrollY, currentViewportHeight);
      if (captured !== null) {
        anchorRef.current = captured;
      }

      const nextPage = resolveCurrentPageIndex({
        items,
        total,
        scrollY: window.scrollY,
        viewportHeight: currentViewportHeight,
        documentHeight,
      });

      if (nextPage !== lastReportedPageRef.current) {
        lastReportedPageRef.current = nextPage;
        onPageChangeRef.current(nextPage);
      }
    }

    function handleScroll(): void {
      if (pointerOriginRef.current !== null) {
        scrolledDuringGestureRef.current = true;
      }
      if (isCodeScroll()) return;
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateCurrentPage);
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
    return () => {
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
  }, [captureAnchor, fit, isUserScrollActive, measureLayout, total, virtualizer]);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const button = event.button ?? 0;
    if (button !== 0) return;

    const pointerId = event.pointerId ?? 0;
    activePointersRef.current.add(pointerId);

    if (activePointersRef.current.size > 1 || isInteractiveTarget(event.target)) {
      pointerOriginRef.current = null;
      return;
    }

    scrolledDuringGestureRef.current = false;
    pointerOriginRef.current = {
      pointerId,
      x: event.clientX ?? 0,
      y: event.clientY ?? 0,
      scrollY: window.scrollY,
    };
  }, []);

  const handlePointerUp = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointerId = event.pointerId ?? 0;
    activePointersRef.current.delete(pointerId);

    const origin = pointerOriginRef.current;
    pointerOriginRef.current = null;
    if (!origin || origin.pointerId !== pointerId) return;
    if (isInteractiveTarget(event.target)) return;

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
  }, []);

  const handlePointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const pointerId = event.pointerId ?? 0;
    activePointersRef.current.delete(pointerId);
    pointerOriginRef.current = null;
    scrolledDuringGestureRef.current = false;
  }, []);

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <div ref={columnRef} className={fit === 'screen' ? styles.columnScreen : styles.column}>
        <div ref={listRef} className={styles.list} style={{ height: `${totalSize}px` }}>
          {virtualItems.map((virtualItem) => {
            const offsetY = virtualItem.start - virtualizer.options.scrollMargin;
            return (
              <LongStripPageItem
                key={virtualItem.index}
                source={source}
                pageIndex={virtualItem.index}
                total={total}
                estimatedHeight={virtualItem.size}
                offsetY={offsetY}
                measureElement={virtualizer.measureElement}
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
