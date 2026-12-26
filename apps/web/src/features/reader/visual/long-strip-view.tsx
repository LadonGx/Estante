import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PointerEvent as ReactPointerEvent, ReactElement, ReactNode, Ref } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { LOADING_LABELS, READER_LABELS } from '../../../constants/labels';
import { Skeleton, useDelayedLoading } from '../../../ui';
import { PageFailed } from '../reader-error';
import { useReaderSettled } from '../reader-shell';
import {
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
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
  syncHeightMapForWidth,
} from './long-strip-metrics';
import type { PointerOrigin } from './long-strip-metrics';
import { usePageImage } from './use-page-image';
import type { LongStripHandle, PageSource, ReaderFit } from './types';
import styles from './long-strip-view.module.css';

export interface LongStripViewProps {
  source: PageSource;
  total: number;
  initialPageIndex: number;
  fit: ReaderFit;
  onPageChange(pageIndex: number): void;
  onToggleHud(): void;
  endCard: ReactNode;
  ref?: Ref<LongStripHandle>;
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

function readColumnWidth(node: HTMLElement | null, fit: ReaderFit): number {
  if (node && node.clientWidth > 0) {
    return node.clientWidth;
  }
  return computeColumnWidth(getViewportWidth(), fit);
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
  onPageChange,
  onToggleHud,
  endCard,
  ref,
}: LongStripViewProps): ReactElement {
  const columnRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const [columnWidth, setColumnWidth] = useState<number>(() =>
    computeColumnWidth(getViewportWidth(), fit),
  );
  const [viewportHeight, setViewportHeight] = useState<number>(getViewportHeight);
  const [scrollMargin, setScrollMargin] = useState<number>(0);

  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const prevWidthRef = useRef<number>(columnWidth);
  const lastMeasuredWidthRef = useRef<number>(columnWidth);
  const prevSourceRef = useRef<PageSource>(source);
  const didInitialScrollRef = useRef<boolean>(false);
  // Set when the column width changes after the first layout (fit switch, resize): the reader is
  // then scrolled back to the page they were on.
  const layoutMountedRef = useRef<boolean>(false);
  const reanchorPendingRef = useRef<boolean>(false);
  const lastReportedPageRef = useRef<number>(clampPageIndex(initialPageIndex, total));
  const onPageChangeRef = useRef(onPageChange);
  const onToggleHudRef = useRef(onToggleHud);
  const pointerOriginRef = useRef<PointerOrigin | null>(null);
  const activePointersRef = useRef<Set<number>>(new Set());
  const scrolledDuringGestureRef = useRef<boolean>(false);

  useLayoutEffect(() => {
    onPageChangeRef.current = onPageChange;
    onToggleHudRef.current = onToggleHud;
  }, [onPageChange, onToggleHud]);

  useLayoutEffect(() => {
    const columnNode = columnRef.current;
    const listNode = listRef.current;

    function measureLayout(reanchor = true): void {
      const nextWidth = readColumnWidth(columnRef.current, fit);
      if (syncHeightMapForWidth(measuredHeightsRef.current, prevWidthRef.current, nextWidth)) {
        prevWidthRef.current = nextWidth;
        if (reanchor) reanchorPendingRef.current = true;
        setColumnWidth(nextWidth);
      }

      const nextViewportHeight = getViewportHeight();
      setViewportHeight((prev) => (prev === nextViewportHeight ? prev : nextViewportHeight));

      if (listRef.current) {
        const nextScrollMargin = measureDocumentTop(listRef.current);
        setScrollMargin((prev) => (prev === nextScrollMargin ? prev : nextScrollMargin));
      }
    }

    // The very first measurement only corrects the initial estimate: nothing to re-anchor yet.
    measureLayout(layoutMountedRef.current);
    layoutMountedRef.current = true;

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        measureLayout();
      });
      if (columnNode) observer.observe(columnNode);
      if (listNode && listNode !== columnNode) observer.observe(listNode);
    }

    const onResize = (): void => measureLayout();
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [fit]);

  const defaultPageHeight = estimateDefaultPageHeight(columnWidth);
  const overscan = computeOverscanCount(viewportHeight, defaultPageHeight);

  const estimateSize = useCallback(
    (pageIndex: number) =>
      getEstimatedPageHeight(measuredHeightsRef.current, pageIndex, columnWidth),
    [columnWidth],
  );

  const virtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: total,
    estimateSize,
    overscan,
    scrollMargin,
    initialRect: { width: columnWidth, height: viewportHeight },
    measureElement: (element, entry, instance) => {
      const index = instance.indexFromElement(element);
      const measured = readElementHeight(element, entry);
      if (measured > 0) {
        if (element.dataset.loaded === 'true') {
          recordMeasuredHeight(measuredHeightsRef.current, index, measured);
        }
        return measured;
      }
      return getEstimatedPageHeight(measuredHeightsRef.current, index, columnWidth);
    },
  });

  useLayoutEffect(() => {
    const widthChanged = lastMeasuredWidthRef.current !== columnWidth;
    const sourceChanged = prevSourceRef.current !== source;
    if (!widthChanged && !sourceChanged) return;

    if (sourceChanged) {
      measuredHeightsRef.current.clear();
      prevSourceRef.current = source;
    }
    lastMeasuredWidthRef.current = columnWidth;
    virtualizer.measure();
    // Every height above the viewport changed: keep the reader on the page they were reading
    // instead of letting the unchanged scroll offset land on another page.
    if (widthChanged && reanchorPendingRef.current && didInitialScrollRef.current && total > 0) {
      reanchorPendingRef.current = false;
      virtualizer.scrollToIndex(clampPageIndex(lastReportedPageRef.current, total), {
        align: 'start',
      });
    }
  }, [columnWidth, source, virtualizer, total]);

  useLayoutEffect(() => {
    if (didInitialScrollRef.current || total <= 0) return;
    const clamped = clampPageIndex(initialPageIndex, total);
    lastReportedPageRef.current = clamped;
    didInitialScrollRef.current = true;
    virtualizer.scrollToIndex(clamped, { align: 'start' });
  }, [initialPageIndex, total, virtualizer]);

  const scrollToPage = useCallback(
    (pageIndex: number) => {
      if (total <= 0) return;
      const clamped = clampPageIndex(pageIndex, total);
      virtualizer.scrollToIndex(clamped, { align: 'start' });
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

    function evaluateCurrentPage(): void {
      rafId = null;
      if (!didInitialScrollRef.current || total <= 0) return;

      const items = virtualizer.getVirtualItems();
      const documentHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body ? document.body.scrollHeight : 0,
      );
      const nextPage = resolveCurrentPageIndex({
        items,
        total,
        scrollY: window.scrollY,
        viewportHeight: getViewportHeight(),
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
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(evaluateCurrentPage);
    }

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [total, virtualizer]);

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
      className={styles.stage}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
    >
      <div ref={columnRef} className={fit === 'screen' ? styles.columnScreen : styles.column}>
        <div
          ref={listRef}
          className={styles.list}
          style={{ height: `${virtualizer.getTotalSize()}px` }}
        >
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
