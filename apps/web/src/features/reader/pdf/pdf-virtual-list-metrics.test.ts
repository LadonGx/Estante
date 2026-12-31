import { describe, expect, it } from 'vitest';
import {
  clampPdfPageNumber,
  computeContentWidth,
  computePageCssSize,
  computePdfOverscan,
  computeSideFraction,
  getPageSizeAt1,
  hasPageSizeChanged,
  isPushedToEnd,
  resolveCurrentPdfPage,
  scrollLeftForSide,
} from './pdf-virtual-list-metrics';
import type { PdfPageSpan } from './pdf-virtual-list-metrics';
import type { PdfPageSize } from './types';
import { PAGE_SIDE_PADDING_PX, zoomScale } from './zoom';

describe('clampPdfPageNumber', () => {
  it('clamps 1-based page numbers to 1..numPages', () => {
    expect(clampPdfPageNumber(-5, 10)).toBe(1);
    expect(clampPdfPageNumber(0, 10)).toBe(1);
    expect(clampPdfPageNumber(1, 10)).toBe(1);
    expect(clampPdfPageNumber(4.9, 10)).toBe(4);
    expect(clampPdfPageNumber(10, 10)).toBe(10);
    expect(clampPdfPageNumber(999, 10)).toBe(10);
    expect(clampPdfPageNumber(Number.NaN, 10)).toBe(1);
    expect(clampPdfPageNumber(5, 0)).toBe(1);
  });
});

describe('item sizes from zoom and size map', () => {
  const portrait: PdfPageSize = { width: 600, height: 800 };
  const landscape: PdfPageSize = { width: 900, height: 600 };

  it('uses known scale-1 sizes from the map and falls back to initialPageSize', () => {
    const pageSizes = new Map<number, PdfPageSize>([[2, landscape]]);
    expect(getPageSizeAt1(pageSizes, 1, portrait)).toEqual(portrait);
    expect(getPageSizeAt1(pageSizes, 2, portrait)).toEqual(landscape);
    expect(getPageSizeAt1(pageSizes, 3, portrait)).toEqual(portrait);
  });

  it('computes CSS dimensions from zoomScale: a percent of the fitted width', () => {
    // Area 1200 -> a page is min(1200 - 48, 960) = 960 px wide at 100 %
    const fitPortrait = computePageCssSize(portrait, 100, 1200);
    expect(fitPortrait.width).toBeCloseTo(960, 4);
    expect(fitPortrait.height).toBeCloseTo(1280, 4);

    // A landscape page is 960 px wide too, and shorter
    const fitLandscape = computePageCssSize(landscape, 100, 1200);
    expect(fitLandscape.width).toBeCloseTo(960, 4);
    expect(fitLandscape.height).toBeCloseTo(640, 4);

    const scale150 = zoomScale(150, portrait.width, 1200);
    const zoomed = computePageCssSize(portrait, 150, 1200);
    expect(zoomed.width).toBeCloseTo(portrait.width * scale150, 4);
    expect(zoomed.height).toBeCloseTo(1920, 4);
  });

  it('detects meaningful scale-1 size changes and ignores sub-0.01 noise', () => {
    expect(hasPageSizeChanged(portrait, { width: 600.004, height: 799.997 })).toBe(false);
    expect(hasPageSizeChanged(portrait, landscape)).toBe(true);
  });

  it('chooses overscan 1 when a page is taller than the viewport and 2 otherwise', () => {
    expect(computePdfOverscan(800, 1200)).toBe(1);
    expect(computePdfOverscan(800, 801)).toBe(1);
    expect(computePdfOverscan(800, 800)).toBe(2);
    expect(computePdfOverscan(800, 500)).toBe(2);
  });

  it('expands content width only when widest page + 2x side padding exceeds viewport', () => {
    expect(computeContentWidth([960, 800], 1200, PAGE_SIDE_PADDING_PX)).toBe(1200);
    expect(computeContentWidth([1400, 960], 1200, PAGE_SIDE_PADDING_PX)).toBe(
      1400 + 2 * PAGE_SIDE_PADDING_PX,
    );
  });
});

describe('resolveCurrentPdfPage', () => {
  // 4 pages with mixed heights and 16 px gaps:
  // Page 1: [0, 1000)
  // Gap 1-2: [1000, 1016)
  // Page 2: [1016, 1616)  (short landscape page, height 600)
  // Gap 2-3: [1616, 1632)
  // Page 3: [1632, 2832)  (tall page, height 1200)
  // Gap 3-4: [2832, 2848)
  // Page 4: [2848, 3448)  (height 600)
  const mixedItems: PdfPageSpan[] = [
    { pageNumber: 1, start: 0, end: 1000 },
    { pageNumber: 2, start: 1016, end: 1616 },
    { pageNumber: 3, start: 1632, end: 2832 },
    { pageNumber: 4, start: 2848, end: 3448 },
  ];

  it('picks the page crossing the viewport vertical center (first, middle, mixed heights)', () => {
    // scrollY=0, viewport=800 -> center=400 -> page 1
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 0,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(1);

    // scrollY=599 -> center=999 -> still page 1
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 599,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(1);

    // scrollY=900 -> center=1300 -> inside short page 2 [1016, 1616)
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 900,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(2);

    // scrollY=1800 -> center=2200 -> inside tall page 3 [1632, 2832)
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 1800,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(3);
  });

  it('picks the nearest page below when the viewport center falls in a gap', () => {
    // center=1000 is the start of gap 1-2 [1000, 1016) -> page 2
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 600,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(2);

    // center=1008 is the middle of gap 1-2 -> page 2
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 608,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(2);

    // center=1624 is in gap 2-3 -> page 3
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 1224,
        viewportHeight: 800,
        scrollHeight: 3800,
      }),
    ).toBe(3);
  });

  it('returns the last page when scrolled to the bottom (within 1 px), even if center is above it', () => {
    // scrollHeight=3648, viewport=800 -> max scrollY=2848; at scrollY=2847 -> bottom rule wins
    const shortLastPageItems: PdfPageSpan[] = [
      { pageNumber: 1, start: 0, end: 1200 },
      { pageNumber: 2, start: 1216, end: 2416 },
      { pageNumber: 3, start: 2432, end: 2532 }, // very short last page + endCard pushes scrollHeight to 2700
    ];
    // scrollY=1899, viewport=800 -> scrollY + viewport = 2699 >= 2700 - 1 -> page 3
    // (center would be 2299, still inside page 2, so bottom rule must override)
    expect(
      resolveCurrentPdfPage({
        items: shortLastPageItems,
        numPages: 3,
        scrollY: 1899,
        viewportHeight: 800,
        scrollHeight: 2700,
      }),
    ).toBe(3);

    // 2 px from bottom -> not at bottom, falls back to viewport center (2298 -> page 2)
    expect(
      resolveCurrentPdfPage({
        items: shortLastPageItems,
        numPages: 3,
        scrollY: 1898,
        viewportHeight: 800,
        scrollHeight: 2700,
      }),
    ).toBe(2);
  });

  it('subtracts listOffsetTop from the viewport center', () => {
    // listOffsetTop=100, scrollY=650, viewport=800 -> centerInList = 650 + 400 - 100 = 950 -> page 1
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 650,
        viewportHeight: 800,
        scrollHeight: 3800,
        listOffsetTop: 100,
      }),
    ).toBe(1);
  });

  it('does not trigger the bottom rule when the document is not taller than the viewport', () => {
    expect(
      resolveCurrentPdfPage({
        items: mixedItems,
        numPages: 4,
        scrollY: 0,
        viewportHeight: 800,
        scrollHeight: 0,
      }),
    ).toBe(1);
  });
});

describe('the sideways point', () => {
  it('is the middle of a page that fits, and comes back after zooming in', () => {
    const fraction = computeSideFraction(0, 1000, 1000, 952);
    expect(fraction).toBe(0.5);
    // 2000 px of content in 1000: the middle is at scrollLeft 500
    expect(scrollLeftForSide(fraction, 1000, 2000, 1952)).toBe(500);
  });

  it('round-trips across content widths and clamps to the range', () => {
    const fraction = computeSideFraction(800, 1000, 2000, 1952);
    expect(scrollLeftForSide(fraction, 1000, 2000, 1952)).toBeCloseTo(800, 6);
    expect(scrollLeftForSide(fraction, 1000, 2600, 2552)).toBeGreaterThan(800);
    expect(scrollLeftForSide(fraction, 1000, 1000, 952)).toBe(0);
    expect(scrollLeftForSide(2, 1000, 2000, 1952)).toBe(1000);
  });

  it('is the middle while the page width is unknown', () => {
    expect(computeSideFraction(10, 1000, 1000, 0)).toBe(0.5);
  });
});

describe('isPushedToEnd', () => {
  it('is a position the document no longer reaches, now at its end', () => {
    expect(isPushedToEnd(5000, 3000, 3000)).toBe(true);
    expect(isPushedToEnd(3040, 3000, 3000)).toBe(true);
  });

  it('is not a person leaving the end, nor any scroll that could have stayed', () => {
    expect(isPushedToEnd(3000, 2999, 3000)).toBe(false);
    expect(isPushedToEnd(3000, 2900, 3000)).toBe(false);
    expect(isPushedToEnd(1000, 900, 3000)).toBe(false);
    // The document got shorter, but the window is nowhere near its end: somebody scrolled.
    expect(isPushedToEnd(5000, 1000, 3000)).toBe(false);
  });
});
