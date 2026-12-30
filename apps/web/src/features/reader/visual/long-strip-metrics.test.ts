import { describe, expect, it } from 'vitest';
import {
  FALLBACK_VIEWPORT_WIDTH,
  LONG_STRIP_MAX_WIDTH,
  anchorAt,
  captureViewportAnchor,
  clampPageIndex,
  computeColumnWidth,
  computeOverscanCount,
  estimateDefaultPageHeight,
  isInteractiveTarget,
  isTapGesture,
  measureDocumentTop,
  offsetForAnchor,
  pageIndexAt,
  resolveCurrentPageIndex,
  scrollYForViewportAnchor,
  stackPages,
} from './long-strip-metrics';
import type { PageSpan } from './long-strip-metrics';

describe('computeColumnWidth', () => {
  it('caps fit=screen at 900 px on desktop viewports', () => {
    expect(computeColumnWidth(1440, 'screen')).toBe(LONG_STRIP_MAX_WIDTH);
    expect(computeColumnWidth(900, 'screen')).toBe(900);
    expect(computeColumnWidth(800, 'screen')).toBe(800);
  });

  it('uses full viewport width for fit=width on desktop', () => {
    expect(computeColumnWidth(1440, 'width')).toBe(1440);
    expect(computeColumnWidth(1280, 'width')).toBe(1280);
  });

  it('always uses full viewport width below 768 px regardless of fit', () => {
    expect(computeColumnWidth(767, 'screen')).toBe(767);
    expect(computeColumnWidth(767, 'width')).toBe(767);
    expect(computeColumnWidth(390, 'screen')).toBe(390);
    expect(computeColumnWidth(390, 'width')).toBe(390);
  });

  it('falls back when viewport width is non-positive', () => {
    expect(computeColumnWidth(0, 'width')).toBe(FALLBACK_VIEWPORT_WIDTH);
    expect(computeColumnWidth(0, 'screen')).toBe(LONG_STRIP_MAX_WIDTH);
  });
});

describe('height estimation and measured height map', () => {
  it('estimates unmeasured pages using a 5:7 ratio of the column width', () => {
    expect(estimateDefaultPageHeight(900)).toBe(1260);
    expect(estimateDefaultPageHeight(500)).toBe(700);
    expect(estimateDefaultPageHeight(390)).toBe(546);
  });

  it('stacks the pages with the gap between them only, and finds one page for any point', () => {
    const heights = [1000, 500, 800];
    const stack = stackPages(3, 48, (index) => ({ width: 900, height: heights[index]! }));
    expect(stack.offsets).toEqual([0, 1048, 1596]);
    expect(stack.totalHeight).toBe(2396);
    expect(stackPages(0, 48, () => ({ width: 0, height: 0 })).totalHeight).toBe(0);
    expect(stackPages(1, 48, () => ({ width: 900, height: 700 })).totalHeight).toBe(700);

    expect(pageIndexAt(stack, -50)).toBe(0);
    expect(pageIndexAt(stack, 999)).toBe(0);
    // Inside the gap after page 0.
    expect(pageIndexAt(stack, 1030)).toBe(0);
    expect(pageIndexAt(stack, 1048)).toBe(1);
    expect(pageIndexAt(stack, 1596)).toBe(2);
    expect(pageIndexAt(stack, 99_999)).toBe(2);
  });

  it('keeps a point as a page and a fraction, also in a gap or past the last page', () => {
    const size = (height: number) => () => ({ width: 900, height });
    const wide = stackPages(3, 48, size(1000));
    const narrow = stackPages(3, 0, size(600));

    expect(anchorAt(wide, 250)).toEqual({ pageIndex: 0, fraction: 0.25 });
    expect(offsetForAnchor(narrow, anchorAt(wide, 250))).toBe(150);

    const inGap = anchorAt(wide, 1030);
    expect(inGap).toEqual({ pageIndex: 0, fraction: 1, extra: 30 });
    expect(offsetForAnchor(wide, inGap)).toBe(1030);
    // The gap is gone: the point is the end of the page.
    expect(offsetForAnchor(narrow, inGap)).toBe(600);

    // Past the last page (over the end card) the distance from it is kept whole.
    const past = anchorAt(wide, 3096 + 200);
    expect(past).toEqual({ pageIndex: 2, fraction: 1, extra: 200 });
    expect(offsetForAnchor(narrow, past)).toBe(2000);
  });

  it('captures and restores the page fraction at the middle of the viewport', () => {
    const items: PageSpan[] = [
      { index: 0, start: 0, end: 3000 },
      { index: 1, start: 3000, end: 6000 },
    ];
    // scrollY=1200, viewportHeight=900 -> center=1650 -> page 0, fraction=1650/3000 = 0.55
    const anchor = captureViewportAnchor(items, 1200, 900);
    expect(anchor).toEqual({ pageIndex: 0, fraction: 0.55 });

    // Column narrows so page 0 is now 2000px tall -> 0.55 * 2000 - 450 = 650
    expect(scrollYForViewportAnchor(anchor!, 0, 2000, 900)).toBeCloseTo(650, 6);
    // Column widens back to 3000px -> 0.55 * 3000 - 450 = 1200
    expect(scrollYForViewportAnchor(anchor!, 0, 3000, 900)).toBeCloseTo(1200, 6);
  });
});

describe('computeOverscanCount', () => {
  it('covers approximately two viewports above and below', () => {
    // 900px viewport -> 1800px overscan / 1260px page -> 2 pages each side
    expect(computeOverscanCount(900, 1260)).toBe(2);
    // Mobile 844px viewport -> 1688px overscan / 546px page -> 4 pages each side
    expect(computeOverscanCount(844, 546)).toBe(4);
    // Never drops below 1
    expect(computeOverscanCount(200, 2000)).toBe(1);
  });

  it('never asks for more than 12 pages on each side', () => {
    expect(computeOverscanCount(844, 55)).toBe(12);
    expect(computeOverscanCount(2000, 1)).toBe(12);
  });
});

describe('resolveCurrentPageIndex', () => {
  const items: PageSpan[] = [
    { index: 0, start: 0, end: 1260 },
    { index: 1, start: 1260, end: 2520 },
    { index: 2, start: 2520, end: 3780 },
    { index: 3, start: 3780, end: 5040 },
  ];

  it('picks the page crossing the viewport vertical center', () => {
    // scrollY=0, viewport=800 -> center=400 -> page 0
    expect(
      resolveCurrentPageIndex({
        items,
        total: 4,
        scrollY: 0,
        viewportHeight: 800,
        documentHeight: 5400,
      }),
    ).toBe(0);

    // scrollY=859 -> center=1259 -> still page 0
    expect(
      resolveCurrentPageIndex({
        items,
        total: 4,
        scrollY: 859,
        viewportHeight: 800,
        documentHeight: 5400,
      }),
    ).toBe(0);

    // scrollY=860 -> center=1260 -> crosses into page 1
    expect(
      resolveCurrentPageIndex({
        items,
        total: 4,
        scrollY: 860,
        viewportHeight: 800,
        documentHeight: 5400,
      }),
    ).toBe(1);

    // scrollY=2400 -> center=2800 -> page 2
    expect(
      resolveCurrentPageIndex({
        items,
        total: 4,
        scrollY: 2400,
        viewportHeight: 800,
        documentHeight: 5400,
      }),
    ).toBe(2);
  });

  it('returns the last page when scroll is within 2 px of the bottom of the document', () => {
    // Even if center falls on page 2 (scrollY=4598 -> center=4998 is page 3; test with tall end card
    // where center would still be on an earlier page if bottom rule did not apply).
    const shortEndItems: PageSpan[] = [
      { index: 0, start: 0, end: 1200 },
      { index: 1, start: 1200, end: 2400 },
      { index: 2, start: 2400, end: 2500 }, // very short last page
    ];
    // documentHeight = 2600, viewportHeight = 800 -> max scrollY = 1800
    // At scrollY = 1798 (2 px from bottom): center = 2198 (inside page 1), but bottom rule wins -> page 2
    expect(
      resolveCurrentPageIndex({
        items: shortEndItems,
        total: 3,
        scrollY: 1798,
        viewportHeight: 800,
        documentHeight: 2600,
      }),
    ).toBe(2);

    // At scrollY = 1800 (exact bottom) -> page 2
    expect(
      resolveCurrentPageIndex({
        items: shortEndItems,
        total: 3,
        scrollY: 1800,
        viewportHeight: 800,
        documentHeight: 2600,
      }),
    ).toBe(2);

    // At scrollY = 1797 (3 px from bottom) -> not at bottom, falls back to viewport center (2197 -> page 1)
    expect(
      resolveCurrentPageIndex({
        items: shortEndItems,
        total: 3,
        scrollY: 1797,
        viewportHeight: 800,
        documentHeight: 2600,
      }),
    ).toBe(1);
  });

  it('does not trigger the bottom rule when documentHeight is not taller than the viewport', () => {
    expect(
      resolveCurrentPageIndex({
        items,
        total: 4,
        scrollY: 0,
        viewportHeight: 800,
        documentHeight: 0,
      }),
    ).toBe(0);
  });

  it('handles centers before the first item or past the last item (over the end card)', () => {
    const shifted: PageSpan[] = [
      { index: 2, start: 2520, end: 3780 },
      { index: 3, start: 3780, end: 5040 },
    ];
    expect(
      resolveCurrentPageIndex({
        items: shifted,
        total: 4,
        scrollY: 0,
        viewportHeight: 800,
        documentHeight: 6000,
      }),
    ).toBe(2);
    expect(
      resolveCurrentPageIndex({
        items: shifted,
        total: 4,
        scrollY: 4800,
        viewportHeight: 800,
        documentHeight: 6000,
      }),
    ).toBe(3);
  });
});

describe('isTapGesture and isInteractiveTarget', () => {
  it('recognizes pointer down/up with < 10 px movement and no scroll as a tap', () => {
    const origin = { pointerId: 1, x: 100, y: 200, scrollY: 500 };
    expect(isTapGesture(origin, 100, 200, 500, false)).toBe(true);
    expect(isTapGesture(origin, 106, 207, 500, false)).toBe(true); // hypot(6, 7) = 9.22 < 10
  });

  it('rejects drags >= 10 px or gestures interrupted by scroll', () => {
    const origin = { pointerId: 1, x: 100, y: 200, scrollY: 500 };
    expect(isTapGesture(origin, 110, 200, 500, false)).toBe(false); // 10 px exact
    expect(isTapGesture(origin, 108, 208, 500, false)).toBe(false); // hypot(8, 8) = 11.31 >= 10
    expect(isTapGesture(origin, 100, 200, 500, true)).toBe(false); // scroll event occurred
    expect(isTapGesture(origin, 100, 200, 505, false)).toBe(false); // scrollY changed
  });

  it('detects interactive descendants inside the end card', () => {
    const wrapper = document.createElement('div');
    const link = document.createElement('a');
    link.href = '/obra/1';
    const span = document.createElement('span');
    link.appendChild(span);
    const button = document.createElement('button');
    const img = document.createElement('img');
    wrapper.append(link, button, img);

    expect(isInteractiveTarget(link)).toBe(true);
    expect(isInteractiveTarget(span)).toBe(true);
    expect(isInteractiveTarget(button)).toBe(true);
    expect(isInteractiveTarget(img)).toBe(false);
    expect(isInteractiveTarget(wrapper)).toBe(false);
    expect(isInteractiveTarget(null)).toBe(false);
  });
});

describe('clampPageIndex and measureDocumentTop', () => {
  it('clamps page indices into 0..total-1', () => {
    expect(clampPageIndex(-5, 10)).toBe(0);
    expect(clampPageIndex(0, 10)).toBe(0);
    expect(clampPageIndex(9, 10)).toBe(9);
    expect(clampPageIndex(99, 10)).toBe(9);
    expect(clampPageIndex(3, 0)).toBe(0);
  });

  it('computes document offset relative to window.scrollY', () => {
    const originalScrollY = window.scrollY;
    Object.defineProperty(window, 'scrollY', { value: 150, configurable: true });
    try {
      expect(measureDocumentTop({ getBoundingClientRect: () => ({ top: 40 }) as DOMRect })).toBe(
        190,
      );
      expect(measureDocumentTop({ getBoundingClientRect: () => ({ top: -300 }) as DOMRect })).toBe(
        0,
      );
    } finally {
      Object.defineProperty(window, 'scrollY', { value: originalScrollY, configurable: true });
    }
  });
});
