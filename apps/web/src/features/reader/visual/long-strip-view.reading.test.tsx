// Heights, corrections against reading, zoom and the sideways strip (spec 18). The "browser" here
// stops the scroll at the ends of the document and may store it in fractions of a pixel.
import { createRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LongStripView } from './long-strip-view';
import type { CropRect } from './page-size';
import type { LongStripHandle, LongStripViewProps, PageSource } from './types';

const crops = vi.hoisted(() => {
  const found = new Map<number, unknown>();
  const listeners = new Set<() => void>();
  return {
    found,
    /** The page of every render of a page component, in order. */
    renders: [] as number[],
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit() {
      for (const listener of listeners) listener();
    },
  };
});

// The crop detection arrives with another task: here a page's crop "arrives" when the test says so.
vi.mock('./use-page-image', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./use-page-image')>();
  return {
    usePageImage: (...args: Parameters<typeof actual.usePageImage>) => {
      crops.renders.push(args[1]);
      const state = actual.usePageImage(...args);
      const found = useSyncExternalStore(
        crops.subscribe,
        () => (crops.found.get(args[1]) as CropRect | undefined) ?? null,
      );
      return { ...state, crop: args[4] ? found : null };
    },
  };
});

// No placeholder: a page takes its size as soon as it "loads".
vi.mock('../../../ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../ui')>()),
  useDelayedLoading: () => false,
}));

const VIEW_WIDTH = 1200;
const VIEW_HEIGHT = 800;
const END_CARD_HEIGHT = 400;
const CROP: CropRect = { left: 0.1, top: 0.2, right: 0.1, bottom: 0.2 };

type Natural = readonly [number, number];
type ViewProps = Partial<LongStripViewProps>;

const browser = {
  y: 0,
  endCard: END_CARD_HEIGHT,
  /** Physical pixels per CSS pixel: the scroll is stored rounded to them. */
  ratio: 1,
  dirty: false,
  now: 1000,
  frames: new Map<number, FrameRequestCallback>(),
  nextFrame: 1,
};

function documentHeight(): number {
  const list = document.querySelector<HTMLElement>('[class*="list"]');
  return Math.round((Number.parseFloat(list?.style.height ?? '0') || 0) + browser.endCard);
}

function maxScroll(): number {
  return Math.max(0, documentHeight() - window.innerHeight);
}

/** The scroll with the bottom of the last page at the bottom of the window. */
function pagesEnd(): number {
  return maxScroll() - browser.endCard;
}

function store(y: number): void {
  const clamped = Math.min(Math.max(y, 0), maxScroll());
  const next = Math.floor(clamped * browser.ratio) / browser.ratio;
  // No movement, no scroll event.
  if (next !== browser.y) browser.dirty = true;
  browser.y = next;
}

/** One frame of the browser: the scroll event of what moved, then the animation callbacks. */
function frame(milliseconds = 16): void {
  act(() => {
    browser.now += milliseconds;
    if (browser.dirty) {
      browser.dirty = false;
      window.dispatchEvent(new Event('scroll'));
    }
    const pending = [...browser.frames.values()];
    browser.frames.clear();
    for (const callback of pending) callback(browser.now);
  });
}

/** A scroll by hand, with the wheel. */
function userScrollTo(y: number): void {
  act(() => {
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
  });
  store(y);
  frame();
  frame();
  // Past the window in which a scroll still counts as the person's.
  browser.now += 1000;
}

/** A scroll by hand whose event arrived, and whose frame did not run yet. */
function scrollWithoutFrame(y: number): void {
  act(() => {
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
    store(y);
    browser.dirty = false;
    window.dispatchEvent(new Event('scroll'));
  });
}

const originals = {
  scrollTo: window.scrollTo,
  raf: window.requestAnimationFrame,
  cancelRaf: window.cancelAnimationFrame,
  createUrl: URL.createObjectURL,
  revokeUrl: URL.revokeObjectURL,
};

function define(target: object, name: string, get: () => unknown): void {
  Object.defineProperty(target, name, { configurable: true, get });
}

let revoked: string[] = [];

beforeEach(() => {
  Object.assign(browser, {
    y: 0,
    endCard: END_CARD_HEIGHT,
    ratio: 1,
    dirty: false,
    now: 1000,
    nextFrame: 1,
  });
  browser.frames.clear();
  crops.found.clear();
  crops.renders.length = 0;
  revoked = [];
  let urls = 0;
  URL.createObjectURL = () => `blob:strip-${++urls}`;
  URL.revokeObjectURL = (url) => void revoked.push(url);
  window.scrollTo = ((options: ScrollToOptions) =>
    store(options.top ?? 0)) as typeof window.scrollTo;
  window.requestAnimationFrame = (callback) => {
    const id = browser.nextFrame++;
    browser.frames.set(id, callback);
    return id;
  };
  window.cancelAnimationFrame = (id) => void browser.frames.delete(id);
  vi.spyOn(performance, 'now').mockImplementation(() => browser.now);
  define(window, 'innerWidth', () => VIEW_WIDTH);
  define(window, 'innerHeight', () => VIEW_HEIGHT);
  // As a browser does: a document that got shorter moves the scroll for good, and says so.
  define(window, 'scrollY', () => {
    if (browser.y > maxScroll()) {
      browser.y = maxScroll();
      browser.dirty = true;
    }
    return browser.y;
  });
  define(document.documentElement, 'scrollHeight', documentHeight);
  define(document.documentElement, 'clientWidth', () => VIEW_WIDTH);
  define(document.documentElement, 'clientHeight', () => VIEW_HEIGHT);
});

afterEach(() => {
  window.scrollTo = originals.scrollTo;
  window.requestAnimationFrame = originals.raf;
  window.cancelAnimationFrame = originals.cancelRaf;
  URL.createObjectURL = originals.createUrl;
  URL.revokeObjectURL = originals.revokeUrl;
  vi.restoreAllMocks();
});

const DEFAULTS: Omit<LongStripViewProps, 'source' | 'total' | 'endCard' | 'ref'> = {
  initialPageIndex: 0,
  fit: 'screen',
  stretch: false,
  stripWidth: null,
  gap: 0,
  cropBorders: false,
  zoom: 1,
  onZoomChange: () => undefined,
  scrollStep: 80,
  scrollStyle: 'instant',
  onPageChange: () => undefined,
  onToggleHud: () => undefined,
};

async function mount(
  naturals: readonly Natural[],
  initial: ViewProps = {},
  /** The pages that arrive at once; all of the mounted ones by default. */
  arrived?: readonly number[],
) {
  const total = naturals.length;
  const source: PageSource = {
    total,
    load: (pageIndex) => Promise.resolve(new Blob([String(pageIndex)], { type: 'image/png' })),
  };
  const pages: number[] = [];
  const handle = createRef<LongStripHandle>();
  const onPageChange = vi.fn((page: number) => void pages.push(page));
  let props: ViewProps = initial;
  let setZoom: (zoom: number) => void = () => undefined;
  let overrides: ViewProps = {};

  function Harness({ given }: { given: ViewProps }) {
    const [zoom, set] = useState(given.zoom ?? 1);
    setZoom = set;
    return (
      <LongStripView
        {...DEFAULTS}
        onPageChange={onPageChange}
        {...given}
        zoom={zoom}
        onZoomChange={set}
        ref={handle}
        source={given.source ?? source}
        total={total}
        endCard={<div data-testid="end">Fim</div>}
      />
    );
  }

  const view = render(<Harness given={props} />);
  const root = view.container;
  const column = root.querySelector<HTMLElement>('[class*="column"]')!;
  const list = root.querySelector<HTMLElement>('[class*="list"]')!;
  let stageWidth = VIEW_WIDTH;
  let left = 0;
  const range = () => Math.max(0, Number.parseFloat(list.style.width) - stageWidth);
  define(column, 'clientWidth', () => stageWidth);
  Object.defineProperty(column, 'scrollLeft', {
    configurable: true,
    get: () => Math.min(left, range()),
    set: (value: number) => {
      left = Math.round(Math.min(Math.max(value, 0), range()));
    },
  });

  const items = () =>
    [...root.querySelectorAll<HTMLElement>('[data-index]')].map((element) => ({
      element,
      index: Number(element.dataset.index),
      top: Number(/translateY\((.+)px\)/.exec(element.style.transform)?.[1]),
      height: Number.parseFloat(element.style.height),
      width: Number.parseFloat(element.style.width),
      left: Number.parseFloat(element.style.left),
    }));

  /** Lets the pages that are mounted arrive, each with its natural size. */
  async function load(only?: readonly number[]): Promise<void> {
    for (let pass = 0; pass < 6; pass += 1) {
      await act(async () => {});
      let loaded = 0;
      for (const image of root.querySelectorAll('img')) {
        const index = Number(image.closest<HTMLElement>('[data-index]')?.dataset.index);
        if (only && !only.includes(index)) continue;
        if (Object.prototype.hasOwnProperty.call(image, 'naturalWidth')) continue;
        const [width, height] = naturals[index]!;
        Object.defineProperty(image, 'naturalWidth', { value: width });
        Object.defineProperty(image, 'naturalHeight', { value: height });
        fireEvent.load(image);
        loaded += 1;
      }
      if (loaded === 0) return;
    }
  }

  async function change(patch: ViewProps): Promise<void> {
    overrides = { ...overrides, ...patch };
    props = { ...initial, ...overrides };
    if (patch.zoom !== undefined) act(() => setZoom(patch.zoom!));
    view.rerender(<Harness given={props} />);
    frame();
    frame();
  }

  /** The page and the fraction of it at the middle of the window. */
  function place(y = window.innerHeight / 2) {
    const at = window.scrollY + y;
    const all = items();
    const hit = all.filter((item) => item.top <= at).at(-1) ?? all[0]!;
    return { page: hit.index, fraction: (at - hit.top) / hit.height };
  }

  /** Where in its page the point `x` of the stage is. */
  function across(page: number, x = stageWidth / 2) {
    const item = items().find((each) => each.index === page)!;
    const columnWidth = Number.parseFloat(list.style.width);
    const pageLeft = Math.max(0, (stageWidth - columnWidth) / 2) + item.left;
    return (column.scrollLeft + x - pageLeft) / item.width;
  }

  await load(arrived);
  frame();

  return {
    ...view,
    handle,
    column,
    list,
    pages,
    onPageChange,
    items,
    item: (index: number) => items().find((each) => each.index === index)!,
    load,
    change,
    place,
    across,
    setStageWidth(width: number) {
      stageWidth = width;
    },
  };
}

const repeat = (count: number, natural: Natural): Natural[] =>
  Array.from({ length: count }, () => natural);

describe('height and width of each page', () => {
  const SMALL: Natural = [300, 450];
  const LARGE: Natural = [2000, 3000];

  it.each([
    ['Tela', {}, [300, 450], [900, 1350]],
    ['Tela, stretched', { stretch: true }, [900, 1350], [900, 1350]],
    ['Largura', { fit: 'width' }, [300, 450], [1200, 1800]],
    ['Largura, stretched', { fit: 'width', stretch: true }, [1200, 1800], [1200, 1800]],
    ['Original', { fit: 'original' }, [300, 450], [2000, 3000]],
    ['a column of 50%', { stripWidth: 50 }, [600, 900], [600, 900]],
    ['zoom 2', { zoom: 2 }, [600, 900], [1800, 2700]],
  ] as const)('%s', async (_, options, small, large) => {
    const strip = await mount([SMALL, LARGE], options);
    expect([strip.item(0).width, strip.item(0).height]).toEqual(small);
    expect([strip.item(1).width, strip.item(1).height]).toEqual(large);
    // Narrower pages are centered in the column.
    const column = Number.parseFloat(strip.list.style.width);
    expect(strip.item(0).left).toBe((column - small[0]) / 2);
  });

  it('cuts the borders once the crop arrives, and draws the image with it', async () => {
    const strip = await mount([LARGE, SMALL], { cropBorders: true });
    expect(strip.item(0).height).toBe(1350);
    act(() => {
      crops.found.set(0, CROP);
      crops.emit();
    });
    // 1600 × 1800 are kept of 2000 × 3000.
    expect([strip.item(0).width, strip.item(0).height]).toEqual([900, 1013]);
    expect(strip.item(1).top).toBe(1013);
    const image = strip.item(0).element.querySelector('img')!;
    expect(image.style.width).toBe('125%');

    await strip.change({ cropBorders: false });
    expect(strip.item(0).height).toBe(1350);
    expect(image.style.width).toBe('100%');
  });

  it('puts the gap between pages only', async () => {
    const strip = await mount(repeat(3, LARGE), { gap: 48 });
    expect(strip.items().map((item) => item.top)).toEqual([0, 1398, 2796]);
    expect(strip.list.style.height).toBe(`${3 * 1350 + 2 * 48}px`);
  });

  it('puts the filter on each image, never on the list or the stage', async () => {
    const strip = await mount(repeat(3, LARGE), { filter: 'brightness(0.5)' });
    const images = [...strip.container.querySelectorAll('img')];
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) expect(image.style.filter).toBe('brightness(0.5)');
    for (let node = images[0]!.parentElement; node; node = node.parentElement) {
      expect(node.style.filter).toBe('');
    }
  });

  it('keeps the window of mounted pages bounded with a narrow column over 300 pages', async () => {
    const strip = await mount(repeat(300, [600, 900]), { stripWidth: 10 });
    // 180 px pages: the screen and two screens below.
    expect(strip.items().length).toBeLessThanOrEqual(16);
  });
});

const CHANGES: readonly (readonly [string, ViewProps, ViewProps])[] = [
  ['fit', { fit: 'screen' }, { fit: 'width', stretch: false }],
  ['original size', { fit: 'screen' }, { fit: 'original' }],
  ['stretch', { stretch: false }, { stretch: true }],
  ['column width', { stripWidth: null }, { stripWidth: 40 }],
  ['narrowest column', { stripWidth: 100 }, { stripWidth: 10 }],
  ['gap', { gap: 0 }, { gap: 48 }],
  ['zoom', { zoom: 1 }, { zoom: 2.4 }],
  ['crop', { cropBorders: false }, { cropBorders: true }],
];

const BOOKS: readonly (readonly [string, Natural[]])[] = [
  ['ordinary pages', repeat(8, [700, 1050])],
  ['pages of five screens', repeat(5, [700, 3100])],
  ['a short last page', [...repeat(7, [700, 1050]), [700, 120]]],
];

describe.each(BOOKS)('the place is kept (%s)', (_, naturals) => {
  it.each(CHANGES)('through ten changes of %s', async (__, first, second) => {
    for (const index of naturals.keys()) crops.found.set(index, CROP);
    const strip = await mount(naturals, first);
    const total = Number.parseFloat(strip.list.style.height);

    for (const target of [total * 0.45, maxScroll() - 300]) {
      userScrollTo(target);
      await strip.load();
      userScrollTo(browser.y + 1);
      await strip.load();
      strip.onPageChange.mockClear();
      const before = strip.place();
      const image = strip.item(before.page).element.querySelector('img')!;
      const url = image.src;

      for (let cycle = 0; cycle < 10; cycle += 1) {
        await strip.change(second);
        await strip.load();
        await strip.change(first);
        await strip.load();
      }

      const after = strip.place();
      expect(after.page).toBe(before.page);
      expect(after.fraction).toBeCloseTo(before.fraction, 2);
      expect(strip.onPageChange).not.toHaveBeenCalled();
      expect(strip.item(before.page).element.querySelector('img')).toBe(image);
      expect(revoked).not.toContain(url);
    }
  });
});

it('keeps the place and reports nothing when the stage narrows and widens (drawer)', async () => {
  const strip = await mount(repeat(6, [1800, 2700]), { fit: 'width' });
  userScrollTo(3000);
  await strip.load();
  strip.onPageChange.mockClear();
  const before = strip.place();
  for (let cycle = 0; cycle < 10; cycle += 1) {
    strip.setStageWidth(780);
    await strip.change({ drawerWidth: 420 });
    expect(strip.place().fraction).toBeCloseTo(before.fraction, 2);
    strip.setStageWidth(VIEW_WIDTH);
    await strip.change({ drawerWidth: 0 });
  }
  expect(strip.place()).toEqual(before);
  expect(strip.onPageChange).not.toHaveBeenCalled();
});

/**
 * Runs an automatic scroll at `speed` px/s and 60 frames a second until the end. The pages that
 * come into the window arrive, as in a browser: the strip waits at the end for the last one.
 */
async function autoScroll(
  strip: { handle: RefObject<LongStripHandle | null>; load(): Promise<void> },
  speed: number,
  onFrame?: (count: number) => void,
) {
  const handle = strip.handle.current!;
  let remainder = 0;
  for (let count = 1; count < 100_000; count += 1) {
    remainder += speed / 60;
    const pixels = Math.floor(remainder);
    remainder -= pixels;
    let moving = true;
    act(() => {
      moving = handle.autoScrollBy(pixels);
    });
    if (!moving) return count;
    onFrame?.(count);
    // The scroll event of a frame arrives at the next one; not every one needs a render here.
    if (count % 30 === 0) {
      frame();
      await strip.load();
    }
  }
  throw new Error('The automatic scroll never ended');
}

describe('reading made by the code', () => {
  const PAGES = repeat(5, [900, 1350]);

  it.each([
    [20, 1],
    [20, 1.25],
    [500, 1],
    [500, 1.5],
  ])(
    'the automatic scroll at %i px/s (screen ratio %s) reports every page in order up to the last',
    async (speed, ratio) => {
      browser.ratio = ratio;
      const strip = await mount(PAGES);
      const frames = await autoScroll(strip, speed);
      expect(strip.pages).toEqual([1, 2, 3, 4]);
      expect(window.scrollY).toBeGreaterThanOrEqual(pagesEnd() - 1);
      expect(window.scrollY).toBeLessThanOrEqual(pagesEnd());
      // Nothing lost to rounding nor added twice: the whole way took the time of its length.
      expect(frames / 60).toBeCloseTo(pagesEnd() / speed, 0);
      const userScroll = vi.fn();
      await strip.change({ onUserScroll: userScroll });
      expect(strip.pages).toEqual([1, 2, 3, 4]);
    },
  );

  it('releases the pinned page at once: one pixel counts', async () => {
    const strip = await mount(PAGES, { initialPageIndex: 2 });
    // The middle of the window is one pixel short of page 3.
    userScrollTo(3 * 1350 - 401);
    strip.onPageChange.mockClear();
    act(() => void strip.handle.current!.autoScrollBy(1));
    expect(strip.pages.at(-1)).toBe(3);
    frame();
    expect(strip.onPageChange).toHaveBeenCalledTimes(1);
  });

  it('a step moves its share of the window, and the last one reports the last page', async () => {
    const strip = await mount(PAGES, { scrollStep: 50 });
    act(() => strip.handle.current!.scrollStep(1));
    expect(window.scrollY).toBe(400);
    act(() => strip.handle.current!.scrollStep(-1));
    expect(window.scrollY).toBe(0);
    for (let step = 0; step < 20; step += 1) {
      act(() => strip.handle.current!.scrollStep(1));
      frame();
      // As in a browser: the last page is only reported once it arrived.
      await strip.load();
    }
    expect(strip.pages).toEqual([1, 2, 3, 4]);
  });

  it('a smooth step adds up with a second press and reports on the way', async () => {
    const strip = await mount(PAGES, { scrollStyle: 'smooth', scrollStep: 100 });
    act(() => strip.handle.current!.scrollStep(1));
    frame(50);
    expect(window.scrollY).toBeGreaterThan(0);
    expect(window.scrollY).toBeLessThan(800);
    act(() => strip.handle.current!.scrollStep(1));
    for (let count = 0; count < 20; count += 1) frame(20);
    expect(window.scrollY).toBeCloseTo(1600, 3);
    expect(strip.pages).toEqual([1]);
    expect(browser.frames.size).toBe(0);
  });

  it('a held key moves at once, with what was left of the animation', async () => {
    const strip = await mount(PAGES, { scrollStyle: 'smooth', scrollStep: 100 });
    act(() => strip.handle.current!.scrollStep(1));
    frame(50);
    act(() => strip.handle.current!.scrollStep(1, true));
    expect(window.scrollY).toBeCloseTo(1600, 3);
    frame();
    expect(browser.frames.size).toBe(0);
  });

  it('a correction in the middle of a smooth step keeps the place, and the step stays whole', async () => {
    const strip = await mount(PAGES, { scrollStyle: 'smooth', scrollStep: 100 });
    userScrollTo(2000);
    await strip.load();
    act(() => strip.handle.current!.scrollStep(1));
    frame(100);
    const before = strip.place();
    const moved = window.scrollY - 2000;
    await strip.change({ gap: 48 });
    const corrected = window.scrollY;
    // Frames ran inside `change`: compare the place with what they moved taken out.
    const inChange = 2 * 16;
    expect(strip.place().page).toBe(before.page);
    for (let count = 0; count < 20; count += 1) frame(20);
    const progressAtCorrection = 1 - (1 - (100 + inChange) / 200) ** 2;
    // This browser keeps whole pixels, hence the tolerance of one.
    expect(
      Math.abs(window.scrollY - corrected - 800 * (1 - progressAtCorrection)),
    ).toBeLessThanOrEqual(1);
    expect(moved).toBeCloseTo(600, 0);
  });

  it.each([
    ['the wheel', () => window.dispatchEvent(new WheelEvent('wheel', { deltaY: -100 }))],
    [
      'the scroll bar',
      () =>
        window.dispatchEvent(
          new MouseEvent('pointerdown', { clientX: VIEW_WIDTH, clientY: 100, button: 0 }),
        ),
    ],
  ])('%s stops a smooth step', async (_, takeOver) => {
    const strip = await mount(PAGES, { scrollStyle: 'smooth' });
    act(() => strip.handle.current!.scrollStep(1));
    frame(50);
    const stopped = window.scrollY;
    act(() => void takeOver());
    for (let count = 0; count < 20; count += 1) frame(20);
    expect(window.scrollY).toBe(stopped);
  });

  it('closing the reader in the middle of a step stops it, with the page of that moment', async () => {
    const strip = await mount(repeat(5, [900, 500]), { scrollStyle: 'smooth', scrollStep: 100 });
    act(() => strip.handle.current!.scrollStep(1));
    frame(100);
    // 600 of the 800 px: the middle of the window is on page 3 (index 2).
    expect(strip.pages.at(-1)).toBe(2);
    strip.unmount();
    expect(browser.frames.size).toBe(0);
  });

  /** Automatic scroll of `pixels`, one at a time. */
  function creep(handle: LongStripHandle, pixels: number): void {
    act(() => {
      for (let pixel = 0; pixel < pixels; pixel += 1) handle.autoScrollBy(1);
    });
    frame();
  }

  it.each([
    ['above', 0],
    ['below', 3],
  ])(
    'a late image %s during the automatic scroll keeps the place and the reading',
    async (_, late) => {
      // Every page is estimated at 1260 px and is 600 px.
      const strip = await mount(repeat(6, [900, 600]), {}, []);
      creep(strip.handle.current!, 1500);
      expect(strip.pages).toEqual([1]);
      const before = strip.place();
      expect(before.page).toBe(1);

      await strip.load([late]);
      frame();
      expect(strip.item(late).height).toBe(600);
      expect(strip.place().page).toBe(1);
      expect(strip.place().fraction).toBeCloseTo(before.fraction, 4);
      expect(strip.pages).toEqual([1]);

      const y = window.scrollY;
      creep(strip.handle.current!, 10);
      expect(window.scrollY).toBe(y + 10);
    },
  );

  it('the crop arriving during the automatic scroll keeps the place and the reading', async () => {
    const strip = await mount(repeat(6, [900, 1350]), { cropBorders: true });
    creep(strip.handle.current!, 1800);
    const before = strip.place();
    act(() => {
      crops.found.set(0, CROP);
      crops.found.set(before.page, CROP);
      crops.emit();
    });
    frame();
    expect(strip.place().page).toBe(before.page);
    expect(strip.place().fraction).toBeCloseTo(before.fraction, 4);
    expect(strip.pages).toEqual([1]);
    const y = window.scrollY;
    creep(strip.handle.current!, 10);
    expect(window.scrollY).toBe(y + 10);
  });

  it('a late image that leaves the window in the end card marks nothing; the next tick does', async () => {
    browser.endCard = 100;
    // The last two pages are short, and estimated at 1260 px until they arrive.
    const naturals: Natural[] = [...repeat(4, [900, 1350]), [900, 100], [900, 100]];
    const strip = await mount(naturals, {}, [0, 1, 2, 3]);
    userScrollTo(4500);
    await strip.load([0, 1, 2, 3]);
    userScrollTo(4870);
    await strip.load([0, 1, 2, 3]);
    strip.onPageChange.mockClear();

    await strip.load([4, 5]);
    frame();
    expect(maxScroll()).toBe(4900);
    expect(window.scrollY).toBe(4870);
    expect(strip.onPageChange).not.toHaveBeenCalled();

    // Already below the last page: nothing more to scroll, and it was read.
    expect(tick(strip.handle.current!, 1)).toBe(false);
    frame();
    expect(window.scrollY).toBe(4870);
    expect(strip.pages.at(-1)).toBe(5);
  });

  /** Reading just before two short pages arrive and bring the end of the strip up to the window. */
  async function pushedToTheEnd(props: ViewProps = {}) {
    browser.endCard = 100;
    const naturals: Natural[] = [...repeat(4, [900, 1350]), [900, 100], [900, 100]];
    const strip = await mount(naturals, props, [0, 1, 2, 3]);
    userScrollTo(4990);
    await strip.load([0, 1, 2, 3]);
    creep(strip.handle.current!, 10);
    strip.onPageChange.mockClear();

    await strip.load([4, 5]);
    frame();
    frame();
    expect(window.scrollY).toBe(4900);
    // The correction alone marks nothing.
    expect(strip.onPageChange).not.toHaveBeenCalled();
    return strip;
  }

  /** One tick of the automatic scroll: what `autoScrollBy` answered. */
  function tick(handle: LongStripHandle, pixels: number): boolean {
    let moving = true;
    act(() => {
      moving = handle.autoScrollBy(pixels);
    });
    return moving;
  }

  it('after a late image pushes the scroll to the end, the next tick reports the last page, once', async () => {
    const strip = await pushedToTheEnd();
    expect(tick(strip.handle.current!, 0)).toBe(true);
    expect(strip.onPageChange).not.toHaveBeenCalled();

    expect(tick(strip.handle.current!, 1)).toBe(false);
    expect(tick(strip.handle.current!, 1)).toBe(false);
    frame();
    expect(strip.onPageChange.mock.calls).toEqual([[5]]);
    expect(window.scrollY).toBe(4900);
  });

  it.each([
    ['instant', false],
    ['smooth', false],
    ['smooth', true],
  ] as const)('and so does a key step (%s, held: %s)', async (scrollStyle, held) => {
    const strip = await pushedToTheEnd({ scrollStyle });
    act(() => strip.handle.current!.scrollStep(1, held));
    frame(100);
    frame(200);
    expect(strip.onPageChange.mock.calls).toEqual([[5]]);
    expect(window.scrollY).toBe(4900);
  });

  it('a mouse drag at the end follows the same rule', async () => {
    browser.endCard = 0;
    const naturals: Natural[] = [...repeat(4, [900, 1350]), [900, 100], [900, 100]];
    const strip = await mount(naturals, { zoom: 2 }, [0, 1, 2, 3]);
    userScrollTo(10500);
    await strip.load([0, 1, 2, 3]);
    strip.onPageChange.mockClear();
    await strip.load([4, 5]);
    frame();
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.onPageChange).not.toHaveBeenCalled();

    const pointer = { pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' };
    fireEvent.pointerDown(strip.list, { ...pointer, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(strip.list, { ...pointer, clientX: 600, clientY: 400 });
    fireEvent.pointerUp(strip.list, { ...pointer, clientX: 600, clientY: 400 });
    expect(strip.onPageChange.mock.calls).toEqual([[5]]);
  });

  it('a movement up at the top changes nothing', async () => {
    const strip = await mount(repeat(3, [900, 1350]));
    expect(tick(strip.handle.current!, -1)).toBe(false);
    act(() => strip.handle.current!.scrollStep(-1));
    frame();
    expect(window.scrollY).toBe(0);
    expect(strip.onPageChange).not.toHaveBeenCalled();
  });

  it.each([
    ['fits whole on screen', [0, 1]],
    ['fits whole on screen and is still loading', []],
  ])('a strip that %s answers false and is never reported', async (_, arrived) => {
    browser.endCard = 100;
    // Narrow enough to fit, also with the estimated height of a page still loading.
    const strip = await mount(repeat(2, [900, 100]), { stripWidth: 10 }, arrived);
    expect(maxScroll()).toBe(0);
    act(() => strip.handle.current!.scrollStep(1));
    act(() => strip.handle.current!.scrollStep(-1));
    expect(tick(strip.handle.current!, 0)).toBe(true);
    expect(tick(strip.handle.current!, 1)).toBe(false);
    frame();
    expect(strip.onPageChange).not.toHaveBeenCalled();
  });

  it('answers true to zero pixels anywhere, without moving or reporting', async () => {
    const strip = await mount(repeat(3, [900, 1350]));
    expect(tick(strip.handle.current!, 0)).toBe(true);
    userScrollTo(maxScroll());
    strip.onPageChange.mockClear();
    expect(tick(strip.handle.current!, 0)).toBe(true);
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.onPageChange).not.toHaveBeenCalled();
  });

  /** At the end of a strip that can scroll, with the last page (19) not arrived yet. */
  async function waitingAtTheEnd(props: ViewProps = {}) {
    browser.endCard = 100;
    // A narrow column, so that several pages fit in the window.
    const strip = await mount(repeat(20, [900, 1350]), { stripWidth: 10, ...props }, []);
    act(() => strip.handle.current!.scrollToPage(18));
    frame();
    await strip.load([...Array(19).keys()]);
    frame();
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.pages).toEqual([18]);
    return strip;
  }

  it.each([
    ['loaded', async (strip: Awaited<ReturnType<typeof mount>>) => strip.load()],
    [
      'failed',
      async (strip: Awaited<ReturnType<typeof mount>>) => {
        fireEvent.error(strip.item(19).element.querySelector('img')!);
      },
    ],
  ])(
    'at the end it waits for the last page, then reports it once it %s and answers false',
    async (_, settle) => {
      const strip = await waitingAtTheEnd();
      const y = window.scrollY;
      for (let count = 0; count < 3; count += 1) {
        expect(tick(strip.handle.current!, 1)).toBe(true);
      }
      frame();
      expect(window.scrollY).toBe(y);
      expect(strip.pages).toEqual([18]);

      await settle(strip);
      frame();
      // Reading was waiting here: it gets the page without asking again (review 1, A1).
      expect(strip.pages).toEqual([18, 19]);
      expect(tick(strip.handle.current!, 1)).toBe(false);
      expect(tick(strip.handle.current!, 1)).toBe(false);
      expect(strip.pages).toEqual([18, 19]);
    },
  );

  it('a smooth key step ends while the last page is loading', async () => {
    const strip = await waitingAtTheEnd({ scrollStyle: 'smooth' });
    act(() => strip.handle.current!.scrollStep(1));
    frame(100);
    frame(200);
    frame();
    expect(browser.frames.size).toBe(0);
    expect(strip.pages).toEqual([18]);
  });
});

describe('arriving at the end before the last page', () => {
  const ABOVE_LAST = [...Array(19).keys()];

  /**
   * 20 pages in a narrow column, the last one (19) not arrived and estimated at 168 px: at the end
   * of the document the middle of the window is on page 18. The others are 180 px.
   */
  async function beforeTheEnd(last: Natural = [900, 1260], props: ViewProps = {}) {
    browser.endCard = 100;
    const naturals: Natural[] = [...repeat(19, [900, 1350]), last];
    const strip = await mount(naturals, { stripWidth: 10, ...props }, []);
    for (const y of [3000, 0, 2000]) {
      userScrollTo(y);
      await strip.load(ABOVE_LAST);
    }
    strip.onPageChange.mockClear();
    strip.pages.length = 0;
    return strip;
  }

  type Strip = Awaited<ReturnType<typeof beforeTheEnd>>;

  function push(strip: Strip, pixels: number): boolean {
    let moving = true;
    act(() => {
      moving = strip.handle.current!.autoScrollBy(pixels);
    });
    return moving;
  }

  /** The last page arrives, with its placeholder gone, and nobody scrolls. */
  async function lastArrives(strip: Strip): Promise<void> {
    await strip.load();
    frame();
    frame();
  }

  /** Where a way of reading ends: the page at the middle of the window there, and the scroll. */
  const BY_HAND = { middle: 18, end: () => maxScroll() };
  const AUTOMATIC = { middle: 17, end: () => pagesEnd() };

  type Way = readonly [string, ViewProps, (strip: Strip) => void, typeof BY_HAND];

  const WAYS: readonly Way[] = [
    ['a scroll by hand', {}, () => userScrollTo(maxScroll()), BY_HAND],
    ['the automatic scroll', {}, (strip) => void push(strip, 5000), AUTOMATIC],
    [
      'an automatic step',
      { scrollStep: 1000 },
      (strip) => act(() => strip.handle.current!.autoScrollStep()),
      AUTOMATIC,
    ],
    [
      'a step',
      { scrollStep: 1000 },
      (strip) => act(() => strip.handle.current!.scrollStep(1)),
      BY_HAND,
    ],
    [
      'a smooth step',
      { scrollStep: 1000, scrollStyle: 'smooth' },
      (strip) => {
        act(() => strip.handle.current!.scrollStep(1));
        frame(100);
        frame(200);
        frame();
      },
      BY_HAND,
    ],
  ];

  it.each(WAYS)(
    '%s reports the middle page, then the last one once it arrives, once',
    async (_, props, arrive, ends) => {
      const strip = await beforeTheEnd([900, 1260], props);
      arrive(strip);
      frame();
      expect(window.scrollY).toBe(ends.end());
      expect(strip.pages.at(-1)).toBe(ends.middle);
      expect(strip.pages).not.toContain(19);

      await lastArrives(strip);
      expect(strip.pages.filter((page) => page === 19)).toEqual([19]);
      expect(strip.pages.at(-1)).toBe(19);
    },
  );

  it('a mouse drag follows the same rule', async () => {
    // A column wider than the stage, and a window taller than two of its pages.
    define(window, 'innerHeight', () => 6000);
    browser.endCard = 100;
    const naturals: Natural[] = [...repeat(5, [900, 1350]), [900, 1260]];
    const strip = await mount(naturals, { zoom: 1.5, stripWidth: 100 }, [0, 1, 2, 3, 4]);
    userScrollTo(maxScroll() - 20);
    await strip.load([0, 1, 2, 3, 4]);
    strip.pages.length = 0;

    const pointer = { pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' };
    fireEvent.pointerDown(strip.list, { ...pointer, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(strip.list, { ...pointer, clientX: 600, clientY: 400 });
    fireEvent.pointerUp(strip.list, { ...pointer, clientX: 600, clientY: 400 });
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.pages).not.toContain(5);

    await lastArrives(strip);
    expect(strip.pages.filter((page) => page === 5)).toEqual([5]);
  });

  it('the automatic scroll is told to go on until the last page arrives', async () => {
    const strip = await beforeTheEnd();
    expect(push(strip, 5000)).toBe(true);
    expect(push(strip, 1)).toBe(true);
    await lastArrives(strip);
    expect(push(strip, 1)).toBe(false);
    expect(strip.pages).toEqual([17, 19]);
  });

  it('a last page shorter than its placeholder is reported too: the window is still at the end', async () => {
    const strip = await beforeTheEnd([900, 600]);
    userScrollTo(maxScroll());
    await lastArrives(strip);
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.pages).toEqual([18, 19]);
  });

  it('marks nothing if the document grew below', async () => {
    const strip = await beforeTheEnd([900, 9000]);
    userScrollTo(maxScroll());
    await lastArrives(strip);
    expect(window.scrollY).toBeLessThan(maxScroll() - 2);
    expect(strip.pages).toEqual([18]);
  });

  describe('with the page before it still pending too, and arriving first', () => {
    /** At the end with pages 18 and 19 pending, then page 18 arrives: 12 px taller. */
    async function thePageAboveArrives(last: Natural) {
      browser.endCard = 100;
      const naturals: Natural[] = [...repeat(19, [900, 1350]), last];
      const strip = await mount(naturals, { stripWidth: 10 }, []);
      const above = ABOVE_LAST.slice(0, 18);
      for (const y of [3000, 0, 2000]) {
        userScrollTo(y);
        await strip.load(above);
      }
      strip.pages.length = 0;
      userScrollTo(maxScroll());
      expect(strip.pages).toEqual([18]);

      await strip.load([18]);
      frame();
      frame();
      // The held point stays: the window is not pinned to the end, which is 12 px further now.
      expect(maxScroll() - window.scrollY).toBeGreaterThan(2);
      return strip;
    }

    it('reports a short last page once, when it settles', async () => {
      const strip = await thePageAboveArrives([900, 100]);
      await lastArrives(strip);
      expect(window.scrollY).toBe(maxScroll());
      expect(strip.pages).toEqual([18, 19]);
    });

    it('marks nothing with the window short of the end, until a scroll down gets there', async () => {
      const strip = await thePageAboveArrives([900, 1350]);
      await lastArrives(strip);
      expect(maxScroll() - window.scrollY).toBeGreaterThan(2);
      expect(strip.pages).toEqual([18]);

      userScrollTo(maxScroll() - 3);
      expect(strip.pages).toEqual([18]);
      userScrollTo(maxScroll());
      expect(strip.pages).toEqual([18, 19]);
    });

    it('marks nothing with a tall last page', async () => {
      const strip = await thePageAboveArrives([900, 9000]);
      await lastArrives(strip);
      expect(strip.pages).toEqual([18]);
    });
  });

  it('a change of option that takes the window off the last page still forgets it', async () => {
    const strip = await beforeTheEnd([900, 100]);
    userScrollTo(maxScroll());
    await strip.change({ gap: 4 });
    expect(maxScroll() - window.scrollY).toBeGreaterThan(2);
    // The short last page brings the end back up to the window.
    await lastArrives(strip);
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.pages).not.toContain(19);
  });

  it('a scroll away forgets it, also when a correction brings the end back', async () => {
    // 13 px: the document gets so short that the window is pushed to its end again.
    const strip = await beforeTheEnd([900, 100]);
    userScrollTo(maxScroll());
    userScrollTo(maxScroll() - 50);
    await lastArrives(strip);
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.pages).not.toContain(19);
  });

  it('a movement up forgets it', async () => {
    const strip = await beforeTheEnd();
    userScrollTo(maxScroll());
    push(strip, -1);
    await lastArrives(strip);
    expect(strip.pages).not.toContain(19);
  });

  it('a pixel up by hand, at the end, keeps the page', async () => {
    const strip = await beforeTheEnd();
    userScrollTo(maxScroll());
    userScrollTo(maxScroll() - 1);
    await lastArrives(strip);
    userScrollTo(maxScroll() - 2);
    expect(strip.pages).not.toContain(19);
    userScrollTo(maxScroll());
    expect(strip.pages.at(-1)).toBe(19);
  });

  it('a jump forgets it', async () => {
    const strip = await beforeTheEnd();
    userScrollTo(maxScroll());
    act(() => strip.handle.current!.scrollToPage(18));
    frame();
    expect(window.scrollY).toBe(maxScroll());
    await lastArrives(strip);
    expect(strip.pages).not.toContain(19);
  });

  it('a new source forgets it', async () => {
    const strip = await beforeTheEnd();
    userScrollTo(maxScroll());
    await strip.change({
      source: { total: 20, load: () => Promise.resolve(new Blob(['other'])) },
    });
    await act(async () => {});
    for (const image of strip.container.querySelectorAll('img')) fireEvent.load(image);
    frame();
    expect(strip.pages).not.toContain(19);
  });

  it('a jump to the last page keeps it while it loads', async () => {
    const strip = await beforeTheEnd();
    act(() => strip.handle.current!.scrollToPage(19));
    frame();
    expect(push(strip, 1)).toBe(true);
    act(() => strip.handle.current!.scrollStep(1));
    expect(strip.pages).toEqual([19]);
  });

  it('the last page arriving, without reading having reached the end, marks nothing', async () => {
    const strip = await beforeTheEnd();
    act(() => strip.handle.current!.scrollToPage(18));
    frame();
    expect(window.scrollY).toBe(maxScroll());
    await lastArrives(strip);
    expect(strip.pages).toEqual([18]);
  });
});

describe('an ordinary last page still loading', () => {
  const ABOVE_LAST = [...Array(9).keys()];
  /** 9 pages of 1350 px above it: page 9 starts here, estimated at 1260 px until it arrives. */
  const LAST_TOP = 9 * 1350;
  /** The middle of the window 200 px into the placeholder of page 9. */
  const ON_LAST = LAST_TOP - VIEW_HEIGHT / 2 + 200;
  /** The middle of the window on page 8. */
  const ON_PREVIOUS = LAST_TOP - VIEW_HEIGHT / 2 - 500;

  /** Reading on page 7, with every page above the last one seen. */
  async function reading(endCard = 100, props: ViewProps = {}) {
    browser.endCard = endCard;
    const strip = await mount(repeat(10, [900, 1350]), props, ABOVE_LAST);
    for (const y of [0, 3000, 6000, 11000, 9500]) {
      userScrollTo(y);
      await strip.load(ABOVE_LAST);
    }
    strip.onPageChange.mockClear();
    strip.pages.length = 0;
    return strip;
  }

  type Strip = Awaited<ReturnType<typeof reading>>;

  async function settle(strip: Strip, how: 'loaded' | 'failed' = 'loaded'): Promise<void> {
    if (how === 'failed') fireEvent.error(strip.item(9).element.querySelector('img')!);
    else await strip.load();
    frame();
    frame();
  }

  const WAYS: readonly (readonly [string, ViewProps, (strip: Strip) => void, () => number])[] = [
    [
      'the wheel',
      {},
      () => {
        userScrollTo(ON_LAST);
        userScrollTo(maxScroll());
      },
      maxScroll,
    ],
    [
      'the automatic scroll',
      {},
      (strip) => {
        for (const pixels of [ON_LAST - 9500, 5000, 1]) {
          act(() => expect(strip.handle.current!.autoScrollBy(pixels)).toBe(true));
        }
      },
      pagesEnd,
    ],
    [
      'a key step',
      { scrollStep: 200 },
      (strip) => {
        for (let step = 0; step < 4; step += 1) act(() => strip.handle.current!.scrollStep(1));
      },
      maxScroll,
    ],
  ];

  describe.each([100, 400])('with an end card of %i px', (endCard) => {
    it.each(WAYS)(
      '%s reports the page before it, and it once it arrives',
      async (_, props, read, end) => {
        const strip = await reading(endCard, props);
        read(strip);
        frame();
        expect(window.scrollY).toBe(end());
        expect(strip.pages.at(-1)).toBe(8);
        expect(strip.pages).not.toContain(9);

        await settle(strip);
        expect(strip.pages.filter((page) => page === 9)).toEqual([9]);
        expect(strip.pages.at(-1)).toBe(9);
      },
    );
  });

  it.each(['loaded', 'failed'] as const)(
    'short of the end, it is reported once it has %s under the middle of the window',
    async (how) => {
      const strip = await reading();
      userScrollTo(ON_LAST);
      expect(strip.pages).toEqual([8]);
      await settle(strip, how);
      expect(strip.pages).toEqual([8, 9]);
    },
  );

  it.each([
    ['the wheel', () => userScrollTo(ON_PREVIOUS)],
    [
      'the automatic scroll going back',
      (strip: Strip) =>
        act(() => void strip.handle.current!.autoScrollBy(ON_PREVIOUS - window.scrollY)),
    ],
  ])('nothing if %s left it before it arrived', async (_, leave) => {
    const strip = await reading();
    userScrollTo(ON_LAST);
    leave(strip);
    frame();
    await settle(strip);
    expect(strip.pages).toEqual([8]);
  });

  it.each([
    ['opened there', { initialPageIndex: 9 }, () => undefined],
    ['after a jump', {}, (strip: Strip) => act(() => strip.handle.current!.scrollToPage(9))],
  ])('stays the page while it loads, %s', async (_, props, arrive) => {
    browser.endCard = 100;
    const strip = await mount(repeat(10, [900, 1350]), props, ABOVE_LAST);
    arrive(strip as Strip);
    frame();
    strip.pages.length = 0;
    userScrollTo(window.scrollY - 100);
    userScrollTo(window.scrollY + 50);
    act(() => void strip.handle.current!.autoScrollBy(1));
    expect(strip.pages).toEqual([]);
    // Back up onto the page before: that one is reported.
    userScrollTo(window.scrollY - 1000);
    expect(strip.pages).toEqual([8]);
  });

  it.each([
    ['closing the reader', (strip: Strip) => strip.unmount()],
    ['hiding the page', () => act(() => void window.dispatchEvent(new Event('pagehide')))],
  ])('%s while it loads saves the page before it', async (_, leave) => {
    const strip = await reading();
    scrollWithoutFrame(ON_LAST);
    leave(strip);
    expect(strip.pages).toEqual([8]);
  });

  it('is the only page of a file of one: nothing is reported', async () => {
    browser.endCard = 100;
    const strip = await mount([[900, 1350]], {}, []);
    userScrollTo(maxScroll());
    act(() => void strip.handle.current!.autoScrollBy(1));
    await strip.load();
    frame();
    expect(strip.pages).toEqual([]);
  });
});

describe('the automatic scroll stops at the last page, above the end card', () => {
  /** A last page too short to ever be under the middle of the window before the end card. */
  const SHORT_LAST: Natural[] = [...repeat(3, [900, 1350]), [900, 100]];

  type Strip = Awaited<ReturnType<typeof mount>>;

  function tick(strip: Strip, pixels: number): boolean {
    let moving = true;
    act(() => {
      moving = strip.handle.current!.autoScrollBy(pixels);
    });
    return moving;
  }

  async function open(props: ViewProps = {}) {
    const strip = await mount(SHORT_LAST, props);
    userScrollTo(2000);
    await strip.load();
    strip.pages.length = 0;
    return strip;
  }

  it.each([
    [
      'continuous',
      {},
      (strip: Strip) => {
        tick(strip, 5000);
      },
    ],
    [
      'an instant step',
      { scrollStep: 100 },
      (strip: Strip) => {
        for (let step = 0; step < 4; step += 1) {
          act(() => strip.handle.current!.autoScrollStep());
        }
      },
    ],
    [
      'a smooth step',
      { scrollStep: 100, scrollStyle: 'smooth' as const },
      (strip: Strip) => {
        for (let step = 0; step < 4; step += 1) {
          act(() => strip.handle.current!.autoScrollStep());
          frame(100);
          frame(200);
        }
      },
    ],
  ])('%s: it never passes it, and reports a short last page', async (_, props, read) => {
    const strip = await open(props);
    read(strip);
    await strip.load();
    expect(tick(strip, 1)).toBe(false);
    frame();
    expect(window.scrollY).toBe(pagesEnd());
    expect(strip.pages.at(-1)).toBe(3);
    expect(strip.handle.current!.isAutoScrollDone()).toBe(true);
  });

  it('a key step still goes on into the end card, and the last page stays', async () => {
    const strip = await open();
    tick(strip, 5000);
    await strip.load();
    tick(strip, 1);
    strip.pages.length = 0;

    // Short of the end of the document, with the middle of the window on the page before.
    userScrollTo(pagesEnd() + 50);
    act(() => strip.handle.current!.scrollStep(1));
    frame();
    expect(window.scrollY).toBe(maxScroll());
    expect(strip.pages).toEqual([]);
  });

  it('by hand down to the last page is not reported yet: ▶ still has it to report', async () => {
    const strip = await open();
    userScrollTo(pagesEnd());
    await strip.load();
    expect(strip.pages).not.toContain(3);
    expect(strip.handle.current!.isAtAutoScrollEnd()).toBe(true);
    expect(strip.handle.current!.isAutoScrollDone()).toBe(false);

    expect(tick(strip, 1)).toBe(false);
    expect(window.scrollY).toBe(pagesEnd());
    expect(strip.pages.at(-1)).toBe(3);
    expect(strip.handle.current!.isAutoScrollDone()).toBe(true);
  });

  it('pages that all fit leave nothing to scroll, with the end card below', async () => {
    const strip = await mount(repeat(2, [900, 1350]), { stripWidth: 10 });
    expect(maxScroll()).toBeGreaterThanOrEqual(0);
    expect(tick(strip, 1)).toBe(false);
    expect(window.scrollY).toBe(0);
    expect(strip.pages).toEqual([]);
    expect(strip.handle.current!.isAutoScrollDone()).toBe(true);
  });
});

describe('only a movement down reaches the last page', () => {
  /** On page 3, the two short pages below arrive and bring the end up past the window. */
  async function pushedUpByTheEnd(props: ViewProps = {}) {
    browser.endCard = 100;
    const naturals: Natural[] = [...repeat(4, [900, 1350]), [900, 100], [900, 100]];
    const strip = await mount(naturals, props, [0, 1, 2, 3]);
    userScrollTo(4990);
    await strip.load([0, 1, 2, 3]);
    // With the pages above at their real size: page 3 is the one reported now.
    userScrollTo(4989);
    strip.pages.length = 0;
    await strip.load([4, 5]);
    frame();
    frame();
    expect(window.scrollY).toBe(4900);
    return strip;
  }

  it('a pixel up made by the code, at the end, keeps the page', async () => {
    const strip = await pushedUpByTheEnd();
    act(() => void strip.handle.current!.autoScrollBy(-1));
    frame();
    expect(window.scrollY).toBe(4899);
    expect(strip.pages).not.toContain(5);
  });

  it('a pixel down does reach it, and a pixel up then stays on it', async () => {
    const strip = await pushedUpByTheEnd();
    act(() => void strip.handle.current!.autoScrollBy(-1));
    act(() => void strip.handle.current!.autoScrollBy(1));
    expect(strip.pages).toEqual([5]);
    act(() => void strip.handle.current!.autoScrollBy(-1));
    expect(strip.pages).toEqual([5]);
  });
});

describe('a correction of 0 px during a scroll by hand', () => {
  /** The middle of the window 1 px short of page 3; the pages below it are still to arrive. */
  async function reading() {
    const strip = await mount(repeat(8, [900, 600]), {}, []);
    await strip.load([0, 1]);
    userScrollTo(2059);
    expect(strip.pages.at(-1)).toBe(2);
    return strip;
  }

  it('does not swallow their next pixel', async () => {
    const strip = await reading();
    await strip.load([5]);
    expect(window.scrollY).toBe(2059);
    userScrollTo(2060);
    expect(strip.pages.at(-1)).toBe(3);
  });

  it('does not pull the window back', async () => {
    browser.ratio = 2;
    const strip = await reading();
    await strip.load([4]);
    act(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
    });
    store(2060.5);
    // Its scroll event has not arrived yet when the next image does.
    await strip.load([5]);
    expect(window.scrollY).toBe(2060.5);
    frame();
    frame();
    expect(strip.pages.at(-1)).toBe(3);
  });

  it('nor after the correction itself reported the scroll still waiting for its frame', async () => {
    const strip = await reading();
    userScrollTo(2000);
    act(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1 }));
    });
    store(2059);
    await strip.load([5]);
    frame();
    frame();
    userScrollTo(2060);
    expect(strip.pages.at(-1)).toBe(3);
  });
});

describe('a scroll still waiting for its frame', () => {
  const PAGES = repeat(5, [900, 1350]);

  it('is reported when the strip is closed, before the pages leave the document', async () => {
    const strip = await mount(PAGES);
    const connected: boolean[] = [];
    strip.onPageChange.mockImplementation((page) => {
      strip.pages.push(page);
      connected.push(strip.list.isConnected);
    });
    scrollWithoutFrame(3000);
    expect(strip.pages).toEqual([]);
    strip.unmount();
    expect(strip.pages).toEqual([2]);
    expect(connected).toEqual([true]);
    expect(browser.frames.size).toBe(0);
  });

  it.each([
    ['pagehide', window, () => window.dispatchEvent(new Event('pagehide'))],
    [
      'visibilitychange',
      document,
      () => {
        define(document, 'visibilityState', () => 'hidden');
        document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
      },
    ],
  ] as const)('is reported on %s, before the progress is written', async (type, target, leave) => {
    // As `useReadingProgress` listens, and registered first: only capture gets ahead of it.
    const seen: number[][] = [];
    let pages: number[] = [];
    const write = () => void seen.push([...pages]);
    target.addEventListener(type, write);
    try {
      const strip = await mount(PAGES);
      pages = strip.pages;
      scrollWithoutFrame(3000);
      act(() => void leave());
      expect(seen).toEqual([[2]]);
      frame();
      expect(strip.pages).toEqual([2]);
    } finally {
      target.removeEventListener(type, write);
      delete (document as { visibilityState?: unknown }).visibilityState;
    }
  });

  it('is nothing when there is none', async () => {
    const strip = await mount(PAGES);
    userScrollTo(3000);
    strip.onPageChange.mockClear();
    store(4500);
    act(() => void window.dispatchEvent(new Event('pagehide')));
    strip.unmount();
    expect(strip.onPageChange).not.toHaveBeenCalled();
  });

  it('keeps the guard of a document that shrank under the window', async () => {
    const strip = await mount(PAGES);
    userScrollTo(maxScroll() - 100);
    strip.onPageChange.mockClear();
    // The end card gets shorter: the browser pushes the window to the end.
    browser.endCard = 100;
    act(() => {
      expect(window.scrollY).toBe(maxScroll());
      browser.dirty = false;
      window.dispatchEvent(new Event('scroll'));
    });
    strip.unmount();
    expect(strip.onPageChange).not.toHaveBeenCalled();
  });
});

describe('what a long file and a moving slider cost', () => {
  it('mounts at most 12 pages of overscan on each side of a narrow column', async () => {
    const strip = await mount(repeat(300, [900, 1350]), { stripWidth: 10 });
    // A phone: a column of 39 px, pages of 59 px.
    strip.setStageWidth(390);
    await strip.change({ drawerWidth: 1 });
    userScrollTo(9000);
    await strip.load();
    // 15 on screen; two screens of 55 px estimates would be 30 more on each side.
    expect(strip.items().length).toBeLessThanOrEqual(15 + 2 * 12);
    expect(strip.items().length).toBeGreaterThanOrEqual(13 + 2 * 12);
  });

  it('creates the resize observer and listener once, whatever option changes', async () => {
    let observers = 0;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor() {
          observers += 1;
        }
        observe(): void {}
        disconnect(): void {}
      },
    );
    const added = vi.spyOn(window, 'addEventListener');
    try {
      const strip = await mount(repeat(5, [900, 1350]));
      const resizeListeners = () => added.mock.calls.filter(([type]) => type === 'resize').length;
      const mounted = resizeListeners();
      for (const patch of [{ gap: 48 }, { zoom: 2 }, { stripWidth: 40 }, { cropBorders: true }]) {
        await strip.change(patch);
      }
      expect(observers).toBe(1);
      expect(resizeListeners()).toBe(mounted);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders no page when an option changes that moves nothing on the strip', async () => {
    const strip = await mount(repeat(5, [900, 1350]));
    crops.renders.length = 0;
    await strip.change({ scrollStep: 40 });
    await strip.change({ scrollStyle: 'smooth' });
    await strip.change({ onToggleHud: () => undefined });
    await strip.change({ onPageChange: () => undefined });
    expect(crops.renders).toEqual([]);
    // The filter is drawn by each page.
    await strip.change({ filter: 'brightness(0.5)' });
    expect(crops.renders.length).toBeGreaterThan(0);
    expect(strip.container.querySelector('img')!.style.filter).toBe('brightness(0.5)');
  });
});

describe('zoom and the sideways strip', () => {
  const PAGES = repeat(6, [900, 1350]);

  function wheelZoom(target: Element, deltaY: number, x: number, y: number): void {
    fireEvent.wheel(target, { ctrlKey: true, deltaY, clientX: x, clientY: y });
    frame();
    frame();
  }

  it('keeps the point under the pointer, in both axes', async () => {
    const strip = await mount(PAGES);
    userScrollTo(2000);
    await strip.load();
    // Wider than the stage first, so that there is room to move sideways.
    await strip.change({ zoom: 2 });
    await strip.load();
    strip.onPageChange.mockClear();
    const before = strip.place(300);
    const across = strip.across(before.page, 200);

    for (const deltaY of [-100, -100, -100, 100, 100, -100]) {
      browser.now += 40;
      wheelZoom(strip.column, deltaY, 200, 300);
      await strip.load();
      expect(strip.place(300).page).toBe(before.page);
      expect(strip.place(300).fraction).toBeCloseTo(before.fraction, 2);
      expect(strip.across(before.page, 200)).toBeCloseTo(across, 2);
    }
    expect(strip.onPageChange).not.toHaveBeenCalled();
  });

  it('keeps the middle when the zoom comes from outside, also right after a gesture', async () => {
    const strip = await mount(PAGES);
    userScrollTo(2000);
    await strip.load();
    wheelZoom(strip.column, -100, 100, 100);
    await strip.load();
    const before = strip.place();
    const across = strip.across(before.page);
    await strip.change({ zoom: 2.6 });
    await strip.load();
    expect(strip.place().page).toBe(before.page);
    expect(strip.place().fraction).toBeCloseTo(before.fraction, 2);
    expect(strip.across(before.page)).toBeCloseTo(across, 2);
  });

  it('keeps the point between the fingers of a pinch, which is neither a tap nor a scroll', async () => {
    const onUserScroll = vi.fn();
    const onToggleHud = vi.fn();
    const strip = await mount(PAGES, { onUserScroll, onToggleHud });
    userScrollTo(2000);
    await strip.load();
    onUserScroll.mockClear();
    const before = strip.place(300);
    const touches = (spread: number) => [
      { identifier: 1, clientX: 600 - spread, clientY: 300 },
      { identifier: 2, clientX: 600 + spread, clientY: 300 },
    ];
    const send = (type: string, list: ReturnType<typeof touches>, changed = list) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'touches', { value: list });
      Object.defineProperty(event, 'changedTouches', { value: changed });
      act(() => void strip.column.dispatchEvent(event));
    };

    send('touchstart', touches(50));
    for (const spread of [60, 75, 100]) {
      send('touchmove', touches(spread));
      frame();
      await strip.load();
    }
    send('touchend', [], touches(100));
    expect(strip.column.getAttribute('data-pannable')).toBe('true');
    expect(strip.place(300).page).toBe(before.page);
    expect(strip.place(300).fraction).toBeCloseTo(before.fraction, 2);
    expect(onUserScroll).not.toHaveBeenCalled();
    expect(onToggleHud).not.toHaveBeenCalled();
  });

  it('gets wider than the stage only inside its own scroller, with the end card outside it', async () => {
    const strip = await mount([[2400, 3000], ...repeat(3, [600, 900])], { fit: 'original' });
    expect(strip.list.style.width).toBe('2400px');
    // Centered: the middle of the column is at the middle of the stage.
    expect(strip.column.scrollLeft).toBe(600);
    expect(strip.column.contains(strip.getByTestId('end'))).toBe(false);
    expect(strip.item(1).left).toBe(900);
  });

  it('a mouse drag moves the strip in both axes, reads, and is not a tap', async () => {
    const onUserScroll = vi.fn();
    const onToggleHud = vi.fn();
    const strip = await mount(PAGES, { zoom: 2, onUserScroll, onToggleHud });
    userScrollTo(2000);
    await strip.load();
    onUserScroll.mockClear();
    strip.onPageChange.mockClear();
    const left = strip.column.scrollLeft;
    const pointer = { pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' };

    fireEvent.pointerDown(strip.list, { ...pointer, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(strip.list, { ...pointer, clientX: 500, clientY: 100 });
    expect(strip.column.scrollLeft).toBe(left + 100);
    expect(window.scrollY).toBe(2400);
    fireEvent.pointerMove(strip.list, { ...pointer, clientX: 600, clientY: 500 });
    fireEvent.pointerUp(strip.list, { ...pointer, clientX: 600, clientY: 500 });

    expect(window.scrollY).toBe(2000);
    expect(onUserScroll).toHaveBeenCalledTimes(1);
    expect(onToggleHud).not.toHaveBeenCalled();
    // Page 2 of 2700 px: at 2800 px the middle of the window reached it.
    expect(strip.pages).toEqual([1, 0]);
  });

  it('a drag in small steps loses nothing to the rounding of the browser', async () => {
    const strip = await mount(PAGES, { zoom: 2 });
    const pointer = { pointerId: 1, button: 0, buttons: 1, pointerType: 'mouse' };
    const left = strip.column.scrollLeft;
    fireEvent.pointerDown(strip.list, { ...pointer, clientX: 600, clientY: 500 });
    for (let step = 1; step <= 8; step += 1) {
      fireEvent.pointerMove(strip.list, { ...pointer, clientX: 600 - step * 12.5, clientY: 500 });
    }
    expect(strip.column.scrollLeft).toBe(left + 100);
  });

  it('a finger does not drag: the browser scrolls it', async () => {
    const strip = await mount(PAGES, { zoom: 2 });
    const pointer = { pointerId: 1, button: 0, buttons: 1, pointerType: 'touch' };
    const left = strip.column.scrollLeft;
    fireEvent.pointerDown(strip.list, { ...pointer, clientX: 600, clientY: 500 });
    fireEvent.pointerMove(strip.list, { ...pointer, clientX: 500, clientY: 400 });
    expect(strip.column.scrollLeft).toBe(left);
    expect(window.scrollY).toBe(0);
  });
});

describe('what the view tells the reader', () => {
  const PAGES = repeat(5, [900, 1350]);

  const touch = (type: string, y: number): void => {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, 'touches', { value: [{ clientX: 100, clientY: y }] });
    window.dispatchEvent(event);
  };
  const mouse = (init: MouseEventInit): void => {
    window.dispatchEvent(new MouseEvent('pointerdown', { button: 0, ...init }));
  };

  it.each([
    ['the wheel', () => window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }))],
    [
      'a finger',
      () => {
        touch('touchstart', 500);
        touch('touchmove', 400);
        touch('touchmove', 300);
      },
    ],
    ['the scroll bar', () => mouse({ clientX: VIEW_WIDTH, clientY: 100 })],
    ['a middle click', () => mouse({ clientX: 100, clientY: 100, button: 1 })],
  ])('onUserScroll for %s', async (_, scroll) => {
    const onUserScroll = vi.fn();
    await mount(PAGES, { onUserScroll });
    act(() => void scroll());
    expect(onUserScroll).toHaveBeenCalledTimes(1);
  });

  it('no onUserScroll for what the code scrolls, nor for a tap or a zoom', async () => {
    const onUserScroll = vi.fn();
    const strip = await mount(PAGES, { onUserScroll });
    act(() => strip.handle.current!.scrollStep(1));
    act(() => void strip.handle.current!.autoScrollBy(5));
    frame();
    act(() => strip.handle.current!.scrollToPage(3));
    frame();
    await strip.change({ gap: 48, zoom: 2 });
    await strip.load();
    act(() => {
      touch('touchstart', 500);
      touch('touchmove', 497);
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true }));
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, metaKey: true }));
    });
    expect(onUserScroll).not.toHaveBeenCalled();
  });

  it('is ready when the page at the middle of the window is loaded, and not while it is not', async () => {
    const onReadyChange = vi.fn();
    const strip = await mount(PAGES, { onReadyChange }, []);
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    await strip.load([0]);
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
    act(() => strip.handle.current!.scrollToPage(3));
    frame();
    expect(onReadyChange).toHaveBeenLastCalledWith(false);
    await strip.load([3]);
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });
});
