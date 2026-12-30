// Which page of a double page a point belongs to when a cropped image reaches past its box, on a
// 1024 × 768 window.
import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DoublePageView } from './double-page-view';
import { FakeSource, decodeAll, stubObjectUrls, type NaturalSize } from './paged-test-utils';
import type { DoublePageViewProps } from './types';

const WINDOW = { width: 1024, height: 768 };
const TALL: NaturalSize = [1000, 1500];
const GAP = 4;
/** Cut from the inner side of page 0: its image is that much larger than its box. */
const CROP = 0.2;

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
    vi.fn((target: ScrollToOptions) => {
      scrollY = target.top ?? scrollY;
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  urls.restore();
});

/**
 * Two pages whose rects come from the box sizes the view sets. The image of page 0 overflows its box
 * over page 1: to the right in left-to-right, to the left in right-to-left.
 */
async function setup(direction: 'ltr' | 'rtl', zoom: number) {
  const onZoomChange = vi.fn<(zoom: number) => void>();
  const props: DoublePageViewProps = {
    source: new FakeSource(2),
    total: 2,
    pageIndex: 0,
    offset: false,
    direction,
    fit: 'screen',
    stretch: false,
    cropBorders: true,
    zoom,
    onZoomChange,
    swipeToTurn: true,
    onAction: vi.fn(),
    onPageChange: vi.fn(),
  };

  let scrollLeft = 0;
  const view = render(<DoublePageView {...props} />);
  const stage = view.container.firstElementChild as HTMLElement;
  const boxes = (): HTMLElement[] =>
    Array.from(stage.querySelectorAll<HTMLElement>('[data-shown="true"] > div'));
  const widthOf = (box: HTMLElement): number => parseFloat(box.style.width) || 0;
  const contentWidth = (): number => boxes().reduce((sum, box) => sum + widthOf(box), GAP);

  const boxRect = (box: HTMLElement): DOMRect => {
    const inOrder = direction === 'rtl' ? boxes().reverse() : boxes();
    const before = inOrder.slice(0, inOrder.indexOf(box));
    const start = Math.max(0, (WINDOW.width - contentWidth()) / 2);
    const left = before.reduce((x, other) => x + widthOf(other) + GAP, start) - scrollLeft;
    const height = parseFloat(box.style.height) || 0;
    const top = Math.max(0, (WINDOW.height - height) / 2) - scrollY;
    return new DOMRect(left, top, widthOf(box), height);
  };

  Object.defineProperty(stage, 'scrollLeft', {
    configurable: true,
    get: () => scrollLeft,
    set: (value: number) => {
      scrollLeft = Math.min(Math.max(0, value), Math.max(0, contentWidth() - WINDOW.width));
    },
  });
  Object.defineProperty(stage, 'clientWidth', { configurable: true, value: WINDOW.width });
  Object.defineProperty(stage, 'scrollWidth', {
    configurable: true,
    get: () => Math.max(WINDOW.width, contentWidth()),
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (boxes().includes(this)) return boxRect(this);
    const box = this.parentElement;
    if (this.tagName !== 'IMG' || box === null) {
      return new DOMRect(0, 0, WINDOW.width, WINDOW.height);
    }
    const rect = boxRect(box);
    if (box !== boxes()[0]) return rect;
    const width = rect.width / (1 - CROP);
    const left = direction === 'rtl' ? rect.right - width : rect.left;
    return new DOMRect(left, rect.top, width, rect.height);
  });

  await decodeAll(() => TALL);

  const set = async (nextZoom: number): Promise<void> => {
    view.rerender(<DoublePageView {...props} zoom={nextZoom} />);
    await decodeAll(() => TALL);
  };
  return { stage, set, onZoomChange, scrollX: () => scrollLeft };
}

/** Page 1 is 510 px wide at 1.0×. */
const PAGE_WIDTH = 510;

describe.each([
  // direction, where page 1 starts at `zoom`, a point of it by the gutter as a fraction of it
  ['ltr', (zoom: number) => PAGE_WIDTH * zoom + GAP, 46 / PAGE_WIDTH],
  ['rtl', () => 0, 450 / PAGE_WIDTH],
] as const)('a point of the second page by the gutter, %s', (direction, startOf, fraction) => {
  const onPage = (zoom: number): number => startOf(zoom) + fraction * PAGE_WIDTH * zoom;

  it('stays under the pointer through a zoom', async () => {
    const view = await setup(direction, 1);
    const clientX = onPage(1);

    fireEvent.wheel(view.stage, { ctrlKey: true, deltaY: -100, clientX, clientY: 300 });
    await waitFor(() => expect(view.onZoomChange).toHaveBeenCalled());
    await view.set(3);

    expect(view.scrollX()).toBeCloseTo(onPage(3) - clientX, 1);
  });

  it('stays in the middle of the area through a zoom from outside', async () => {
    const view = await setup(direction, 3);
    view.stage.scrollLeft = onPage(3) - WINDOW.width / 2;
    fireEvent.scroll(view.stage);

    await view.set(4);

    expect(view.scrollX()).toBeCloseTo(onPage(4) - WINDOW.width / 2, 1);
  });
});
