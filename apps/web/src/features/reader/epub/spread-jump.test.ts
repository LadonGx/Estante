import { describe, expect, it, vi } from 'vitest';
import type { View } from '../../../vendor/foliate-js/view.js';
import { MAX_WAITING_TURNS, orderSpreadMoves } from './spread-jump';

const sections = [{ id: 's0' }, { id: 's1' }, { id: 's2' }, { id: 's3' }];
/** Spreads of a left-to-right book: the cover alone on the right, then pairs. */
const SPREADS = [
  { index: 0, side: 'right' },
  { index: 1, side: 'left' },
  { index: 1, side: 'right' },
  { index: 2, side: 'left' },
];

/** `slow`: every move waits for `load`, like a spread whose frames are loading. */
function makeView({
  shown = 1,
  width = 390,
  height = 844,
  fixed = true,
  dir = 'ltr',
  slow = false,
} = {}) {
  const made: string[] = [];
  let running = 0;
  const loads: Array<() => void> = [];
  const move = (name: string, section?: number) => async (): Promise<void> => {
    // foliate drops the frames of a spread still loading: two moves must never overlap.
    expect(running).toBe(0);
    running += 1;
    made.push(name);
    if (slow) await new Promise<void>((resolve) => loads.push(resolve));
    if (section !== undefined) view.lastLocation = { section: { current: section, total: 4 } };
    running -= 1;
  };
  const goTo = vi.fn((target: { index: number }) => move(`to ${target.index}`, target.index)());
  const view = {
    isFixedLayout: fixed,
    isConnected: true,
    book: { sections, dir },
    lastLocation: { section: { current: shown, total: 4 } },
    renderer: {
      goTo,
      next: vi.fn(move('next')),
      prev: vi.fn(move('prev')),
      getSpreadOf: (section: object) => SPREADS[sections.findIndex((item) => item === section)],
      getBoundingClientRect: () => ({ width, height }),
    },
  };
  orderSpreadMoves(view as unknown as View);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 40; i += 1) {
      loads.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  return { view, renderer: view.renderer, goTo, made, settle };
}

describe('orderSpreadMoves', () => {
  it.each([
    ['ltr', 1, 2, 'next'],
    ['ltr', 2, 1, 'prev'],
    ['rtl', 1, 2, 'prev'],
    ['rtl', 2, 1, 'next'],
  ])('%s: from %i to %i, the hidden page of the spread, is a turn', async (dir, from, to, turn) => {
    const { renderer, made } = makeView({ dir, shown: from });
    await renderer.goTo({ index: to });
    expect(made).toEqual([turn]);
  });

  it('jumps as before to another spread and to the page already shown', async () => {
    const { renderer, made } = makeView();
    await renderer.goTo({ index: 1 });
    await renderer.goTo({ index: 3 });
    expect(made).toEqual(['to 1', 'to 3']);
  });

  it('turns nothing when both pages are on screen', async () => {
    const { renderer, made } = makeView({ width: 1440, height: 900 });
    await renderer.goTo({ index: 2 });
    expect(made).toEqual(['to 2']);
  });

  it('a jump waits for the spread that is loading, and only the last one asked for is made', async () => {
    const { renderer, made, settle } = makeView({ slow: true });
    const all = [3, 1, 2].map((index) => renderer.goTo({ index }));
    await settle();
    await Promise.all(all);
    expect(made).toEqual(['next']);
  });

  it('a jump already being made is finished before the next one', async () => {
    const { renderer, made, settle } = makeView({ slow: true });
    const first = renderer.goTo({ index: 3 });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = renderer.goTo({ index: 2 });
    await settle();
    await Promise.all([first, second]);
    expect(made).toEqual(['to 3', 'to 2']);
  });

  it('turns asked for while a spread loads are made one after the other, before a later jump', async () => {
    const { renderer, made, settle } = makeView({ slow: true });
    const all = [renderer.next(), renderer.next(), renderer.goTo({ index: 3 })];
    await settle();
    await Promise.all(all);
    expect(made).toEqual(['next', 'next', 'to 3']);
  });

  it('a key held down leaves no long line of turns behind', async () => {
    const { renderer, made, settle } = makeView({ slow: true });
    const all = Array.from({ length: 30 }, () => renderer.next());
    await settle();
    await Promise.all(all);
    expect(made).toHaveLength(MAX_WAITING_TURNS);

    const again = renderer.next();
    await settle();
    await again;
    expect(made).toHaveLength(MAX_WAITING_TURNS + 1);
  });

  it('a move that fails is told, and the next one is made', async () => {
    const { renderer, goTo, made } = makeView();
    goTo.mockRejectedValueOnce(new Error('broken'));
    await expect(renderer.goTo({ index: 3 })).rejects.toThrow('broken');
    await renderer.next();
    expect(made).toEqual(['next']);
  });

  it.each(['next', 'prev'] as const)(
    'reflowable: %s asked while a section loads is made after the jump, not under it',
    async (turn) => {
      const { renderer, made, settle } = makeView({ fixed: false, slow: true });
      const jump = renderer.goTo({ index: 3 });
      await new Promise((resolve) => setTimeout(resolve, 0));
      const turned = renderer[turn]();
      expect(made).toEqual(['to 3']);

      await settle();
      await Promise.all([jump, turned]);
      expect(made).toEqual(['to 3', turn]);
    },
  );

  it('makes nothing still waiting once the reader left', async () => {
    const { view, renderer, made, settle } = makeView({ fixed: false, slow: true });
    const all = [renderer.goTo({ index: 3 }), renderer.next()];
    await new Promise((resolve) => setTimeout(resolve, 0));
    view.isConnected = false;

    await settle();
    await Promise.all(all);
    expect(made).toEqual(['to 3']);
  });
});
