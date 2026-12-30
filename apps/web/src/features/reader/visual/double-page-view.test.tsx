import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReaderShellContext } from '../reader-shell';
import { DoublePageView } from './double-page-view';
import {
  FakeSource,
  decodeAll,
  shownPages,
  stubObjectUrls,
  type NaturalSize,
} from './paged-test-utils';
import stageStyles from './paged-stage.module.css';
import type { DoublePageHandle, DoublePageViewProps, ReaderAction } from './types';

type Action = Exclude<ReaderAction, null>;

const TALL: NaturalSize = [1000, 1500];
const WIDE: NaturalSize = [2000, 1500];

let urls: ReturnType<typeof stubObjectUrls>;

beforeEach(() => {
  urls = stubObjectUrls();
  vi.stubGlobal('scrollTo', vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  urls.restore();
});

interface Setup {
  total?: number;
  pageIndex?: number;
  offset?: boolean;
  direction?: 'ltr' | 'rtl';
  wide?: readonly number[];
  source?: FakeSource;
}

async function setup({
  total = 10,
  pageIndex = 0,
  offset = false,
  direction = 'ltr',
  wide = [],
  source = new FakeSource(total),
}: Setup = {}) {
  const sizeOf = (page: number): NaturalSize => (wide.includes(page) ? WIDE : TALL);
  const ref = createRef<DoublePageHandle>();
  const onPageChange = vi.fn<(page: number) => void>();
  const onAction = vi.fn<(action: Action) => void>();
  const onReadyChange = vi.fn<(ready: boolean) => void>();
  const settled = vi.fn();
  const base: DoublePageViewProps = {
    source,
    total,
    pageIndex,
    offset,
    direction,
    fit: 'screen',
    stretch: false,
    cropBorders: false,
    zoom: 1,
    onZoomChange: vi.fn(),
    swipeToTurn: true,
    onAction,
    onPageChange,
    onReadyChange,
  };
  let change: (next: Partial<DoublePageViewProps>) => void = () => undefined;

  function Reader() {
    const [props, setProps] = useState(base);
    change = (next) => setProps((current) => ({ ...current, ...next }));
    return (
      <DoublePageView
        {...props}
        ref={ref}
        onPageChange={(page) => {
          onPageChange(page);
          setProps((current) => ({ ...current, pageIndex: page }));
        }}
      />
    );
  }

  const view = render(
    <ReaderShellContext.Provider value={{ settled, retry: vi.fn() }}>
      <Reader />
    </ReaderShellContext.Provider>,
  );
  await decodeAll(sizeOf);

  const turn = async (step: 1 | -1): Promise<boolean> => {
    let result = false;
    act(() => {
      result = ref.current!.turn(step);
    });
    await decodeAll(sizeOf);
    return result;
  };
  const goTo = async (page: number): Promise<void> => {
    act(() => ref.current!.goTo(page));
    await decodeAll(sizeOf);
  };
  const set = async (next: Partial<DoublePageViewProps>): Promise<void> => {
    act(() => change(next));
    await decodeAll(sizeOf);
  };

  return {
    ...view,
    ref,
    source,
    sizeOf,
    onPageChange,
    onAction,
    onReadyChange,
    settled,
    turn,
    goTo,
    set,
    stage: view.container.firstElementChild as HTMLElement,
  };
}

/** The spreads seen turning from where the view is until it says there is nothing more. */
async function walk(view: Awaited<ReturnType<typeof setup>>, step: 1 | -1): Promise<number[][]> {
  const spreads = [shownPages()];
  while (await view.turn(step)) spreads.push(shownPages());
  return spreads;
}

const boxOf = (page: number): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-page="${page}"] > div`)!;

describe('DoublePageView first spread', () => {
  it.each([
    // total, offset, saved page, wide pages, on screen
    [10, false, 0, [], [0, 1]],
    [10, true, 0, [], [0]],
    [10, false, 4, [], [4, 5]],
    [10, true, 4, [], [4, 5]],
    [9, false, 8, [], [8]],
    [10, false, 9, [], [9]],
    [9, false, 4, [4], [4]],
    [9, false, 3, [4], [3]],
    [1, false, 0, [], [0]],
    [1, true, 0, [], [0]],
  ] as const)(
    'of %i pages, offset %s, saved %i, wide %j shows %j',
    async (total, offset, pageIndex, wide, expected) => {
      for (const direction of ['ltr', 'rtl'] as const) {
        const view = await setup({ total, offset, pageIndex, wide, direction });

        expect(shownPages()).toEqual(expected);
        expect(view.onPageChange).not.toHaveBeenCalled();
        view.unmount();
      }
    },
  );

  it('puts the first page on the right in right-to-left', async () => {
    const ltr = await setup({ direction: 'ltr' });
    expect(ltr.stage.firstElementChild!.className).not.toContain(stageStyles.rightToLeft);
    ltr.unmount();

    const rtl = await setup({ direction: 'rtl' });
    expect(rtl.stage.firstElementChild!.className).toContain(stageStyles.rightToLeft);
    // DOM order stays the reading order; the row is reversed.
    expect(shownPages()).toEqual([0, 1]);
  });

  it('gives each page of a pair half of the area, a wide page all of it', async () => {
    // 1024 × 768, gap 4: halves of 510.
    const view = await setup({ wide: [2] });
    expect(boxOf(0)).toHaveStyle({ width: '510px', height: '765px' });
    expect(boxOf(1)).toHaveStyle({ width: '510px', height: '765px' });

    await view.turn(1);
    expect(shownPages()).toEqual([2]);
    expect(boxOf(2)).toHaveStyle({ width: '1024px', height: '768px' });
  });

  it('keeps a page alone at the size of a half', async () => {
    await setup({ total: 3, pageIndex: 2 });

    expect(shownPages()).toEqual([2]);
    expect(boxOf(2)).toHaveStyle({ width: '510px', height: '765px' });
  });

  it('ends the loading of the route once the first spread is on screen', async () => {
    const source = new FakeSource(10);
    source.hold(1);
    const view = await setup({ source });
    expect(view.settled).not.toHaveBeenCalled();
    expect(shownPages()).toEqual([]);

    act(() => source.release(1));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([0, 1]);
    expect(view.settled).toHaveBeenCalled();
    expect(view.onReadyChange).toHaveBeenLastCalledWith(true);
  });
});

describe('DoublePageView turning', () => {
  it.each([
    [false, [], [[0, 1], [2, 3], [4, 5], [6, 7], [8]]],
    [true, [], [[0], [1, 2], [3, 4], [5, 6], [7, 8]]],
    [false, [4], [[0, 1], [2, 3], [4], [5, 6], [7, 8]]],
    [false, [3], [[0, 1], [2], [3], [4, 5], [6, 7], [8]]],
    [true, [2, 5], [[0], [1], [2], [3, 4], [5], [6, 7], [8]]],
  ])('forward and back with offset %s and wide %j', async (offset, wide, expected) => {
    const view = await setup({ total: 9, offset, wide });

    const forward = await walk(view, 1);
    expect(forward).toEqual(expected);
    const back = await walk(view, -1);
    expect(back).toEqual([...expected].reverse());
  });

  it('shows the same pairs going back from a saved page in the middle', async () => {
    const view = await setup({ total: 10, pageIndex: 5, wide: [2] });

    expect(await walk(view, -1)).toEqual([[5, 6], [3, 4], [2], [0, 1]]);
    expect(await walk(view, 1)).toEqual([[0, 1], [2], [3, 4], [5, 6], [7, 8], [9]]);
  });

  it('reports the lower page once per turn, and total - 1 for the last spread', async () => {
    const view = await setup({ total: 6 });

    await view.turn(1);
    await view.turn(1);
    await view.turn(-1);

    expect(view.onPageChange.mock.calls).toEqual([[2], [5], [2]]);
  });

  it('reports total - 1 once when "next" is pressed on the last spread the file opened at', async () => {
    const view = await setup({ total: 6, pageIndex: 4 });
    expect(shownPages()).toEqual([4, 5]);
    expect(view.onPageChange).not.toHaveBeenCalled();

    expect(await view.turn(1)).toBe(false);
    expect(await view.turn(1)).toBe(false);

    expect(view.onPageChange.mock.calls).toEqual([[5]]);
    expect(shownPages()).toEqual([4, 5]);
  });

  it('saves page 0 once when "previous" finds another page of the first spread saved', async () => {
    const view = await setup({ total: 6, offset: true });
    await view.turn(1);
    await view.set({ offset: false });
    expect(shownPages()).toEqual([0, 1]);
    expect(view.onPageChange.mock.calls).toEqual([[1]]);

    expect(await view.turn(-1)).toBe(false);
    expect(await view.turn(-1)).toBe(false);

    expect(view.onPageChange.mock.calls).toEqual([[1], [0]]);
    expect(shownPages()).toEqual([0, 1]);
  });

  it('saves page 0 again after the saved page moved from outside', async () => {
    const view = await setup({ total: 6 });
    await view.set({ pageIndex: 1 });
    expect(await view.turn(-1)).toBe(false);
    await view.set({ pageIndex: 1 });

    expect(await view.turn(-1)).toBe(false);

    expect(view.onPageChange.mock.calls).toEqual([[0], [0]]);
  });

  it('saves total - 1 again after the saved page moved from outside', async () => {
    const view = await setup({ total: 6, pageIndex: 4 });
    expect(await view.turn(1)).toBe(false);
    await view.set({ pageIndex: 4 });
    expect(shownPages()).toEqual([4, 5]);

    expect(await view.turn(1)).toBe(false);
    expect(await view.turn(1)).toBe(false);

    expect(view.onPageChange.mock.calls).toEqual([[5], [5]]);
  });

  it('has nothing before the first spread', async () => {
    const view = await setup();

    expect(await view.turn(-1)).toBe(false);
    expect(view.onPageChange).not.toHaveBeenCalled();
  });

  it('turns through the reader on a tap', async () => {
    const view = await setup();
    const tap = { pointerId: 1, button: 0, clientX: 1000, clientY: 300 };
    vi.spyOn(view.stage, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1024, 768));

    fireEvent.pointerDown(view.stage, tap);
    fireEvent.pointerUp(view.stage, tap);

    expect(view.onAction.mock.calls).toEqual([['next']]);
  });
});

describe('DoublePageView sizes that arrive late', () => {
  it('keeps the spread on screen, with the placeholder after 200 ms', async () => {
    const source = new FakeSource(12);
    const view = await setup({ source, total: 12 });
    source.hold(6, 7, 8, 9);
    await view.turn(1);
    vi.useFakeTimers();

    act(() => {
      view.ref.current!.turn(1);
      view.ref.current!.turn(1);
    });
    expect(shownPages()).toEqual([2, 3]);
    expect(screen.queryByTestId('spread-placeholder')).toBeNull();
    expect(view.onReadyChange).toHaveBeenLastCalledWith(false);

    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByTestId('spread-placeholder')).toHaveTextContent('Carregando a página');
    expect(shownPages()).toEqual([2, 3]);
    expect(view.onPageChange.mock.calls).toEqual([[2]]);

    act(() => source.release(6, 7, 8, 9));
    await decodeAll(view.sizeOf);
    // The placeholder stays at least 300 ms.
    act(() => vi.advanceTimersByTime(300));
    await decodeAll(view.sizeOf);

    // Two more turns from 2-3: 6-7, reported once.
    expect(shownPages()).toEqual([6, 7]);
    expect(screen.queryByTestId('spread-placeholder')).toBeNull();
    expect(view.onPageChange.mock.calls).toEqual([[2], [6]]);
  });

  it('decides the spread again when a page turns out wide, leaving none out', async () => {
    const source = new FakeSource(12);
    source.hold(6, 7);
    const view = await setup({ source, total: 12, wide: [7] });
    await view.turn(1);
    await view.turn(1);
    expect(shownPages()).toEqual([4, 5]);

    await view.turn(1);
    expect(shownPages()).toEqual([4, 5]);
    act(() => source.release(6, 7));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([6]);
    await view.turn(1);
    expect(shownPages()).toEqual([7]);
    await view.turn(1);
    expect(shownPages()).toEqual([8, 9]);
  });

  it('goes back to the spread just before, once the sizes say which it is', async () => {
    const source = new FakeSource(20);
    source.hold(8, 9);
    const view = await setup({ source, total: 20, pageIndex: 10, wide: [9] });
    expect(shownPages()).toEqual([10, 11]);

    await view.turn(-1);
    expect(shownPages()).toEqual([10, 11]);
    act(() => source.release(8, 9));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([9]);
    expect(view.onPageChange.mock.calls).toEqual([[9]]);
  });

  it('cancels a turn taken back before it showed, reporting nothing', async () => {
    const source = new FakeSource(12);
    source.hold(2, 3);
    const view = await setup({ source, total: 12 });

    await view.turn(1);
    await view.turn(-1);
    act(() => source.release(2, 3));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([0, 1]);
    expect(view.onPageChange).not.toHaveBeenCalled();
    expect(view.onReadyChange).toHaveBeenLastCalledWith(true);
  });
});

describe('DoublePageView jumps and offset', () => {
  it('lands on the spread that has the page and pairs from its first page', async () => {
    const view = await setup({ total: 20 });

    await view.goTo(9);
    expect(shownPages()).toEqual([8, 9]);
    expect(view.onPageChange.mock.calls).toEqual([[8]]);

    await view.turn(-1);
    expect(shownPages()).toEqual([6, 7]);
  });

  it('jumps to the last page, which counts as the end', async () => {
    const view = await setup({ total: 20 });

    await view.goTo(19);

    expect(shownPages()).toEqual([18, 19]);
    expect(view.onPageChange.mock.calls).toEqual([[19]]);
  });

  it('puts page 0 alone on Home with offset', async () => {
    const view = await setup({ total: 20, offset: true, pageIndex: 8 });

    await view.goTo(0);

    expect(shownPages()).toEqual([0]);
    expect(view.onPageChange.mock.calls).toEqual([[0]]);
    await view.turn(1);
    expect(shownPages()).toEqual([1, 2]);
  });

  it('moves the pairs by one when the offset changes, without reporting', async () => {
    const view = await setup({ total: 20, pageIndex: 6 });

    await view.set({ offset: true });
    // The second page of 6-7 starts the pairs; 6 stays on screen.
    expect(shownPages()).toEqual([5, 6]);
    await view.turn(1);
    expect(shownPages()).toEqual([7, 8]);
    expect(view.onPageChange.mock.calls).toEqual([[7]]);
  });

  it('pairs from the start of the file when the offset changes with one page on screen', async () => {
    const view = await setup({ total: 20, pageIndex: 6, wide: [6] });

    await view.set({ offset: true });
    expect(shownPages()).toEqual([6]);
    await view.turn(-1);
    expect(shownPages()).toEqual([4, 5]);
    await view.turn(1);
    expect(shownPages()).toEqual([6]);
    expect(view.onPageChange.mock.calls).toEqual([[4], [6]]);
  });

  it('keeps the pairs on screen when pages between them and the start were never seen', async () => {
    // Page 17 is wide, between the end and the anchor the offset sends to the start.
    const view = await setup({ total: 30, pageIndex: 20, wide: [20, 17] });

    await view.set({ offset: true });
    await view.turn(1);
    expect(shownPages()).toEqual([21, 22]);
    await view.turn(-1);
    await view.turn(-1);
    await view.turn(-1);
    expect(shownPages()).toEqual([17]);
    await view.turn(1);
    await view.turn(1);
    await view.turn(1);
    expect(shownPages()).toEqual([21, 22]);
  });

  it('changes nothing for a saved page already on screen, and jumps to another', async () => {
    const view = await setup({ total: 20, pageIndex: 4 });

    await view.set({ pageIndex: 5 });
    expect(shownPages()).toEqual([4, 5]);

    await view.set({ pageIndex: 11 });
    expect(shownPages()).toEqual([10, 11]);
    expect(view.onPageChange).not.toHaveBeenCalled();
  });
});

describe('DoublePageView turns asked while the file is still loading', () => {
  it('queues no more "next" than there are spreads, so one "previous" counts at once', async () => {
    const source = new FakeSource(10);
    source.hold(2, 3);
    const view = await setup({ source });

    for (let press = 0; press < 6; press += 1) expect(await view.turn(1)).toBe(true);
    await view.turn(-1);
    expect(shownPages()).toEqual([0, 1]);
    act(() => source.release(2, 3));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([6, 7]);
    expect(view.onPageChange.mock.calls).toEqual([[6]]);
  });

  it('does the same going back', async () => {
    const source = new FakeSource(10);
    source.hold(6, 7);
    const view = await setup({ source, pageIndex: 8 });

    for (let press = 0; press < 6; press += 1) expect(await view.turn(-1)).toBe(true);
    await view.turn(1);
    act(() => source.release(6, 7));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([2, 3]);
    expect(view.onPageChange.mock.calls).toEqual([[2]]);
  });

  it('saves nothing for "previous" and "next" over a changed offset', async () => {
    const source = new FakeSource(10);
    source.hold(7);
    const view = await setup({ source, pageIndex: 8 });
    expect(shownPages()).toEqual([8, 9]);

    await view.set({ offset: true });
    await view.turn(-1);
    await view.turn(1);
    act(() => source.release(7));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([7, 8]);
    expect(view.onPageChange).not.toHaveBeenCalled();
  });

  it('saves nothing for "previous" and "next" over a page moved from outside', async () => {
    const source = new FakeSource(20);
    source.hold(10, 11);
    const view = await setup({ source, total: 20, pageIndex: 4 });

    await view.set({ pageIndex: 11 });
    await view.turn(-1);
    await view.turn(1);
    act(() => source.release(10, 11));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([10, 11]);
    expect(view.onPageChange).not.toHaveBeenCalled();
  });

  it('saves nothing for "next" and "previous" while the file is opening', async () => {
    const source = new FakeSource(10);
    source.hold(4);
    const view = await setup({ source, pageIndex: 4 });

    await view.turn(1);
    await view.turn(-1);
    act(() => source.release(4));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([4, 5]);
    expect(view.onPageChange).not.toHaveBeenCalled();
  });

  it('still saves a jump of the person with "next" and "previous" over it', async () => {
    const source = new FakeSource(20);
    source.hold(10, 11);
    const view = await setup({ source, total: 20 });

    await view.goTo(10);
    await view.turn(1);
    await view.turn(-1);
    act(() => source.release(10, 11));
    await decodeAll(view.sizeOf);

    expect(shownPages()).toEqual([10, 11]);
    expect(view.onPageChange.mock.calls).toEqual([[10]]);
  });
});

describe('DoublePageView reports nothing on its own', () => {
  it('stays quiet on mount, option changes and resize, with the same images', async () => {
    const view = await setup({ pageIndex: 4 });
    const images = Array.from(document.querySelectorAll('img'));
    const loads = view.source.calls.length;

    await view.set({ fit: 'width' });
    await view.set({ fit: 'original' });
    await view.set({ stretch: true });
    await view.set({ cropBorders: true });
    await view.set({ zoom: 2 });
    await view.set({ filter: 'grayscale(1)' });
    await view.set({ drawerWidth: 420 });
    await view.set({ direction: 'rtl' });
    await view.set({ swipeToTurn: false });
    act(() => void window.dispatchEvent(new Event('resize')));

    expect(view.onPageChange).not.toHaveBeenCalled();
    expect(view.source.calls).toHaveLength(loads);
    for (const image of images) expect(image.isConnected).toBe(true);
    expect(shownPages()).toEqual([4, 5]);
  });
});

describe('DoublePageView window of pages', () => {
  it('reads only the previous spread, the current one and the next two of 300 pages', async () => {
    const source = new FakeSource(300);

    await setup({ source, total: 300, pageIndex: 150 });

    expect([...new Set(source.calls)].sort((a, b) => a - b)).toEqual([
      148, 149, 150, 151, 152, 153, 154, 155,
    ]);
    expect(source.calls).toHaveLength(8);
    expect(source.calls.slice(0, 2)).toEqual([150, 151]);
  });

  it('keeps as many object URLs as pages in the window, and none after closing', async () => {
    const view = await setup({ total: 40 });

    for (let turns = 0; turns < 15; turns += 1) await view.turn(1);
    expect(urls.alive.size).toBe(8);

    view.unmount();
    expect(urls.alive.size).toBe(0);
  });
});

describe('DoublePageView failed pages', () => {
  it('shows the failed card in its half and counts the page as known', async () => {
    const source = new FakeSource(10);
    source.fail(1);
    const view = await setup({ source });

    expect(screen.getByText('A página 2 não abriu')).toBeInTheDocument();
    expect(shownPages()).toEqual([0]);
    expect(view.settled).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Pular página' }));
    expect(view.onAction.mock.calls).toEqual([['next']]);

    source.heal(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await decodeAll(view.sizeOf);
    expect(shownPages()).toEqual([0, 1]);
    expect(view.onPageChange).not.toHaveBeenCalled();
  });
});
