import { describe, expect, it } from 'vitest';
import { DEFAULT_READER_SETTINGS } from '@estante/shared';
import { pageFilter } from './page-filter';

const defaults = { brightness: 100, warmFilter: false, grayscale: false };

describe('pageFilter', () => {
  it('is nothing with the defaults', () => {
    expect(pageFilter(DEFAULT_READER_SETTINGS.visual)).toBeUndefined();
    expect(pageFilter(defaults)).toBeUndefined();
  });

  it.each([
    [{ brightness: 80 }, 'brightness(80%)'],
    [{ warmFilter: true }, 'sepia(0.35)'],
    [{ grayscale: true }, 'grayscale(1)'],
    [
      { brightness: 50, warmFilter: true, grayscale: true },
      'grayscale(1) sepia(0.35) brightness(50%)',
    ],
  ])('turns %o into %s, gray first', (options, filter) => {
    expect(pageFilter({ ...defaults, ...options })).toBe(filter);
  });
});
