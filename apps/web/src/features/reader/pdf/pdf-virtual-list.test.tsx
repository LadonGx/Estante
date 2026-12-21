import { createRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDF_LABELS } from '../../../constants/labels';
import {
  PAGE_GAP_PX,
  computePageCssSize,
  computePageSpan,
  computePdfOverscan,
  restoreScrollTopForAnchor,
} from './pdf-virtual-list-metrics';
import { PdfVirtualList } from './pdf-virtual-list';
import type { PdfPageSlot, PdfVirtualListHandle } from './pdf-virtual-list';
import type { PdfPageSize } from './types';
import { FIT_WIDTH, PAGE_SIDE_PADDING_PX, effectivePercent, zoomScale } from './zoom';
import type { PdfZoom } from './zoom';

function setWindowMetrics(opts: {
  innerWidth?: number;
  clientWidth?: number;
  innerHeight?: number;
  scrollY?: number;
  scrollX?: number;
  scrollHeight?: number;
}): void {
  if (opts.innerWidth !== undefined) {
    Object.defineProperty(window, 'innerWidth', { value: opts.innerWidth, configurable: true });
  }
  if (opts.clientWidth !== undefined) {
    Object.defineProperty(document.documentElement, 'clientWidth', {
      value: opts.clientWidth,
      configurable: true,
    });
  }
  if (opts.innerHeight !== undefined) {
    Object.defineProperty(window, 'innerHeight', { value: opts.innerHeight, configurable: true });
  }
  if (opts.scrollY !== undefined) {
    Object.defineProperty(window, 'scrollY', { value: opts.scrollY, configurable: true });
  }
  if (opts.scrollX !== undefined) {
    Object.defineProperty(window, 'scrollX', { value: opts.scrollX, configurable: true });
  }
  if (opts.scrollHeight !== undefined) {
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: opts.scrollHeight,
      configurable: true,
    });
  }
}

describe('PdfVirtualList', () => {
  const originalScrollTo = window.scrollTo;
  const originalRaf = window.requestAnimationFrame;
  const originalCancelRaf = window.cancelAnimationFrame;

  let scrollToSpy: ReturnType<typeof vi.fn>;
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;

  function flushRaf(): void {
    const pending = Array.from(rafCallbacks.values());
    rafCallbacks.clear();
    for (const cb of pending) {
      cb(16);
    }
  }

  function settleInitialJump(): void {
    act(() => {
      flushRaf();
      flushRaf();
      flushRaf();
    });
  }

  const defaultPageSize: PdfPageSize = { width: 600, height: 800 };

  beforeEach(() => {
    scrollToSpy = vi.fn((arg?: ScrollToOptions | number, y?: number) => {
      if (typeof arg === 'number') {
        Object.defineProperty(window, 'scrollX', { value: arg, configurable: true });
        Object.defineProperty(window, 'scrollY', { value: y ?? 0, configurable: true });
      } else if (arg) {
        if (arg.top !== undefined) {
          Object.defineProperty(window, 'scrollY', { value: arg.top, configurable: true });
        }
        if (arg.left !== undefined) {
          Object.defineProperty(window, 'scrollX', { value: arg.left, configurable: true });
        }
      }
    });
    window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo;

    rafCallbacks = new Map();
    nextRafId = 1;
    window.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });

    setWindowMetrics({
      innerWidth: 1200,
      clientWidth: 1200,
      innerHeight: 800,
      scrollY: 0,
      scrollX: 0,
      scrollHeight: 0,
    });
  });

  afterEach(() => {
    window.scrollTo = originalScrollTo;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
  });

  it('renders only a bounded window of pages out of 300 pages and exposes an accessible region', () => {
    const renderedPages = new Set<number>();
    const renderPage = vi.fn((slot: PdfPageSlot) => {
      renderedPages.add(slot.pageNumber);
      return <div data-testid={`pdf-page-${slot.pageNumber}`}>Page {slot.pageNumber}</div>;
    });

    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    setWindowMetrics({ scrollHeight: 300 * (cssSize.height + PAGE_GAP_PX) + 400 });

    render(
      <PdfVirtualList
        numPages={300}
        initialPageNumber={1}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={renderPage}
        endCard={<div data-testid="end-card">Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    const region = screen.getByRole('region', { name: PDF_LABELS.document });
    expect(region).toBeInTheDocument();
    expect(region.getAttribute('tabindex')).toBeNull();

    const slots = region.querySelectorAll('[data-page-number]');
    // Page height is 1280 > 800 viewport -> overscan = 1, so only ~2-4 pages mount out of 300.
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.length).toBeLessThanOrEqual(4);
    expect(renderedPages.size).toBeLessThanOrEqual(4);
    expect(screen.getByTestId('pdf-page-1')).toBeInTheDocument();
    expect(screen.queryByTestId('pdf-page-50')).not.toBeInTheDocument();
  });

  it('scrolls to initialPageNumber - 1 on mount, fires onInitialJumpDone once, and blocks onCurrentPageChange before settling', () => {
    const onInitialJumpDone = vi.fn();
    const onCurrentPageChange = vi.fn();
    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    const stride = cssSize.height + PAGE_GAP_PX;
    setWindowMetrics({ scrollHeight: 300 * stride + 400 });

    render(
      <PdfVirtualList
        numPages={300}
        initialPageNumber={50}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => <div data-testid={`pdf-page-${slot.pageNumber}`} />}
        endCard={<div>Fim</div>}
        onInitialJumpDone={onInitialJumpDone}
        onCurrentPageChange={onCurrentPageChange}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    // Mount scrolled directly to page 50 (index 49, align=start)
    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 49 * stride }));
    expect(onInitialJumpDone).not.toHaveBeenCalled();

    // Scroll events fired before initial jump settles must never report a current page
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onCurrentPageChange).not.toHaveBeenCalled();

    // After the scroll settles across two stable animation frames, onInitialJumpDone fires once
    settleInitialJump();
    expect(onInitialJumpDone).toHaveBeenCalledTimes(1);
    expect(onCurrentPageChange).not.toHaveBeenCalled();

    // Extra frames never re-fire onInitialJumpDone
    settleInitialJump();
    expect(onInitialJumpDone).toHaveBeenCalledTimes(1);

    // Subsequent user scroll to page 51 reports onCurrentPageChange(51) once
    setWindowMetrics({ scrollY: 50 * stride });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onCurrentPageChange).toHaveBeenCalledTimes(1);
    expect(onCurrentPageChange).toHaveBeenCalledWith(51);

    // Another scroll still centered on page 51 does not re-emit
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onCurrentPageChange).toHaveBeenCalledTimes(1);
  });

  it('calls onInitialJumpDone once even when initialPageNumber is 1', () => {
    const onInitialJumpDone = vi.fn();
    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    setWindowMetrics({ scrollHeight: 5 * (cssSize.height + PAGE_GAP_PX) + 300 });

    render(
      <PdfVirtualList
        numPages={5}
        initialPageNumber={1}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => <div>{slot.pageNumber}</div>}
        endCard={<div>Fim</div>}
        onInitialJumpDone={onInitialJumpDone}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 0 }));
    settleInitialJump();
    expect(onInitialJumpDone).toHaveBeenCalledTimes(1);
  });

  it('renders endCard as the last virtual item after the last page', () => {
    const smallPage: PdfPageSize = { width: 600, height: 200 };
    const cssSize = computePageCssSize(smallPage, { mode: 'percent', percent: 50 }, 1200);
    setWindowMetrics({ scrollHeight: 2 * (cssSize.height + PAGE_GAP_PX) + 300 });

    render(
      <PdfVirtualList
        numPages={2}
        initialPageNumber={1}
        initialPageSize={smallPage}
        zoom={{ mode: 'percent', percent: 50 }}
        renderPage={(slot) => <div data-testid={`pdf-page-${slot.pageNumber}`} />}
        endCard={<section data-testid="end-card">Próximo arquivo</section>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    const lastPage = screen.getByTestId('pdf-page-2');
    const endCard = screen.getByTestId('end-card');
    expect(endCard).toBeInTheDocument();
    expect(lastPage.compareDocumentPosition(endCard) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );

    const endCardWrapper = endCard.closest('[data-index]') as HTMLElement;
    expect(endCardWrapper.dataset.index).toBe('2');
    const translateMatch = /translateY\(([0-9.]+)px\)/.exec(endCardWrapper.style.transform);
    expect(translateMatch).not.toBeNull();
    expect(Number(translateMatch![1])).toBeCloseTo(2 * (cssSize.height + PAGE_GAP_PX), 2);
  });

  it('scrollToPage clamps out-of-range page numbers to 1..numPages', () => {
    const handleRef = createRef<PdfVirtualListHandle>();
    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    const stride = cssSize.height + PAGE_GAP_PX;
    setWindowMetrics({ scrollHeight: 20 * stride + 400 });

    render(
      <PdfVirtualList
        ref={handleRef}
        numPages={20}
        initialPageNumber={5}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => <div>{slot.pageNumber}</div>}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    settleInitialJump();
    scrollToSpy.mockClear();

    act(() => {
      handleRef.current?.scrollToPage(0);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));

    act(() => {
      handleRef.current?.scrollToPage(999);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 19 * stride }));

    act(() => {
      handleRef.current?.scrollToPage(10);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith(expect.objectContaining({ top: 9 * stride }));
  });

  it('updates item size on onPageSize and compensates scroll when a page above the current page resizes', () => {
    const slots = new Map<number, PdfPageSlot>();
    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    const stride = cssSize.height + PAGE_GAP_PX;
    setWindowMetrics({ scrollHeight: 10 * stride + 400 });

    const { container } = render(
      <PdfVirtualList
        numPages={10}
        initialPageNumber={2}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => {
          slots.set(slot.pageNumber, slot);
          return <div data-testid={`pdf-page-${slot.pageNumber}`} />;
        }}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    settleInitialJump();
    // Simulate scroll already settled at page 2 (scrollY = stride)
    setWindowMetrics({ scrollY: stride });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    scrollToSpy.mockClear();

    // Page 1 (above current page 2) turns out to be landscape: 900x600 -> at fit-width (960px), height becomes 640px (was 1280px, delta = -640)
    const landscapeSize: PdfPageSize = { width: 900, height: 600 };
    const newPage1Css = computePageCssSize(landscapeSize, FIT_WIDTH, 1200);
    const expectedDelta = newPage1Css.height - cssSize.height;

    act(() => {
      slots.get(1)?.onPageSize(1, landscapeSize);
    });

    const page1El = container.querySelector('[data-page-number="1"]') as HTMLElement;
    expect(page1El.style.height).toBe(`${newPage1Css.height}px`);
    expect(slots.get(1)?.estimatedSize.height).toBeCloseTo(newPage1Css.height, 4);

    // Scroll shifted by delta so page 2 stays fixed on screen
    expect(scrollToSpy).toHaveBeenCalledWith({
      top: Math.max(0, Math.round(stride + expectedDelta)),
      left: 0,
    });
  });

  it('restores the anchored page and vertical/horizontal ratio when zoom changes', () => {
    const zoom100: PdfZoom = { mode: 'percent', percent: 100 };
    const zoom200: PdfZoom = { mode: 'percent', percent: 200 };
    const page100 = computePageCssSize(defaultPageSize, zoom100, 1200);
    const stride100 = page100.height + PAGE_GAP_PX;
    const page200 = computePageCssSize(defaultPageSize, zoom200, 1200);
    const stride200 = page200.height + PAGE_GAP_PX;

    setWindowMetrics({ scrollHeight: 50 * stride200 + 400 });

    const baseProps = {
      numPages: 50,
      initialPageNumber: 10,
      initialPageSize: defaultPageSize,
      renderPage: (slot: PdfPageSlot) => <div>{slot.pageNumber}</div>,
      endCard: <div>Fim</div>,
      onInitialJumpDone: vi.fn(),
      onCurrentPageChange: vi.fn(),
      onEffectivePercentChange: vi.fn(),
    };

    const { rerender } = render(<PdfVirtualList {...baseProps} zoom={zoom100} />);
    settleInitialJump();

    // Place viewport center 40% down page 10 at 100% zoom
    const oldSpan10 = computePageSpan(10, 50, new Map(), defaultPageSize, zoom100, 1200);
    const scrollYAt100 = Math.round(oldSpan10.start + 0.4 * page100.height - 800 / 2);
    setWindowMetrics({ scrollY: scrollYAt100, scrollX: 0 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    scrollToSpy.mockClear();

    rerender(<PdfVirtualList {...baseProps} zoom={zoom200} />);

    // Expected vertical scroll restores the exact captured ratio into page 10 at 200% zoom
    const actualRatio = (scrollYAt100 + 800 / 2 - oldSpan10.start) / page100.height;
    const newSpan10 = computePageSpan(10, 50, new Map(), defaultPageSize, zoom200, 1200);
    const expectedTop = restoreScrollTopForAnchor({ ratio: actualRatio }, newSpan10, 800, 0);
    // At 200% zoom, page width = 600 * (2 * 96 / 72) = 1600 -> contentWidth = 1648 -> centered scrollX = (1648 - 1200) / 2 = 224
    const expectedContentWidth = Math.ceil(page200.width + 2 * PAGE_SIDE_PADDING_PX);
    const expectedLeft = Math.round(0.5 * expectedContentWidth - 1200 / 2);

    expect(scrollToSpy).toHaveBeenCalledWith({
      top: expectedTop,
      left: expectedLeft,
    });
    expect(
      Math.abs(expectedTop - (9 * stride200 + 0.4 * page200.height - 400)),
    ).toBeLessThanOrEqual(1);
    expect(stride100).toBeLessThan(stride200);
  });

  it('restores the anchored page and offset ratio in fit-width mode when the window resizes', () => {
    const onEffectivePercentChange = vi.fn();
    const widePage = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    const wideStride = widePage.height + PAGE_GAP_PX;
    setWindowMetrics({
      innerWidth: 1200,
      clientWidth: 1200,
      innerHeight: 800,
      scrollHeight: 50 * wideStride + 400,
    });

    render(
      <PdfVirtualList
        numPages={50}
        initialPageNumber={10}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => <div>{slot.pageNumber}</div>}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={onEffectivePercentChange}
      />,
    );
    settleInitialJump();

    // Scroll to 45% down page 10 at 1200x800 in fit-width (page width 960, height 1280)
    const oldSpan10 = computePageSpan(10, 50, new Map(), defaultPageSize, FIT_WIDTH, 1200);
    const scrollYBefore = Math.round(oldSpan10.start + 0.45 * widePage.height - 800 / 2);
    setWindowMetrics({ scrollY: scrollYBefore, scrollX: 0 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    scrollToSpy.mockClear();

    // Resize viewport narrower (648x700 -> fit-width page width 600, height 800)
    const narrowPage = computePageCssSize(defaultPageSize, FIT_WIDTH, 648);
    const narrowStride = narrowPage.height + PAGE_GAP_PX;
    setWindowMetrics({
      innerWidth: 648,
      clientWidth: 648,
      innerHeight: 700,
      scrollHeight: 50 * narrowStride + 400,
    });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });

    const actualRatio = (scrollYBefore + 800 / 2 - oldSpan10.start) / widePage.height;
    const newSpan10 = computePageSpan(10, 50, new Map(), defaultPageSize, FIT_WIDTH, 648);
    const expectedTop = restoreScrollTopForAnchor({ ratio: actualRatio }, newSpan10, 700, 0);

    expect(scrollToSpy).toHaveBeenCalledWith({
      top: expectedTop,
      left: 0,
    });
    expect(onEffectivePercentChange).toHaveBeenLastCalledWith(
      effectivePercent(zoomScale(FIT_WIDTH, defaultPageSize.width, 648)),
    );
  });

  it('expands list minWidth for horizontal scroll when zoomed pages exceed viewport and keeps scaleFor stable', () => {
    const scaleForRefs: Array<(widthAt1: number) => number> = [];
    const onEffectivePercentChange = vi.fn();
    const zoom200: PdfZoom = { mode: 'percent', percent: 200 };
    const page200 = computePageCssSize(defaultPageSize, zoom200, 1200);
    setWindowMetrics({ scrollHeight: 5 * (page200.height + PAGE_GAP_PX) + 400 });

    const { rerender } = render(
      <PdfVirtualList
        numPages={5}
        initialPageNumber={1}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => {
          if (slot.pageNumber === 1) scaleForRefs.push(slot.scaleFor);
          return <div>{slot.pageNumber}</div>;
        }}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={onEffectivePercentChange}
      />,
    );

    const region = screen.getByRole('region', { name: PDF_LABELS.document });
    // Fit-width (960 + 48 = 1008 <= 1200) -> no overflow minWidth
    expect(region.style.minWidth).toBe('');

    const expectedFitPercent = effectivePercent(zoomScale(FIT_WIDTH, defaultPageSize.width, 1200));
    expect(onEffectivePercentChange).toHaveBeenLastCalledWith(expectedFitPercent);

    // Rerender with an equivalent zoom object -> scaleFor reference stays stable
    const firstScaleFor = scaleForRefs[scaleForRefs.length - 1];
    rerender(
      <PdfVirtualList
        numPages={5}
        initialPageNumber={1}
        initialPageSize={defaultPageSize}
        zoom={{ mode: 'fit-width' }}
        renderPage={(slot) => {
          if (slot.pageNumber === 1) scaleForRefs.push(slot.scaleFor);
          return <div>{slot.pageNumber}</div>;
        }}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={onEffectivePercentChange}
      />,
    );
    expect(scaleForRefs[scaleForRefs.length - 1]).toBe(firstScaleFor);

    // Switching to 200% zoom expands list minWidth beyond viewport and reports 200%
    rerender(
      <PdfVirtualList
        numPages={5}
        initialPageNumber={1}
        initialPageSize={defaultPageSize}
        zoom={zoom200}
        renderPage={(slot) => {
          if (slot.pageNumber === 1) scaleForRefs.push(slot.scaleFor);
          return <div>{slot.pageNumber}</div>;
        }}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={onEffectivePercentChange}
      />,
    );

    expect(region.style.minWidth).toBe(`${Math.ceil(page200.width + 2 * PAGE_SIDE_PADDING_PX)}px`);
    expect(onEffectivePercentChange).toHaveBeenLastCalledWith(200);
  });

  it('updates onEffectivePercentChange when the current page has a different width in fit-width mode', () => {
    const slots = new Map<number, PdfPageSlot>();
    const onEffectivePercentChange = vi.fn();
    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    setWindowMetrics({ scrollHeight: 5 * (cssSize.height + PAGE_GAP_PX) + 400 });

    render(
      <PdfVirtualList
        numPages={5}
        initialPageNumber={1}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => {
          slots.set(slot.pageNumber, slot);
          return <div>{slot.pageNumber}</div>;
        }}
        endCard={<div>Fim</div>}
        onInitialJumpDone={vi.fn()}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={onEffectivePercentChange}
      />,
    );

    const portraitPercent = effectivePercent(zoomScale(FIT_WIDTH, defaultPageSize.width, 1200));
    expect(onEffectivePercentChange).toHaveBeenLastCalledWith(portraitPercent);

    // Current page 1 reports a wider landscape scale-1 size -> fit-width scale decreases
    const landscapeSize: PdfPageSize = { width: 900, height: 600 };
    act(() => {
      slots.get(1)?.onPageSize(1, landscapeSize);
    });

    const landscapePercent = effectivePercent(zoomScale(FIT_WIDTH, landscapeSize.width, 1200));
    expect(landscapePercent).not.toBe(portraitPercent);
    expect(onEffectivePercentChange).toHaveBeenLastCalledWith(landscapePercent);
  });

  it('starts at initialPageNumber 150 of 300 without ever calling renderPage for pages outside 150 ± (overscan + 1)', () => {
    const calledPages: number[] = [];
    const onInitialJumpDone = vi.fn();
    const cssSize = computePageCssSize(defaultPageSize, FIT_WIDTH, 1200);
    const overscan = computePdfOverscan(800, cssSize.height);
    const stride = cssSize.height + PAGE_GAP_PX;
    setWindowMetrics({ scrollHeight: 300 * stride + 400 });

    render(
      <PdfVirtualList
        numPages={300}
        initialPageNumber={150}
        initialPageSize={defaultPageSize}
        zoom={FIT_WIDTH}
        renderPage={(slot) => {
          calledPages.push(slot.pageNumber);
          return <div data-testid={`pdf-page-${slot.pageNumber}`}>{slot.pageNumber}</div>;
        }}
        endCard={<div>Fim</div>}
        onInitialJumpDone={onInitialJumpDone}
        onCurrentPageChange={vi.fn()}
        onEffectivePercentChange={vi.fn()}
      />,
    );

    // Before the initial jump settles, only pages near 150 are rendered (never page 1..3)
    expect(calledPages.length).toBeGreaterThan(0);
    expect(calledPages).toContain(150);
    for (const page of calledPages) {
      expect(Math.abs(page - 150)).toBeLessThanOrEqual(overscan + 1);
    }

    // Even if a stray scroll event fires at scrollY 0 before settling, pages 1..3 must not mount
    setWindowMetrics({ scrollY: 0 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    for (const page of calledPages) {
      expect(Math.abs(page - 150)).toBeLessThanOrEqual(overscan + 1);
    }

    // Restore scrollY at page 150 as the jump settles, then verify right after onInitialJumpDone
    setWindowMetrics({ scrollY: 149 * stride });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    settleInitialJump();

    expect(onInitialJumpDone).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('pdf-page-150')).toBeInTheDocument();
    expect(screen.queryByTestId('pdf-page-1')).not.toBeInTheDocument();
    for (const page of calledPages) {
      expect(Math.abs(page - 150)).toBeLessThanOrEqual(overscan + 1);
    }
  });
});
