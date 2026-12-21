import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it, vi } from 'vitest';
import { isHttpUrl, isOutlineItemEnabled, normalizeOutline, resolveOutlineTarget } from './outline';
import type { OutlineItem } from './types';

type OutlinePdf = Pick<PDFDocumentProxy, 'getDestination' | 'getPageIndex' | 'numPages'>;

function item(overrides: Partial<OutlineItem> = {}): OutlineItem {
  return { title: 'Item', dest: null, url: null, items: [], ...overrides };
}

interface MockPdfOptions {
  numPages?: number;
  destination?: (id: string) => Promise<unknown> | unknown;
  pageIndex?: (ref: { num: number; gen: number }) => Promise<unknown> | unknown;
}

function mockPdf({ numPages = 10, destination, pageIndex }: MockPdfOptions = {}) {
  const getDestination = vi.fn(async (id: string): Promise<unknown> => {
    return destination ? await destination(id) : null;
  });
  const getPageIndex = vi.fn(async (ref: { num: number; gen: number }): Promise<unknown> => {
    return pageIndex ? await pageIndex(ref) : -1;
  });
  const pdf = { numPages, getDestination, getPageIndex } as unknown as OutlinePdf;
  return { pdf, getDestination, getPageIndex };
}

describe('normalizeOutline', () => {
  it('returns [] for null, undefined and non-arrays', () => {
    expect(normalizeOutline(null)).toEqual([]);
    expect(normalizeOutline(undefined)).toEqual([]);
    expect(normalizeOutline('outline')).toEqual([]);
    expect(normalizeOutline(42)).toEqual([]);
    expect(normalizeOutline({ title: 'x' })).toEqual([]);
  });

  it('narrows nested entries, trims titles and keeps only the fields the reader uses', () => {
    const destArray = [{ num: 3, gen: 0 }, { name: 'Fit' }];
    const raw = [
      {
        title: '  Capítulo 1  ',
        bold: true,
        dest: 'cap1',
        url: null,
        unsafeUrl: 'javascript:alert(1)',
        items: [
          { title: ' Seção 1.1 ', dest: destArray, url: null, items: [] },
          {
            title: 'Site',
            dest: null,
            url: 'https://example.com',
            items: [{ title: '  ', dest: null, url: 'http://example.org/a', items: [] }],
          },
        ],
      },
      { title: '  ', dest: [2, { name: 'XYZ' }], url: null, items: [] },
    ];

    expect(normalizeOutline(raw)).toEqual([
      {
        title: 'Capítulo 1',
        dest: 'cap1',
        url: null,
        items: [
          { title: 'Seção 1.1', dest: destArray, url: null, items: [] },
          {
            title: 'Site',
            dest: null,
            url: 'https://example.com',
            items: [{ title: '', dest: null, url: 'http://example.org/a', items: [] }],
          },
        ],
      },
      { title: '', dest: [2, { name: 'XYZ' }], url: null, items: [] },
    ]);
  });

  it('never reads unsafeUrl: only url is kept', () => {
    const outline = normalizeOutline([
      { title: 'Link', dest: null, url: null, unsafeUrl: 'https://example.com', items: [] },
    ]);
    expect(outline).toEqual([{ title: 'Link', dest: null, url: null, items: [] }]);
  });

  it('skips garbage entries and defaults missing fields', () => {
    const outline = normalizeOutline([
      null,
      42,
      'texto',
      ['aninhado'],
      { title: 42, dest: 7, url: 9, items: 'não é lista' },
      { title: 'Válido' },
      { title: 'Dest inválido', dest: { num: 1 }, url: null, items: [] },
    ]);
    expect(outline).toEqual([
      { title: '', dest: null, url: null, items: [] },
      { title: 'Válido', dest: null, url: null, items: [] },
      { title: 'Dest inválido', dest: null, url: null, items: [] },
    ]);
  });
});

describe('isHttpUrl', () => {
  it.each([
    'http://example.com',
    'https://example.com',
    'HTTPS://EXAMPLE.COM/path?x=1#y',
    'Http://example.org',
  ])('accepts %s', (url) => {
    expect(isHttpUrl(url)).toBe(true);
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<h1>x</h1>',
    'mailto:someone@example.com',
    'ftp://example.com/file',
    'blob:https://example.com/1',
    '//example.com',
    'example.com',
    'www.example.com',
    '',
    'http://',
    'https://',
  ])('rejects %j', (url) => {
    expect(isHttpUrl(url)).toBe(false);
  });
});

const ENABLED_CASES: ReadonlyArray<[string, OutlineItem, boolean]> = [
  ['a named destination', item({ dest: 'cap1' }), true],
  ['an explicit destination', item({ dest: [{ num: 1, gen: 0 }, { name: 'XYZ' }] }), true],
  ['an https URL', item({ url: 'https://example.com' }), true],
  ['an http URL', item({ url: 'http://example.com' }), true],
  ['an empty destination array', item({ dest: [] }), false],
  ['an empty destination string', item({ dest: '' }), false],
  ['no destination and no URL', item(), false],
  ['a javascript: URL', item({ url: 'javascript:alert(1)' }), false],
  ['a file: URL', item({ url: 'file:///etc/passwd' }), false],
  ['a relative URL', item({ url: '/capitulo-2' }), false],
  ['an invalid URL', item({ url: 'not a url' }), false],
  [
    'an empty destination string with an https URL',
    item({ dest: '', url: 'https://example.com' }),
    true,
  ],
  [
    'a destination with a javascript: URL',
    item({ dest: 'cap1', url: 'javascript:alert(1)' }),
    true,
  ],
];

describe('isOutlineItemEnabled', () => {
  it.each(ENABLED_CASES)('%s → %s', (_name, outlineItem, enabled) => {
    expect(isOutlineItemEnabled(outlineItem)).toBe(enabled);
  });
});

describe('resolveOutlineTarget', () => {
  it('resolves a named destination through getDestination and getPageIndex', async () => {
    const { pdf, getDestination, getPageIndex } = mockPdf({
      destination: (id) => (id === 'cap2' ? [{ num: 42, gen: 0 }, { name: 'XYZ' }, 0, 700] : null),
      pageIndex: (ref) => (ref.num === 42 ? 4 : -1),
    });

    await expect(resolveOutlineTarget(pdf, item({ dest: 'cap2' }))).resolves.toEqual({
      type: 'page',
      pageNumber: 5,
    });
    expect(getDestination).toHaveBeenCalledWith('cap2');
    expect(getPageIndex).toHaveBeenCalledWith({ num: 42, gen: 0 });
  });

  it('resolves an explicit destination holding a page reference', async () => {
    const { pdf, getDestination, getPageIndex } = mockPdf({
      pageIndex: (ref) => (ref.num === 7 && ref.gen === 1 ? 0 : -1),
    });
    const outlineItem = item({ dest: [{ num: 7, gen: 1 }, { name: 'Fit' }] });

    await expect(resolveOutlineTarget(pdf, outlineItem)).resolves.toEqual({
      type: 'page',
      pageNumber: 1,
    });
    expect(getDestination).not.toHaveBeenCalled();
    expect(getPageIndex).toHaveBeenCalledWith({ num: 7, gen: 1 });
  });

  it('resolves an explicit destination holding a 0-based page index', async () => {
    const { pdf, getDestination, getPageIndex } = mockPdf({ numPages: 20 });

    await expect(resolveOutlineTarget(pdf, item({ dest: [2, { name: 'XYZ' }] }))).resolves.toEqual({
      type: 'page',
      pageNumber: 3,
    });
    await expect(resolveOutlineTarget(pdf, item({ dest: [0] }))).resolves.toEqual({
      type: 'page',
      pageNumber: 1,
    });
    await expect(resolveOutlineTarget(pdf, item({ dest: [19, 'Fit'] }))).resolves.toEqual({
      type: 'page',
      pageNumber: 20,
    });
    expect(getDestination).not.toHaveBeenCalled();
    expect(getPageIndex).not.toHaveBeenCalled();
  });

  it('resolves a named destination that is an explicit page index array', async () => {
    const { pdf } = mockPdf({ numPages: 10, destination: () => [9, { name: 'XYZ' }] });
    await expect(resolveOutlineTarget(pdf, item({ dest: 'fim' }))).resolves.toEqual({
      type: 'page',
      pageNumber: 10,
    });
  });

  it('opens http(s) URLs when there is no destination', async () => {
    const { pdf, getDestination } = mockPdf();
    const href = 'https://example.com/docs?page=2';

    await expect(resolveOutlineTarget(pdf, item({ url: href }))).resolves.toEqual({
      type: 'url',
      href,
    });
    await expect(resolveOutlineTarget(pdf, item({ url: 'http://example.org' }))).resolves.toEqual({
      type: 'url',
      href: 'http://example.org',
    });
    expect(getDestination).not.toHaveBeenCalled();
  });

  it('rejects URLs that are not http(s)', async () => {
    const { pdf } = mockPdf();
    for (const url of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      'file:///etc/passwd',
      'data:text/html,x',
      'mailto:a@b.c',
    ]) {
      await expect(resolveOutlineTarget(pdf, item({ url }))).resolves.toBeNull();
    }
  });

  it('prefers a destination over a URL and does not fall back to the URL when the destination fails', async () => {
    const { pdf } = mockPdf({
      destination: () => [{ num: 1, gen: 0 }],
      pageIndex: () => 2,
    });
    await expect(
      resolveOutlineTarget(pdf, item({ dest: 'ok', url: 'https://example.com' })),
    ).resolves.toEqual({ type: 'page', pageNumber: 3 });

    const failing = mockPdf({ destination: () => null });
    await expect(
      resolveOutlineTarget(failing.pdf, item({ dest: 'fantasma', url: 'https://example.com' })),
    ).resolves.toBeNull();
  });

  it('returns null for an unresolvable named destination', async () => {
    const { pdf, getDestination } = mockPdf({ destination: () => null });
    await expect(resolveOutlineTarget(pdf, item({ dest: 'fantasma' }))).resolves.toBeNull();
    expect(getDestination).toHaveBeenCalledWith('fantasma');
  });

  it('returns null when getDestination rejects', async () => {
    const { pdf } = mockPdf({ destination: () => Promise.reject(new Error('broken outline')) });
    await expect(resolveOutlineTarget(pdf, item({ dest: 'cap1' }))).resolves.toBeNull();
  });

  it('returns null when getPageIndex rejects', async () => {
    const { pdf } = mockPdf({
      destination: () => [{ num: 99, gen: 0 }],
      pageIndex: () => Promise.reject(new Error('unknown ref')),
    });
    await expect(resolveOutlineTarget(pdf, item({ dest: 'cap1' }))).resolves.toBeNull();
  });

  it('returns null when the page is out of range', async () => {
    const tooHigh = mockPdf({ numPages: 10, pageIndex: () => 10 });
    await expect(
      resolveOutlineTarget(tooHigh.pdf, item({ dest: [{ num: 1, gen: 0 }] })),
    ).resolves.toBeNull();

    const negative = mockPdf({ numPages: 10, pageIndex: () => -1 });
    await expect(
      resolveOutlineTarget(negative.pdf, item({ dest: [{ num: 1, gen: 0 }] })),
    ).resolves.toBeNull();

    const { pdf } = mockPdf({ numPages: 10 });
    await expect(resolveOutlineTarget(pdf, item({ dest: [10] }))).resolves.toBeNull();
    await expect(resolveOutlineTarget(pdf, item({ dest: [-1] }))).resolves.toBeNull();
  });

  it('returns null when dest[0] is neither a page reference nor an integer index', async () => {
    const { pdf } = mockPdf({ destination: () => [{ name: 'XYZ' }] });
    for (const dest of [
      [null],
      ['1'],
      [1.5],
      [{ name: 'XYZ' }],
      [{ num: '1', gen: 0 }],
      [{ num: 1 }],
      [true],
    ]) {
      await expect(resolveOutlineTarget(pdf, item({ dest }))).resolves.toBeNull();
    }
    await expect(resolveOutlineTarget(pdf, item({ dest: 'sem ref' }))).resolves.toBeNull();
  });

  it('returns null for empty destinations, and treats them as no destination for URLs', async () => {
    const { pdf, getDestination } = mockPdf();

    await expect(resolveOutlineTarget(pdf, item())).resolves.toBeNull();
    await expect(resolveOutlineTarget(pdf, item({ dest: '' }))).resolves.toBeNull();
    await expect(resolveOutlineTarget(pdf, item({ dest: [] }))).resolves.toBeNull();
    await expect(
      resolveOutlineTarget(pdf, item({ dest: '', url: 'https://example.com' })),
    ).resolves.toEqual({ type: 'url', href: 'https://example.com' });
    expect(getDestination).not.toHaveBeenCalled();
  });
});
