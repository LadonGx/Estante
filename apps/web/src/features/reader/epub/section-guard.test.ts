import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EPUB } from '../../../vendor/foliate-js/epub.js';
import { adjacentSection, guardSections } from './section-guard';

const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:placeholder');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
  vi.restoreAllMocks();
});

function bookWith(...loads: Array<() => Promise<string | null>>): Pick<EPUB, 'sections'> {
  return { sections: loads.map((load) => ({ load })) } as unknown as Pick<EPUB, 'sections'>;
}

describe('guardSections', () => {
  it('turns a section that cannot load into an empty page, until a later load works', async () => {
    const load = vi
      .fn<() => Promise<string | null>>()
      .mockRejectedValueOnce(new Error('broken'))
      .mockResolvedValueOnce(null)
      .mockResolvedValue('blob:section');
    const book = bookWith(load);
    const guard = guardSections(book);
    const [section] = book.sections;

    expect(await section!.load()).toBe('blob:placeholder');
    expect(guard.failed.has(0)).toBe(true);
    expect(await section!.load()).toBe('blob:placeholder');
    expect(await section!.load()).toBe('blob:section');
    expect(guard.failed.has(0)).toBe(false);

    guard.release();
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:placeholder');
  });
});

describe('adjacentSection', () => {
  const sections = [{}, { linear: 'no' }, {}];

  it('skips non-linear sections and ends with null', () => {
    expect(adjacentSection(sections, 0, 1)).toBe(2);
    expect(adjacentSection(sections, 2, -1)).toBe(0);
    expect(adjacentSection(sections, 2, 1)).toBeNull();
    expect(adjacentSection(sections, 0, -1)).toBeNull();
  });
});
