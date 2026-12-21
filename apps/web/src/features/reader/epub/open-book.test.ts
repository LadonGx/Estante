import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ZipReader } from '@zip.js/zip.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeZip } from '../../import/test-helpers';
import { BOOK_CSP } from './sanitize';
import { installBookSecurity, openEpub } from './open-book';

function fakeTarget(): { target: EventTarget; book: { transformTarget: EventTarget } } {
  const target = new EventTarget();
  return { target, book: { transformTarget: target } };
}

function dispatchLoad(target: EventTarget, type: string, isScript: boolean) {
  const detail = { type, isScript, allow: true as boolean | Promise<boolean> };
  target.dispatchEvent(new CustomEvent('load', { detail }));
  return detail;
}

function dispatchData(target: EventTarget, type: string, data: unknown) {
  const detail: { type: string; data: unknown } = { type, data };
  target.dispatchEvent(new CustomEvent('data', { detail }));
  return detail;
}

function fileAt(...segments: string[]): File {
  const bytes = readFileSync(path.resolve(__dirname, ...segments));
  return new File([new Uint8Array(bytes)], segments[segments.length - 1] ?? 'book.epub');
}

/** Reader fixtures of this feature (`malicious`, `no-toc`, `fixed-layout`). */
function readerFixture(name: string): File {
  return fileAt('__fixtures__', name);
}

/** The import fixtures (`book.epub`, `book-epub2.epub`). */
function loadFixture(name: string): File {
  return fileAt('..', '..', 'import', '__fixtures__', name);
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('installBookSecurity: load hook', () => {
  it('refuses script items and leaves everything else allowed', () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    expect(dispatchLoad(target, 'application/javascript', true).allow).toBe(false);
    expect(dispatchLoad(target, 'text/javascript', true).allow).toBe(false);
    expect(dispatchLoad(target, 'application/xhtml+xml', false).allow).toBe(true);
    expect(dispatchLoad(target, 'text/css', false).allow).toBe(true);
  });

  it.each([
    'Application/JavaScript',
    'TEXT/JAVASCRIPT',
    'text/javascript; charset=utf-8',
    'application/x-javascript',
    'application/ecmascript',
    'text/ECMAScript',
    'text/jscript',
    'module',
  ])('refuses %j even when foliate does not flag it as a script', (type) => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    // foliate's `MIME.JS` regex is case-sensitive, so `isScript` can be false for these.
    expect(dispatchLoad(target, type, false).allow).toBe(false);
  });

  it('does not mistake other types for scripts', () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    for (const type of ['image/png', 'text/xml', 'application/json', 'font/woff2', '']) {
      expect(dispatchLoad(target, type, false).allow).toBe(true);
    }
  });
});

describe('installBookSecurity: data hook', () => {
  const evilXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head>' +
    '<body onload="x()"><script>alert(1)</script><p>Texto</p>' +
    '<img src="https://example.invalid/a.png" alt="a"/></body></html>';

  it.each(['application/xhtml+xml', 'text/html'])('sanitizes %s documents', async (type) => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const detail = dispatchData(target, type, evilXhtml);
    const out = String(await detail.data);

    expect(out).toContain(BOOK_CSP);
    expect(out).toContain('Texto');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('onload');
    expect(out).not.toContain('example.invalid');
  });

  it('sanitizes SVG documents', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" onload="x()">' +
      '<script>alert(1)</script><image xlink:href="https://example.invalid/i.png"/><rect/></svg>';

    const out = String(await dispatchData(target, 'image/svg+xml', svg).data);

    expect(out).not.toContain('<script');
    expect(out).not.toContain('onload');
    expect(out).not.toContain('example.invalid');
    expect(out).toContain('<rect');
  });

  it('sanitizes CSS', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);
    const css =
      '@import url("https://example.invalid/b.css");\n' +
      'body { background: url(https://example.invalid/c.png); color: #222; }\n' +
      '.local { background: url(art.svg); }';

    const out = String(await dispatchData(target, 'text/css', css).data);

    expect(out).not.toContain('@import');
    expect(out).not.toContain('example.invalid');
    expect(out).toContain('color: #222');
    expect(out).toContain('url(art.svg)');
  });

  it('waits for data given as a promise of a string', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const detail = dispatchData(target, 'text/css', Promise.resolve('@import "x.css"; p{}'));

    expect(detail.data).toBeInstanceOf(Promise);
    expect(String(await detail.data)).not.toContain('@import');
  });

  it('reads data given as a blob', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);
    const blob = new Blob(['@import "x.css"; p{}'], { type: 'text/css' });
    if (typeof blob.text !== 'function') blob.text = () => readBlob(blob);

    expect(String(await dispatchData(target, 'text/css', blob).data)).not.toContain('@import');
  });

  it('keeps a rejection: foliate decides what a failed resource means', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);
    const failure = new Error('could not read the entry');

    const detail = dispatchData(target, 'application/xhtml+xml', Promise.reject(failure));

    await expect(detail.data).rejects.toBe(failure);
  });

  it('does not touch images, fonts or other types', () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);
    const png = Promise.resolve(new Blob(['png']));
    const woff = new Blob(['woff']);

    expect(dispatchData(target, 'image/png', png).data).toBe(png);
    expect(dispatchData(target, 'font/woff2', woff).data).toBe(woff);
  });

  // foliate compares media types exactly and the browser does not: every spelling a browser would
  // render as a document must be sanitized and handed on with a canonical type.
  const evilHtmlRoot =
    '<html xmlns="http://www.w3.org/1999/xhtml"><head></head>' +
    '<body onload="parent.x()"><script>parent.x()</script><p>Texto</p></body></html>';

  it.each([
    'text/xml',
    'application/xml',
    'text/xsl',
    'APPLICATION/XHTML+XML',
    'Application/XHTML+XML',
    'application/xhtml+xml; charset=utf-8',
    'application/xhtml+xml ;charset=UTF-8',
    'application/foo+xml',
    'application/xslt+xml',
    'Text/XML',
    '',
    '   ',
  ])('sanitizes a document declared as %j and gives it a canonical type', async (type) => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const detail = dispatchData(target, type, Promise.resolve(evilHtmlRoot));
    const out = String(await detail.data);

    expect(detail.type).toBe('application/xhtml+xml');
    expect(out).toContain(BOOK_CSP);
    expect(out).toContain('Texto');
    expect(out).not.toContain('<script');
    expect(out).not.toMatch(/\son\w+=/);
  });

  it.each(['TEXT/HTML', 'text/html; charset=utf-8', 'application/xhtml', 'text/html-sandboxed'])(
    'sanitizes a html-like type %j',
    async (type) => {
      const { target, book } = fakeTarget();
      installBookSecurity(book);

      const detail = dispatchData(target, type, evilHtmlRoot);
      const out = String(await detail.data);

      expect(['text/html', 'application/xhtml+xml']).toContain(detail.type);
      expect(out).toContain(BOOK_CSP);
      expect(out).not.toContain('<script');
      expect(out).not.toMatch(/\son\w+=/);
    },
  );

  it('keeps text/html parsed as HTML when only the case or parameters differ', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const detail = dispatchData(target, 'Text/HTML; charset=utf-8', '<p onclick="x()">sem raiz');

    expect(detail.type).toBe('text/html');
    const out = String(await detail.data);
    expect(out).toContain(BOOK_CSP);
    expect(out).not.toContain('onclick');
  });

  it.each(['image/svg+xml; charset=utf-8', 'IMAGE/SVG+XML'])(
    'sanitizes SVG declared as %j with the canonical type',
    async (type) => {
      const { target, book } = fakeTarget();
      installBookSecurity(book);
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><script>x()</script><rect/></svg>';

      const detail = dispatchData(target, type, svg);
      const out = String(await detail.data);

      expect(detail.type).toBe('image/svg+xml');
      expect(out).not.toContain('<script');
      expect(out).not.toContain('onload');
      expect(out).toContain('<rect');
    },
  );

  it('an XML document that is not an XHTML page becomes the safe page', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const detail = dispatchData(
      target,
      'text/xml',
      '<svg xmlns="http://www.w3.org/2000/svg"><script>x()</script></svg>',
    );
    const out = String(await detail.data);

    expect(detail.type).toBe('application/xhtml+xml');
    expect(out).toContain(BOOK_CSP);
    expect(out).not.toContain('<script');
  });

  it.each(['Text/CSS', 'text/css; charset=utf-8'])(
    'sanitizes CSS declared as %j with the canonical type',
    async (type) => {
      const { target, book } = fakeTarget();
      installBookSecurity(book);

      const detail = dispatchData(target, type, '@import "https://example.invalid/a.css"; p{}');

      expect(detail.type).toBe('text/css');
      expect(String(await detail.data)).not.toContain('@import');
    },
  );

  it.each([
    ['image/png', 'image/png'],
    ['image/jpeg', 'image/jpeg'],
    ['IMAGE/JPEG', 'image/jpeg'],
    ['image/png; foo=bar', 'image/png'],
    ['font/woff2', 'font/woff2'],
    ['application/vnd.ms-opentype', 'application/vnd.ms-opentype'],
    ['Application/Font-Woff', 'application/font-woff'],
    ['application/x-font-ttf', 'application/x-font-ttf'],
    ['audio/mpeg', 'audio/mpeg'],
    ['video/mp4', 'video/mp4'],
    ['text/plain', 'text/plain'],
    ['text/plain; charset=utf-8', 'text/plain'],
    ['application/octet-stream', 'application/octet-stream'],
  ])(
    'leaves the data of the passive type %j untouched, with the canonical type',
    (type, canonical) => {
      const { target, book } = fakeTarget();
      installBookSecurity(book);

      const data = Promise.resolve(new Blob(['x']));
      const detail = dispatchData(target, type, data);

      expect(detail.data).toBe(data);
      expect(detail.type).toBe(canonical);
    },
  );

  // `new Blob([data], { type })` turns a type with a character outside U+0020-U+007E into "", and
  // the browser sniffs `unknown/unknown`, `*/*` and friends as HTML: allowlist, not denylist.
  it.each([
    'image/png\t',
    'image/png\u00e9',
    'text/plain; x=\u00e9',
    'unknown/unknown',
    'application/unknown',
    'application/pdf',
    'application/x-unknown',
    '*/*',
    'image/*',
    'unknown/*',
    'image',
    'image/',
    '/png',
    'image/png/extra',
    'image/pn g',
    'image/png\n',
    'font/woff2\u0000',
    'application/json',
    'text/markdown',
  ])('treats the non-passive or malformed type %j as a document', async (type) => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const detail = dispatchData(target, type, Promise.resolve(evilHtmlRoot));
    const out = String(await detail.data);

    expect(detail.type).toBe('application/xhtml+xml');
    expect(out).toContain(BOOK_CSP);
    expect(out).toContain('Texto');
    expect(out).not.toContain('<script');
    expect(out).not.toMatch(/\son\w+=/);
  });

  it('sanitizes data that is not a string or blob type-safely: a missing type is a document', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);
    const detail = { data: evilHtmlRoot } as { type?: string; data: unknown };

    target.dispatchEvent(new CustomEvent('data', { detail }));

    expect(detail.type).toBe('application/xhtml+xml');
    expect(String(await detail.data)).toContain(BOOK_CSP);
  });

  it('turns a document that is not parseable into the safe page, never the original', async () => {
    const { target, book } = fakeTarget();
    installBookSecurity(book);

    const out = String(
      await dispatchData(target, 'application/xhtml+xml', '<html><body><p>aberta</body>').data,
    );

    expect(out).toContain(BOOK_CSP);
    expect(out).not.toContain('aberta');
  });
});

describe('openEpub', () => {
  const blobs: Blob[] = [];
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let closeSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    blobs.length = 0;
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      blobs.push(blob as Blob);
      return `blob:book-${blobs.length}`;
    });
    URL.revokeObjectURL = vi.fn();
    closeSpy = vi.spyOn(ZipReader.prototype, 'close');
  });

  afterEach(() => {
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.restoreAllMocks();
  });

  it('opens the EPUB 3 and EPUB 2 import fixtures with sections and a toc', async () => {
    for (const name of ['book.epub', 'book-epub2.epub']) {
      const opened = await openEpub(loadFixture(name));
      expect(opened.book.sections.length).toBeGreaterThan(0);
      expect(opened.book.toc?.length ?? 0).toBeGreaterThan(0);
      await opened.close();
    }
  });

  it('opens a blob (what the file store returns), not only a File', async () => {
    const file = loadFixture('book.epub');
    const opened = await openEpub(new Blob([file], { type: 'application/epub+zip' }));

    expect(opened.book.sections.length).toBeGreaterThan(0);
    await opened.close();
  });

  it('reads the page direction, layout and an empty toc of the reader fixtures', async () => {
    const noToc = await openEpub(readerFixture('no-toc.epub'));
    expect(noToc.book.toc ?? []).toHaveLength(0);
    expect(noToc.book.rendition?.layout).not.toBe('pre-paginated');
    await noToc.close();

    const fixed = await openEpub(readerFixture('fixed-layout.epub'));
    expect(fixed.book.rendition?.layout).toBe('pre-paginated');
    expect(fixed.book.sections).toHaveLength(3);
    await fixed.close();
  });

  it('installs the hooks before returning: malicious.epub loads sanitized and without scripts', async () => {
    const opened = await openEpub(readerFixture('malicious.epub'));
    const [section] = opened.book.sections;
    const loaded = (section as unknown as { load(): Promise<string> }).load;

    const url = await loaded.call(section);
    expect(url).toMatch(/^blob:book-/);

    const texts = await Promise.all(blobs.map((blob) => readBlob(blob)));
    const types = blobs.map((blob) => blob.type);
    const chapter = texts[types.indexOf('application/xhtml+xml')] ?? '';

    expect(chapter).toContain(BOOK_CSP);
    expect(chapter).toContain('Capítulo malicioso');
    for (const forbidden of ['<script', 'onerror', 'onclick', 'onload', '<iframe', '<object']) {
      expect(chapter).not.toContain(forbidden);
    }
    expect(chapter).not.toMatch(
      /(?:src|srcset|poster|background)="(?:https?:)?\/\/?[^"]*example\.invalid/,
    );
    // The external link stays, as a plain link the reader asks about.
    expect(chapter).toContain('https://example.invalid/page');

    // No script item was ever turned into a blob, and no text kept a remote reference but the link.
    expect(types).not.toContain('application/javascript');
    expect(texts.join('\n')).not.toContain('pwned');
    const css = texts[types.indexOf('text/css')] ?? '';
    expect(css).not.toContain('@import');
    expect(css).not.toContain('example.invalid');

    await opened.close();
  });

  it('malicious.epub: sections declared as text/xml or in mixed case are sanitized too', async () => {
    // foliate compares media types exactly, so it does not replace these two itself: without the
    // reader's hooks they would reach the iframe as raw blobs, scripts included.
    const opened = await openEpub(readerFixture('malicious.epub'));
    expect(opened.book.sections.length).toBeGreaterThanOrEqual(3);

    // Sections 1 and 2: `text/xml` and `Application/XHTML+XML` (later ones are other cases).
    for (const section of opened.book.sections.slice(1, 3)) {
      const load = (section as unknown as { load(): Promise<string> }).load;
      const url = await load.call(section);
      const blob = blobs[Number(url.replace('blob:book-', '')) - 1];
      expect(blob).toBeDefined();

      const text = await readBlob(blob!);
      expect(blob!.type).toBe('application/xhtml+xml');
      expect(text).toContain(BOOK_CSP);
      expect(text).toContain('Capítulo malicioso');
      expect(text).not.toContain('<script');
      expect(text).not.toContain('pwned');
      expect(text).not.toMatch(/\son\w+=/);
      expect(text).not.toContain('example.invalid');
    }

    await opened.close();
  });

  it('close() destroys the book and closes the zip once, however many times it is called', async () => {
    const opened = await openEpub(loadFixture('book.epub'));
    const destroy = vi.spyOn(opened.book, 'destroy');
    closeSpy.mockClear();

    await opened.close();
    await opened.close();
    await Promise.all([opened.close(), opened.close()]);

    expect(destroy).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects a blob that is not a zip, closing the zip', async () => {
    await expect(openEpub(new Blob(['this is not an epub']))).rejects.toThrow();
    expect(closeSpy).toHaveBeenCalled();
  });

  it('rejects a zip that is not an EPUB (init fails) and closes the zip', async () => {
    const notEpub = await makeZip([{ name: 'readme.txt', data: 'not a book' }]);

    await expect(openEpub(notEpub)).rejects.toThrow();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('rejects an EPUB without sections and closes the zip', async () => {
    const empty = await makeZip([
      { name: 'mimetype', data: 'application/epub+zip' },
      {
        name: 'META-INF/container.xml',
        data:
          '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
          '<rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      },
      {
        name: 'content.opf',
        data:
          '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">' +
          '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x</dc:identifier>' +
          '<dc:title>Vazio</dc:title><dc:language>pt-BR</dc:language></metadata>' +
          '<manifest></manifest><spine></spine></package>',
      },
    ]);

    await expect(openEpub(empty)).rejects.toThrow();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
