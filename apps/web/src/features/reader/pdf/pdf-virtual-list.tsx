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
import { flushSync } from 'react-dom';
import { useWindowVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { PDF_LABELS } from '../../../constants/labels';
import { anchorAt, offsetForAnchor, pageIndexAt, stackPages } from '../visual/long-strip-metrics';
import type { PageStack, ViewportAnchor } from '../visual/long-strip-metrics';
import {
  CLAMP_EPSILON_PX,
  END_CARD_ESTIMATED_HEIGHT_PX,
  FALLBACK_VIEWPORT_HEIGHT,
  FALLBACK_VIEWPORT_WIDTH,
  INITIAL_JUMP_STABLE_FRAMES,
  INITIAL_JUMP_TIMEOUT_MS,
  PAGE_GAP_PX,
  clampPdfPageNumber,
  computeContentWidth,
  computePageCssSize,
  computePdfOverscan,
  computeSideFraction,
  getPageSizeAt1,
  hasPageSizeChanged,
  isCarriedByEnd,
  isPushedToEnd,
  measureDocumentTop,
  readElementHeight,
  resolveCurrentPdfPage,
  scrollLeftForSide,
} from './pdf-virtual-list-metrics';
import type { CssSize, PdfPageSize } from './types';
import { fittedPageWidth, zoomScale } from './zoom';
import type { PdfZoom } from './zoom';
import styles from './pdf-virtual-list.module.css';

/** Momentum and autoscroll events this long after an input are still the person's. */
const USER_SCROLL_ACTIVE_MS = 300;
const TOUCH_SCROLL_THRESHOLD_PX = 10;
/** The keys that scroll the document natively; the others that move are jumps of the reader. */
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']);
const NOT_THE_PAGE_SELECTOR =
  '[role="dialog"], dialog, [data-reader-chrome], [role="toolbar"], [role="slider"]';

export interface PdfVirtualListHandle {
  /** A jump asked for by the person: it counts as reading, even when nothing can scroll. */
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
  /** Taken from the width of the reading area. */
  drawerWidth?: number;
  renderPage(slot: PdfPageSlot): ReactNode;
  /** Rendered after the last page, in the flow (the 07 `EndOfFileCard`). */
  endCard: ReactNode;
  /** Once, after the initial scroll has settled. */
  onInitialJumpDone(): void;
  /** The page the controls show. Corrections change it too. */
  onCurrentPageChange(pageNumber: number): void;
  /** The page the person read: scrolled to or asked for. The only one to save. */
  onPageRead(pageNumber: number): void;
}

/** Where the reader is kept. Only the person changes it: a scroll or a jump. */
type Held =
  /** Asked for (or opened at): its top, and it stays the current page until the person scrolls. */
  | { kind: 'page'; pageNumber: number }
  | { kind: 'end' }
  /** Read by scrolling: the point of the page at the middle of the window. */
  | {
      kind: 'point';
      anchor: ViewportAnchor;
      /** Where the window was, in the layout and window height the point was read in. */
      x: number;
      y: number;
      layoutKey: string;
      viewportHeight: number;
    };

interface ListLayout {
  /** Equal keys place every point of the document at the same spot. */
  key: string;
  stack: PageStack;
  areaWidth: number;
  pageWidth: number;
  contentWidth: number;
}

/** The scroll position already accounted for, and what the window and document measured then. */
interface Seen {
  x: number;
  y: number;
  width: number;
  height: number;
  /** The furthest the document scrolled down. */
  end: number;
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

/** Of the document: without a classic scrollbar, unlike `innerWidth`. */
function getViewportWidth(): number {
  if (document.documentElement.clientWidth > 0) return document.documentElement.clientWidth;
  return window.innerWidth > 0 ? window.innerWidth : FALLBACK_VIEWPORT_WIDTH;
}

/**
 * Height the document scrolls in. With classic scrollbars a horizontal one takes from it; without
 * them `innerHeight` follows the address bar of a phone, which `clientHeight` does not.
 */
function getViewportHeight(): number {
  const { clientWidth, clientHeight } = document.documentElement;
  const classicScrollbars = clientWidth > 0 && window.innerWidth > clientWidth;
  if (classicScrollbars && clientHeight > 0) return clientHeight;
  return window.innerHeight > 0 ? window.innerHeight : FALLBACK_VIEWPORT_HEIGHT;
}

function getDocumentScrollHeight(): number {
  return Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
}

function maxScrollY(): number {
  return Math.max(0, getDocumentScrollHeight() - getViewportHeight());
}

function maxScrollX(): number {
  return Math.max(0, document.documentElement.scrollWidth - getViewportWidth());
}

function isNotThePage(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(NOT_THE_PAGE_SELECTOR) !== null;
}

function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.matches('input, textarea, select');
}

/** The virtualizer must not move the document by itself: this list alone places it. */
function keepScrollStill(virtualizer: Virtualizer<Window, HTMLDivElement>): void {
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = () => false;
}

/** So that the next render draws the pages of where the code just scrolled to. */
function syncScrollOffset(virtualizer: { scrollOffset: number | null }, offset: number): void {
  virtualizer.scrollOffset = offset;
}

export function PdfVirtualList({
  ref,
  numPages,
  initialPageNumber,
  initialPageSize,
  zoom,
  drawerWidth = 0,
  renderPage,
  endCard,
  onInitialJumpDone,
  onCurrentPageChange,
  onPageRead,
}: PdfVirtualListProps): ReactElement {
  const listRef = useRef<HTMLDivElement | null>(null);

  const [viewportWidth, setViewportWidth] = useState<number>(getViewportWidth);
  const [viewportHeight, setViewportHeight] = useState<number>(getViewportHeight);
  const [scrollMargin, setScrollMargin] = useState<number>(0);
  /** Renders again after a scroll made by the code, without waiting for its event. */
  const [, setDraws] = useState(0);

  const clampedInitialPage = clampPdfPageNumber(initialPageNumber, numPages);
  const [initialJumpDone, setInitialJumpDone] = useState<boolean>(false);

  // Authoritative scale-1 sizes in a ref for synchronous callback updates, mirrored to React state
  // only when a reported page size differs from the previous value.
  const pageSizesRef = useRef<Map<number, PdfPageSize>>(new Map());
  const [sizes, setSizes] = useState<{ map: ReadonlyMap<number, PdfPageSize>; revision: number }>(
    () => ({ map: new Map(), revision: 0 }),
  );

  const areaWidth = Math.max(1, viewportWidth - drawerWidth);
  const layout = useMemo<ListLayout>(() => {
    const pageWidth = (fittedPageWidth(areaWidth) * zoom) / 100;
    return {
      key: `${zoom}|${areaWidth}|${sizes.revision}`,
      stack: stackPages(numPages, PAGE_GAP_PX, (index) =>
        computePageCssSize(getPageSizeAt1(sizes.map, index + 1, initialPageSize), zoom, areaWidth),
      ),
      areaWidth,
      pageWidth,
      contentWidth: computeContentWidth([pageWidth], areaWidth),
    };
  }, [zoom, areaWidth, sizes, numPages, initialPageSize]);

  /** The layout the document is placed by. It trails `layout` until the effect below swaps them. */
  const layoutRef = useRef<ListLayout>(layout);
  const heldRef = useRef<Held>({ kind: 'page', pageNumber: clampedInitialPage });
  /** The sideways point, as a fraction of the page width. */
  const sideRef = useRef(0.5);
  const seenRef = useRef<Seen>({ x: 0, y: 0, width: 0, height: 0, end: 0 });
  /** The document ended before the held place: it is placed again when the list changes size. */
  const shortRef = useRef(false);
  const shownRef = useRef(clampedInitialPage);
  const scrollMarginRef = useRef(0);
  const jumpDoneRef = useRef(false);
  /** A scroll event raised from inside our own `scrollTo` is not anybody's. */
  const codeScrollingRef = useRef(false);

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const touchScrollingRef = useRef(false);
  const scrollbarDragRef = useRef(false);
  const activeUntilRef = useRef(Number.NEGATIVE_INFINITY);

  const onInitialJumpDoneRef = useRef(onInitialJumpDone);
  const onCurrentPageChangeRef = useRef(onCurrentPageChange);
  const onPageReadRef = useRef(onPageRead);
  useLayoutEffect(() => {
    onInitialJumpDoneRef.current = onInitialJumpDone;
    onCurrentPageChangeRef.current = onCurrentPageChange;
    onPageReadRef.current = onPageRead;
  });

  const itemCount = numPages > 0 ? numPages + 1 : 0;
  const estimateSize = useCallback(
    (index: number): number => layout.stack.heights[index] ?? END_CARD_ESTIMATED_HEIGHT_PX,
    [layout],
  );
  const measureEndCard = useCallback(
    (element: HTMLDivElement, entry: ResizeObserverEntry | undefined): number => {
      const measured = readElementHeight(element, entry);
      return measured > 0 ? measured : END_CARD_ESTIMATED_HEIGHT_PX;
    },
    [],
  );
  const [initialOffset] = useState(() => layout.stack.offsets[clampedInitialPage - 1] ?? 0);
  const overscan = computePdfOverscan(viewportHeight, layout.stack.heights[0] ?? 0);

  const virtualizer = useWindowVirtualizer<HTMLDivElement>({
    count: itemCount,
    estimateSize,
    overscan,
    gap: PAGE_GAP_PX,
    scrollMargin,
    initialOffset,
    initialRect: { width: areaWidth, height: viewportHeight },
    measureElement: measureEndCard,
  });
  useLayoutEffect(() => keepScrollStill(virtualizer), [virtualizer]);

  const isUserScrollActive = useCallback(
    (): boolean =>
      touchScrollingRef.current ||
      scrollbarDragRef.current ||
      performance.now() <= activeUntilRef.current,
    [],
  );

  const see = useCallback((): void => {
    seenRef.current = {
      x: window.scrollX,
      y: window.scrollY,
      width: getViewportWidth(),
      height: getViewportHeight(),
      end: maxScrollY(),
    };
  }, []);

  const pageAt = useCallback(
    (scrollY: number): number => {
      const { stack } = layoutRef.current;
      const margin = scrollMarginRef.current;
      const height = getViewportHeight();
      const index = pageIndexAt(stack, scrollY + height / 2 - margin);
      const items = [index, index + 1]
        .filter((item) => item < numPages)
        .map((item) => ({
          pageNumber: item + 1,
          start: stack.offsets[item] ?? 0,
          end: (stack.offsets[item] ?? 0) + (stack.heights[item] ?? 0),
        }));
      return resolveCurrentPdfPage({
        items,
        numPages,
        scrollY,
        viewportHeight: height,
        scrollHeight: getDocumentScrollHeight(),
        listOffsetTop: margin,
      });
    },
    [numPages],
  );

  const show = useCallback((pageNumber: number): void => {
    if (pageNumber === shownRef.current) return;
    shownRef.current = pageNumber;
    onCurrentPageChangeRef.current(pageNumber);
  }, []);

  /** Where the held place is in the layout the document has now. */
  const targetOfHeld = useCallback((): { x: number; y: number } => {
    const held = heldRef.current;
    const { key, stack, areaWidth: area, pageWidth, contentWidth } = layoutRef.current;
    const margin = scrollMarginRef.current;
    // Back to the layout it was read in: the very same position, whatever happened in between.
    if (
      held.kind === 'point' &&
      held.layoutKey === key &&
      held.viewportHeight === getViewportHeight()
    ) {
      return { x: held.x, y: held.y };
    }
    const x = scrollLeftForSide(sideRef.current, area, contentWidth, pageWidth);
    if (held.kind === 'page') return { x, y: margin + (stack.offsets[held.pageNumber - 1] ?? 0) };
    if (held.kind === 'end') return { x, y: margin + stack.totalHeight + stack.gap };
    const y = margin + offsetForAnchor(stack, held.anchor) - getViewportHeight() / 2;
    return { x, y: Math.max(0, y) };
  }, []);

  const redrawAtScroll = useCallback((): void => {
    if (virtualizer.scrollOffset === window.scrollY) return;
    syncScrollOffset(virtualizer, window.scrollY);
    setDraws((count) => count + 1);
  }, [virtualizer]);

  /** Puts the held place back. A correction or the scroll of a jump: it reads nothing by itself. */
  const place = useCallback(
    (force = false): void => {
      const { x, y } = targetOfHeld();
      // Already there: writing would only stop a momentum scroll.
      if (force || Math.abs(y - window.scrollY) >= 0.5 || Math.abs(x - window.scrollX) >= 0.5) {
        codeScrollingRef.current = true;
        window.scrollTo({ top: y, left: x, behavior: 'instant' });
        codeScrollingRef.current = false;
      }
      see();
      redrawAtScroll();
      const shortY = Math.abs(window.scrollY - y) > CLAMP_EPSILON_PX;
      shortRef.current = shortY || Math.abs(window.scrollX - x) > CLAMP_EPSILON_PX;
      const held = heldRef.current;
      if (held.kind === 'page') show(held.pageNumber);
      else if (held.kind === 'end') show(numPages);
      // Stopped short by an end of the document: the held page, not what the end rule says.
      else if (shortY) {
        const { pageIndex, extra = 0 } = held.anchor;
        show(clampPdfPageNumber(pageIndex + (extra > 0 ? 2 : 1), numPages));
      } else show(pageAt(window.scrollY));
    },
    [numPages, pageAt, redrawAtScroll, see, show, targetOfHeld],
  );

  /** Makes what is at the middle of the window the held place. */
  const hold = useCallback((): void => {
    const { key, stack, areaWidth: area, pageWidth, contentWidth } = layoutRef.current;
    const x = window.scrollX;
    const y = window.scrollY;
    sideRef.current = computeSideFraction(x, area, contentWidth, pageWidth);
    shortRef.current = false;
    heldRef.current = {
      kind: 'point',
      anchor: anchorAt(stack, y + getViewportHeight() / 2 - scrollMarginRef.current),
      x,
      y,
      layoutKey: key,
      viewportHeight: getViewportHeight(),
    };
  }, []);

  /** The person scrolled to where the window is: that is reading. */
  const read = useCallback((): void => {
    hold();
    see();
    const pageNumber = pageAt(window.scrollY);
    show(pageNumber);
    onPageReadRef.current(pageNumber);
  }, [hold, pageAt, see, show]);

  /** The list changed size: what the document could not reach may be there now. */
  const placeAgain = useCallback((): void => {
    // A scroll nobody has accounted for yet is for its event to judge.
    if (Math.abs(window.scrollY - seenRef.current.y) > 1) return;
    if (shortRef.current) place();
    // The window stayed: a later scroll to the new end is not the document taking it there.
    else seenRef.current = { ...seenRef.current, end: maxScrollY() };
  }, [place]);

  /** The window or its classic scrollbar changed size. */
  const measureViewport = useCallback((): void => {
    const width = getViewportWidth();
    const height = getViewportHeight();
    if (listRef.current) {
      const margin = measureDocumentTop(listRef.current);
      if (margin !== scrollMarginRef.current) {
        scrollMarginRef.current = margin;
        setScrollMargin(margin);
      }
    }
    if (width !== seenRef.current.width) {
      // The pages change with the width: the layout effect below places the document again.
      seenRef.current = { ...seenRef.current, width, height };
      flushSync(() => {
        setViewportWidth(width);
        setViewportHeight(height);
      });
      return;
    }
    if (height === seenRef.current.height) return;
    setViewportHeight(height);
    // The address bar of a phone comes and goes under the finger: never fight that scroll.
    if (!isUserScrollActive()) place();
    else {
      hold();
      see();
    }
  }, [hold, isUserScrollActive, place, see]);

  // A new layout (zoom, drawer, resize, rotation, a page size that arrived): the document already
  // has the new size, the scroll is not yet placed.
  useLayoutEffect(() => {
    if (layoutRef.current === layout) return;
    const { y: seenY } = seenRef.current;
    const y = window.scrollY;
    // A scroll of the person whose event has not arrived is read against the old layout.
    if (
      jumpDoneRef.current &&
      isUserScrollActive() &&
      Math.abs(y - seenY) > 1 &&
      !isPushedToEnd(seenY, y, maxScrollY())
    ) {
      read();
    }
    layoutRef.current = layout;
    virtualizer.measure();
    // Before the scroll: with the old size of the list the browser would stop it short.
    if (listRef.current) listRef.current.style.height = `${virtualizer.getTotalSize()}px`;
    place();
  }, [layout, virtualizer, isUserScrollActive, read, place]);

  useEffect(() => {
    // Intents only say that a scroll coming with a change of size is the person's.
    function openActiveWindow(): void {
      activeUntilRef.current = performance.now() + USER_SCROLL_ACTIVE_MS;
    }
    function onWheel(event: WheelEvent): void {
      if (event.ctrlKey || event.metaKey || isNotThePage(event.target)) return;
      openActiveWindow();
    }
    function onTouchStart(event: TouchEvent): void {
      const touch = event.touches[0];
      touchStartRef.current =
        touch && !isNotThePage(event.target) ? { x: touch.clientX, y: touch.clientY } : null;
    }
    function onTouchMove(event: TouchEvent): void {
      const start = touchStartRef.current;
      const touch = event.touches[0];
      if (!start || !touch) return;
      const distance = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
      if (!touchScrollingRef.current && distance < TOUCH_SCROLL_THRESHOLD_PX) return;
      touchScrollingRef.current = true;
      openActiveWindow();
    }
    function onTouchEnd(): void {
      touchStartRef.current = null;
      if (!touchScrollingRef.current) return;
      touchScrollingRef.current = false;
      openActiveWindow();
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (!SCROLL_KEYS.has(event.key)) return;
      if (isNotThePage(event.target) || isTextEntry(event.target)) return;
      if (document.querySelector('[role="dialog"], dialog[open]') !== null) return;
      openActiveWindow();
    }
    function onPointerDown(event: PointerEvent): void {
      if (isNotThePage(event.target)) return;
      const onScrollbar =
        event.clientX >= document.documentElement.clientWidth ||
        event.clientY >= document.documentElement.clientHeight;
      if (!onScrollbar && event.button !== 1) return;
      if (onScrollbar) scrollbarDragRef.current = true;
      openActiveWindow();
    }
    function onPointerEnd(): void {
      if (!scrollbarDragRef.current) return;
      scrollbarDragRef.current = false;
      openActiveWindow();
    }

    function onScroll(): void {
      if (codeScrollingRef.current || !jumpDoneRef.current) return;
      const seen = seenRef.current;
      const x = window.scrollX;
      const y = window.scrollY;
      // A pixel is rounding, not somebody; slower scrolls add up until they are more.
      const movedX = Math.abs(x - seen.x) > 1;
      const movedY = Math.abs(y - seen.y) > 1;
      if (!movedX && !movedY) return;
      const active = isUserScrollActive();
      if (!active && (getViewportWidth() !== seen.width || getViewportHeight() !== seen.height)) {
        measureViewport();
        return;
      }
      const end = maxScrollY();
      // Only the end of the document moved: a correction, not a scroll.
      if (isPushedToEnd(seen.y, y, end) || (!active && isCarriedByEnd(seen.y, seen.end, y, end))) {
        place();
        return;
      }
      if (active) openActiveWindow();
      if (movedY) {
        read();
        return;
      }
      // Sideways only: the page is the same, and one that was asked for stays.
      if (isPushedToEnd(seen.x, x, maxScrollX())) {
        see();
        return;
      }
      const { areaWidth: area, pageWidth, contentWidth } = layoutRef.current;
      sideRef.current = computeSideFraction(x, area, contentWidth, pageWidth);
      const held = heldRef.current;
      if (held.kind === 'point') {
        const sameLayout = held.layoutKey === layoutRef.current.key;
        heldRef.current = sameLayout ? { ...held, x } : { ...held, layoutKey: '' };
      }
      see();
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
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measureViewport, { passive: true });
    // A classic scrollbar that comes or goes changes the width without a `resize`, and the list may
    // grow after it was placed. A frame later: placing inside the observer would resize what it
    // observes.
    let frame = 0;
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            window.cancelAnimationFrame(frame);
            frame = window.requestAnimationFrame(() => {
              measureViewport();
              placeAgain();
            });
          });
    observer?.observe(document.documentElement);
    if (listRef.current) observer?.observe(listRef.current);
    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measureViewport);
    };
  }, [isUserScrollActive, measureViewport, place, placeAgain, read, see]);

  // Initial jump on mount: place the saved page, wait until settled, then notify once.
  useLayoutEffect(() => {
    if (jumpDoneRef.current || numPages <= 0) return;

    let cancelled = false;
    let rafId: number | null = null;
    let timeoutId: number | null = null;

    function completeInitialJump(): void {
      if (cancelled || jumpDoneRef.current) return;
      jumpDoneRef.current = true;
      setInitialJumpDone(true);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      const scrolledMeanwhile =
        isUserScrollActive() && Math.abs(window.scrollY - seenRef.current.y) > 1;
      onInitialJumpDoneRef.current();
      if (scrolledMeanwhile) read();
      else see();
    }

    place(true);

    let lastScrollY = window.scrollY;
    let stableFrames = 0;

    function checkSettled(): void {
      rafId = null;
      if (cancelled || jumpDoneRef.current) return;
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
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [numPages, place, read, see, isUserScrollActive]);

  /** A jump asked for: read at once, also when the document cannot scroll that far. */
  const jumpTo = useCallback(
    (held: Extract<Held, { kind: 'page' | 'end' }>): void => {
      activeUntilRef.current = Number.NEGATIVE_INFINITY;
      heldRef.current = held;
      place();
      onPageReadRef.current(held.kind === 'page' ? held.pageNumber : numPages);
    },
    [numPages, place],
  );

  useImperativeHandle(
    ref,
    () => ({
      scrollToPage: (pageNumber: number) => {
        if (numPages <= 0) return;
        jumpTo({ kind: 'page', pageNumber: clampPdfPageNumber(pageNumber, numPages) });
      },
      scrollToEnd: () => {
        if (numPages > 0) jumpTo({ kind: 'end' });
      },
    }),
    [jumpTo, numPages],
  );

  const scaleFor = useCallback(
    (widthAt1: number): number => zoomScale(zoom, widthAt1, areaWidth),
    [zoom, areaWidth],
  );

  const handlePageSize = useCallback(
    (pageNumber: number, sizeAt1: PdfPageSize): void => {
      const { width, height } = sizeAt1;
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
      const previous = getPageSizeAt1(pageSizesRef.current, pageNumber, initialPageSize);
      pageSizesRef.current.set(pageNumber, sizeAt1);
      if (!hasPageSizeChanged(previous, sizeAt1)) return;
      setSizes(({ revision }) => ({
        map: new Map(pageSizesRef.current),
        revision: revision + 1,
      }));
    },
    [initialPageSize],
  );

  const { contentWidth } = layout;

  return (
    <div
      ref={listRef}
      role="region"
      aria-label={PDF_LABELS.document}
      className={styles.list}
      style={{
        height: `${virtualizer.getTotalSize()}px`,
        minWidth: contentWidth > areaWidth ? `${contentWidth}px` : undefined,
      }}
    >
      {virtualizer.getVirtualItems().map((virtualItem) => {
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
        const estimatedSize = computePageCssSize(
          getPageSizeAt1(sizes.map, pageNumber, initialPageSize),
          zoom,
          areaWidth,
        );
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
