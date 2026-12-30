import type { CssSize, PdfPageSize } from './types';
import { PAGE_SIDE_PADDING_PX, zoomScale } from './zoom';
import type { PdfZoom } from './zoom';

export const PAGE_GAP_PX = 16;
export const END_CARD_ESTIMATED_HEIGHT_PX = 180;
export const FALLBACK_VIEWPORT_WIDTH = 1024;
export const FALLBACK_VIEWPORT_HEIGHT = 800;
export const BOTTOM_SCROLL_EPSILON_PX = 1;
/** Slack for the end of the scroll: a zoomed display gives fractional positions. */
export const CLAMP_EPSILON_PX = 2;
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

/** Computes a page's CSS box size for the current zoom and width of the reading area. */
export function computePageCssSize(
  sizeAt1: PdfPageSize,
  zoom: PdfZoom,
  areaWidth: number,
): CssSize {
  const safeArea = areaWidth > 0 ? areaWidth : FALLBACK_VIEWPORT_WIDTH;
  const scale = zoomScale(zoom, sizeAt1.width, safeArea);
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

/**
 * Total horizontal width required by the list: at least the reading area, expanding to
 * `widestPage + 2 * sidePaddingPx` so wide pages trigger document horizontal scroll.
 */
export function computeContentWidth(
  pageWidths: readonly number[],
  areaWidth: number,
  sidePaddingPx: number = PAGE_SIDE_PADDING_PX,
): number {
  const safeArea = areaWidth > 0 ? areaWidth : FALLBACK_VIEWPORT_WIDTH;
  let widest = 0;
  for (const width of pageWidths) {
    if (width > widest) widest = width;
  }
  return Math.max(safeArea, Math.ceil(widest + 2 * sidePaddingPx));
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

/**
 * The point of the page at the middle of the reading area, as a fraction of the page width. Pages
 * are centered in the list, so a list that fits the area gives 0.5.
 */
export function computeSideFraction(
  scrollX: number,
  areaWidth: number,
  contentWidth: number,
  pageWidth: number,
): number {
  if (!(pageWidth > 0)) return 0.5;
  return (Math.max(0, scrollX) + areaWidth / 2 - contentWidth / 2) / pageWidth + 0.5;
}

/** The `scrollX` that puts `fraction` of the page width back at the middle of the reading area. */
export function scrollLeftForSide(
  fraction: number,
  areaWidth: number,
  contentWidth: number,
  pageWidth: number,
): number {
  const range = Math.max(0, contentWidth - areaWidth);
  const left = contentWidth / 2 + (fraction - 0.5) * pageWidth - areaWidth / 2;
  return Math.max(0, Math.min(range, left));
}

/**
 * Whether a scroll position went back only because the document ends before it now: the browser
 * pushed it there, nobody scrolled. A person going back from the end could still be where they were.
 */
export function isPushedToEnd(previous: number, current: number, max: number): boolean {
  return previous > max + 1 && current >= max - CLAMP_EPSILON_PX;
}

/**
 * Whether a scroll position went forward only because it was at the end of the document and that
 * end moved on: the browser took the window along (scroll anchoring), nobody scrolled.
 */
export function isCarriedByEnd(
  previous: number,
  previousEnd: number,
  current: number,
  end: number,
): boolean {
  const wasAtEnd = previous >= previousEnd - CLAMP_EPSILON_PX;
  return wasAtEnd && end > previousEnd + 1 && Math.abs(current - end) <= CLAMP_EPSILON_PX;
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
