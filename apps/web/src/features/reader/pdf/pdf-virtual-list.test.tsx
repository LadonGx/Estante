import { createRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDF_LABELS } from '../../../constants/labels';
import { PAGE_GAP_PX, computePageCssSize, computePdfOverscan } from './pdf-virtual-list-metrics';
import { PdfVirtualList } from './pdf-virtual-list';
import type { PdfPageSlot, PdfVirtualListHandle, PdfVirtualListProps } from './pdf-virtual-list';
import type { PdfPageSize } from './types';
import { PAGE_SIDE_PADDING_PX } from './zoom';
import type { PdfZoom } from './zoom';

const DEFAULT_SIZE: PdfPageSize = { width: 600, height: 800 };

/**
 * jsdom has no layout. This stands in for a browser: the document is as tall and as wide as the
 * list says, and the scroll never stays beyond its end, also before any code of the reader runs.
 */
const browser = {
  width: 1200,
  height: 800,
  x: 0,
  y: 0,
  /** Set while the document keeps the size of the last frame, as under a CSS transition. */
  laidOut: null as { width: number; height: number } | null,
  list(): HTMLElement | null {
    return document.querySelector<HTMLElement>('[role="region"]');
  },
  styled(): { width: number; height: number } {
    return {
      width: Number.parseFloat(this.list()?.style.minWidth ?? '') || 0,
      height: Number.parseFloat(this.list()?.style.height ?? '') || 0,
    };
  },
  documentHeight(): number {
    return Math.max(this.height, (this.laidOut ?? this.styled()).height);
  },
  documentWidth(): number {
    return Math.max(this.width, (this.laidOut ?? this.styled()).width);
  },
  clamp(): void {
    this.y = Math.max(0, Math.min(this.y, this.documentHeight() - this.height));
    this.x = Math.max(0, Math.min(this.x, this.documentWidth() - this.width));
  },
};

const define = (target: object, name: string, get: () => number): void => {
  Object.defineProperty(target, name, { configurable: true, get });
};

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
    for (const callback of pending) callback(16);
  }

  function settleInitialJump(): void {
    act(() => {
      flushRaf();
      flushRaf();
      flushRaf();
    });
  }

  /** A scroll event at wherever the window is now. */
  function scrolled(): void {
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
  }

  /** The person scrolls to `y`. */
  function scrollTo(y: number, x = browser.x): void {
    browser.y = y;
    browser.x = x;
    browser.clamp();
    scrolled();
  }

  function resize(width: number, height: number): void {
    browser.width = width;
    browser.height = height;
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    // Whatever the browser tells about it afterwards.
    scrolled();
  }

  beforeEach(() => {
    Object.assign(browser, { width: 1200, height: 800, x: 0, y: 0, laidOut: null });
    define(window, 'innerWidth', () => browser.width);
    define(window, 'innerHeight', () => browser.height);
    define(document.documentElement, 'clientWidth', () => browser.width);
    define(document.documentElement, 'clientHeight', () => browser.height);
    define(document.documentElement, 'scrollHeight', () => browser.documentHeight());
    define(document.documentElement, 'scrollWidth', () => browser.documentWidth());
    define(window, 'scrollY', () => {
      browser.clamp();
      return browser.y;
    });
    define(window, 'scrollX', () => {
      browser.clamp();
      return browser.x;
    });

    scrollToSpy = vi.fn((options: ScrollToOptions) => {
      browser.y = options.top ?? browser.y;
      browser.x = options.left ?? browser.x;
      browser.clamp();
    });
    window.scrollTo = scrollToSpy as unknown as typeof window.scrollTo;

    rafCallbacks = new Map();
    nextRafId = 1;
    window.requestAnimationFrame = vi.fn((callback: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, callback);
      return id;
    });
    window.cancelAnimationFrame = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
  });

  afterEach(() => {
    window.scrollTo = originalScrollTo;
    window.requestAnimationFrame = originalRaf;
    window.cancelAnimationFrame = originalCancelRaf;
    for (const name of ['clientWidth', 'clientHeight', 'scrollHeight', 'scrollWidth']) {
      Reflect.deleteProperty(document.documentElement, name);
    }
    for (const name of ['scrollX', 'scrollY']) Reflect.deleteProperty(window, name);
  });

  const stride = (zoom: PdfZoom = 100, width = 1200): number =>
    computePageCssSize(DEFAULT_SIZE, zoom, width).height + PAGE_GAP_PX;

  function setup(props: Partial<PdfVirtualListProps> = {}) {
    const ref = createRef<PdfVirtualListHandle>();
    const slots = new Map<number, PdfPageSlot>();
    const shown = vi.fn();
    const read = vi.fn();
    const done = vi.fn();
    const base: PdfVirtualListProps = {
      numPages: 48,
      initialPageNumber: 1,
      initialPageSize: DEFAULT_SIZE,
      zoom: 100,
      renderPage: (slot) => {
        slots.set(slot.pageNumber, slot);
        return <div data-testid={`pdf-page-${slot.pageNumber}`} />;
      },
      endCard: <div data-testid="end-card">Fim</div>,
      onInitialJumpDone: done,
      onCurrentPageChange: shown,
      onPageRead: read,
      ...props,
    };
    const view = render(<PdfVirtualList ref={ref} {...base} />);
    let current = base;
    return {
      ...view,
      ref,
      slots,
      shown,
      read,
      done,
      change(next: Partial<PdfVirtualListProps>): void {
        current = { ...current, ...next };
        view.rerender(<PdfVirtualList ref={ref} {...current} />);
        // The scroll event of whatever moved the window.
        scrolled();
      },
      /** The last page the controls were told about. */
      current: (): number => (shown.mock.lastCall?.[0] as number) ?? base.initialPageNumber,
    };
  }

  it('renders only a bounded window of pages out of 300 and exposes an accessible region', () => {
    const rendered = new Set<number>();
    setup({
      numPages: 300,
      renderPage: (slot) => {
        rendered.add(slot.pageNumber);
        return <div data-testid={`pdf-page-${slot.pageNumber}`} />;
      },
    });

    const region = screen.getByRole('region', { name: PDF_LABELS.document });
    expect(region.getAttribute('tabindex')).toBeNull();
    // Page height is 1280 > 800 viewport -> overscan = 1, so only 2-4 pages mount out of 300.
    const slots = region.querySelectorAll('[data-page-number]');
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.length).toBeLessThanOrEqual(4);
    expect(rendered.size).toBeLessThanOrEqual(4);
    expect(screen.getByTestId('pdf-page-1')).toBeInTheDocument();
    expect(screen.queryByTestId('pdf-page-50')).not.toBeInTheDocument();
  });

  it('opens on the saved page, settles once, and reports nothing before the person scrolls', () => {
    const list = setup({ numPages: 300, initialPageNumber: 50 });

    expect(scrollToSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 49 * stride() }));
    expect(list.done).not.toHaveBeenCalled();
    scrolled();

    settleInitialJump();
    expect(list.done).toHaveBeenCalledTimes(1);
    settleInitialJump();
    expect(list.done).toHaveBeenCalledTimes(1);
    expect(list.shown).not.toHaveBeenCalled();
    expect(list.read).not.toHaveBeenCalled();

    scrollTo(50 * stride());
    expect(list.shown).toHaveBeenCalledTimes(1);
    expect(list.shown).toHaveBeenCalledWith(51);
    expect(list.read).toHaveBeenLastCalledWith(51);
    // The same event again says nothing new.
    scrolled();
    expect(list.read).toHaveBeenCalledTimes(1);
  });

  it('renders endCard as the last virtual item after the last page', () => {
    const small: PdfPageSize = { width: 600, height: 200 };
    setup({ numPages: 2, initialPageSize: small, zoom: 50 });

    const lastPage = screen.getByTestId('pdf-page-2');
    const endCard = screen.getByTestId('end-card');
    expect(lastPage.compareDocumentPosition(endCard) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
    const wrapper = endCard.closest('[data-index]') as HTMLElement;
    expect(wrapper.dataset.index).toBe('2');
    const height = computePageCssSize(small, 50, 1200).height;
    const offset = /translateY\(([0-9.]+)px\)/.exec(wrapper.style.transform);
    expect(Number(offset?.[1])).toBeCloseTo(2 * (height + PAGE_GAP_PX), 2);
  });

  it('clamps a page asked for and counts it as read', () => {
    const list = setup({ numPages: 20, initialPageNumber: 5 });
    settleInitialJump();

    act(() => list.ref.current?.scrollToPage(0));
    expect(browser.y).toBe(0);
    expect(list.read).toHaveBeenLastCalledWith(1);

    act(() => list.ref.current?.scrollToPage(999));
    expect(browser.y).toBe(19 * stride());
    expect(list.read).toHaveBeenLastCalledWith(20);

    act(() => list.ref.current?.scrollToPage(10));
    expect(browser.y).toBe(9 * stride());
    expect(list.read).toHaveBeenLastCalledWith(10);
    expect(list.current()).toBe(10);
  });

  it('keeps a page asked for as the current one when it cannot reach the top', () => {
    // Tall enough that at 50 % the last pages cannot reach the top of the window.
    browser.height = 2000;
    const list = setup();
    settleInitialJump();
    list.change({ zoom: 50 });

    act(() => list.ref.current?.scrollToPage(47));
    // At the end of the document: the end rule alone would say 48.
    expect(browser.y).toBe(browser.documentHeight() - browser.height);
    scrolled();
    expect(list.current()).toBe(47);
    expect(list.read).toHaveBeenLastCalledWith(47);

    act(() => list.ref.current?.scrollToPage(46));
    expect(list.current()).toBe(46);
  });

  it('counts a jump even when nothing can scroll', () => {
    browser.height = 2000;
    const list = setup({ initialPageNumber: 47 });
    settleInitialJump();
    // A correction leaves the window at the very end.
    list.change({ zoom: 50 });
    expect(browser.y).toBe(browser.documentHeight() - browser.height);
    expect(list.read).not.toHaveBeenCalled();
    scrollToSpy.mockClear();

    act(() => list.ref.current?.scrollToEnd());

    expect(list.read).toHaveBeenLastCalledWith(48);
    expect(list.current()).toBe(48);
  });

  it.each([24, 47, 48])(
    'holds page %i through every zoom step and back with no drift, reading nothing',
    (page) => {
      browser.height = 2000;
      const list = setup();
      settleInitialJump();
      // Read a little into the page, as far as the document goes.
      scrollTo((page - 1) * stride() + 100);
      const y = browser.y;
      const readPage = list.current();
      list.read.mockClear();

      for (const zoom of [125, 150, 175, 200, 250, 300, 250, 100, 75, 50, 100] as const) {
        list.change({ zoom });
      }

      expect(browser.y).toBe(y);
      expect(list.current()).toBe(readPage);
      expect(list.read).not.toHaveBeenCalled();
    },
  );

  it.each([24, 47, 48])('holds page %i with the drawer opened and closed ten times', (page) => {
    browser.height = 2000;
    const list = setup();
    settleInitialJump();
    scrollTo((page - 1) * stride() + 100);
    const y = browser.y;
    list.read.mockClear();

    for (let time = 0; time < 10; time += 1) {
      list.change({ drawerWidth: 420 });
      list.change({ drawerWidth: 0 });
    }

    expect(browser.y).toBe(y);
    expect(list.read).not.toHaveBeenCalled();
  });

  it('keeps the same point at the middle of the window when zooming', () => {
    const list = setup();
    settleInitialJump();
    const height = stride(100) - PAGE_GAP_PX;
    // The middle of the window 40 % down page 10.
    scrollTo(9 * stride(100) + 0.4 * height - 400);

    list.change({ zoom: 200 });

    const height200 = stride(200) - PAGE_GAP_PX;
    expect(browser.y).toBeCloseTo(9 * stride(200) + 0.4 * height200 - 400, 6);
    expect(list.current()).toBe(10);
  });

  it('shows the held page, not the last one, when a correction stops at the end', () => {
    browser.height = 2000;
    const list = setup();
    settleInitialJump();
    scrollTo(46 * stride() + 100);
    expect(list.current()).toBe(47);
    list.read.mockClear();

    list.change({ zoom: 50 });

    expect(browser.y).toBe(browser.documentHeight() - browser.height);
    expect(list.current()).toBe(47);
    expect(list.read).not.toHaveBeenCalled();
  });

  it('does not read the scroll the browser makes because the document got shorter', () => {
    const list = setup();
    settleInitialJump();
    scrollTo(46 * stride() + 100);
    list.read.mockClear();
    const height = browser.documentHeight();

    // Shorter before any code of the list runs: the end card turns out to be smaller.
    const region = screen.getByRole('region', { name: PDF_LABELS.document });
    region.style.height = `${height - 3000}px`;
    scrolled();

    expect(list.read).not.toHaveBeenCalled();
  });

  it('reads a person going back from the very end', () => {
    const list = setup();
    settleInitialJump();
    act(() => list.ref.current?.scrollToEnd());
    list.read.mockClear();

    scrollTo(browser.y - 40);
    scrollTo(browser.y - stride());

    expect(list.read).toHaveBeenLastCalledWith(47);
  });

  it('keeps the place when the window changes size or turns, and reads nothing', () => {
    const list = setup();
    settleInitialJump();
    scrollTo(23 * stride() + 100);
    const y = browser.y;
    list.read.mockClear();

    resize(648, 700);
    expect(list.current()).toBe(24);
    resize(390, 844);
    resize(844, 390);
    resize(1200, 1000);
    resize(1200, 800);

    expect(browser.y).toBe(y);
    expect(list.read).not.toHaveBeenCalled();
  });

  it('keeps the page asked for at the top through a resize', () => {
    const list = setup();
    settleInitialJump();
    act(() => list.ref.current?.scrollToPage(12));

    resize(648, 700);

    expect(browser.y).toBeCloseTo(11 * stride(100, 648), 6);
    expect(list.current()).toBe(12);
  });

  it('reads against the old layout a scroll whose event has not arrived yet', () => {
    const list = setup();
    settleInitialJump();
    act(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    });
    browser.y = 9 * stride() + 100;

    list.change({ zoom: 200 });

    expect(list.read).toHaveBeenLastCalledWith(10);
  });

  it('places the page sizes that arrive late without moving the page or reading', () => {
    const list = setup({ numPages: 10, initialPageNumber: 2 });
    settleInitialJump();
    const height = stride() - PAGE_GAP_PX;
    const landscape: PdfPageSize = { width: 900, height: 600 };
    const late = computePageCssSize(landscape, 100, 1200);

    act(() => list.slots.get(1)?.onPageSize(1, landscape));
    scrolled();

    const first = list.container.querySelector<HTMLElement>('[data-page-number="1"]');
    expect(first?.style.height).toBe(`${late.height}px`);
    // Page 2 stays at the top of the window.
    expect(browser.y).toBe(stride() + late.height - height);
    expect(list.current()).toBe(2);
    expect(list.read).not.toHaveBeenCalled();
  });

  it('widens past the reading area when zoomed, and keeps scaleFor stable', () => {
    const scales: PdfPageSlot['scaleFor'][] = [];
    const renderPage = (slot: PdfPageSlot) => {
      if (slot.pageNumber === 1) scales.push(slot.scaleFor);
      return <div />;
    };
    const list = setup({ numPages: 5, renderPage });
    const region = screen.getByRole('region', { name: PDF_LABELS.document });
    expect(region.style.minWidth).toBe('');
    const first = scales.at(-1);

    list.change({ renderPage: (slot) => renderPage(slot) });
    expect(scales.at(-1)).toBe(first);

    // At 200 % a page is 1920 px wide.
    list.change({ zoom: 200 });
    expect(region.style.minWidth).toBe(`${1920 + 2 * PAGE_SIDE_PADDING_PX}px`);
    // Centered sideways.
    expect(browser.x).toBe((1968 - 1200) / 2);

    // With a drawer the area is narrower: the page follows it, and scrolls as far as before.
    list.change({ drawerWidth: 420 });
    expect(region.style.minWidth).toBe(`${2 * (780 - 48) + 48}px`);
  });

  it('holds the sideways point through zoom and back', () => {
    const list = setup();
    settleInitialJump();
    list.change({ zoom: 300 });
    scrollTo(browser.y, 100);
    list.read.mockClear();

    list.change({ zoom: 50 });
    expect(browser.x).toBe(0);
    list.change({ zoom: 300 });

    expect(browser.x).toBeCloseTo(100, 6);
    expect(list.read).not.toHaveBeenCalled();
  });

  it('starts at page 150 of 300 without ever rendering pages far from it', () => {
    const called: number[] = [];
    const overscan = computePdfOverscan(800, stride() - PAGE_GAP_PX);
    const list = setup({
      numPages: 300,
      initialPageNumber: 150,
      renderPage: (slot) => {
        called.push(slot.pageNumber);
        return <div data-testid={`pdf-page-${slot.pageNumber}`} />;
      },
    });

    expect(called).toContain(150);
    scrolled();
    settleInitialJump();

    expect(list.done).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('pdf-page-150')).toBeInTheDocument();
    expect(screen.queryByTestId('pdf-page-1')).not.toBeInTheDocument();
    for (const page of called) expect(Math.abs(page - 150)).toBeLessThanOrEqual(overscan + 1);
  });

  describe('a document that takes the new size a frame late', () => {
    const observers = new Set<() => void>();

    beforeEach(() => {
      observers.clear();
      vi.stubGlobal(
        'ResizeObserver',
        class {
          private readonly notify: () => void;
          constructor(callback: (entries: ResizeObserverEntry[]) => void) {
            this.notify = () => callback([]);
          }
          observe(): void {
            observers.add(this.notify);
          }
          unobserve(): void {}
          disconnect(): void {
            observers.delete(this.notify);
          }
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    /** The document takes the size the list asks for, and says so. */
    function frame(): void {
      act(() => {
        browser.laidOut = browser.styled();
        for (const notify of observers) notify();
        flushRaf();
      });
      scrolled();
    }

    const pageHeight = (zoom: PdfZoom): number => stride(zoom) - PAGE_GAP_PX;
    const topOf = (page: number, zoom: PdfZoom): number => (page - 1) * stride(zoom);
    /** The page at the middle of the window, and how far into it. */
    function middle(zoom: PdfZoom): { page: number; fraction: number } {
      const y = browser.y + browser.height / 2;
      const page = Math.floor(y / stride(zoom)) + 1;
      return { page, fraction: (y - topOf(page, zoom)) / pageHeight(zoom) };
    }
    const STEPS: PdfZoom[] = [125, 150, 175, 200, 250, 300, 100, 75, 50, 100, 300, 100];

    function open() {
      const list = setup();
      settleInitialJump();
      browser.laidOut = browser.styled();
      return list;
    }

    it('keeps a place read by scrolling at every zoom step', () => {
      const list = open();
      scrollTo(topOf(40, 100) + 100);
      const before = middle(100);
      list.read.mockClear();

      for (const zoom of STEPS) {
        list.change({ zoom });
        frame();
        expect({ zoom, page: middle(zoom).page }).toEqual({ zoom, page: before.page });
        expect(middle(zoom).fraction).toBeCloseTo(before.fraction, 2);
        expect(list.current()).toBe(before.page);
      }
      expect(list.read).not.toHaveBeenCalled();
    });

    it('keeps a page asked for at the top at every zoom step', () => {
      const list = open();
      act(() => list.ref.current?.scrollToPage(40));
      list.read.mockClear();

      for (const zoom of STEPS) {
        list.change({ zoom });
        frame();
        expect({ zoom, y: browser.y }).toEqual({ zoom, y: topOf(40, zoom) });
        expect(list.current()).toBe(40);
      }
      expect(list.read).not.toHaveBeenCalled();
    });

    it('keeps the place when a page size arrives late', () => {
      const list = open();
      scrollTo(topOf(48, 100) - 300);
      const before = browser.y;
      list.read.mockClear();
      const taller = { width: DEFAULT_SIZE.width, height: DEFAULT_SIZE.height * 2 };
      const grown = computePageCssSize(taller, 100, 1200).height - pageHeight(100);

      act(() => list.slots.get(47)?.onPageSize(10, taller));
      scrolled();
      frame();

      expect(browser.y).toBeCloseTo(before + grown, 6);
      expect(list.read).not.toHaveBeenCalled();
    });

    it('leaves the window alone once the person has scrolled', () => {
      const list = open();
      scrollTo(topOf(40, 100) + 100);
      list.change({ zoom: 300 });
      // Before the document grows, the person scrolls up.
      scrollTo(browser.y - 500);
      const chosen = browser.y;

      frame();

      expect(browser.y).toBe(chosen);
    });

    describe('an end of the document that moves after the place was stopped short', () => {
      const end = (): number => browser.documentHeight() - browser.height;
      /** As when the end card is measured last. */
      function grow(by: number): void {
        const region = screen.getByRole('region', { name: PDF_LABELS.document });
        region.style.height = `${browser.styled().height + by}px`;
      }
      /** The browser takes the window along with the end, as scroll anchoring does. */
      function carried(): void {
        browser.y = end();
        scrolled();
      }

      /** Page 23 of 24 held, at a zoom where the document ends before it reaches its place. */
      function stopShort(how: 'asked for' | 'read') {
        browser.height = 2000;
        const list = setup({ numPages: 24 });
        settleInitialJump();
        if (how === 'asked for') act(() => list.ref.current?.scrollToPage(23));
        else scrollTo(topOf(23, 100) + 100);
        const at100 = browser.y;
        list.change({ zoom: 50 });
        expect(browser.y).toBe(end());
        expect(list.current()).toBe(23);
        list.read.mockClear();
        return { list, at100 };
      }

      it.each(['asked for', 'read'] as const)(
        'keeps a page %s, and does not read the last page, when the browser follows the end',
        (how) => {
          const { list, at100 } = stopShort(how);

          grow(32);
          carried();

          expect(list.read).not.toHaveBeenCalled();
          expect(list.current()).toBe(23);
          list.change({ zoom: 100 });
          expect(browser.y).toBe(at100);
          expect(list.read).not.toHaveBeenCalled();
        },
      );

      it('puts the place back when the new end lets it be reached', () => {
        const { list } = stopShort('asked for');

        grow(3000);
        carried();

        expect(browser.y).toBe(topOf(23, 50));
        expect(list.read).not.toHaveBeenCalled();
      });

      it('reads a person who scrolls up', () => {
        const { list } = stopShort('asked for');

        scrollTo(browser.y - 2 * stride(50));

        expect(list.read).toHaveBeenCalledTimes(1);
        expect(list.current()).toBeLessThan(23);
      });

      it('reads a person who scrolls down, short of the new end', () => {
        const { list } = stopShort('asked for');
        grow(3000);

        scrollTo(browser.y + 200);

        expect(list.read).toHaveBeenCalledTimes(1);
      });

      it('reads a person who goes to the end with a wheel while it moves', () => {
        const { list } = stopShort('asked for');
        grow(32);
        act(() => {
          window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
        });

        scrollTo(end());

        expect(list.read).toHaveBeenLastCalledWith(24);
      });

      it('reads a person who goes to an end that moved earlier, with no known input', () => {
        const list = open();
        scrollTo(end());
        list.read.mockClear();
        // The end moves and the window stays: that is seen before anybody scrolls.
        grow(500);
        frame();

        scrollTo(end());

        expect(list.read).toHaveBeenCalledTimes(1);
      });
    });
  });
});
