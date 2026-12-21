import { PixelsPerInch } from 'pdfjs-dist/legacy/build/pdf.mjs';

/** Manual zoom steps of the PDF reader (spec 09), in percent. */
export const ZOOM_STEPS = [50, 75, 100, 125, 150, 175, 200, 250, 300] as const;

type ZoomPercent = (typeof ZOOM_STEPS)[number];

/** Zoom of the PDF reader: `fit-width` (each page fits the viewport width) or a manual percent. */
export type PdfZoom = { mode: 'fit-width' } | { mode: 'percent'; percent: ZoomPercent };

/** Widest a page gets in `fit-width` mode (CSS px), so pages stay readable on very wide screens. */
export const FIT_WIDTH_MAX_PX = 960;

/** Space left on each side of a `fit-width` page (CSS px). */
export const PAGE_SIDE_PADDING_PX = 24;

/** `100 %` in PDF.js terms: 1 PDF point (1/72 in) expressed in CSS px (1/96 in). */
const PDF_TO_CSS_UNITS = PixelsPerInch.PDF_TO_CSS_UNITS;

/** Default zoom of the PDF reader. */
export const FIT_WIDTH: PdfZoom = { mode: 'fit-width' };

/**
 * Scale to pass to `page.getViewport({ scale })` for `zoom`. In `fit-width` each page gets its own
 * scale from its own scale-1 width, so pages of mixed widths all show the same width. Always
 * finite and > 0: the target width is floored at 1 px, an unknown page width falls back to real
 * size (scale 1) and an invalid percent falls back to 100 %.
 */
export function zoomScale(zoom: PdfZoom, pageWidthAt1: number, viewportWidth: number): number {
  if (zoom.mode === 'percent') {
    const percent = Number.isFinite(zoom.percent) && zoom.percent > 0 ? zoom.percent : 100;
    return (percent / 100) * PDF_TO_CSS_UNITS;
  }

  if (!Number.isFinite(pageWidthAt1) || pageWidthAt1 <= 0) return 1;
  const viewport = Number.isFinite(viewportWidth) ? viewportWidth : 0;
  const targetWidth = Math.max(1, Math.min(viewport - 2 * PAGE_SIDE_PADDING_PX, FIT_WIDTH_MAX_PX));
  return targetWidth / pageWidthAt1;
}

/** The current scale as a whole percent (e.g. `100 %` at real size); 0 for an invalid scale. */
export function effectivePercent(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 0;
  return Math.round((scale / PDF_TO_CSS_UNITS) * 100);
}

/**
 * Next manual step strictly above the current effective size; at or above 300 % it stays at 300 %.
 * `current` is part of the contract but the effective percent decides: in `fit-width` the actual
 * size depends on the viewport and on each page's width, so the zoom mode alone does not say which
 * step comes next (fit-width at 87 % → `100 %`, not `50 %`).
 */
export function zoomIn(current: PdfZoom, currentEffectivePercent: number): PdfZoom {
  void current;
  const reference = Number.isFinite(currentEffectivePercent) ? currentEffectivePercent : 0;
  for (const step of ZOOM_STEPS) {
    if (step > reference) return { mode: 'percent', percent: step };
  }
  return { mode: 'percent', percent: 300 };
}

/**
 * Next manual step strictly below the current effective size; at or below 50 % it stays at 50 %.
 * The effective percent decides, for the same reason as in {@link zoomIn} (fit-width at 87 % →
 * `75 %`).
 */
export function zoomOut(current: PdfZoom, currentEffectivePercent: number): PdfZoom {
  void current;
  const reference = Number.isFinite(currentEffectivePercent) ? currentEffectivePercent : 0;
  for (let index = ZOOM_STEPS.length - 1; index >= 0; index -= 1) {
    const step = ZOOM_STEPS[index];
    if (step !== undefined && step < reference) return { mode: 'percent', percent: step };
  }
  return { mode: 'percent', percent: 50 };
}
