import type { ReaderFit } from './types';

export const LONG_STRIP_MAX_WIDTH = 900;
export const LONG_STRIP_DESKTOP_BREAKPOINT = 768;
export const LONG_STRIP_ASPECT_RATIO = 7 / 5;
export const FALLBACK_VIEWPORT_WIDTH = 1024;
export const FALLBACK_VIEWPORT_HEIGHT = 800;
export const TAP_MOVEMENT_THRESHOLD_PX = 10;
export const BOTTOM_SCROLL_EPSILON_PX = 2;
export const OVERSCAN_VIEWPORTS = 2;
/** Per side: a narrow column has very low pages, and each mounted one holds its image. */
export const MAX_OVERSCAN_PAGES = 12;

const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, summary, [role="button"], [role="link"]';

export interface PageSpan {
  readonly index: number;
  readonly start: number;
  readonly end: number;
}

export interface CurrentPageInput {
  readonly items: readonly PageSpan[];
  readonly total: number;
  readonly scrollY: number;
  readonly viewportHeight: number;
  readonly documentHeight: number;
}

export interface PointerOrigin {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly scrollY: number;
}

/** Clamps a 0-based page index into `0..total - 1` (or `0` when `total <= 0`). */
export function clampPageIndex(pageIndex: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(total - 1, Math.trunc(pageIndex)));
}

/**
 * Target column width for long strip mode:
 * - below 768 px: always full viewport width;
 * - `fit: 'width'`: full viewport width;
 * - `fit: 'screen'`: centered, capped at 900 px.
 */
export function computeColumnWidth(viewportWidth: number, fit: ReaderFit): number {
  const safeWidth = viewportWidth > 0 ? viewportWidth : FALLBACK_VIEWPORT_WIDTH;
  if (safeWidth < LONG_STRIP_DESKTOP_BREAKPOINT || fit === 'width') {
    return safeWidth;
  }
  return Math.min(safeWidth, LONG_STRIP_MAX_WIDTH);
}

/** Estimates an unmeasured page height from a 5:7 ratio of the current column width. */
export function estimateDefaultPageHeight(columnWidth: number): number {
  const safeWidth = columnWidth > 0 ? columnWidth : LONG_STRIP_MAX_WIDTH;
  return Math.round(safeWidth * LONG_STRIP_ASPECT_RATIO);
}

export interface ViewportAnchor {
  readonly pageIndex: number;
  readonly fraction: number;
  /** Distance from the page, in px, when the point is outside it (a gap, the end card). */
  readonly extra?: number;
}

export interface PageExtent {
  readonly width: number;
  readonly height: number;
}

/** Every page of the strip, one under the other. All positions are from the top of the list. */
export interface PageStack {
  readonly widths: readonly number[];
  readonly heights: readonly number[];
  readonly offsets: readonly number[];
  /** Between pages only: not before the first nor after the last. */
  readonly gap: number;
  readonly totalHeight: number;
}

export function stackPages(
  total: number,
  gap: number,
  sizeOf: (pageIndex: number) => PageExtent,
): PageStack {
  const widths: number[] = [];
  const heights: number[] = [];
  const offsets: number[] = [];
  let offset = 0;
  for (let pageIndex = 0; pageIndex < total; pageIndex += 1) {
    const { width, height } = sizeOf(pageIndex);
    widths.push(width);
    heights.push(height);
    offsets.push(offset);
    offset += height + gap;
  }
  return { widths, heights, offsets, gap, totalHeight: total > 0 ? offset - gap : 0 };
}

/** The last page starting at or above `y`: a point in a gap belongs to the page before it. */
export function pageIndexAt(stack: PageStack, y: number): number {
  let low = 0;
  let high = stack.offsets.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (stack.offsets[middle]! <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The point `y` of the list as a page and a fraction of its height. */
export function anchorAt(stack: PageStack, y: number): ViewportAnchor {
  const pageIndex = pageIndexAt(stack, y);
  const start = stack.offsets[pageIndex] ?? 0;
  const height = stack.heights[pageIndex] ?? 0;
  const inside = Math.min(Math.max(y - start, 0), height);
  const fraction = height > 0 ? inside / height : 0;
  const extra = y - start - inside;
  return extra === 0 ? { pageIndex, fraction } : { pageIndex, fraction, extra };
}

/** Where in the list the point of `anchor` is now. */
export function offsetForAnchor(stack: PageStack, anchor: ViewportAnchor): number {
  const pageIndex = clampPageIndex(anchor.pageIndex, stack.offsets.length);
  const start = stack.offsets[pageIndex] ?? 0;
  const height = stack.heights[pageIndex] ?? 0;
  let extra = anchor.extra ?? 0;
  // Below a page that has another after it there is only the gap, which may have shrunk.
  if (extra > 0 && pageIndex < stack.offsets.length - 1) extra = Math.min(extra, stack.gap);
  return start + anchor.fraction * height + extra;
}

/** Captures the page and fraction of its height currently at the vertical center of the viewport. */
export function captureViewportAnchor(
  items: readonly PageSpan[],
  scrollY: number,
  viewportHeight: number,
): ViewportAnchor | null {
  const first = items[0];
  if (!first) return null;

  const center = scrollY + viewportHeight / 2;
  let hit = items.find((item) => item.start <= center && center < item.end);
  if (!hit) {
    hit = center < first.start ? first : items[items.length - 1]!;
  }
  const height = hit.end - hit.start;
  if (!(height > 0)) return null;

  return {
    pageIndex: hit.index,
    fraction: (center - hit.start) / height,
  };
}

/** Computes the scrollY that puts `anchor` back at the vertical center of the viewport. */
export function scrollYForViewportAnchor(
  anchor: ViewportAnchor,
  pageStart: number,
  pageHeight: number,
  viewportHeight: number,
): number {
  if (!(pageHeight > 0)) return Math.max(0, pageStart);
  return Math.max(0, pageStart + anchor.fraction * pageHeight - viewportHeight / 2);
}

/** Computes item overscan count covering approximately 2 viewports above and below, capped. */
export function computeOverscanCount(viewportHeight: number, estimatedPageHeight: number): number {
  const safeViewport = viewportHeight > 0 ? viewportHeight : FALLBACK_VIEWPORT_HEIGHT;
  const safeEstimate =
    estimatedPageHeight > 0 ? estimatedPageHeight : estimateDefaultPageHeight(LONG_STRIP_MAX_WIDTH);
  const pages = Math.ceil((safeViewport * OVERSCAN_VIEWPORTS) / safeEstimate);
  return Math.min(MAX_OVERSCAN_PAGES, Math.max(1, pages));
}

/** Whether a window at `scrollY` is at the end of a document that scrolls (within 2 px). */
export function isAtDocumentEnd(
  scrollY: number,
  viewportHeight: number,
  documentHeight: number,
): boolean {
  return (
    documentHeight > viewportHeight &&
    scrollY + viewportHeight >= documentHeight - BOTTOM_SCROLL_EPSILON_PX
  );
}

/** Distance from the top of the document, required by `useWindowVirtualizer`'s `scrollMargin`. */
export function measureDocumentTop(node: Pick<HTMLElement, 'getBoundingClientRect'>): number {
  return Math.max(0, Math.round(node.getBoundingClientRect().top + window.scrollY));
}

/**
 * Resolves the current 0-based page index from the viewport's vertical center.
 * When scrolled to the bottom of the document (within 2 px), returns the last page.
 */
export function resolveCurrentPageIndex({
  items,
  total,
  scrollY,
  viewportHeight,
  documentHeight,
}: CurrentPageInput): number {
  if (total <= 0) return 0;

  if (isAtDocumentEnd(scrollY, viewportHeight, documentHeight)) return total - 1;

  const first = items[0];
  if (!first) return 0;

  const viewportCenter = scrollY + viewportHeight / 2;

  for (const item of items) {
    if (item.start <= viewportCenter && viewportCenter < item.end) {
      return clampPageIndex(item.index, total);
    }
  }

  if (viewportCenter < first.start) {
    return clampPageIndex(first.index, total);
  }

  let candidate = first;
  for (const item of items) {
    if (item.start <= viewportCenter) {
      candidate = item;
    } else {
      break;
    }
  }
  return clampPageIndex(candidate.index, total);
}

/** Returns true when pointer down/up moved less than `thresholdPx` and no scroll occurred. */
export function isTapGesture(
  origin: PointerOrigin,
  endX: number,
  endY: number,
  endScrollY: number,
  scrolledDuringGesture: boolean,
  thresholdPx: number = TAP_MOVEMENT_THRESHOLD_PX,
): boolean {
  if (scrolledDuringGesture || endScrollY !== origin.scrollY) return false;
  return Math.hypot(endX - origin.x, endY - origin.y) < thresholdPx;
}

/** Returns true if the event target is or sits inside an interactive control (link, button, etc.). */
export function isInteractiveTarget(target: EventTarget | null): boolean {
  if (typeof Element === 'undefined' || !(target instanceof Element)) return false;
  return target.closest(INTERACTIVE_SELECTOR) !== null;
}
