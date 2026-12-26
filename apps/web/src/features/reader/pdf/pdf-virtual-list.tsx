import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { PDF_LABELS } from '../../../constants/labels';
import {
  END_CARD_ESTIMATED_HEIGHT_PX,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  INITIAL_JUMP_STABLE_FRAMES,
  INITIAL_JUMP_TIMEOUT_MS,
  PAGE_GAP_PX,
  buildPageSpans,
  captureScrollAnchor,
  clampPdfPageNumber,
  computeContentWidth,
  computePageCssSize,
  computePageSpan,
  computePdfOverscan,
  getPageSizeAt1,
  hasPageSizeChanged,
  measureDocumentTop,
  readElementHeight,
  resolveCurrentPdfPage,
  restoreScrollLeftForAnchor,
  restoreScrollTopForAnchor,
} from './pdf-virtual-list-metrics';
import type { PdfPageSpan } from './pdf-virtual-list-metrics';
import type { CssSize, PdfPageSize } from './types';
import { PAGE_SIDE_PADDING_PX, effectivePercent, zoomScale } from './zoom';
import type { PdfZoom } from './zoom';
import styles from './pdf-virtual-list.module.css';

export interface PdfVirtualListHandle {
  scrollToPage(pageNumber: number): void;
  /** To the end card, after the last page. */
  scrollToEnd(): void;
}

export interface PdfPageSlot {
  pageNumber: number;
  estimatedSize: CssSize;
  scaleFor(widthAt1: number): number;
  onPageSize(pageNumber: number, sizeAt1: PdfPageSize): void;
}

export interface PdfVirtualListProps {
  ref?: Ref<PdfVirtualListHandle>;
  numPages: number;
  initialPageNumber: number;
  initialPageSize: PdfPageSize;
  zoom: PdfZoom;
  renderPage(slot: PdfPageSlot): ReactNode;
  /** Rendered after the last page, in the flow (the 07 `EndOfFileCard`). */
  endCard: ReactNode;
  /** Once, after the initial `scrollToIndex` has settled. */
  onInitialJumpDone(): void;
  /** Page crossing the viewport's vertical center (last page at the bottom); only after the initial jump. */
  onCurrentPageChange(pageNumber: number): void;
  /** Zoom of the current page in %, for the HUD label and zoomIn/zoomOut. */
  onEffectivePercentChange(percent: number): void;
}

interface PdfPageSlotItemProps {
  index: number;
  pageNumber: number;
  estimatedSize: CssSize;
  offsetY: number;
  scaleFor(widthAt1: number): number;
  onPageSize(pageNumber: number, sizeAt1: PdfPageSize): void;
  renderPage(slot: PdfPageSlot): ReactNode;
}

function PdfPageSlotItem({
  index,
  pageNumber,
  estimatedSize,
  offsetY,
  scaleFor,
  onPageSize,
  renderPage,
}: PdfPageSlotItemProps): ReactElement {
  return (
    <div
      data-index={index}
      data-page-number={pageNumber}
      className={styles.pageItem}
      style={{
        height: `${estimatedSize.height}px`,
        transform: `translateY(${offsetY}px)`,
      }}
    >
      {renderPage({ pageNumber, estimatedSize, scaleFor, onPageSize })}
    </div>
  );
}

interface LayoutSnapshot {
  zoom: PdfZoom;
  zoomKey: 'fit-width' | number;
  viewportWidth: number;
  viewportHeight: number;
  contentWidth: number;
  scrollMargin: number;
}

function getViewportWidth(): number {
  if (typeof document !== 'undefined' && document.documentElement.clientWidth > 0) {
    return document.documentElement.clientWidth;
  }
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

function getDocumentScrollHeight(): number {
  if (typeof document === 'undefined') return 0;
  return Math.max(
    document.documentElement.scrollHeight,
    document.body ? document.body.scrollHeight : 0,
  );
}

export function PdfVirtualList({
  ref,
  numPages,
  initialPageNumber,
  initialPageSize,
  zoom,
  renderPage,
  endCard,
  onInitialJumpDone,
  onCurrentPageChange,
  onEffectivePercentChange,
}: PdfVirtualListProps): ReactElement {
  const listRef = useRef<HTMLDivElement | null>(null);

  const [viewportWidth, setViewportWidth] = useState<number>(getViewportWidth);
  const [viewportHeight, setViewportHeight] = useState<number>(getViewportHeight);
  const [scrollMargin, setScrollMargin] = useState<number>(0);

  const clampedInitialPage = clampPdfPageNumber(initialPageNumber, numPages);
  const [currentPage, setCurrentPage] = useState<number>(clampedInitialPage);

  // Authoritative scale-1 sizes in a ref for synchronous callback updates, mirrored to React
  // state only when a reported page size differs from the previous value.
  const pageSizesRef = useRef<Map<number, PdfPageSize>>(new Map());
  const [pageSizes, setPageSizes] = useState<ReadonlyMap<number, PdfPageSize>>(() => new Map());
  const pendingSizeScrollDeltaRef = useRef<number>(0);
  const lastMeasuredPageSizesRef = useRef<ReadonlyMap<number, PdfPageSize>>(pageSizes);

  const zoomKey = zoom.mode === 'fit-width' ? 'fit-width' : zoom.percent;
  const stableZoom = useMemo<PdfZoom>(
    () => (zoomKey === 'fit-width' ? { mode: 'fit-width' } : { mode: 'percent', percent: zoomKey }),
    [zoomKey],
  );

  const initialJumpDoneRef = useRef<boolean>(false);
  const [initialJumpDone, setInitialJumpDone] = useState<boolean>(false);
  const currentPageRef = useRef<number>(clampedInitialPage);
  const lastReportedPercentRef = useRef<number | null>(null);

  const onInitialJumpDoneRef = useRef(onInitialJumpDone);
  const onCurrentPageChangeRef = useRef(onCurrentPageChange);
  const onEffectivePercentChangeRef = useRef(onEffectivePercentChange);
  const zoomRef = useRef<PdfZoom>(stableZoom);
  const viewportWidthRef = useRef<number>(viewportWidth);
  const initialPageSizeRef = useRef<PdfPageSize>(initialPageSize);
  const numPagesRef = useRef<number>(numPages);

  useLayoutEffect(() => {
    onInitialJumpDoneRef.current = onInitialJumpDone;
    onCurrentPageChangeRef.current = onCurrentPageChange;
    onEffectivePercentChangeRef.current = onEffectivePercentChange;
    zoomRef.current = stableZoom;
    viewportWidthRef.current = viewportWidth;
    initialPageSizeRef.current = initialPageSize;
    numPagesRef.current = numPages;
  }, [
    onInitialJumpDone,
    onCurrentPageChange,
    onEffectivePercentChange,
    stableZoom,
    viewportWidth,
    initialPageSize,
    numPages,
  ]);

  // Keep viewport metrics and list document offset updated on mount and window resize.
  useLayoutEffect(() => {
    function measureViewport(): void {
      const nextWidth = getViewportWidth();
      const nextHeight = getViewportHeight();
      setViewportWidth((prev) => (prev === nextWidth ? prev : nextWidth));
      setViewportHeight((prev) => (prev === nextHeight ? prev : nextHeight));

      if (listRef.current) {
        const nextMargin = measureDocumentTop(listRef.current);
        setScrollMargin((prev) => (prev === nextMargin ? prev : nextMargin));
      }
    }

    measureViewport();
    window.addEventListener('resize', measureViewport, { passive: true });
    return () => {
      window.removeEventListener('resize', measureViewport);
    };
  }, []);

  const defaultCssSize = computePageCssSize(initialPageSize, stableZoom, viewportWidth);
  const overscan = computePdfOverscan(viewportHeight, defaultCssSize.height);
  const itemCount = numPages > 0 ? numPages + 1 : 0;

  const estimateSize = useCallback(
    (index: number): number => {
      if (index >= numPages) return END_CARD_ESTIMATED_HEIGHT_PX;
      const sizeAt1 = getPageSizeAt1(pageSizes, index + 1, initialPageSize);
      return computePageCssSize(sizeAt1, stableZoom, viewportWidth).height;
    },
    [numPages, pageSizes, initialPageSize, stableZoom, viewportWidth],
  );

  const measureEndCardElement = useCallback(
    (
      element: HTMLDivElement,
      entry: ResizeObserverEntry | undefined,
      instance: { indexFromElement(node: HTMLDivElement): number },
    ): number => {
      const index = instance.indexFromElement(element);
      if (index === numPagesRef.current) {
        const measured = readElementHeight(element, entry);
        return measured > 0 ? measured : END_CARD_ESTIMATED_HEIGHT_PX;
      }
      const sizeAt1 = getPageSizeAt1(pageSizesRef.current, index + 1, initialPageSizeRef.current);
      return computePageCssSize(sizeAt1, zoomRef.current, viewportWidthRef.current).height;
    },
    [],
  );

  const initialOffset = useMemo(
    () =>
      numPages > 0
        ? scrollMargin +
          computePageSpan(
            clampedInitialPage,
            numPages,
            pageSizes,
            initialPageSize,
            stableZoom,
            viewportWidth,
            PAGE_GAP_PX,
          ).start
        : 0,
    [
      clampedInitialPage,
      numPages,
      pageSizes,
      initialPageSize,
      stableZoom,
      viewportWidth,
      scrollMargin,
    ],
  );

  const virtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: itemCount,
    estimateSize,
    overscan,
    gap: PAGE_GAP_PX,
    scrollMargin,
    initialOffset,
    initialRect: { width: viewportWidth, height: viewportHeight },
    measureElement: measureEndCardElement,
  });

  const virtualItems = virtualizer.getVirtualItems();

  const renderedPageWidths: number[] = [];
  for (const item of virtualItems) {
    if (item.index < numPages) {
      const sizeAt1 = getPageSizeAt1(pageSizes, item.index + 1, initialPageSize);
      renderedPageWidths.push(computePageCssSize(sizeAt1, stableZoom, viewportWidth).width);
    }
  }
  if (renderedPageWidths.length === 0 && numPages > 0) {
    renderedPageWidths.push(defaultCssSize.width);
  }
  const contentWidth = computeContentWidth(renderedPageWidths, viewportWidth, PAGE_SIDE_PADDING_PX);

  const prevLayoutRef = useRef<LayoutSnapshot>({
    zoom: stableZoom,
    zoomKey,
    viewportWidth,
    viewportHeight,
    contentWidth,
    scrollMargin,
  });

  // Keep the contentWidth snapshot fresh when only page sizes change without zoom/resize.
  useLayoutEffect(() => {
    if (
      prevLayoutRef.current.zoomKey === zoomKey &&
      prevLayoutRef.current.viewportWidth === viewportWidth
    ) {
      prevLayoutRef.current = {
        zoom: stableZoom,
        zoomKey,
        viewportWidth,
        viewportHeight,
        contentWidth,
        scrollMargin,
      };
    }
  }, [stableZoom, zoomKey, viewportWidth, viewportHeight, contentWidth, scrollMargin, pageSizes]);

  // Re-measure and restore scroll anchor when zoom or viewport width changes.
  useLayoutEffect(() => {
    const prev = prevLayoutRef.current;
    const zoomChanged = prev.zoomKey !== zoomKey;
    const widthChanged = prev.viewportWidth !== viewportWidth;
    if (!zoomChanged && !widthChanged) return;

    let anchor: ReturnType<typeof captureScrollAnchor> | null = null;

    if (initialJumpDoneRef.current && numPages > 0) {
      const prevSpans = buildPageSpans(
        numPages,
        pageSizes,
        initialPageSize,
        prev.zoom,
        prev.viewportWidth,
        PAGE_GAP_PX,
      );
      anchor = captureScrollAnchor({
        items: prevSpans,
        numPages,
        scrollY: window.scrollY,
        scrollX: window.scrollX,
        viewportWidth: prev.viewportWidth,
        viewportHeight: prev.viewportHeight,
        scrollHeight: getDocumentScrollHeight(),
        contentWidth: prev.contentWidth,
        listOffsetTop: prev.scrollMargin,
      });
    }

    lastMeasuredPageSizesRef.current = pageSizes;
    pendingSizeScrollDeltaRef.current = 0;
    virtualizer.measure();

    const nextPageWidths: number[] = [];
    if (anchor !== null) {
      const minPage = Math.max(1, anchor.pageNumber - overscan);
      const maxPage = Math.min(numPages, anchor.pageNumber + overscan);
      for (let p = minPage; p <= maxPage; p++) {
        const sizeAt1 = getPageSizeAt1(pageSizes, p, initialPageSize);
        nextPageWidths.push(computePageCssSize(sizeAt1, stableZoom, viewportWidth).width);
      }
    } else if (numPages > 0) {
      nextPageWidths.push(defaultCssSize.width);
    }
    const nextContentWidth = computeContentWidth(
      nextPageWidths,
      viewportWidth,
      PAGE_SIDE_PADDING_PX,
    );

    prevLayoutRef.current = {
      zoom: stableZoom,
      zoomKey,
      viewportWidth,
      viewportHeight,
      contentWidth: nextContentWidth,
      scrollMargin,
    };

    if (listRef.current) {
      listRef.current.style.height = `${virtualizer.getTotalSize()}px`;
      listRef.current.style.minWidth =
        nextContentWidth > viewportWidth ? `${nextContentWidth}px` : '';
    }

    if (anchor !== null && numPages > 0) {
      const newSpan = computePageSpan(
        anchor.pageNumber,
        numPages,
        pageSizes,
        initialPageSize,
        stableZoom,
        viewportWidth,
        PAGE_GAP_PX,
      );
      const nextScrollY = restoreScrollTopForAnchor(anchor, newSpan, viewportHeight, scrollMargin);
      const nextScrollX = restoreScrollLeftForAnchor(
        anchor.horizontalRatio,
        viewportWidth,
        nextContentWidth,
      );
      window.scrollTo({ top: nextScrollY, left: nextScrollX });
    } else if (!initialJumpDoneRef.current && numPages > 0) {
      virtualizer.scrollToIndex(clampedInitialPage - 1, { align: 'start' });
    }
  }, [
    stableZoom,
    zoomKey,
    viewportWidth,
    viewportHeight,
    numPages,
    pageSizes,
    initialPageSize,
    overscan,
    scrollMargin,
    defaultCssSize.width,
    clampedInitialPage,
    virtualizer,
  ]);

  // Re-measure when a page reports a new scale-1 size and compensate scroll if it sat above
  // the current page so what the reader is looking at stays in place.
  useLayoutEffect(() => {
    if (lastMeasuredPageSizesRef.current === pageSizes) return;
    lastMeasuredPageSizesRef.current = pageSizes;
    virtualizer.measure();

    if (listRef.current) {
      listRef.current.style.height = `${virtualizer.getTotalSize()}px`;
    }

    const delta = pendingSizeScrollDeltaRef.current;
    pendingSizeScrollDeltaRef.current = 0;
    if (delta !== 0) {
      window.scrollTo({
        top: Math.max(0, Math.round(window.scrollY + delta)),
        left: window.scrollX,
      });
    }
  }, [pageSizes, virtualizer]);

  // Initial jump on mount: scroll to initialPageNumber - 1, wait until settled, then notify once.
  useLayoutEffect(() => {
    if (initialJumpDoneRef.current || numPages <= 0) return;
    currentPageRef.current = clampedInitialPage;

    let cancelled = false;
    let rafId: number | null = null;
    let timeoutId: number | null = null;

    function completeInitialJump(): void {
      if (cancelled || initialJumpDoneRef.current) return;
      initialJumpDoneRef.current = true;
      setInitialJumpDone(true);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
      onInitialJumpDoneRef.current();
    }

    virtualizer.scrollToIndex(clampedInitialPage - 1, {
      align: 'start',
      onSettled: completeInitialJump,
    });

    let lastScrollY = window.scrollY;
    let stableFrames = 0;

    function checkSettled(): void {
      rafId = null;
      if (cancelled || initialJumpDoneRef.current) return;
      const currentY = window.scrollY;
      if (Math.abs(currentY - lastScrollY) < 1) {
        stableFrames += 1;
        if (stableFrames >= INITIAL_JUMP_STABLE_FRAMES) {
          completeInitialJump();
          return;
        }
      } else {
        lastScrollY = currentY;
        stableFrames = 0;
      }
      rafId = window.requestAnimationFrame(checkSettled);
    }

    rafId = window.requestAnimationFrame(checkSettled);
    timeoutId = window.setTimeout(completeInitialJump, INITIAL_JUMP_TIMEOUT_MS);

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [clampedInitialPage, numPages, virtualizer]);

  const scrollToPage = useCallback(
    (pageNumber: number): void => {
      if (numPages <= 0) return;
      const clamped = clampPdfPageNumber(pageNumber, numPages);
      virtualizer.scrollToIndex(clamped - 1, { align: 'start' });
    },
    [numPages, virtualizer],
  );

  const scrollToEnd = useCallback((): void => {
    if (numPages > 0) virtualizer.scrollToIndex(numPages, { align: 'start' });
  }, [numPages, virtualizer]);

  useImperativeHandle(ref, () => ({ scrollToPage, scrollToEnd }), [scrollToPage, scrollToEnd]);

  // Track current page at viewport vertical center on scroll (only after initial jump settles).
  useEffect(() => {
    let rafId: number | null = null;

    function evaluateCurrentPage(): void {
      rafId = null;
      if (!initialJumpDoneRef.current || numPages <= 0) return;

      const margin = virtualizer.options.scrollMargin;
      const spans: PdfPageSpan[] = [];
      for (const item of virtualizer.getVirtualItems()) {
        if (item.index < numPages) {
          spans.push({
            pageNumber: item.index + 1,
            start: item.start - margin,
            end: item.end - margin,
          });
        }
      }

      const nextPage = resolveCurrentPdfPage({
        items: spans,
        numPages,
        scrollY: window.scrollY,
        viewportHeight: getViewportHeight(),
        scrollHeight: getDocumentScrollHeight(),
        listOffsetTop: margin,
      });

      if (nextPage !== currentPageRef.current) {
        currentPageRef.current = nextPage;
        setCurrentPage(nextPage);
        onCurrentPageChangeRef.current(nextPage);
      }
    }

    function scheduleEvaluate(): void {
      if (!initialJumpDoneRef.current || rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateCurrentPage);
    }

    window.addEventListener('scroll', scheduleEvaluate, { passive: true });
    window.addEventListener('resize', scheduleEvaluate, { passive: true });
    return () => {
      window.removeEventListener('scroll', scheduleEvaluate);
      window.removeEventListener('resize', scheduleEvaluate);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [numPages, virtualizer]);

  // Report effective zoom % of the current page whenever it changes.
  const currentPageSizeAt1 = getPageSizeAt1(pageSizes, currentPage, initialPageSize);
  const currentEffectivePercent = effectivePercent(
    zoomScale(stableZoom, currentPageSizeAt1.width, viewportWidth),
  );

  useEffect(() => {
    if (lastReportedPercentRef.current !== currentEffectivePercent) {
      lastReportedPercentRef.current = currentEffectivePercent;
      onEffectivePercentChangeRef.current(currentEffectivePercent);
    }
  }, [currentEffectivePercent]);

  const scaleFor = useCallback(
    (widthAt1: number): number => zoomScale(stableZoom, widthAt1, viewportWidth),
    [stableZoom, viewportWidth],
  );

  const handlePageSize = useCallback((pageNumber: number, sizeAt1: PdfPageSize): void => {
    if (
      !Number.isFinite(sizeAt1.width) ||
      !Number.isFinite(sizeAt1.height) ||
      sizeAt1.width <= 0 ||
      sizeAt1.height <= 0
    ) {
      return;
    }

    const prevEffective = getPageSizeAt1(
      pageSizesRef.current,
      pageNumber,
      initialPageSizeRef.current,
    );
    pageSizesRef.current.set(pageNumber, sizeAt1);

    if (!hasPageSizeChanged(prevEffective, sizeAt1)) {
      return;
    }

    const activeZoom = zoomRef.current;
    const activeViewportWidth = viewportWidthRef.current;
    const oldCss = computePageCssSize(prevEffective, activeZoom, activeViewportWidth);
    const newCss = computePageCssSize(sizeAt1, activeZoom, activeViewportWidth);
    const heightDelta = newCss.height - oldCss.height;

    if (
      initialJumpDoneRef.current &&
      pageNumber < currentPageRef.current &&
      Math.abs(heightDelta) >= 0.5
    ) {
      pendingSizeScrollDeltaRef.current += heightDelta;
    }

    setPageSizes(new Map(pageSizesRef.current));
  }, []);

  const listMinWidth = contentWidth > viewportWidth ? `${contentWidth}px` : undefined;

  return (
    <div
      ref={listRef}
      role="region"
      aria-label={PDF_LABELS.document}
      className={styles.list}
      style={{
        height: `${virtualizer.getTotalSize()}px`,
        minWidth: listMinWidth,
      }}
    >
      {virtualItems.map((virtualItem) => {
        const offsetY = virtualItem.start - scrollMargin;
        if (virtualItem.index === numPages) {
          return (
            <div
              key="end-card"
              ref={virtualizer.measureElement}
              data-index={virtualItem.index}
              className={styles.endCardItem}
              style={{ transform: `translateY(${offsetY}px)` }}
            >
              {endCard}
            </div>
          );
        }

        const pageNumber = virtualItem.index + 1;
        const sizeAt1 = getPageSizeAt1(pageSizes, pageNumber, initialPageSize);
        const estimatedSize = computePageCssSize(sizeAt1, stableZoom, viewportWidth);
        const shouldRenderSlot =
          initialJumpDone ||
          clampedInitialPage === 1 ||
          Math.abs(pageNumber - clampedInitialPage) <= overscan;

        if (!shouldRenderSlot) {
          return (
            <div
              key={pageNumber}
              data-index={virtualItem.index}
              data-page-number={pageNumber}
              className={styles.pageItem}
              style={{
                height: `${estimatedSize.height}px`,
                transform: `translateY(${offsetY}px)`,
              }}
            />
          );
        }

        return (
          <PdfPageSlotItem
            key={pageNumber}
            index={virtualItem.index}
            pageNumber={pageNumber}
            estimatedSize={estimatedSize}
            offsetY={offsetY}
            scaleFor={scaleFor}
            onPageSize={handlePageSize}
            renderPage={renderPage}
          />
        );
      })}
    </div>
  );
}
