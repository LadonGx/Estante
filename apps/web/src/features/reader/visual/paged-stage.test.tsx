// What the two paged views share: sizes, where they are scrolled, zoom and pointer input. Checked
// through the single page view, on a 1024 × 768 window.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeSource, decodeAll, stubObjectUrls, type NaturalSize } from './paged-test-utils';
import stageStyles from './paged-stage.module.css';
import { SinglePageView, type SinglePageViewProps } from './single-page-view';
import type { ReaderAction } from './types';

type Action = Exclude<ReaderAction, null>;

const WINDOW = { width: 1024, height: 768 };
const TALL: NaturalSize = [2000, 3000];

let urls: ReturnType<typeof stubObjectUrls>;
let scrollY = 0;

beforeEach(() => {
  urls = stubObjectUrls();
  scrollY = 0;
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: WINDOW.width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: WINDOW.height });
  vi.stubGlobal(
    'scrollTo',
    vi.fn((target: ScrollToOptions | number, y?: number) => {
      scrollY = typeof target === 'number' ? (y ?? 0) : (target.top ?? 0);
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  urls.restore();
});

/**
 * A view whose layout is faked from the box sizes it sets: the page centered while it fits, at the
 * top once it does not, moved by both scrolls.
 */
async function setup(overrides: Partial<SinglePageViewProps> = {}, natural: NaturalSize = TALL) {
  const onAction = vi.fn<(action: Action) => void>();
  const onZoomChange = vi.fn<(zoom: number) => void>();
  const props: SinglePageViewProps = {
    source: new FakeSource(10),
    total: 10,
    pageIndex: 0,
    fit: 'screen',
    stretch: false,
    cropBorders: false,
    zoom: 1,
    onZoomChange,
    swipeToTurn: true,
    direction: 'ltr',
    onAction,
    ...overrides,
  };

  let scrollLeft = 0;
  const view = render(<SinglePageView {...props} />);
  const stage = view.container.firstElementChild as HTMLElement;
  const box = (): HTMLElement | null =>
    stage.querySelector<HTMLElement>('[data-shown="true"] > div');
  const size = () => ({
    width: parseFloat(box()?.style.width ?? '') || 0,
    height: parseFloat(box()?.style.height ?? '') || 0,
  });

  Object.defineProperty(stage, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = Math.min(Math.max(0, value), Math.max(0, size().width - WINDOW.width));
    },
  });
  Object.defineProperty(stage, 'clientWidth', { configurable: true, value: WINDOW.width });
  Object.defineProperty(stage, 'scrollWidth', {
    configurable: true,
    get: () => Math.max(WINDOW.width, size().width),
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.tagName !== 'IMG') return new DOMRect(0, 0, WINDOW.width, WINDOW.height);
    const { width, height } = size();
    return new DOMRect(
      Math.max(0, (WINDOW.width - width) / 2) - scrollLeft,
      Math.max(0, (WINDOW.height - height) / 2) - scrollY,
      width,
      height,
    );
  });

  await decodeAll(() => natural);

  let current = props;
  const set = async (next: Partial<SinglePageViewProps>): Promise<void> => {
    current = { ...current, ...next };
    view.rerender(<SinglePageView {...current} />);
    await decodeAll(() => natural);
  };

  return {
    ...view,
    stage,
    set,
    size,
    onAction,
    onZoomChange,
    scroll: () => ({ x: scrollLeft, y: scrollY }),
  };
}

type Pointer = 'mouse' | 'touch';

function drag(
  stage: HTMLElement,
  from: [number, number],
  to: [number, number],
  pointerType: Pointer,
): void {
  const pointer = { pointerId: 1, pointerType, button: 0 };
  fireEvent.pointerDown(stage, { ...pointer, clientX: from[0], clientY: from[1] });
  fireEvent.pointerMove(stage, { ...pointer, clientX: to[0], clientY: to[1] });
  fireEvent.pointerUp(stage, { ...pointer, clientX: to[0], clientY: to[1] });
}

describe('paged sizes', () => {
  it.each([
    // fit, stretch, zoom, natural, shown
    ['screen', false, 1, [400, 600], '400px', '600px'],
    ['screen', true, 1, [400, 600], '512px', '768px'],
    ['screen', false, 2, [400, 600], '800px', '1200px'],
    ['width', false, 1, [400, 600], '400px', '600px'],
    ['width', true, 1, [400, 600], '1024px', '1536px'],
    ['original', false, 1, [2000, 3000], '2000px', '3000px'],
    ['original', false, 1.5, [400, 600], '600px', '900px'],
  ] as const)(
    '%s, stretch %s, zoom %f, image %j',
    async (fit, stretch, zoom, natural, width, height) => {
      await setup({ fit, stretch, zoom }, natural);

      const image = screen.getByRole('img', { name: 'Página 1 de 10' });
      expect(image.parentElement).toHaveStyle({ width, height });
    },
  );

  it('lets the stage flow and scroll only when something can be larger than the area', async () => {
    const view = await setup();
    expect(view.stage).toHaveClass(stageStyles.screen!);
    expect(view.stage).not.toHaveClass(stageStyles.wide!);

    await view.set({ zoom: 1.4 });
    expect(view.stage).toHaveClass(stageStyles.width!);
    expect(view.stage).not.toHaveClass(stageStyles.wide!);

    await view.set({ zoom: 3 });
    expect(view.stage).toHaveClass(stageStyles.wide!);
  });

  it('keeps the same image and object URL through every option', async () => {
    const view = await setup();
    const image = screen.getByRole('img', { name: 'Página 1 de 10' });
    const src = image.getAttribute('src');

    await view.set({ fit: 'width' });
    await view.set({ zoom: 2, stretch: true, cropBorders: true, filter: 'brightness(0.5)' });
    await view.set({ direction: 'rtl', drawerWidth: 420 });

    expect(screen.getByRole('img', { name: 'Página 1 de 10' })).toBe(image);
    expect(image.getAttribute('src')).toBe(src);
    expect(image).toHaveStyle({ filter: 'brightness(0.5)' });
  });

  it('tells when the page asked for is on screen', async () => {
    const onReadyChange = vi.fn();
    const source = new FakeSource(10);
    source.hold(5);
    const view = await setup({ source, onReadyChange });
    expect(onReadyChange).toHaveBeenLastCalledWith(true);

    await view.set({ pageIndex: 5 });
    expect(onReadyChange).toHaveBeenLastCalledWith(false);

    act(() => source.release(5));
    await decodeAll(() => TALL);
    expect(onReadyChange).toHaveBeenLastCalledWith(true);
  });

  it('revokes every object URL on closing', async () => {
    const view = await setup({ pageIndex: 4 });
    expect(urls.alive.size).toBe(4);

    view.unmount();

    expect(urls.alive.size).toBe(0);
  });
});

describe('paged zoom', () => {
  it('keeps the point under the pointer in place, in both axes', async () => {
    const view = await setup();
    // The page is 512 × 768 at x = 256. The pointer is on 0.4765625 of its width, 0.78125 of
    // its height.
    fireEvent.wheel(view.stage, { ctrlKey: true, deltaY: -100, clientX: 500, clientY: 600 });
    await waitFor(() => expect(view.onZoomChange).toHaveBeenCalled());

    await view.set({ zoom: 2.5 });

    // 1280 × 1920 now.
    expect(view.scroll().x).toBeCloseTo(0.4765625 * 1280 - 500, 1);
    expect(view.scroll().y).toBeCloseTo(0.78125 * 1920 - 600, 1);
    expect(view.onAction).not.toHaveBeenCalled();
  });

  it('keeps the middle of the area in place when the zoom comes from outside', async () => {
    const view = await setup();

    await view.set({ zoom: 3 });

    // 1536 × 2304: the middle of the page stays in the middle of the area.
    expect(view.scroll().x).toBeCloseTo(1536 / 2 - 512, 1);
    expect(view.scroll().y).toBeCloseTo(2304 / 2 - 384, 1);

    await view.set({ zoom: 2.5 });
    expect(view.scroll().x).toBeCloseTo(1280 / 2 - 512, 1);
    expect(view.scroll().y).toBeCloseTo(1920 / 2 - 384, 1);
  });

  it('keeps the same point of the page from the screen fit to the width fit', async () => {
    const view = await setup();

    await view.set({ fit: 'width', stretch: true });

    // 1024 × 1536.
    expect(view.scroll().y).toBeCloseTo(1536 / 2 - 384, 1);
  });

  it.each([
    ['ltr', 0],
    ['rtl', 1536 - 1024],
  ] as const)('starts a new page at the top and where %s reading begins', async (direction, x) => {
    const view = await setup({ direction, zoom: 3 });
    expect(view.scroll()).toEqual({ x, y: 0 });

    drag(view.stage, [500, 500], [480, 300], 'mouse');
    expect(view.scroll().y).toBe(200);

    await view.set({ pageIndex: 1 });
    expect(view.scroll()).toEqual({ x, y: 0 });
  });
});

describe('paged pointer input', () => {
  it('drags a wide page with the mouse, without turning or tapping', async () => {
    const view = await setup({ zoom: 3 });

    drag(view.stage, [800, 500], [600, 350], 'mouse');

    expect(view.scroll()).toEqual({ x: 200, y: 150 });
    expect(view.onAction).not.toHaveBeenCalled();
  });

  it('turns nothing on a swipe over a wide page, and still takes taps', async () => {
    const view = await setup({ zoom: 3 });

    drag(view.stage, [800, 400], [300, 400], 'touch');
    expect(view.onAction).not.toHaveBeenCalled();
    // A finger is scrolled by the browser.
    expect(view.scroll()).toEqual({ x: 0, y: 0 });

    drag(view.stage, [900, 400], [900, 400], 'touch');
    expect(view.onAction.mock.calls).toEqual([['next']]);
  });

  it('turns on a swipe over a page that fits, unless the option is off', async () => {
    const view = await setup();

    drag(view.stage, [800, 400], [300, 400], 'touch');
    expect(view.onAction.mock.calls).toEqual([['next']]);

    await view.set({ swipeToTurn: false });
    drag(view.stage, [800, 400], [300, 400], 'touch');
    expect(view.onAction).toHaveBeenCalledTimes(1);
  });

  it('neither taps nor swipes during a pinch', async () => {
    const view = await setup();
    const finger = (identifier: number, clientX: number) => ({
      identifier,
      clientX,
      clientY: 400,
      target: view.stage,
    });
    const pointer = { pointerId: 1, pointerType: 'touch', button: 0 };

    for (const to of [300, 800]) {
      fireEvent.pointerDown(view.stage, { ...pointer, clientX: 800, clientY: 400 });
      fireEvent.touchStart(view.stage, {
        touches: [finger(1, 800)],
        changedTouches: [finger(1, 800)],
      });
      fireEvent.touchStart(view.stage, {
        touches: [finger(1, 800), finger(2, 200)],
        changedTouches: [finger(2, 200)],
      });
      fireEvent.pointerUp(view.stage, { ...pointer, clientX: to, clientY: 400 });
      fireEvent.touchEnd(view.stage, {
        touches: [],
        changedTouches: [finger(1, 800), finger(2, 200)],
      });
    }

    expect(view.onAction).not.toHaveBeenCalled();
  });
});

describe('paged reading area', () => {
  it('does not go back and forth with the scrollbar the page causes', async () => {
    let clientWidth = WINDOW.width;
    const view = await setup({ fit: 'width', stretch: true });
    Object.defineProperty(view.stage, 'clientWidth', {
      configurable: true,
      get: () => clientWidth,
    });
    const resize = async (width: number): Promise<void> => {
      clientWidth = width;
      await act(async () => void window.dispatchEvent(new Event('resize')));
    };

    await resize(1009);
    expect(view.size().width).toBe(1009);
    await resize(WINDOW.width);
    expect(view.size().width).toBe(1009);

    // A change of another size is a real one.
    await resize(600);
    expect(view.size().width).toBe(600);
  });
});
