import { describe, expect, it } from 'vitest';
import { naturalCompare } from './natural-compare';

describe('naturalCompare', () => {
  it.each([
    { a: 'page2', b: 'page10', expected: -1 },
    { a: 'Vol 9', b: 'Vol 10', expected: -1 },
    { a: 'vol 2', b: 'VOL 10', expected: -1 },
    { a: 'page10', b: 'page2', expected: 1 },
    { a: 'page02', b: 'page10', expected: -1 },
    { a: 'page02', b: 'page2', expected: -1 },
    { a: 'Page2', b: 'page2', expected: -1 },
    { a: 'same', b: 'same', expected: 0 },
    { a: '', b: '', expected: 0 },
    { a: '', b: 'a', expected: -1 },
    { a: 'a', b: 'a1', expected: -1 },
    { a: '999999999999999999991', b: '999999999999999999992', expected: -1 },
  ])('compares "$a" vs "$b" -> $expected', ({ a, b, expected }) => {
    expect(Math.sign(naturalCompare(a, b))).toBe(expected);
    expect(Math.sign(naturalCompare(b, a))).toBe(expected === 0 ? 0 : -expected);
  });

  it('sorts archive entry names in natural order with deterministic tiebreaks', () => {
    const entries = [
      'page10.jpg',
      'page2.jpg',
      'Page1.jpg',
      'page02.jpg',
      'page100.jpg',
      'page1.jpg',
    ];

    expect([...entries].sort(naturalCompare)).toEqual([
      'Page1.jpg',
      'page1.jpg',
      'page02.jpg',
      'page2.jpg',
      'page10.jpg',
      'page100.jpg',
    ]);
  });
});
