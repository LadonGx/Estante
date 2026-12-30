import { describe, expect, it } from 'vitest';
import type { ProgressBarPosition } from '@estante/shared';
import { barKeyTarget } from './bar-keys';

function target(
  key: string,
  position: ProgressBarPosition,
  direction: 'ltr' | 'rtl',
  pageIndex = 20,
  total = 50,
): number | null {
  return barKeyTarget({ key, position, direction, pageIndex, total });
}

describe('barKeyTarget', () => {
  it.each(['top', 'bottom'] as const)('moves the mark as seen on the %s bar', (position) => {
    expect(target('ArrowRight', position, 'ltr')).toBe(21);
    expect(target('ArrowLeft', position, 'ltr')).toBe(19);
    expect(target('ArrowRight', position, 'rtl')).toBe(19);
    expect(target('ArrowLeft', position, 'rtl')).toBe(21);
    expect(target('ArrowUp', position, 'ltr')).toBeNull();
    expect(target('ArrowDown', position, 'rtl')).toBeNull();
  });

  it.each(['left', 'right'] as const)('goes down the %s bar in both directions', (position) => {
    for (const direction of ['ltr', 'rtl'] as const) {
      expect(target('ArrowUp', position, direction)).toBe(19);
      expect(target('ArrowDown', position, direction)).toBe(21);
      expect(target('ArrowLeft', position, direction)).toBeNull();
      expect(target('ArrowRight', position, direction)).toBeNull();
    }
  });

  it.each(['left', 'top', 'right', 'bottom'] as const)(
    'keeps Home, End and the jump of 10 on the %s bar, right to left',
    (position) => {
      expect(target('Home', position, 'rtl')).toBe(0);
      expect(target('End', position, 'rtl')).toBe(49);
      expect(target('PageUp', position, 'rtl')).toBe(10);
      expect(target('PageDown', position, 'rtl')).toBe(30);
    },
  );

  it('stays on the page at the ends: the key is still of the bar', () => {
    expect(target('ArrowLeft', 'bottom', 'ltr', 0)).toBe(0);
    expect(target('ArrowLeft', 'bottom', 'rtl', 49)).toBe(49);
    expect(target('PageUp', 'left', 'ltr', 3)).toBe(0);
    expect(target('PageDown', 'left', 'ltr', 45)).toBe(49);
  });

  it('is safe with no page, one page and a page out of range', () => {
    expect(target('End', 'bottom', 'ltr', 0, 0)).toBe(0);
    expect(target('ArrowRight', 'bottom', 'ltr', 0, 1)).toBe(0);
    expect(target('ArrowLeft', 'bottom', 'ltr', 99, 50)).toBe(48);
  });

  it.each(['x', ' ', 'Escape', 'Enter', 'f', '?'])('leaves %j to the reader', (key) => {
    expect(target(key, 'bottom', 'ltr')).toBeNull();
    expect(target(key, 'left', 'rtl')).toBeNull();
  });

  it('takes no key while the bar is hidden', () => {
    expect(target('Home', 'hidden', 'ltr')).toBeNull();
  });
});
