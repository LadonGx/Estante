import { createRef } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOADING_LABELS, READER_ERROR_LABELS, READER_LABELS } from '../../../constants/labels';
import { estimateDefaultPageHeight } from './long-strip-metrics';
import { LongStripView as ActualLongStripView } from './long-strip-view';
import type { LongStripHandle, LongStripViewProps, PageSource } from './types';

/** The options at their defaults, for the tests that do not care about them. */
const DEFAULT_OPTIONS = {
  stretch: false,
  stripWidth: null,
  gap: 0,
  cropBorders: false,
  zoom: 1,
  onZoomChange: () => undefined,
  scrollStep: 80,
  scrollStyle: 'instant',
} satisfies Partial<LongStripViewProps>;

function LongStripView(
  props: Omit<LongStripViewProps, keyof typeof DEFAULT_OPTIONS> & Partial<LongStripViewProps>,
) {
  return <ActualLongStripView {...DEFAULT_OPTIONS} {...props} />;
}

/** jsdom decodes nothing: the size the image would have. */
function setNaturalSize(image: HTMLElement, width: number, height: number): void {
  Object.defineProperty(image, 'naturalWidth', { value: width, configurable: true });
  Object.defineProperty(image, 'naturalHeight', { value: height, configurable: true });
}

function makeFakeSource(
  total: number,
  options?: {
    failPages?: ReadonlySet<number>;
    pendingPages?: ReadonlySet<number>;
  },
): {
  source: PageSource;
  loadedPages: number[];
} {
  const loadedPages: number[] = [];
  const source: PageSource = {
    total,
    load(pageIndex: number, signal: AbortSignal): Promise<Blob> {
      loadedPages.push(pageIndex);
      if (options?.pendingPages?.has(pageIndex)) {
        return new Promise<Blob>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        });
      }
      if (options?.failPages?.has(pageIndex)) {
        return Promise.reject(new Error(`Failed to decode page ${pageIndex}`));
      }
      return Promise.resolve(new Blob([`page-${pageIndex}`], { type: 'image/png' }));
    },
  };
  return { source, loadedPages };
}

function setWindowMetrics(opts: {
  innerWidth?: number;
  innerHeight?: number;
  scrollY?: number;
  scrollHeight?: number;
}): void {
  if (opts.innerWidth !== undefined) {
    Object.defineProperty(window, 'innerWidth', { value: opts.innerWidth, configurable: true });
  }
  if (opts.innerHeight !== undefined) {
    Object.defineProperty(window, 'innerHeight', { value: opts.innerHeight, configurable: true });
  }
  if (opts.scrollY !== undefined) {
    Object.defineProperty(window, 'scrollY', { value: opts.scrollY, configurable: true });
  }
  if (opts.scrollHeight !== undefined) {
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: opts.scrollHeight,
      configurable: true,
    });
  }
}

describe('LongStripView', () => {
  const originalScrollTo = window.scrollTo;
  const originalRaf = window.requestAnimationFrame;
  const originalCancelRaf = window.cancelAnimationFrame;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  let createdUrls: string[];
  let revokedUrls: string[];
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

  beforeEach(() => {
    createdUrls = [];
    revokedUrls = [];
    let urlCounter = 0;
    URL.createObjectURL = vi.fn(() => {
      const url = `blob:estante-test-${++urlCounter}`;
      createdUrls.push(url);
      return url;
    });
    URL.revokeObjectURL = vi.fn((url: string) => {
      revokedUrls.push(url);
    });

    scrollToSpy = vi.fn((arg?: ScrollToOptions | number, y?: number) => {
      const top = typeof arg === 'number' ? (y ?? 0) : (arg?.top ?? 0);
      Object.defineProperty(window, 'scrollY', { value: top, configurable: true });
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
      innerHeight: 800,
      scrollY: 0,
      scrollHeight: 0,
    });
  });

  afterEach(() => {
    window.scrollTo = originalScrollTo;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('mounts only a bounded window of pages over 300 pages and revokes all object URLs on unmount', async () => {
    const { source } = makeFakeSource(300);

    const { unmount } = render(
      <LongStripView
        source={source}
        total={300}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    await waitFor(() => {
      expect(screen.getByAltText(READER_LABELS.pageAlt(1, 300))).toBeInTheDocument();
    });

    const mountedImages = screen.getAllByRole('img');
    // Bounded mounting: viewport + ~2 viewports overscan is only a handful of pages out of 300.
    expect(mountedImages.length).toBeGreaterThan(0);
    expect(mountedImages.length).toBeLessThan(15);
    expect(createdUrls.length).toBe(mountedImages.length);

    unmount();

    expect(revokedUrls).toHaveLength(createdUrls.length);
    for (const url of createdUrls) {
      expect(revokedUrls).toContain(url);
    }
  });

  it('revokes object URLs of pages that leave the virtualized window when jumping far ahead', async () => {
    const { source } = makeFakeSource(300);
    const handleRef = createRef<LongStripHandle>();
    const estimatedHeight = estimateDefaultPageHeight(900);
    setWindowMetrics({ scrollHeight: 300 * estimatedHeight + 400 });

    render(
      <LongStripView
        ref={handleRef}
        source={source}
        total={300}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    await waitFor(() => {
      expect(screen.getByAltText(READER_LABELS.pageAlt(1, 300))).toBeInTheDocument();
    });

    const initialUrls = [...createdUrls];
    expect(initialUrls.length).toBeGreaterThan(0);

    act(() => {
      handleRef.current?.scrollToPage(150);
      window.dispatchEvent(new Event('scroll'));
    });

    await waitFor(() => {
      expect(screen.getByAltText(READER_LABELS.pageAlt(151, 300))).toBeInTheDocument();
    });

    expect(screen.queryByAltText(READER_LABELS.pageAlt(1, 300))).not.toBeInTheDocument();
    for (const url of initialUrls) {
      expect(revokedUrls).toContain(url);
    }
  });

  it('scrolls to initialPageIndex with align=start on mount before any onPageChange and supports scrollToPage(150)', () => {
    const { source } = makeFakeSource(200);
    const onPageChange = vi.fn();
    const handleRef = createRef<LongStripHandle>();
    const estimatedHeight = estimateDefaultPageHeight(900);
    setWindowMetrics({ scrollHeight: 200 * estimatedHeight + 400 });

    render(
      <LongStripView
        ref={handleRef}
        source={source}
        total={200}
        initialPageIndex={12}
        fit="screen"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // Initial mount scrolled directly to page 12 (start alignment) and never reported page 0 first.
    expect(scrollToSpy).toHaveBeenCalledWith(
      expect.objectContaining({ top: 12 * estimatedHeight }),
    );
    expect(onPageChange).not.toHaveBeenCalled();

    scrollToSpy.mockClear();

    // Imperative jump to page 150 lands at page 150's exact offset.
    act(() => {
      handleRef.current?.scrollToPage(150);
    });
    expect(scrollToSpy).toHaveBeenCalledWith(
      expect.objectContaining({ top: 150 * estimatedHeight }),
    );

    // After the scroll event settles, onPageChange fires once with 150.
    setWindowMetrics({
      scrollY: 150 * estimatedHeight,
      scrollHeight: 200 * estimatedHeight + 400,
    });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).toHaveBeenCalledTimes(1);
    expect(onPageChange).toHaveBeenCalledWith(150);

    // Another scroll frame still centered on page 150 does not re-emit onPageChange.
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).toHaveBeenCalledTimes(1);
  });

  it('reports the last page when scrolled within 2 px of the bottom of the document', async () => {
    const { source } = makeFakeSource(5);
    const onPageChange = vi.fn();
    const estimatedHeight = estimateDefaultPageHeight(900);
    const totalHeight = 5 * estimatedHeight;

    render(
      <LongStripView
        source={source}
        total={5}
        initialPageIndex={0}
        fit="screen"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    setWindowMetrics({
      scrollY: totalHeight - 800 - 2,
      scrollHeight: totalHeight,
    });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    // The last page is only reported once it arrived.
    const image = await screen.findByAltText(READER_LABELS.pageAlt(5, 5));
    setNaturalSize(image, 900, estimatedHeight);
    fireEvent.load(image);

    await waitFor(() => expect(onPageChange).toHaveBeenCalledWith(4));
  });

  it('toggles HUD on tap anywhere (including sides), ignores drags, scrolls, and clicks on end card controls', async () => {
    const { source } = makeFakeSource(3);
    const onToggleHud = vi.fn();
    const onPageChange = vi.fn();

    const { container } = render(
      <LongStripView
        source={source}
        total={3}
        initialPageIndex={0}
        fit="screen"
        onPageChange={onPageChange}
        onToggleHud={onToggleHud}
        endCard={
          <div>
            <a href="/obra/1">{READER_LABELS.backToWork}</a>
            <button type="button">{READER_LABELS.readNext}</button>
          </div>
        }
      />,
    );

    await waitFor(() => {
      expect(screen.getByAltText(READER_LABELS.pageAlt(1, 3))).toBeInTheDocument();
    });

    const stage = container.firstElementChild as HTMLElement;

    // Tap near left edge -> toggles HUD only, never turns page
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 20, clientY: 300, button: 0 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 24, clientY: 303, button: 0 });
    expect(onToggleHud).toHaveBeenCalledTimes(1);

    // Tap near right edge -> toggles HUD only
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 1180, clientY: 300, button: 0 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 1180, clientY: 300, button: 0 });
    expect(onToggleHud).toHaveBeenCalledTimes(2);
    expect(onPageChange).not.toHaveBeenCalled();

    // Drag >= 10 px -> does NOT toggle HUD
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 300, clientY: 300, button: 0 });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 300, clientY: 315, button: 0 });
    expect(onToggleHud).toHaveBeenCalledTimes(2);

    // Scroll between pointerDown and pointerUp -> does NOT toggle HUD
    fireEvent.pointerDown(stage, { pointerId: 1, clientX: 300, clientY: 300, button: 0 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 300, clientY: 300, button: 0 });
    expect(onToggleHud).toHaveBeenCalledTimes(2);

    // Click on link or button inside end card -> does NOT toggle HUD
    const link = screen.getByRole('link', { name: READER_LABELS.backToWork });
    fireEvent.pointerDown(link, { pointerId: 1, clientX: 400, clientY: 700, button: 0 });
    fireEvent.pointerUp(link, { pointerId: 1, clientX: 400, clientY: 700, button: 0 });

    const button = screen.getByRole('button', { name: READER_LABELS.readNext });
    fireEvent.pointerDown(button, { pointerId: 1, clientX: 500, clientY: 700, button: 0 });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 500, clientY: 700, button: 0 });

    expect(onToggleHud).toHaveBeenCalledTimes(2);
  });

  it('keeps estimated height for pending placeholders and shows failure copy for failed pages', async () => {
    const { source } = makeFakeSource(3, {
      pendingPages: new Set([0]),
      failPages: new Set([1]),
    });
    const expectedHeight = `${estimateDefaultPageHeight(900)}px`;

    const { container } = render(
      <LongStripView
        source={source}
        total={3}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // Page 0 stays empty with estimated height while loading (no spinner).
    const page0 = container.querySelector('[data-index="0"]') as HTMLElement;
    expect(page0).not.toBeNull();
    expect(page0.style.height).toBe(expectedHeight);
    expect(page0.textContent).toBe('');

    // Page 1 failed extraction -> renders the error card inside an estimated-height box.
    await waitFor(() => {
      expect(screen.getByText(READER_ERROR_LABELS.pageTitle(2))).toBeInTheDocument();
    });
    const page1 = container.querySelector('[data-index="1"]') as HTMLElement;
    expect(page1.style.height).toBe(expectedHeight);

    // Page 2 loaded blob URL, then <img> error fires -> also renders the error card.
    const page2Img = await screen.findByAltText(READER_LABELS.pageAlt(3, 3));
    fireEvent.error(page2Img);
    expect(screen.getByText(READER_ERROR_LABELS.pageTitle(3))).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: READER_ERROR_LABELS.skipPage })).toHaveLength(2);

    // Still pending after 200 ms: a placeholder that keeps the page's height.
    expect(await screen.findByText(LOADING_LABELS.page(1))).toBeInTheDocument();
    expect(page0.style.height).toBe(expectedHeight);
  });

  it('renders the end card in the flow after the virtualized pages', () => {
    const { source } = makeFakeSource(3);

    const { container } = render(
      <LongStripView
        source={source}
        total={3}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<section data-testid="end-card">Próximo: Capítulo 2</section>}
      />,
    );

    const pageItem = container.querySelector('[data-index="0"]') as HTMLElement;
    const endCard = screen.getByTestId('end-card');
    expect(pageItem).not.toBeNull();
    expect(endCard).toBeInTheDocument();

    // End card is not a virtual page (no data-index) and follows the virtual list in DOM order.
    expect(endCard.closest('[data-index]')).toBeNull();
    expect(pageItem.compareDocumentPosition(endCard) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
  });

  it('never calls preventDefault on native scroll keys', () => {
    const { source } = makeFakeSource(10);
    const { container } = render(
      <LongStripView
        source={source}
        total={10}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    const stage = container.firstElementChild as HTMLElement;
    for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', ' ']) {
      const windowEvent = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      window.dispatchEvent(windowEvent);
      expect(windowEvent.defaultPrevented).toBe(false);

      const stageEvent = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      stage.dispatchEvent(stageEvent);
      expect(stageEvent.defaultPrevented).toBe(false);
    }
  });

  it('recalculates estimated heights when fit switches between screen and width', () => {
    const { source } = makeFakeSource(10);
    const { container, rerender } = render(
      <LongStripView
        source={source}
        total={10}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    const screenHeight = `${estimateDefaultPageHeight(900)}px`;
    const widthHeight = `${estimateDefaultPageHeight(1200)}px`;

    const page0Before = container.querySelector('[data-index="0"]') as HTMLElement;
    expect(page0Before.style.height).toBe(screenHeight);

    rerender(
      <LongStripView
        source={source}
        total={10}
        initialPageIndex={0}
        fit="width"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    const page0After = container.querySelector('[data-index="0"]') as HTMLElement;
    expect(page0After.style.height).toBe(widthHeight);
  });

  it('scrolls back to the current page when the column width changes (fit switch), not on mount', () => {
    // The exact landing offset is proven in a real browser (feature report): jsdom has no layout
    // and react-virtual's own scroll anchoring makes absolute offsets meaningless here.
    const { source } = makeFakeSource(200);
    const onPageChange = vi.fn();
    setWindowMetrics({ scrollHeight: 200 * estimateDefaultPageHeight(1200) + 400 });
    const props = {
      source,
      total: 200,
      initialPageIndex: 100,
      onPageChange,
      onToggleHud: vi.fn(),
      endCard: <div>Fim</div>,
    };
    const { rerender } = render(<LongStripView {...props} fit="screen" />);
    // Mount: the initial jump to page 100.
    expect(scrollToSpy).toHaveBeenCalledWith(
      expect.objectContaining({ top: 100 * estimateDefaultPageHeight(900) }),
    );
    scrollToSpy.mockClear();

    rerender(<LongStripView {...props} fit="screen" />);
    expect(scrollToSpy).not.toHaveBeenCalled();

    rerender(<LongStripView {...props} fit="width" />);
    expect(scrollToSpy).toHaveBeenCalled();
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('reuses measured page height after unmount/remount and scales it on width change', async () => {
    const { source } = makeFakeSource(200);
    const handleRef = createRef<LongStripHandle>();
    const estimatedHeight = estimateDefaultPageHeight(900);
    setWindowMetrics({ scrollHeight: 200 * estimatedHeight + 400 });

    const { container, rerender } = render(
      <LongStripView
        ref={handleRef}
        source={source}
        total={200}
        initialPageIndex={0}
        fit="screen"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    const img0 = await screen.findByAltText(READER_LABELS.pageAlt(1, 200));
    // 900 × 1600 in the 900 px column, 1200 × 2133 in the 1200 px one.
    setNaturalSize(img0, 1800, 3200);

    fireEvent.load(img0);

    // Page 1 shifts to 1600px (measured height of page 0, not 1260px default).
    await waitFor(() => {
      const page1 = container.querySelector('[data-index="1"]') as HTMLElement;
      expect(page1.style.transform).toBe('translateY(1600px)');
    });

    // Jump to page 150 (unmounts page 0) -> offset accounts for page 0's measured 1600px.
    scrollToSpy.mockClear();
    act(() => {
      handleRef.current?.scrollToPage(150);
      window.dispatchEvent(new Event('scroll'));
    });
    expect(scrollToSpy).toHaveBeenCalledWith(
      expect.objectContaining({ top: 1600 + 149 * estimatedHeight }),
    );
    await waitFor(() => {
      expect(screen.queryByAltText(READER_LABELS.pageAlt(1, 200))).not.toBeInTheDocument();
    });

    // Jump back to page 0: remounted placeholder keeps the 1600px height from the height map.
    act(() => {
      handleRef.current?.scrollToPage(0);
      window.dispatchEvent(new Event('scroll'));
    });
    await waitFor(() => {
      const remountedPage0 = container.querySelector('[data-index="0"]') as HTMLElement | null;
      expect(remountedPage0).not.toBeNull();
      expect(remountedPage0?.style.height).toBe('1600px');
    });

    // Switching fit changes column width (900 -> 1200) -> scales the measured 1600px height.
    rerender(
      <LongStripView
        ref={handleRef}
        source={source}
        total={200}
        initialPageIndex={0}
        fit="width"
        onPageChange={vi.fn()}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );
    const scaledHeight = `${Math.round((1600 * 1200) / 900)}px`;
    const resizedPage0 = container.querySelector('[data-index="0"]') as HTMLElement;
    expect(resizedPage0.style.height).toBe(scaledHeight);
  });

  it('never reports the last page when narrowing the column on the last-but-one page with a short last page', () => {
    const { source } = makeFakeSource(5);
    const onPageChange = vi.fn();
    const wideHeight = estimateDefaultPageHeight(1200);
    setWindowMetrics({ innerWidth: 1200, innerHeight: 800, scrollHeight: 4 * wideHeight + 200 });

    const { container, rerender } = render(
      <LongStripView
        source={source}
        total={5}
        initialPageIndex={3}
        fit="width"
        drawerWidth={0}
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // User scrolls near the end of page 3 (last-but-one page).
    const column = container.querySelector('[class*="column"]') as HTMLElement;
    let currentWidth = 1200;
    Object.defineProperty(column, 'clientWidth', {
      configurable: true,
      get: () => currentWidth,
    });
    const scrollNearEnd = 3 * wideHeight + wideHeight - 450;
    setWindowMetrics({ scrollY: scrollNearEnd, scrollHeight: 4 * wideHeight + 200 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    onPageChange.mockClear();

    // Drawer opens: column narrows to 780 px, shortening the document so scrollY reaches the end.
    currentWidth = 780;
    const narrowHeight = estimateDefaultPageHeight(780);
    const narrowDocHeight = 4 * narrowHeight + 200;
    setWindowMetrics({ scrollHeight: narrowDocHeight });

    rerender(
      <LongStripView
        source={source}
        total={5}
        initialPageIndex={3}
        fit="width"
        drawerWidth={420}
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // Even if the browser fires a scroll event for the code scroll or clamping at the bottom,
    // nothing is reported (the last page is never marked as read).
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('keeps the exact scroll position across 10 open/close drawer cycles without drift or new URLs', async () => {
    const { source } = makeFakeSource(5);
    const onPageChange = vi.fn();
    const wideHeight = estimateDefaultPageHeight(1200);
    setWindowMetrics({ innerWidth: 1200, innerHeight: 800, scrollHeight: 5 * wideHeight + 400 });

    const { container, rerender } = render(
      <LongStripView
        source={source}
        total={5}
        initialPageIndex={1}
        fit="width"
        drawerWidth={0}
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    await waitFor(() => {
      expect(screen.getByAltText(READER_LABELS.pageAlt(2, 5))).toBeInTheDocument();
    });

    const column = container.querySelector('[class*="column"]') as HTMLElement;
    let currentWidth = 1200;
    Object.defineProperty(column, 'clientWidth', {
      configurable: true,
      get: () => currentWidth,
    });

    // User scrolls into the middle of page 1 (index 1).
    const initialY = Math.round(wideHeight + wideHeight * 0.6 - 400);
    setWindowMetrics({ scrollY: initialY });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    onPageChange.mockClear();
    const urlsBefore = createdUrls.length;

    for (let i = 0; i < 10; i += 1) {
      currentWidth = 780;
      rerender(
        <LongStripView
          source={source}
          total={5}
          initialPageIndex={1}
          fit="width"
          drawerWidth={420}
          onPageChange={onPageChange}
          onToggleHud={vi.fn()}
          endCard={<div>Fim</div>}
        />,
      );
      act(() => {
        window.dispatchEvent(new Event('scroll'));
        flushRaf();
      });

      currentWidth = 1200;
      rerender(
        <LongStripView
          source={source}
          total={5}
          initialPageIndex={1}
          fit="width"
          drawerWidth={0}
          onPageChange={onPageChange}
          onToggleHud={vi.fn()}
          endCard={<div>Fim</div>}
        />,
      );
      act(() => {
        window.dispatchEvent(new Event('scroll'));
        flushRaf();
      });
    }

    expect(window.scrollY).toBe(initialY);
    expect(onPageChange).not.toHaveBeenCalled();
    expect(createdUrls.length).toBe(urlsBefore);
  });

  describe('the anchor is what is on screen when the width changes', () => {
    const wideHeight = estimateDefaultPageHeight(1200);
    const narrowHeight = estimateDefaultPageHeight(780);

    async function setup(total = 6) {
      const onPageChange = vi.fn();
      setWindowMetrics({
        innerWidth: 1200,
        innerHeight: 800,
        scrollHeight: total * wideHeight + 400,
      });
      const { source } = makeFakeSource(total);
      const view = (drawerWidth: number) => (
        <LongStripView
          source={source}
          total={total}
          initialPageIndex={1}
          fit="width"
          drawerWidth={drawerWidth}
          onPageChange={onPageChange}
          onToggleHud={vi.fn()}
          endCard={<div>Fim</div>}
        />
      );
      const { container, rerender } = render(view(0));
      await waitFor(() => {
        expect(screen.getByAltText(READER_LABELS.pageAlt(2, total))).toBeInTheDocument();
      });
      let width = 1200;
      Object.defineProperty(
        container.querySelector('[class*="column"]') as HTMLElement,
        'clientWidth',
        {
          configurable: true,
          get: () => width,
        },
      );
      const scrollBy = (y: number, flush = true) => {
        window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
        setWindowMetrics({ scrollY: y });
        act(() => {
          window.dispatchEvent(new Event('scroll'));
          if (flush) flushRaf();
        });
      };
      const drawer = (open: boolean) => {
        width = open ? 780 : 1200;
        rerender(view(open ? 420 : 0));
      };
      const resizeHeight = (innerHeight: number) => {
        setWindowMetrics({ innerHeight });
        act(() => {
          window.dispatchEvent(new Event('resize'));
        });
      };
      scrollBy(wideHeight + 900);
      onPageChange.mockClear();
      return { onPageChange, scrollBy, drawer, resizeHeight };
    }

    it('after the window got taller with the drawer closed', async () => {
      const { onPageChange, drawer, resizeHeight } = await setup();
      const y = window.scrollY;
      resizeHeight(1000);
      expect(window.scrollY).toBe(y);

      drawer(true);
      // Still the point of page 2 that was at the middle of the taller window.
      const fraction = (y + 500 - wideHeight) / wideHeight;
      expect(window.scrollY).toBeCloseTo(narrowHeight + fraction * narrowHeight - 500, 0);
      drawer(false);
      expect(window.scrollY).toBeCloseTo(y, 0);
      expect(onPageChange).not.toHaveBeenCalled();
    });

    it('after the window got taller with the drawer open', async () => {
      const { onPageChange, drawer, resizeHeight } = await setup();
      drawer(true);
      const y = window.scrollY;
      resizeHeight(1000);
      expect(window.scrollY).toBe(y);

      drawer(false);
      const fraction = (y + 500 - narrowHeight) / narrowHeight;
      expect(window.scrollY).toBeCloseTo(wideHeight + fraction * wideHeight - 500, 0);
      expect(onPageChange).not.toHaveBeenCalled();
    });

    it.each([false, true])(
      'keeps and reports a scroll of the same instant (drawer open before: %s)',
      async (openBefore) => {
        const { onPageChange, scrollBy, drawer } = await setup();
        if (openBefore) drawer(true);
        const from = openBefore ? narrowHeight : wideHeight;
        const to = openBefore ? wideHeight : narrowHeight;

        // The middle of page 4, with its frame still to come when the drawer moves.
        scrollBy(3.5 * from - 400, false);
        expect(onPageChange).not.toHaveBeenCalled();
        drawer(!openBefore);

        expect(window.scrollY).toBeCloseTo(3.5 * to - 400, 0);
        act(() => flushRaf());
        expect(onPageChange).toHaveBeenCalledTimes(1);
        expect(onPageChange).toHaveBeenCalledWith(3);
      },
    );

    it.each([
      ['long after a scroll', 1000],
      ['right after a scroll', 0],
    ])('does not take a push of the browser for a scroll of the person, %s', async (_, later) => {
      const { onPageChange, drawer } = await setup();
      const y = window.scrollY;
      const now = vi.spyOn(performance, 'now').mockReturnValue(performance.now() + later);
      // The document got shorter and the browser left the page at its end.
      setWindowMetrics({ scrollY: y - 300, scrollHeight: y - 300 + 800 });
      drawer(true);
      now.mockRestore();

      const fraction = (y + 400 - wideHeight) / wideHeight;
      expect(window.scrollY).toBeCloseTo(narrowHeight + fraction * narrowHeight - 400, 0);
      act(() => flushRaf());
      expect(onPageChange).not.toHaveBeenCalled();
    });

    it('keeps the page mounted when the drawer closes near the end of the file', async () => {
      const { scrollBy, drawer } = await setup(20);
      const list = document.querySelector('[class*="list"]') as HTMLElement;
      // As a browser does: never past the end of what the document has at that moment.
      scrollToSpy.mockImplementation((arg?: ScrollToOptions | number) => {
        const top = typeof arg === 'number' ? 0 : (arg?.top ?? 0);
        const end = Number.parseFloat(list.style.height) + 400 - window.innerHeight;
        setWindowMetrics({ scrollY: Math.min(top, end) });
      });
      drawer(true);
      scrollBy(18.5 * narrowHeight - 400);
      const image = await screen.findByAltText(READER_LABELS.pageAlt(19, 20));

      drawer(false);
      expect(screen.getByAltText(READER_LABELS.pageAlt(19, 20))).toBe(image);
      expect(window.scrollY).toBeCloseTo(18.5 * wideHeight - 400, 0);
    });
  });

  it('never reports a page on mount when real low page heights arrive and shrink the document', async () => {
    const { source } = makeFakeSource(12);
    const onPageChange = vi.fn();
    const estimated = estimateDefaultPageHeight(900);
    setWindowMetrics({ innerWidth: 1440, innerHeight: 900, scrollHeight: 12 * estimated });

    const { container } = render(
      <LongStripView
        source={source}
        total={12}
        initialPageIndex={2}
        fit="screen"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    const img2 = await screen.findByAltText(READER_LABELS.pageAlt(3, 12));
    setNaturalSize(img2, 900, 240);

    fireEvent.load(img2);
    expect((container.querySelector('[data-index="2"]') as HTMLElement).style.height).toBe('240px');
    // Simulate document shrinking and browser firing scroll events as heights settle.
    setWindowMetrics({ scrollHeight: 12 * 240 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });

    expect(onPageChange).not.toHaveBeenCalled();
  });

  it('scrollToPage reports the exact requested page once, even on low pages or last-but-one page', () => {
    const { source } = makeFakeSource(12);
    const onPageChange = vi.fn();
    const handleRef = createRef<LongStripHandle>();
    const estimated = estimateDefaultPageHeight(900);
    setWindowMetrics({ innerWidth: 1440, innerHeight: 900, scrollHeight: 12 * estimated });

    render(
      <LongStripView
        ref={handleRef}
        source={source}
        total={12}
        initialPageIndex={0}
        fit="screen"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // Jump to page 10 (last-but-one): even if scroll reaches the bottom of the document, it
    // reports only page 10 and never page 11 (last page).
    act(() => {
      handleRef.current?.scrollToPage(10);
    });
    expect(onPageChange).toHaveBeenCalledTimes(1);
    expect(onPageChange).toHaveBeenCalledWith(10);

    setWindowMetrics({ scrollY: window.scrollY, scrollHeight: window.scrollY + 900 });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).toHaveBeenCalledTimes(1);

    // Jumping to the last page DOES report it once (marks read).
    act(() => {
      handleRef.current?.scrollToPage(11);
    });
    expect(onPageChange).toHaveBeenCalledTimes(2);
    expect(onPageChange).toHaveBeenLastCalledWith(11);
  });

  it('ignores height-only resizes (never scrolls, never reports when window gets taller near end) and ignores wheel/keys inside dialogs', () => {
    const { source } = makeFakeSource(6);
    const onPageChange = vi.fn();
    const wideHeight = estimateDefaultPageHeight(1000);
    setWindowMetrics({ innerWidth: 1000, innerHeight: 500, scrollHeight: 6 * wideHeight });

    render(
      <LongStripView
        source={source}
        total={6}
        initialPageIndex={4}
        fit="width"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    scrollToSpy.mockClear();

    // Wheel inside a dialog does not release the code scroll guard.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    document.body.append(dialog);
    fireEvent.wheel(dialog, { deltaY: 120 });
    fireEvent.keyDown(dialog, { key: 'PageDown' });

    // Window grows taller (height-only change) so the bottom of the document enters the viewport.
    setWindowMetrics({ innerHeight: 1400 });
    act(() => {
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });

    expect(scrollToSpy).not.toHaveBeenCalled();
    expect(onPageChange).not.toHaveBeenCalled();
    dialog.remove();
  });

  it('a tap, trembling touch, canceled touch on reader controls, or dead-end wheel does not release the pinned page when late heights arrive', async () => {
    const { source } = makeFakeSource(8);
    const onPageChange = vi.fn();
    const estimated = estimateDefaultPageHeight(390);
    setWindowMetrics({ innerWidth: 390, innerHeight: 844, scrollHeight: 8 * estimated + 200 });

    const { container } = render(
      <LongStripView
        source={source}
        total={8}
        initialPageIndex={6}
        fit="width"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // 1. Tap and trembling touch (< 10 px) on the page.
    const tapStart = new Event('touchstart', { bubbles: true });
    Object.defineProperty(tapStart, 'touches', { value: [{ clientX: 200, clientY: 400 }] });
    window.dispatchEvent(tapStart);
    const tremble = new Event('touchmove', { bubbles: true });
    Object.defineProperty(tremble, 'touches', { value: [{ clientX: 203, clientY: 404 }] });
    window.dispatchEvent(tremble);
    window.dispatchEvent(new Event('touchend', { bubbles: true }));

    // 2. Canceled touch starting on the progress bar (reader chrome).
    const chrome = document.createElement('div');
    chrome.setAttribute('data-reader-chrome', 'true');
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    chrome.append(slider);
    document.body.append(chrome);

    const barStart = new Event('touchstart', { bubbles: true });
    Object.defineProperty(barStart, 'touches', { value: [{ clientX: 200, clientY: 840 }] });
    slider.dispatchEvent(barStart);
    const barMove = new Event('touchmove', { bubbles: true });
    Object.defineProperty(barMove, 'touches', { value: [{ clientX: 260, clientY: 840 }] });
    slider.dispatchEvent(barMove);
    slider.dispatchEvent(new Event('touchcancel', { bubbles: true }));

    // 3. Dead-end wheel (0 px movement): scroll stays where code left it, so pinned page stays.
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }));
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });

    // Late image loads and shrinks the document to reach the end: pinned page re-aligns and
    // nothing is reported (file is never marked as read).
    const img6 = await screen.findByAltText(READER_LABELS.pageAlt(7, 8));
    setNaturalSize(img6, 390, 78);
    fireEvent.load(img6);
    expect((container.querySelector('[data-index="6"]') as HTMLElement).style.height).toBe('78px');
    const shrunkHeight = 6 * estimated + 78 * 2 + 200;
    setWindowMetrics({
      scrollY: shrunkHeight - 844,
      scrollHeight: shrunkHeight,
    });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });

    expect(onPageChange).not.toHaveBeenCalled();
    chrome.remove();
  });

  it('after the person scrolled, a late image shrinking the document to the end reports nothing, while a silent AT scroll with a stable document still reports', () => {
    const { source } = makeFakeSource(8);
    const onPageChange = vi.fn();
    const estimated = estimateDefaultPageHeight(900);
    const initialDocHeight = 8 * estimated;
    setWindowMetrics({ innerWidth: 1200, innerHeight: 800, scrollHeight: initialDocHeight });

    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);

    render(
      <LongStripView
        source={source}
        total={8}
        initialPageIndex={0}
        fit="screen"
        onPageChange={onPageChange}
        onToggleHud={vi.fn()}
        endCard={<div>Fim</div>}
      />,
    );

    // Person scrolls to page 5 (no pinned page left).
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 500, bubbles: true }));
    setWindowMetrics({ scrollY: 5 * estimated, scrollHeight: initialDocHeight });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).toHaveBeenCalledWith(5);
    onPageChange.mockClear();

    // User stopped scrolling (> 300 ms later). A late image shrinks the document so the current
    // scrollY is now at the end of the document -> must NOT report page 7 (read).
    now += 1000;
    const shrunkDocHeight = 5 * estimated + 800;
    setWindowMetrics({ scrollY: 5 * estimated, scrollHeight: shrunkDocHeight });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).not.toHaveBeenCalled();

    // A silent scroll (assistive technology) with a stable document height still reports.
    now += 1000;
    setWindowMetrics({ scrollY: 3 * estimated, scrollHeight: shrunkDocHeight });
    act(() => {
      window.dispatchEvent(new Event('scroll'));
      flushRaf();
    });
    expect(onPageChange).toHaveBeenCalledWith(3);
  });
});
