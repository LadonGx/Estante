import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SinglePageView, type SinglePageViewProps } from './single-page-view';
import type { PageSource, ReaderAction } from './types';
import styles from './paged-stage.module.css';

type Action = Exclude<ReaderAction, null>;

const STAGE_WIDTH = 300;
const STAGE_HEIGHT = 600;

const pageUrls = new WeakMap<Blob, string>();

class FakeSource implements PageSource {
  readonly total: number;
  readonly calls: number[] = [];
  /** When true, loads stay pending until aborted. */
  hold = false;
  private readonly failing = new Set<number>();

  constructor(total = 10) {
    this.total = total;
  }

  fail(pageIndex: number): void {
    this.failing.add(pageIndex);
  }

  heal(pageIndex: number): void {
    this.failing.delete(pageIndex);
  }

  callsFor(pageIndex: number): number {
    return this.calls.filter((call) => call === pageIndex).length;
  }

  load(pageIndex: number, signal: AbortSignal): Promise<Blob> {
    this.calls.push(pageIndex);
    return new Promise<Blob>((resolve, reject) => {
      const settle = (): void => {
        if (this.failing.has(pageIndex)) {
          reject(new Error(`Page ${pageIndex} failed`));
          return;
        }
        const blob = new Blob([`page-${pageIndex}`]);
        pageUrls.set(blob, `blob:page-${pageIndex + 1}`);
        resolve(blob);
      };
      const abort = (): void => {
        reject(new DOMException('Aborted', 'AbortError'));
      };
      if (signal.aborted) {
        abort();
        return;
      }
      signal.addEventListener('abort', abort, { once: true });
      if (!this.hold) settle();
    });
  }
}

let originalCreateObjectURL: PropertyDescriptor | undefined;
let originalRevokeObjectURL: PropertyDescriptor | undefined;
let scrollTo: ReturnType<typeof vi.fn>;

beforeEach(() => {
  originalCreateObjectURL = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  originalRevokeObjectURL = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((blob: Blob) => pageUrls.get(blob) ?? 'blob:unknown'),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn(),
  });
  scrollTo = vi.fn();
  vi.stubGlobal('scrollTo', scrollTo);
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalCreateObjectURL !== undefined) {
    Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
  } else {
    Reflect.deleteProperty(URL, 'createObjectURL');
  }
  if (originalRevokeObjectURL !== undefined) {
    Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
  } else {
    Reflect.deleteProperty(URL, 'revokeObjectURL');
  }
  vi.restoreAllMocks();
});

function renderView(overrides: Partial<SinglePageViewProps> = {}) {
  const onAction = vi.fn<(action: Action) => void>();
  const props: SinglePageViewProps = {
    source: new FakeSource(),
    total: 10,
    pageIndex: 0,
    fit: 'screen',
    direction: 'ltr',
    stretch: false,
    cropBorders: false,
    zoom: 1,
    onZoomChange: vi.fn(),
    swipeToTurn: true,
    onAction,
    ...overrides,
  };
  const view = render(<SinglePageView {...props} />);
  const stage = view.container.firstElementChild as HTMLElement;
  vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: STAGE_WIDTH,
    bottom: STAGE_HEIGHT,
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    toJSON: () => ({}),
  });
  const rerenderWith = (next: Partial<SinglePageViewProps>): void => {
    view.rerender(<SinglePageView {...props} {...next} />);
  };
  return { ...view, onAction, stage, props, rerenderWith };
}

const POINTER = { pointerId: 1, button: 0 } as const;

function tap(stage: HTMLElement, clientX: number, moveX = 0, pointerType = 'mouse'): void {
  fireEvent.pointerDown(stage, {
    ...POINTER,
    pointerType,
    clientX,
    clientY: STAGE_HEIGHT / 2,
  });
  fireEvent.pointerUp(stage, {
    ...POINTER,
    pointerType,
    clientX: clientX + moveX,
    clientY: STAGE_HEIGHT / 2,
  });
}

function drag(
  stage: HTMLElement,
  from: [number, number],
  to: [number, number],
  pointerType = 'touch',
): void {
  fireEvent.pointerDown(stage, {
    ...POINTER,
    pointerType,
    clientX: from[0],
    clientY: from[1],
  });
  fireEvent.pointerUp(stage, {
    ...POINTER,
    pointerType,
    clientX: to[0],
    clientY: to[1],
  });
}

/** jsdom decodes nothing: the natural size is given by hand. The window is 1024 × 768. */
function loadImage(image: HTMLElement, width: number, height: number): void {
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width });
  Object.defineProperty(image, 'naturalHeight', { configurable: true, value: height });
  fireEvent.load(image);
}

describe('SinglePageView fit', () => {
  it('fits the whole page to the screen in screen fit', async () => {
    const { stage } = renderView({ fit: 'screen' });

    expect(stage.className).toContain(styles.stage);
    expect(stage.className).toContain(styles.screen);
    expect(stage.className).not.toContain(styles.width);

    const image = await screen.findByRole('img', { name: 'Página 1 de 10' });
    loadImage(image, 2000, 3000);
    expect(image.parentElement).toHaveStyle({ width: '512px', height: '768px' });
  });

  it('fits the page to the viewport width in width fit', async () => {
    const { stage } = renderView({ fit: 'width' });

    expect(stage.className).toContain(styles.stage);
    expect(stage.className).toContain(styles.width);
    expect(stage.className).not.toContain(styles.screen);

    const image = await screen.findByRole('img', { name: 'Página 1 de 10' });
    loadImage(image, 2000, 3000);
    expect(image.parentElement).toHaveStyle({ width: '1024px', height: '1536px' });
  });
});

describe('SinglePageView object URL window', () => {
  it('loads the current page, the next 2 and the previous 1 (clamped)', async () => {
    const source = new FakeSource();
    const { rerenderWith } = renderView({ source, pageIndex: 0 });
    expect(source.calls).toEqual([0, 1, 2]);
    await screen.findByRole('img', { name: 'Página 1 de 10' });

    rerenderWith({ pageIndex: 5 });
    expect(source.calls).toEqual([0, 1, 2, 4, 5, 6, 7]);
    await screen.findByRole('img', { name: 'Página 6 de 10' });

    rerenderWith({ pageIndex: 6 });
    expect(source.calls).toEqual([0, 1, 2, 4, 5, 6, 7, 8]);
    await screen.findByRole('img', { name: 'Página 7 de 10' });

    rerenderWith({ pageIndex: 9 });
    expect(source.calls).toEqual([0, 1, 2, 4, 5, 6, 7, 8, 9]);
    await screen.findByRole('img', { name: 'Página 10 de 10' });
  });

  it('shows only the current page and keeps the other window pages hidden', async () => {
    renderView({ pageIndex: 5 });

    const image = await screen.findByRole('img', { name: 'Página 6 de 10' });
    expect(image).toHaveAttribute('src', 'blob:page-6');
    expect(image.parentElement).not.toHaveAttribute('hidden');

    await waitFor(() => {
      expect(document.querySelectorAll('img')).toHaveLength(4);
    });

    const images = Array.from(document.querySelectorAll('img'));
    expect(images.map((img) => img.getAttribute('src'))).toEqual([
      'blob:page-5',
      'blob:page-6',
      'blob:page-7',
      'blob:page-8',
    ]);
    for (const img of images) {
      if (img === image) continue;
      expect(img.parentElement).toHaveAttribute('hidden');
      expect(img).toHaveAttribute('aria-hidden', 'true');
      expect(img).toHaveAttribute('alt', '');
    }
  });

  it('shows an empty stage while the current page is loading (no spinner)', () => {
    const source = new FakeSource();
    source.hold = true;
    const { stage } = renderView({ source });

    expect(source.calls).toEqual([0, 1, 2]);
    expect(stage.querySelectorAll('img')).toHaveLength(0);
    expect(stage.textContent).toBe('');
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByText('Página não pôde ser exibida')).toBeNull();
  });
});

describe('SinglePageView scroll', () => {
  it('resets the document scroll to the top only when the page changes', async () => {
    const source = new FakeSource();
    const { rerenderWith } = renderView({ source, pageIndex: 2 });
    await screen.findByRole('img', { name: 'Página 3 de 10' });
    scrollTo.mockClear();

    rerenderWith({ pageIndex: 2 });
    expect(scrollTo).not.toHaveBeenCalled();

    rerenderWith({ pageIndex: 3 });
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    await screen.findByRole('img', { name: 'Página 4 de 10' });
  });

  it('keeps the vertical fraction at the middle of the window across 10 drawer open/close cycles in width fit', async () => {
    const source = new FakeSource();
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    let scrollY = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollY,
    });
    scrollTo.mockImplementation((arg?: ScrollToOptions | number, y?: number) => {
      scrollY = typeof arg === 'number' ? (y ?? 0) : (arg?.top ?? 0);
    });

    const { stage, rerenderWith } = renderView({ source, fit: 'width', drawerWidth: 0 });
    const img = await screen.findByRole('img', { name: 'Página 1 de 10' });

    let stageWidth = 1440;
    let imgHeight = 7200;
    Object.defineProperty(stage, 'clientWidth', { configurable: true, get: () => stageWidth });
    vi.spyOn(img, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0,
      y: -scrollY,
      top: -scrollY,
      left: 0,
      right: stageWidth,
      bottom: imgHeight - scrollY,
      width: stageWidth,
      height: imgHeight,
      toJSON: () => ({}),
    }));

    // User scrolls to y = 2100 -> middle = 2550 -> fraction = 2550 / 7200.
    scrollY = 2100;
    window.dispatchEvent(new Event('scroll'));
    const callsBefore = source.calls.length;

    for (let i = 0; i < 10; i += 1) {
      stageWidth = 1020;
      imgHeight = 5100;
      rerenderWith({ fit: 'width', drawerWidth: 420 });
      expect(scrollY).toBeCloseTo((2550 / 7200) * 5100 - 450, 1);

      stageWidth = 1440;
      imgHeight = 7200;
      rerenderWith({ fit: 'width', drawerWidth: 0 });
      expect(scrollY).toBeCloseTo(2100, 1);
    }

    expect(source.calls.length).toBe(callsBefore);
  });

  it('does not fight scroll when only window height changes in width fit', async () => {
    const source = new FakeSource();
    let innerHeight = 780;
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      get: () => innerHeight,
    });
    let scrollY = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollY,
    });
    scrollTo.mockImplementation((arg?: ScrollToOptions | number, y?: number) => {
      scrollY = typeof arg === 'number' ? (y ?? 0) : (arg?.top ?? 0);
    });

    const { stage } = renderView({ source, fit: 'width', drawerWidth: 0 });
    const img = await screen.findByRole('img', { name: 'Página 1 de 10' });
    Object.defineProperty(stage, 'clientWidth', { configurable: true, value: 390 });
    vi.spyOn(img, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0,
      y: -scrollY,
      top: -scrollY,
      left: 0,
      right: 390,
      bottom: 2400 - scrollY,
      width: 390,
      height: 2400,
      toJSON: () => ({}),
    }));

    scrollY = 300;
    window.dispatchEvent(new Event('scroll'));
    scrollTo.mockClear();

    for (let i = 1; i <= 8; i += 1) {
      scrollY += 60;
      window.dispatchEvent(new Event('wheel'));
      innerHeight = 780 + i * 8;
      window.dispatchEvent(new Event('resize'));
    }

    expect(scrollTo).not.toHaveBeenCalled();
    expect(scrollY).toBe(780);
  });

  it('intent alone (wheel/tap without moving scrollY) does not release the width-fit anchor', async () => {
    const source = new FakeSource();
    Object.defineProperty(window, 'innerHeight', { value: 900, configurable: true });
    let scrollY = 0;
    Object.defineProperty(window, 'scrollY', {
      configurable: true,
      get: () => scrollY,
    });
    scrollTo.mockImplementation((arg?: ScrollToOptions | number, y?: number) => {
      scrollY = typeof arg === 'number' ? (y ?? 0) : (arg?.top ?? 0);
    });

    const { stage, rerenderWith } = renderView({ source, fit: 'width', drawerWidth: 0 });
    const img = await screen.findByRole('img', { name: 'Página 1 de 10' });

    let stageWidth = 1440;
    let imgHeight = 7200;
    Object.defineProperty(stage, 'clientWidth', { configurable: true, get: () => stageWidth });
    vi.spyOn(img, 'getBoundingClientRect').mockImplementation(() => ({
      x: 0,
      y: -scrollY,
      top: -scrollY,
      left: 0,
      right: stageWidth,
      bottom: imgHeight - scrollY,
      width: stageWidth,
      height: imgHeight,
      toJSON: () => ({}),
    }));

    scrollY = 2100;
    window.dispatchEvent(new Event('scroll'));

    // Drawer opens -> narrows to 1020 / 5100.
    stageWidth = 1020;
    imgHeight = 5100;
    rerenderWith({ fit: 'width', drawerWidth: 420 });
    const narrowedY = scrollY;
    expect(narrowedY).toBeCloseTo((2550 / 7200) * 5100 - 450, 1);

    // Dead-end wheel + scroll event at the same scrollY must NOT release or drift the anchor.
    window.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }));
    window.dispatchEvent(new Event('scroll'));

    // Drawer closes -> must return to exact 2100.
    stageWidth = 1440;
    imgHeight = 7200;
    rerenderWith({ fit: 'width', drawerWidth: 0 });
    expect(scrollY).toBeCloseTo(2100, 1);
  });

  describe('the width-fit anchor is what is on screen when the width changes', () => {
    async function setup() {
      let innerHeight = 900;
      Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => innerHeight });
      let scrollY = 0;
      Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollY });
      scrollTo.mockImplementation((arg?: ScrollToOptions | number, y?: number) => {
        scrollY = typeof arg === 'number' ? (y ?? 0) : (arg?.top ?? 0);
      });
      const { stage, rerenderWith } = renderView({
        source: new FakeSource(),
        fit: 'width',
        drawerWidth: 0,
      });
      const img = await screen.findByRole('img', { name: 'Página 1 de 10' });
      let width = 1440;
      Object.defineProperty(stage, 'clientWidth', { configurable: true, get: () => width });
      vi.spyOn(img, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, -scrollY, width, width * 5),
      );
      scrollY = 2100;
      window.dispatchEvent(new Event('scroll'));
      return {
        y: () => scrollY,
        /** Moves the page without its scroll event, as in the instant before it arrives. */
        moveTo: (next: number) => {
          scrollY = next;
        },
        drawer: (open: boolean) => {
          width = open ? 1020 : 1440;
          rerenderWith({ fit: 'width', drawerWidth: open ? 420 : 0 });
        },
        resizeHeight: (next: number) => {
          innerHeight = next;
          window.dispatchEvent(new Event('resize'));
        },
      };
    }

    afterEach(() => {
      Reflect.deleteProperty(document.documentElement, 'scrollHeight');
    });

    const setDocumentHeight = (value: number) =>
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        value,
        configurable: true,
      });

    it('after the window got taller with the drawer closed or open', async () => {
      const view = await setup();
      setDocumentHeight(7200);
      view.resizeHeight(1100);
      expect(view.y()).toBe(2100);
      view.drawer(true);
      expect(view.y()).toBeCloseTo((2650 / 7200) * 5100 - 550, 1);
      view.drawer(false);
      expect(view.y()).toBeCloseTo(2100, 1);

      view.drawer(true);
      const narrowY = view.y();
      view.resizeHeight(900);
      expect(view.y()).toBe(narrowY);
      view.drawer(false);
      expect(view.y()).toBeCloseTo(((narrowY + 450) / 5100) * 7200 - 450, 1);
    });

    it('after a scroll whose event has not arrived', async () => {
      const view = await setup();
      setDocumentHeight(7200);
      view.moveTo(3000);
      view.drawer(true);
      expect(view.y()).toBeCloseTo((3450 / 7200) * 5100 - 450, 1);

      view.moveTo(1000);
      view.drawer(false);
      expect(view.y()).toBeCloseTo((1450 / 5100) * 7200 - 450, 1);
    });

    it('when the shorter page pushed the scroll up to its end', async () => {
      const view = await setup();
      setDocumentHeight(7200);
      view.moveTo(6300);
      window.dispatchEvent(new Event('scroll'));
      // The browser already did this when the width of the drawer is applied.
      setDocumentHeight(5100);
      view.moveTo(4200);
      view.drawer(true);
      expect(view.y()).toBeCloseTo((6750 / 7200) * 5100 - 450, 1);
    });
  });
});

describe('SinglePageView taps', () => {
  const zones: Array<{ x: number; ltr: Action; rtl: Action }> = [
    { x: 40, ltr: 'prev', rtl: 'next' },
    { x: 150, ltr: 'toggleHud', rtl: 'toggleHud' },
    { x: 260, ltr: 'next', rtl: 'prev' },
  ];

  for (const direction of ['ltr', 'rtl'] as const) {
    it(`maps taps in each third (${direction})`, async () => {
      const { onAction, stage } = renderView({ direction });
      await screen.findByRole('img', { name: 'Página 1 de 10' });

      for (const zone of zones) {
        onAction.mockClear();
        tap(stage, zone.x);
        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onAction).toHaveBeenCalledWith(direction === 'ltr' ? zone.ltr : zone.rtl);
      }
    });
  }

  it('treats movement under 10 px as a tap and ignores mouse drags', async () => {
    const { onAction, stage } = renderView();
    await screen.findByRole('img', { name: 'Página 1 de 10' });

    tap(stage, 40, 9);
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction).toHaveBeenCalledWith('prev');

    onAction.mockClear();
    drag(stage, [260, 300], [100, 300], 'mouse');
    expect(onAction).not.toHaveBeenCalled();
  });

  it('ignores secondary mouse buttons and cancelled pointers', async () => {
    const { onAction, stage } = renderView();
    await screen.findByRole('img', { name: 'Página 1 de 10' });

    fireEvent.pointerDown(stage, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 2,
      clientX: 260,
      clientY: 300,
    });
    fireEvent.pointerUp(stage, {
      pointerId: 1,
      pointerType: 'mouse',
      button: 2,
      clientX: 260,
      clientY: 300,
    });

    fireEvent.pointerDown(stage, { ...POINTER, pointerType: 'touch', clientX: 260, clientY: 300 });
    fireEvent.pointerCancel(stage, {
      ...POINTER,
      pointerType: 'touch',
      clientX: 260,
      clientY: 300,
    });
    fireEvent.pointerUp(stage, { ...POINTER, pointerType: 'touch', clientX: 260, clientY: 300 });

    expect(onAction).not.toHaveBeenCalled();
  });
});

describe('SinglePageView swipes', () => {
  const swipes: Array<{ from: number; to: number; ltr: Action; rtl: Action }> = [
    { from: 240, to: 90, ltr: 'next', rtl: 'prev' },
    { from: 60, to: 210, ltr: 'prev', rtl: 'next' },
    { from: 240, to: 190, ltr: 'next', rtl: 'prev' },
  ];

  for (const direction of ['ltr', 'rtl'] as const) {
    it(`maps horizontal touch swipes (${direction})`, async () => {
      const { onAction, stage } = renderView({ direction });
      await screen.findByRole('img', { name: 'Página 1 de 10' });

      for (const swipe of swipes) {
        onAction.mockClear();
        drag(stage, [swipe.from, 300], [swipe.to, 305], 'touch');
        expect(onAction).toHaveBeenCalledTimes(1);
        expect(onAction).toHaveBeenCalledWith(direction === 'ltr' ? swipe.ltr : swipe.rtl);
      }
    });
  }

  it('ignores short, vertical and mouse movements', async () => {
    const { onAction, stage } = renderView();
    await screen.findByRole('img', { name: 'Página 1 de 10' });

    drag(stage, [240, 300], [200, 300], 'touch');
    drag(stage, [240, 300], [80, 460], 'touch');
    drag(stage, [240, 300], [80, 300], 'mouse');

    expect(onAction).not.toHaveBeenCalled();
  });
});

describe('SinglePageView failed pages', () => {
  it('shows the error card for a failed page and keeps reading', async () => {
    const source = new FakeSource();
    source.fail(0);
    const { rerenderWith } = renderView({ source, pageIndex: 0 });

    expect(await screen.findByText('A página 1 não abriu')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Página 1 de 10' })).toBeNull();

    rerenderWith({ pageIndex: 1 });
    expect(await screen.findByRole('img', { name: 'Página 2 de 10' })).toBeInTheDocument();
    expect(screen.queryByText('A página 1 não abriu')).toBeNull();
  });

  it('shows the error card when the image element fails to decode', async () => {
    renderView({ pageIndex: 0 });

    const image = await screen.findByRole('img', { name: 'Página 1 de 10' });
    fireEvent.error(image);

    expect(await screen.findByText('A página 1 não abriu')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Página 1 de 10' })).toBeNull();
  });

  it('"Tentar de novo" loads that page again without turning the page or toggling the HUD', async () => {
    const source = new FakeSource();
    source.fail(0);
    const { onAction } = renderView({ source, pageIndex: 0 });

    const retry = await screen.findByRole('button', { name: 'Tentar de novo' });
    source.heal(0);
    fireEvent.pointerDown(retry, { pointerId: 1, button: 0 });
    fireEvent.pointerUp(retry, { pointerId: 1, button: 0 });
    fireEvent.click(retry);

    expect(await screen.findByRole('img', { name: 'Página 1 de 10' })).toBeInTheDocument();
    expect(onAction).not.toHaveBeenCalled();
    expect(source.callsFor(0)).toBe(2);
  });

  it('"Pular página" goes to the next page, once', async () => {
    const source = new FakeSource();
    source.fail(9);
    const { onAction } = renderView({ source, pageIndex: 9 });

    const skip = await screen.findByRole('button', { name: 'Pular página' });
    fireEvent.pointerDown(skip, { pointerId: 1, button: 0 });
    fireEvent.pointerUp(skip, { pointerId: 1, button: 0 });
    fireEvent.click(skip);

    // On the last page `next` is what opens the end card.
    expect(onAction.mock.calls).toEqual([['next']]);
  });
});
