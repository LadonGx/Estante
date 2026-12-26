import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LIBRARY_SKELETON_HINT,
  LIBRARY_SKELETON_HINT_KEY,
  readLibrarySkeletonHint,
  writeLibrarySkeletonHint,
} from './skeleton-hint';

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('library skeleton hint', () => {
  it('returns the default hint when the key is missing', () => {
    expect(readLibrarySkeletonHint()).toEqual(DEFAULT_LIBRARY_SKELETON_HINT);
  });

  it('writes and reads back valid hints for all three densities', () => {
    for (const density of ['comfortable', 'compact', 'list'] as const) {
      const hint = { empty: false, hasContinue: density !== 'list', density };
      writeLibrarySkeletonHint(hint);
      expect(readLibrarySkeletonHint()).toEqual(hint);
    }

    const emptyHint = { empty: true, hasContinue: false, density: 'compact' as const };
    writeLibrarySkeletonHint(emptyHint);
    expect(readLibrarySkeletonHint()).toEqual(emptyHint);
  });

  it.each([
    'not-json',
    'null',
    '[]',
    '{}',
    JSON.stringify({ empty: 'yes', hasContinue: true, density: 'comfortable' }),
    JSON.stringify({ empty: false, hasContinue: 1, density: 'comfortable' }),
    JSON.stringify({ empty: false, hasContinue: true, density: 'huge' }),
    JSON.stringify({ empty: false, density: 'list' }),
  ])('falls back to the default hint when stored value is invalid (%s)', (raw) => {
    window.localStorage.setItem(LIBRARY_SKELETON_HINT_KEY, raw);
    expect(readLibrarySkeletonHint()).toEqual(DEFAULT_LIBRARY_SKELETON_HINT);
  });

  it('falls back safely and never throws when localStorage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });

    expect(() =>
      writeLibrarySkeletonHint({ empty: false, hasContinue: false, density: 'list' }),
    ).not.toThrow();
    expect(readLibrarySkeletonHint()).toEqual(DEFAULT_LIBRARY_SKELETON_HINT);
  });
});
