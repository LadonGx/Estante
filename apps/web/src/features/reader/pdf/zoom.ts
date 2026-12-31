/** Zoom steps of the PDF reader, in percent of the page fitted to the width. */
export const ZOOM_STEPS = [50, 75, 100, 125, 150, 175, 200, 250, 300] as const;

export type PdfZoom = (typeof ZOOM_STEPS)[number];

/** Every document opens at it; the zoom is not saved. */
export const DEFAULT_ZOOM: PdfZoom = 100;
export const MIN_ZOOM: PdfZoom = 50;
export const MAX_ZOOM: PdfZoom = 300;

/** Widest a page gets at 100 % (CSS px), so pages stay readable on very wide screens. */
export const FIT_WIDTH_MAX_PX = 960;

/** Space left on each side of a page at 100 % (CSS px). */
export const PAGE_SIDE_PADDING_PX = 24;

/** Width of a page at 100 %, whatever the size of its paper. */
export function fittedPageWidth(areaWidth: number): number {
  const area = Number.isFinite(areaWidth) ? areaWidth : 0;
  return Math.max(1, Math.min(area - 2 * PAGE_SIDE_PADDING_PX, FIT_WIDTH_MAX_PX));
}

/**
 * Scale to pass to `page.getViewport({ scale })`. Each page gets its own scale from its own scale-1
 * width, so pages of mixed widths all show the same width. Always finite and > 0: an unknown page
 * width falls back to scale 1 and an invalid percent to 100 %.
 */
export function zoomScale(zoom: number, pageWidthAt1: number, areaWidth: number): number {
  if (!Number.isFinite(pageWidthAt1) || pageWidthAt1 <= 0) return 1;
  const percent = Number.isFinite(zoom) && zoom > 0 ? zoom : DEFAULT_ZOOM;
  return ((fittedPageWidth(areaWidth) / pageWidthAt1) * percent) / 100;
}

/** The next step up; stays at the last one. */
export function zoomIn(current: PdfZoom): PdfZoom {
  return ZOOM_STEPS.find((step) => step > current) ?? MAX_ZOOM;
}

/** The next step down; stays at the first one. */
export function zoomOut(current: PdfZoom): PdfZoom {
  return [...ZOOM_STEPS].reverse().find((step) => step < current) ?? MIN_ZOOM;
}
