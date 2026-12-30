import { describe, expect, it } from 'vitest';
import {
  clampLabel,
  isBarReversed,
  isVerticalBar,
  markCenter,
  MAX_SEGMENTED_PAGES,
  pageAtOffset,
} from './bar-geometry';

const POSITIONS = ['left', 'top', 'right', 'bottom', 'hidden'] as const;

describe('isBarReversed and isVerticalBar', () => {
  it('reverses only the horizontal bar of a right-to-left work', () => {
    expect(POSITIONS.filter((position) => isBarReversed(position, 'rtl'))).toEqual([
      'top',
      'bottom',
    ]);
    expect(POSITIONS.filter((position) => isBarReversed(position, 'ltr'))).toEqual([]);
  });

  it('is vertical on the sides', () => {
    expect(POSITIONS.filter(isVerticalBar)).toEqual(['left', 'right']);
  });
});

describe('pageAtOffset', () => {
  const at = (offset: number, total: number, reversed = false): number =>
    pageAtOffset({ offset, length: 400, total, reversed });

  it('picks the segment that holds the point, up to 40 pages', () => {
    expect(MAX_SEGMENTED_PAGES).toBe(40);
    expect([at(0, 4), at(99, 4), at(101, 4), at(399, 4)]).toEqual([0, 0, 1, 3]);
    expect([at(0, 4, true), at(99, 4, true), at(101, 4, true), at(400, 4, true)]).toEqual([
      3, 3, 2, 0,
    ]);
  });

  it('picks the nearest page on a continuous bar', () => {
    expect([at(0, 101), at(200, 101), at(400, 101), at(100, 101, true)]).toEqual([0, 50, 100, 75]);
  });

  it('clamps a point outside the bar', () => {
    for (const total of [10, 100]) {
      expect(at(-50, total)).toBe(0);
      expect(at(900, total)).toBe(total - 1);
      expect(at(-50, total, true)).toBe(total - 1);
      expect(at(900, total, true)).toBe(0);
      expect(at(Infinity, total)).toBe(total - 1);
    }
  });

  it('is safe without pages, without length and without a number', () => {
    expect(at(200, 0)).toBe(0);
    expect(at(200, 1, true)).toBe(0);
    expect(at(NaN, 10)).toBe(0);
    expect(pageAtOffset({ offset: 200, length: 0, total: 10, reversed: true })).toBe(0);
    expect(pageAtOffset({ offset: 200, length: -5, total: 10, reversed: false })).toBe(0);
  });
});

describe('markCenter', () => {
  const center = (pageIndex: number, total: number, reversed = false): number =>
    markCenter({ pageIndex, length: 400, total, reversed });

  it('is the middle of the segment, or the point of the page on a continuous bar', () => {
    expect([center(0, 4), center(3, 4), center(0, 4, true)]).toEqual([50, 350, 350]);
    expect([center(0, 101), center(50, 101), center(100, 101, true)]).toEqual([0, 200, 0]);
  });

  it('clamps the page and is safe without pages or length', () => {
    expect(center(-3, 4)).toBe(50);
    expect(center(99, 4)).toBe(350);
    expect(center(NaN, 4)).toBe(50);
    expect(center(0, 0)).toBe(200);
    expect(center(0, 1, true)).toBe(200);
    expect(markCenter({ pageIndex: 2, length: 0, total: 10, reversed: true })).toBe(0);
  });

  it('gives back the same page for every page of 1 to 400', () => {
    const wrong: string[] = [];
    for (const length of [320, 1440]) {
      for (const reversed of [false, true]) {
        for (let total = 1; total <= 400; total += 1) {
          for (let pageIndex = 0; pageIndex < total; pageIndex += 1) {
            const offset = markCenter({ pageIndex, length, total, reversed });
            const found = pageAtOffset({ offset, length, total, reversed });
            if (found !== pageIndex) wrong.push(`${length} ${reversed} ${pageIndex}/${total}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('clampLabel', () => {
  const start = (center: number, size = 60): number =>
    clampLabel({ center, size, min: 10, max: 310 });

  it('centers the label and keeps it inside at both ends', () => {
    expect(start(100)).toBe(70);
    expect(start(0)).toBe(10);
    expect(start(320)).toBe(250);
  });

  it('starts at the minimum when the label does not fit', () => {
    expect(start(100, 400)).toBe(10);
  });
});
