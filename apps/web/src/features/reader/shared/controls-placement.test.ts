import { describe, expect, it } from 'vitest';
import { knownProgressBar, railSide } from './controls-placement';

describe('railSide', () => {
  it('leaves the right side only for the bar', () => {
    expect(railSide('right')).toBe('left');
    for (const bar of ['left', 'top', 'bottom', 'hidden'] as const) {
      expect(railSide(bar)).toBe('right');
    }
  });
});

describe('knownProgressBar', () => {
  it('draws nothing until the app settings are read, without a choice of the work', () => {
    expect(knownProgressBar(null, undefined)).toBeNull();
  });

  it('knows the choice of the work even before the app settings are read', () => {
    expect(knownProgressBar('left', undefined)).toBe('left');
    expect(knownProgressBar('hidden', { progressBar: 'top' })).toBe('hidden');
  });

  it('follows the app setting, and the bottom while there is no row', () => {
    expect(knownProgressBar(null, { progressBar: 'top' })).toBe('top');
    expect(knownProgressBar(null, null)).toBe('bottom');
  });
});
