// What the paged views do not redo: building the spreads and rendering the mounted pages.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSpreads } from '@estante/shared';
import type * as Shared from '@estante/shared';
import { DoublePageView } from './double-page-view';
import { FakeSource, decodeAll, stubObjectUrls, type NaturalSize } from './paged-test-utils';
import { SinglePageView } from './single-page-view';
import type { DoublePageHandle, DoublePageViewProps } from './types';
import { usePageImage } from './use-page-image';
import type * as PageImage from './use-page-image';

vi.mock('@estante/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof Shared>();
  return { ...actual, buildSpreads: vi.fn(actual.buildSpreads) };
});

// Called once by every render of a mounted page.
vi.mock('./use-page-image', async (importOriginal) => {
  const actual = await importOriginal<typeof PageImage>();
  return { usePageImage: vi.fn(actual.usePageImage) };
});

const TALL: NaturalSize = [1000, 1500];
const sizeOf = (): NaturalSize => TALL;

let urls: ReturnType<typeof stubObjectUrls>;

beforeEach(() => {
  urls = stubObjectUrls();
  vi.stubGlobal('scrollTo', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
  urls.restore();
});

type Props = Omit<DoublePageViewProps, 'ref'>;

async function setup(mode: 'single' | 'double', source = new FakeSource(300)) {
  const ref = createRef<DoublePageHandle>();
  const base: Props = {
    source,
    total: source.total,
    pageIndex: 150,
    offset: false,
    direction: 'ltr',
    fit: 'screen',
    stretch: false,
    cropBorders: false,
    zoom: 1,
    onZoomChange: vi.fn(),
    swipeToTurn: true,
    onAction: vi.fn(),
    onPageChange: vi.fn(),
  };
  let change: (next: Partial<Props>) => void = () => undefined;

  function Reader() {
    const [props, setProps] = useState(base);
    change = (next) => setProps((current) => ({ ...current, ...next }));
    return mode === 'double' ? (
      <DoublePageView {...props} ref={ref} />
    ) : (
      <SinglePageView {...props} />
    );
  }

  render(<Reader />);
  await decodeAll(sizeOf);
  const set = async (next: Partial<Props>): Promise<void> => {
    act(() => change(next));
    await decodeAll(sizeOf);
  };
  return { ref, source, set };
}

describe('the spreads of a double page', () => {
  it('are not built again while the anchor, the file and the sizes stay', async () => {
    const source = new FakeSource(300);
    source.hold(152, 153);
    const view = await setup('double', source);
    vi.mocked(buildSpreads).mockClear();

    await view.set({ zoom: 2 });
    await view.set({ filter: 'grayscale(1)' });
    await view.set({ drawerWidth: 420 });
    // Turns that wait for a page: each is resolved over the same pairs, none of them shown yet.
    for (let press = 0; press < 20; press += 1) {
      act(() => void view.ref.current!.turn(1));
    }

    expect(buildSpreads).not.toHaveBeenCalled();
  });
});

describe.each(['single', 'double'] as const)('the mounted pages of %s page', (mode) => {
  it('are not rendered again by what changes nothing of theirs', async () => {
    const view = await setup(mode);
    vi.mocked(usePageImage).mockClear();

    await view.set({ swipeToTurn: false });
    await view.set({ onAction: vi.fn() });
    await view.set({ onZoomChange: vi.fn() });

    expect(usePageImage).not.toHaveBeenCalled();
  });

  it('skip through the newest onAction', async () => {
    const source = new FakeSource(300);
    source.fail(150);
    const view = await setup(mode, source);
    const onAction = vi.fn();
    await view.set({ onAction });

    fireEvent.click(screen.getByRole('button', { name: 'Pular página' }));

    expect(onAction.mock.calls).toEqual([['next']]);
  });
});
