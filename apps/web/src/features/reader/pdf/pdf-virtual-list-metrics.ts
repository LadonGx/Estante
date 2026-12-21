import type { CssSize, PdfPageSize } from './types';
import { PAGE_SIDE_PADDING_PX, zoomScale } from './zoom';
import type { PdfZoom } from './zoom';

export const PAGE_GAP_PX = 16;
export const END_CARD_ESTIMATED_HEIGHT_PX = 180;
export const FALLBACK_VIEWPORT_WIDTH = 1024;
export const FALLBACK_VIEWPORT_HEIGHT = 800;
export const BOTTOM_SCROLL_EPSILON_PX = 1;
export const INITIAL_JUMP_STABLE_FRAMES = 2;
export const INITIAL_JUMP_TIMEOUT_MS = 250;

const SIZE_EPSILON_PX = 0.01;

export interface PdfPageSpan {
  /** 1-based page number (`1..numPages`). */
  readonly pageNumber: number;
  /** Top offset relative to the start of the list (CSS px). */
  readonly start: number;
  /** Bottom offset relative to the start of the list (CSS px). */
  readonly end: number;
}

export interface ResolveCurrentPageInput {
  readonly items: readonly PdfPageSpan[];
  readonly numPages: number;
  readonly scrollY: number;
  readonly viewportHeight: number;
  readonly scrollHeight: number;
  readonly listOffsetTop?: number;
}

export interface ScrollAnchor {
  /** 1-based page number currently anchored at the viewport center. */
  readonly pageNumber: number;
  /** Viewport vertical center offset inside the page as a `[0, 1]` fraction of its height. */
  readonly ratio: number;
  /** Viewport horizontal center as a `[0, 1]` fraction of the scrollable content width. */
  readonly horizontalRatio: number;
}

export interface CaptureAnchorInput {
  readonly items: readonly PdfPageSpan[];
  readonly numPages: number;
  readonly scrollY: number;
  readonly scrollX: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly scrollHeight: number;
  readonly contentWidth: number;
  readonly listOffsetTop?: number;
}

/** Clamps a 1-based page number into `1..numPages` (or `1` when invalid / empty). */
export function clampPdfPageNumber(pageNumber: number, numPages: number): number {
  if (numPages <= 0 || !Number.isFinite(pageNumber)) return 1;
  return Math.max(1, Math.min(numPages, Math.trunc(pageNumber)));
}

/** Returns the known scale-1 size of `pageNumber`, or `fallbackSize` when not yet loaded. */
export function getPageSizeAt1(
  pageSizes: ReadonlyMap<number, PdfPageSize>,
  pageNumber: number,
  fallbackSize: PdfPageSize,
): PdfPageSize {
  return pageSizes.get(pageNumber) ?? fallbackSize;
}

/** Returns true when two scale-1 sizes differ beyond floating-point noise. */
export function hasPageSizeChanged(previous: PdfPageSize, next: PdfPageSize): boolean {
  return (
    Math.abs(previous.width - next.width) > SIZE_EPSILON_PX ||
    Math.abs(previous.height - next.height) > SIZE_EPSILON_PX
  );
}

/** Computes a page's CSS box size for the current zoom and viewport width. */
export function computePageCssSize(
  sizeAt1: PdfPageSize,
  zoom: PdfZoom,
  viewportWidth: number,
): CssSize {
  const safeViewport = viewportWidth > 0 ? viewportWidth : FALLBACK_VIEWPORT_WIDTH;
  const scale = zoomScale(zoom, sizeAt1.width, safeViewport);
  return {
    width: Math.max(1, sizeAt1.width * scale),
    height: Math.max(1, sizeAt1.height * scale),
  };
}

/**
 * Overscan count for the PDF virtualizer:
 * - 1 page on each side when a single page is taller than the viewport (keeps canvas memory low);
 * - 2 pages on each side when pages fit within the viewport (smoother fast scrolling).
 */
export function computePdfOverscan(viewportHeight: number, estimatedPageHeight: number): number {
  const safeViewport = viewportHeight > 0 ? viewportHeight : FALLBACK_VIEWPORT_HEIGHT;
  return estimatedPageHeight > safeViewport ? 1 : 2;
}

/** Computes the list-relative `[start, end]` span of `pageNumber` for a given layout. */
export function computePageSpan(
  pageNumber: number,
  numPages: number,
  pageSizes: ReadonlyMap<number, PdfPageSize>,
  initialPageSize: PdfPageSize,
  zoom: PdfZoom,
  viewportWidth: number,
  gap: number = PAGE_GAP_PX,
): PdfPageSpan {
  const clamped = clampPdfPageNumber(pageNumber, numPages);
  let start = 0;
  for (let p = 1; p < clamped; p++) {
    const sizeAt1 = getPageSizeAt1(pageSizes, p, initialPageSize);
    start += computePageCssSize(sizeAt1, zoom, viewportWidth).height + gap;
  }
  const targetSizeAt1 = getPageSizeAt1(pageSizes, clamped, initialPageSize);
  const targetHeight = computePageCssSize(targetSizeAt1, zoom, viewportWidth).height;
  return {
    pageNumber: clamped,
    start,
    end: start + targetHeight,
  };
}

/** Builds list-relative `[start, end]` spans for all pages `1..numPages`. */
export function buildPageSpans(
  numPages: number,
  pageSizes: ReadonlyMap<number, PdfPageSize>,
  initialPageSize: PdfPageSize,
  zoom: PdfZoom,
  viewportWidth: number,
  gap: number = PAGE_GAP_PX,
): PdfPageSpan[] {
  const spans: PdfPageSpan[] = [];
  let start = 0;
  for (let p = 1; p <= numPages; p++) {
    const sizeAt1 = getPageSizeAt1(pageSizes, p, initialPageSize);
    const height = computePageCssSize(sizeAt1, zoom, viewportWidth).height;
    spans.push({ pageNumber: p, start, end: start + height });
    start += height + gap;
  }
  return spans;
}

/**
 * Total horizontal width required by the list: at least `viewportWidth`, expanding to
 * `widestPage + 2 * sidePaddingPx` so wide pages trigger document horizontal scroll.
 */
export function computeContentWidth(
  pageWidths: readonly number[],
  viewportWidth: number,
  sidePaddingPx: number = PAGE_SIDE_PADDING_PX,
): number {
  const safeViewport = viewportWidth > 0 ? viewportWidth : FALLBACK_VIEWPORT_WIDTH;
  let widest = 0;
  for (const width of pageWidths) {
    if (width > widest) widest = width;
  }
  return Math.max(safeViewport, Math.ceil(widest + 2 * sidePaddingPx));
}

/**
 * Resolves the 1-based current page:
 * - at the bottom of the document (`scrollY + viewportHeight >= scrollHeight - 1`), the last page;
 * - otherwise, the page crossing the viewport's vertical center (minus `listOffsetTop`);
 * - when the center falls in a gap between pages, the nearest page below.
 */
export function resolveCurrentPdfPage({
  items,
  numPages,
  scrollY,
  viewportHeight,
  scrollHeight,
  listOffsetTop = 0,
}: ResolveCurrentPageInput): number {
  if (numPages <= 0) return 1;

  if (
    scrollHeight > viewportHeight &&
    scrollY + viewportHeight >= scrollHeight - BOTTOM_SCROLL_EPSILON_PX
  ) {
    return numPages;
  }

  let first: PdfPageSpan | null = null;
  let last: PdfPageSpan | null = null;
  const center = scrollY + viewportHeight / 2 - listOffsetTop;

  for (const item of items) {
    if (item.pageNumber < 1 || item.pageNumber > numPages) continue;
    if (first === null) first = item;
    last = item;

    if (center < item.start) {
      return item.pageNumber;
    }
    if (center < item.end) {
      return item.pageNumber;
    }
  }

  if (last !== null) {
    return clampPdfPageNumber(last.pageNumber, numPages);
  }
  return first !== null ? clampPdfPageNumber(first.pageNumber, numPages) : 1;
}

/** Captures the viewport horizontal center as a `[0, 1]` fraction of the scrollable content width. */
export function captureHorizontalRatio(
  scrollX: number,
  viewportWidth: number,
  contentWidth: number,
): number {
  const safeViewport = viewportWidth > 0 ? viewportWidth : FALLBACK_VIEWPORT_WIDTH;
  const effectiveWidth = Math.max(safeViewport, contentWidth);
  if (effectiveWidth <= 0) return 0.5;
  const centerX = Math.max(0, scrollX) + safeViewport / 2;
  return Math.max(0, Math.min(1, centerX / effectiveWidth));
}

/** Computes the new `scrollX` that keeps `horizontalRatio` at the viewport horizontal center. */
export function restoreScrollLeftForAnchor(
  horizontalRatio: number,
  newViewportWidth: number,
  newContentWidth: number,
): number {
  const safeViewport = newViewportWidth > 0 ? newViewportWidth : FALLBACK_VIEWPORT_WIDTH;
  const effectiveWidth = Math.max(safeViewport, newContentWidth);
  const maxScrollLeft = Math.max(0, effectiveWidth - safeViewport);
  if (maxScrollLeft === 0) return 0;
  const clampedRatio = Math.max(0, Math.min(1, horizontalRatio));
  const targetLeft = clampedRatio * effectiveWidth - safeViewport / 2;
  return Math.max(0, Math.min(maxScrollLeft, Math.round(targetLeft)));
}

/** Captures the current page, vertical ratio inside it, and horizontal center ratio before re-layout. */
export function captureScrollAnchor({
  items,
  numPages,
  scrollY,
  scrollX,
  viewportWidth,
  viewportHeight,
  scrollHeight,
  contentWidth,
  listOffsetTop = 0,
}: CaptureAnchorInput): ScrollAnchor {
  const pageNumber = resolveCurrentPdfPage({
    items,
    numPages,
    scrollY,
    viewportHeight,
    scrollHeight,
    listOffsetTop,
  });
  const center = scrollY + viewportHeight / 2 - listOffsetTop;
  const span = items.find((item) => item.pageNumber === pageNumber);

  let ratio = 0;
  if (span) {
    const height = span.end - span.start;
    if (height > 0) {
      ratio = Math.max(0, Math.min(1, (center - span.start) / height));
    }
  }

  return {
    pageNumber,
    ratio,
    horizontalRatio: captureHorizontalRatio(scrollX, viewportWidth, contentWidth),
  };
}

/** Computes the new `scrollY` that restores `anchor.ratio` of `newPageSpan` to the viewport center. */
export function restoreScrollTopForAnchor(
  anchor: Pick<ScrollAnchor, 'ratio'>,
  newPageSpan: Pick<PdfPageSpan, 'start' | 'end'>,
  newViewportHeight: number,
  listOffsetTop: number = 0,
): number {
  const clampedRatio = Math.max(0, Math.min(1, anchor.ratio));
  const height = Math.max(0, newPageSpan.end - newPageSpan.start);
  const targetCenterInList = newPageSpan.start + clampedRatio * height;
  const targetScrollY = targetCenterInList + listOffsetTop - newViewportHeight / 2;
  return Math.max(0, Math.round(targetScrollY));
}

/** Distance from the top of the document, used as `useWindowVirtualizer`'s `scrollMargin`. */
export function measureDocumentTop(node: Pick<HTMLElement, 'getBoundingClientRect'>): number {
  const rect = node.getBoundingClientRect();
  // Unlaid-out / jsdom elements report an all-zero rect regardless of scrollY.
  if (rect.top === 0 && rect.bottom === 0 && rect.width === 0 && rect.height === 0) {
    return 0;
  }
  return Math.max(0, Math.round(rect.top + window.scrollY));
}

/** Reads an element's rendered block size from a ResizeObserverEntry or DOM layout metrics. */
export function readElementHeight(element: Element, entry?: ResizeObserverEntry): number {
  const borderBox = entry?.borderBoxSize?.[0];
  if (borderBox) {
    const size = Math.round(borderBox.blockSize);
    if (size > 0) return size;
  }
  const rectHeight = Math.round(element.getBoundingClientRect().height);
  if (rectHeight > 0) return rectHeight;
  if (element instanceof HTMLElement && element.offsetHeight > 0) {
    return element.offsetHeight;
  }
  return 0;
}
