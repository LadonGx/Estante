import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { View } from '../../../vendor/foliate-js/view.js';
import { turnInsideSpread } from './spread-jump';

const sections = [{ id: 's0' }, { id: 's1' }, { id: 's2' }, { id: 's3' }];
/** Spreads of a left-to-right book: the cover alone on the right, then pairs. */
const SPREADS = [
  { index: 0, side: 'right' },
  { index: 1, side: 'left' },
  { index: 1, side: 'right' },
  { index: 2, side: 'left' },
];

function makeView({ shown = 1, width = 390, height = 844, fixed = true } = {}) {
  const goTo = vi.fn(async () => undefined);
  const view = {
    isFixedLayout: fixed,
    book: { sections },
    lastLocation: { section: { current: shown, total: 4 } },
    goLeft: vi.fn(async () => undefined),
    goRight: vi.fn(async () => undefined),
    renderer: {
      goTo,
      getSpreadOf: (section: object) => SPREADS[sections.findIndex((item) => item === section)],
      getBoundingClientRect: () => ({ width, height }),
    },
  };
  turnInsideSpread(view as unknown as View);
  const jump = (index: number) =>
    (view.renderer.goTo as unknown as (target: { index: number }) => Promise<void>)({ index });
  return { view, goTo, jump };
}

describe('turnInsideSpread', () => {
  let made: ReturnType<typeof makeView>;
  beforeEach(() => {
    made = makeView();
  });

  it('turns to the hidden page of the spread on screen, on either side', async () => {
    await made.jump(2);
    expect(made.view.goRight).toHaveBeenCalledTimes(1);
    expect(made.goTo).not.toHaveBeenCalled();

    const back = makeView({ shown: 2 });
    await back.jump(1);
    expect(back.view.goLeft).toHaveBeenCalledTimes(1);
    expect(back.goTo).not.toHaveBeenCalled();
  });

  it('jumps as before to another spread and to the page already shown', async () => {
    await made.jump(3);
    await made.jump(1);
    expect(made.goTo.mock.calls).toEqual([[{ index: 3 }], [{ index: 1 }]]);
    expect(made.view.goLeft).not.toHaveBeenCalled();
    expect(made.view.goRight).not.toHaveBeenCalled();
  });

  it('turns nothing when both pages are on screen', async () => {
    const wide = makeView({ width: 1440, height: 900 });
    await wide.jump(2);
    expect(wide.goTo).toHaveBeenCalledTimes(1);
    expect(wide.view.goRight).not.toHaveBeenCalled();
  });

  it('leaves a reflowable book alone', async () => {
    const book = makeView({ fixed: false });
    expect(book.view.renderer.goTo).toBe(book.goTo);
  });
});
