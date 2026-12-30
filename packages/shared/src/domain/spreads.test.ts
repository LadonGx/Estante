import { describe, expect, it, vi } from 'vitest';
import {
  anchorAfterOffsetChange,
  buildSpreads,
  spreadIndexOf,
  startAnchor,
  type Spread,
} from './spreads';

const wideAt =
  (...pages: number[]) =>
  (page: number) =>
    pages.includes(page);

const build = (total: number, anchor: number, ...wide: number[]) =>
  buildSpreads({ total, anchor, isWide: wideAt(...wide) }).map(({ first, last }) =>
    first === last ? [first] : [first, last],
  );

describe('buildSpreads', () => {
  it.each([
    [
      'even total',
      6,
      0,
      [],
      [
        [0, 1],
        [2, 3],
        [4, 5],
      ],
    ],
    ['odd total leaves the last alone', 5, 0, [], [[0, 1], [2, 3], [4]]],
    ['offset: the first page stands alone', 6, 1, [], [[0], [1, 2], [3, 4], [5]]],
    ['a wide page in the middle', 7, 0, [2], [[0, 1], [2], [3, 4], [5, 6]]],
    ['the page before a wide one is alone', 6, 0, [3], [[0, 1], [2], [3], [4, 5]]],
    ['wide first page', 4, 0, [0], [[0], [1, 2], [3]]],
    ['all wide', 3, 0, [0, 1, 2], [[0], [1], [2]]],
    ['saved page in the middle', 7, 4, [], [[0, 1], [2, 3], [4, 5], [6]]],
    ['saved page of the other parity', 7, 3, [], [[0], [1, 2], [3, 4], [5, 6]]],
    ['backwards, the page after a wide one is alone', 7, 5, [1], [[0], [1], [2], [3, 4], [5, 6]]],
    ['anchor on the last page', 4, 3, [], [[0], [1, 2], [3]]],
    ['anchor past the end pairs from the end', 5, 5, [], [[0], [1, 2], [3, 4]]],
    ['one page', 1, 0, [], [[0]]],
    ['one page with offset', 1, 1, [], [[0]]],
  ])('%s', (_name, total, anchor, wide, expected) => {
    expect(build(total, anchor, ...wide)).toEqual(expected);
  });

  it('is empty without pages', () => {
    expect(build(0, 0)).toEqual([]);
    expect(build(-1, 3)).toEqual([]);
  });

  it('clamps the anchor to the file', () => {
    expect(build(4, -3)).toEqual(build(4, 0));
    expect(build(4, 99)).toEqual(build(4, 4));
    expect(build(4, Number.NaN)).toEqual(build(4, 0));
  });

  it('pairs a page whose size is still unknown, and splits it when it turns out wide', () => {
    expect(build(6, 0)).toEqual([
      [0, 1],
      [2, 3],
      [4, 5],
    ]);
    expect(build(6, 0, 4)).toEqual([[0, 1], [2, 3], [4], [5]]);
  });

  it('has every page once, never pairs a wide one and leaves a page alone only with a reason', () => {
    for (let total = 1; total <= 8; total += 1) {
      for (let anchor = 0; anchor <= total; anchor += 1) {
        for (let mask = 0; mask < 2 ** total; mask += 1) {
          const isWide = (page: number) => {
            expect(page >= 0 && page < total).toBe(true);
            return (mask & (1 << page)) !== 0;
          };
          const spreads = buildSpreads({ total, anchor, isWide });
          const problem = findProblem(spreads, total, anchor, (page) => (mask & (1 << page)) !== 0);
          if (problem !== null) {
            expect.fail(`total ${total}, anchor ${anchor}, mask ${mask}: ${problem}`);
          }
        }
      }
    }
  });

  it('asks about each page a few times at most in a long file', () => {
    const isWide = vi.fn((page: number) => page % 37 === 0);
    const spreads = buildSpreads({ total: 3000, anchor: 1500, isWide });
    expect(spreads.at(-1)?.last).toBe(2999);
    expect(isWide.mock.calls.length).toBeLessThanOrEqual(6000);
  });
});

function findProblem(
  spreads: readonly Spread[],
  total: number,
  anchor: number,
  isWide: (page: number) => boolean,
): string | null {
  let next = 0;
  for (const { first, last } of spreads) {
    if (first !== next) return `expected page ${next}, got ${first}`;
    if (last !== first && last !== first + 1) return `spread ${first}-${last}`;
    if (first !== last) {
      if (isWide(first) || isWide(last)) return `wide page in ${first}-${last}`;
      if (first < anchor && last >= anchor) return `${first}-${last} crosses the anchor`;
    } else if (!isWide(first)) {
      const allowed =
        first >= anchor
          ? first === total - 1 || isWide(first + 1)
          : first === 0 || isWide(first - 1);
      if (!allowed) return `page ${first} alone without a reason`;
    }
    next = last + 1;
  }
  return next === total ? null : `ends at ${next} of ${total}`;
}

describe('spreadIndexOf', () => {
  const spreads = buildSpreads({ total: 5, anchor: 1, isWide: () => false });

  it('finds the spread of either page', () => {
    expect([0, 1, 2, 3, 4].map((page) => spreadIndexOf(spreads, page))).toEqual([0, 1, 1, 2, 2]);
  });

  it('answers -1 for a page it does not have', () => {
    expect(spreadIndexOf(spreads, 5)).toBe(-1);
    expect(spreadIndexOf(spreads, -1)).toBe(-1);
    expect(spreadIndexOf([], 0)).toBe(-1);
  });
});

describe('anchors', () => {
  it('starts on page 0, or 1 with offset', () => {
    expect(startAnchor(false)).toBe(0);
    expect(startAnchor(true)).toBe(1);
  });

  it('moves to the second page when two are on screen', () => {
    expect(anchorAfterOffsetChange({ first: 4, last: 5 }, true)).toBe(5);
    expect(anchorAfterOffsetChange({ first: 3, last: 4 }, false)).toBe(4);
  });

  it('goes back to the start when one page is on screen', () => {
    expect(anchorAfterOffsetChange({ first: 4, last: 4 }, true)).toBe(1);
    expect(anchorAfterOffsetChange({ first: 4, last: 4 }, false)).toBe(0);
  });

  it('shifts the pairs when the offset changes in the middle of a file', () => {
    const anchor = anchorAfterOffsetChange({ first: 4, last: 5 }, true);
    const spreads = buildSpreads({ total: 10, anchor, isWide: () => false });
    expect(spreads[spreadIndexOf(spreads, 4)]).toEqual({ first: 3, last: 4 });
    expect(spreads[spreadIndexOf(spreads, 5)]).toEqual({ first: 5, last: 6 });
  });
});
