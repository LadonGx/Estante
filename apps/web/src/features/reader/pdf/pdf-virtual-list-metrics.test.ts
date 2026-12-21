import { describe, expect, it } from 'vitest';
import {
  PAGE_GAP_PX,
  buildPageSpans,
  captureHorizontalRatio,
  captureScrollAnchor,
  clampPdfPageNumber,
  computeContentWidth,
  computePageCssSize,
  computePageSpan,
  computePdfOverscan,
  getPageSizeAt1,
  hasPageSizeChanged,
  resolveCurrentPdfPage,
  restoreScrollLeftForAnchor,
  restoreScrollTopForAnchor,
} from './pdf-virtual-list-metrics';
import type { PdfPageSpan } from './pdf-virtual-list-metrics';
import type { PdfPageSize } from './types';
import { FIT_WIDTH, PAGE_SIDE_PADDING_PX, zoomScale } from './zoom';
import type { PdfZoom } from './zoom';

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

  it('computes CSS dimensions from zoomScale for fit-width and percent modes', () => {
    // Viewport 1200 -> fit-width target = min(1200 - 48, 960) = 960
    const fitPortrait = computePageCssSize(portrait, FIT_WIDTH, 1200);
    expect(fitPortrait.width).toBeCloseTo(960, 4);
    expect(fitPortrait.height).toBeCloseTo(1280, 4);

    // Landscape at fit-width also fits 960 px wide, with shorter height (640 px)
    const fitLandscape = computePageCssSize(landscape, FIT_WIDTH, 1200);
    expect(fitLandscape.width).toBeCloseTo(960, 4);
    expect(fitLandscape.height).toBeCloseTo(640, 4);

    // Percent zoom uses zoomScale(percent) directly
    const zoom150: PdfZoom = { mode: 'percent', percent: 150 };
    const scale150 = zoomScale(zoom150, portrait.width, 1200);
    const pctPortrait = computePageCssSize(portrait, zoom150, 1200);
    expect(pctPortrait.width).toBeCloseTo(portrait.width * scale150, 4);
    expect(pctPortrait.height).toBeCloseTo(portrait.height * scale150, 4);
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

describe('scroll anchor capture and restore', () => {
  const initialSize: PdfPageSize = { width: 600, height: 800 };
  const mixedSizes = new Map<number, PdfPageSize>([
    [1, { width: 600, height: 800 }],
    [2, { width: 900, height: 600 }], // landscape
    [3, { width: 600, height: 1000 }], // tall portrait
    [4, { width: 600, height: 800 }],
  ]);

  it('round-trips page number and vertical ratio across scale changes with mixed page sizes', () => {
    const viewportWidth = 1200;
    const viewportHeight = 800;
    const oldZoom: PdfZoom = { mode: 'percent', percent: 100 };
    const newZoom: PdfZoom = { mode: 'percent', percent: 200 };

    const oldSpans = buildPageSpans(
      4,
      mixedSizes,
      initialSize,
      oldZoom,
      viewportWidth,
      PAGE_GAP_PX,
    );
    const oldLastEnd = oldSpans[oldSpans.length - 1]!.end;
    const oldPage3 = oldSpans[2]!;
    // Place viewport center 35% into page 3
    const expectedRatio = 0.35;
    const oldScrollY = Math.round(
      oldPage3.start + expectedRatio * (oldPage3.end - oldPage3.start) - viewportHeight / 2,
    );

    const anchor = captureScrollAnchor({
      items: oldSpans,
      numPages: 4,
      scrollY: oldScrollY,
      scrollX: 0,
      viewportWidth,
      viewportHeight,
      scrollHeight: oldLastEnd + 300,
      contentWidth: viewportWidth,
    });

    expect(anchor.pageNumber).toBe(3);
    expect(anchor.ratio).toBeCloseTo(expectedRatio, 2);

    // Restore at 200% zoom
    const newPage3 = computePageSpan(
      anchor.pageNumber,
      4,
      mixedSizes,
      initialSize,
      newZoom,
      viewportWidth,
      PAGE_GAP_PX,
    );
    const restoredScrollY = restoreScrollTopForAnchor(anchor, newPage3, viewportHeight);

    // Capturing again at the restored scroll position yields the exact same page and ratio
    const newSpans = buildPageSpans(
      4,
      mixedSizes,
      initialSize,
      newZoom,
      viewportWidth,
      PAGE_GAP_PX,
    );
    const newLastEnd = newSpans[newSpans.length - 1]!.end;
    const roundTripped = captureScrollAnchor({
      items: newSpans,
      numPages: 4,
      scrollY: restoredScrollY,
      scrollX: 0,
      viewportWidth,
      viewportHeight,
      scrollHeight: newLastEnd + 300,
      contentWidth: viewportWidth,
    });

    expect(roundTripped.pageNumber).toBe(3);
    expect(roundTripped.ratio).toBeCloseTo(anchor.ratio, 2);
  });

  it('round-trips across fit-width and viewport resize with mixed page sizes', () => {
    const oldSpans = buildPageSpans(4, mixedSizes, initialSize, FIT_WIDTH, 1200, PAGE_GAP_PX);
    const oldPage2 = oldSpans[1]!;
    const oldScrollY = Math.round(oldPage2.start + 0.6 * (oldPage2.end - oldPage2.start) - 800 / 2);

    const anchor = captureScrollAnchor({
      items: oldSpans,
      numPages: 4,
      scrollY: oldScrollY,
      scrollX: 0,
      viewportWidth: 1200,
      viewportHeight: 800,
      scrollHeight: 5000,
      contentWidth: 1200,
    });

    expect(anchor.pageNumber).toBe(2);
    expect(anchor.ratio).toBeCloseTo(0.6, 2);

    // Resize to a narrow mobile viewport (480x700)
    const newPage2 = computePageSpan(2, 4, mixedSizes, initialSize, FIT_WIDTH, 480, PAGE_GAP_PX);
    const restoredScrollY = restoreScrollTopForAnchor(anchor, newPage2, 700);
    const newSpans = buildPageSpans(4, mixedSizes, initialSize, FIT_WIDTH, 480, PAGE_GAP_PX);
    const afterResize = captureScrollAnchor({
      items: newSpans,
      numPages: 4,
      scrollY: restoredScrollY,
      scrollX: 0,
      viewportWidth: 480,
      viewportHeight: 700,
      scrollHeight: 5000,
      contentWidth: 480,
    });

    expect(afterResize.pageNumber).toBe(2);
    expect(afterResize.ratio).toBeCloseTo(anchor.ratio, 2);
  });

  it('preserves horizontal center ratio when zooming in and clamps to 0 when zooming out', () => {
    // Centered before zoom (content fits viewport): ratio = 0.5
    const centeredRatio = captureHorizontalRatio(0, 1000, 1000);
    expect(centeredRatio).toBe(0.5);
    // Zooming in to 2000 px wide centers at scrollX = 500
    expect(restoreScrollLeftForAnchor(centeredRatio, 1000, 2000)).toBe(500);

    // Scrolled right while zoomed (scrollX = 800, viewport = 1000, content = 2000 -> center = 1300 -> ratio = 0.65)
    const rightRatio = captureHorizontalRatio(800, 1000, 2000);
    expect(rightRatio).toBeCloseTo(0.65, 4);
    // Zooming further to 2600 px -> center = 1690 -> scrollX = 1190
    expect(restoreScrollLeftForAnchor(rightRatio, 1000, 2600)).toBe(1190);

    // Zooming back out to fit viewport -> scrollX = 0
    expect(restoreScrollLeftForAnchor(rightRatio, 1000, 1000)).toBe(0);
  });
});
