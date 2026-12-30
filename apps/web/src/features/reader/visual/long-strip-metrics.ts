import type { ReaderFit } from './types';

export const LONG_STRIP_MAX_WIDTH = 900;
export const LONG_STRIP_DESKTOP_BREAKPOINT = 768;
export const LONG_STRIP_ASPECT_RATIO = 7 / 5;
export const FALLBACK_VIEWPORT_WIDTH = 1024;
export const FALLBACK_VIEWPORT_HEIGHT = 800;
export const TAP_MOVEMENT_THRESHOLD_PX = 10;
export const BOTTOM_SCROLL_EPSILON_PX = 2;
export const OVERSCAN_VIEWPORTS = 2;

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
}

/** Returns the previously measured height for `pageIndex` when present, otherwise the 5:7 estimate. */
export function getEstimatedPageHeight(
  measuredHeights: ReadonlyMap<number, number>,
  pageIndex: number,
  columnWidth: number,
): number {
  const measured = measuredHeights.get(pageIndex);
  if (measured !== undefined && measured > 0) {
    return Math.max(1, Math.round(measured));
  }
  return estimateDefaultPageHeight(columnWidth);
}

/** Records a measured positive height for `pageIndex`. Returns true if the map changed. */
export function recordMeasuredHeight(
  measuredHeights: Map<number, number>,
  pageIndex: number,
  height: number,
): boolean {
  const rounded = Math.round(height);
  if (!Number.isFinite(rounded) || rounded <= 0) return false;
  const previous = measuredHeights.get(pageIndex);
  if (previous !== undefined && Math.round(previous) === rounded) return false;
  measuredHeights.set(pageIndex, rounded);
  return true;
}

/**
 * Scales cached heights by `nextWidth / previousWidth` when the column width changes, keeping
 * unrounded floats inside the map so repeated open/close cycles do not drift.
 */
export function syncHeightMapForWidth(
  measuredHeights: Map<number, number>,
  previousWidth: number,
  nextWidth: number,
): boolean {
  if (nextWidth <= 0 || previousWidth === nextWidth) return false;
  if (previousWidth <= 0) {
    measuredHeights.clear();
    return true;
  }
  const ratio = nextWidth / previousWidth;
  for (const [pageIndex, height] of measuredHeights) {
    if (height > 0) {
      measuredHeights.set(pageIndex, height * ratio);
    }
  }
  return true;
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

/** Computes item overscan count covering approximately 2 viewports above and below. */
export function computeOverscanCount(viewportHeight: number, estimatedPageHeight: number): number {
  const safeViewport = viewportHeight > 0 ? viewportHeight : FALLBACK_VIEWPORT_HEIGHT;
  const safeEstimate =
    estimatedPageHeight > 0 ? estimatedPageHeight : estimateDefaultPageHeight(LONG_STRIP_MAX_WIDTH);
  return Math.max(1, Math.ceil((safeViewport * OVERSCAN_VIEWPORTS) / safeEstimate));
}

/** Distance from the top of the document, required by `useWindowVirtualizer`'s `scrollMargin`. */
export function measureDocumentTop(node: Pick<HTMLElement, 'getBoundingClientRect'>): number {
  return Math.max(0, Math.round(node.getBoundingClientRect().top + window.scrollY));
}

/** Reads an element's rendered block size from a ResizeObserverEntry or layout metrics. */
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

  if (
    documentHeight > viewportHeight &&
    scrollY + viewportHeight >= documentHeight - BOTTOM_SCROLL_EPSILON_PX
  ) {
    return total - 1;
  }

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
