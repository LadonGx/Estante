import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EPUB_LABELS } from '../../../constants/labels';
import { EPUB, type FoliateLoader } from '../../../vendor/foliate-js/epub.js';
import { BOOK_CSP, sanitizeBookCss, sanitizeBookDocument } from './sanitize';

const XHTML = 'application/xhtml+xml';
const HTML = 'text/html';
const SVG = 'image/svg+xml';
const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

function xhtml(head: string, body: string): string {
  return `<html xmlns="${XHTML_NS}"><head>${head}</head><body>${body}</body></html>`;
}

function parse(output: string, type: DOMParserSupportedType): Document {
  const doc = new DOMParser().parseFromString(output, type);
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return doc;
}

function all(doc: Document, tag: string): Element[] {
  return Array.from(doc.getElementsByTagName(tag));
}

function first(doc: Document, tag: string): Element {
  const element = all(doc, tag)[0];
  if (!element) throw new Error(`<${tag}> not found`);
  return element;
}

function cspMeta(element: Element | null | undefined): boolean {
  return (
    element?.localName === 'meta' &&
    element.getAttribute('http-equiv') === 'Content-Security-Policy' &&
    element.getAttribute('content') === BOOK_CSP
  );
}

describe('BOOK_CSP', () => {
  it('has no script-src (falls back to none) and allows only local images, styles, fonts, media', () => {
    expect(BOOK_CSP).toBe(
      "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; media-src blob: data:",
    );
    expect(BOOK_CSP).not.toContain('script-src');
  });
});

describe('sanitizeBookDocument › CSP meta', () => {
  it('is the first child of an existing <head> (XHTML)', () => {
    const out = sanitizeBookDocument(
      xhtml('<title>Cap</title><meta charset="utf-8"/>', '<p>Oi</p>'),
      XHTML,
    );
    const doc = parse(out, XHTML);
    const head = first(doc, 'head');
    expect(cspMeta(head.firstElementChild)).toBe(true);
    expect(head.firstElementChild?.namespaceURI).toBe(XHTML_NS);
    expect(head.children[1]?.localName).toBe('title');
    expect(first(doc, 'p').textContent).toBe('Oi');
  });

  it('creates <head> as the first child of <html> when it is missing (XHTML)', () => {
    const out = sanitizeBookDocument(
      `<html xmlns="${XHTML_NS}"><body><p>Oi</p></body></html>`,
      XHTML,
    );
    const doc = parse(out, XHTML);
    const root = doc.documentElement;
    expect(root.firstElementChild?.localName).toBe('head');
    expect(root.firstElementChild?.namespaceURI).toBe(XHTML_NS);
    expect(cspMeta(root.firstElementChild?.firstElementChild)).toBe(true);
    expect(root.children[1]?.localName).toBe('body');
  });

  it('is the first child of <head> in text/html, and the output starts with a doctype', () => {
    const out = sanitizeBookDocument(
      '<html><head><title>T</title></head><body><p>Oi</p></body></html>',
      HTML,
    );
    expect(out.startsWith('<!DOCTYPE html>')).toBe(true);
    const doc = parse(out, HTML);
    expect(cspMeta(doc.head.firstElementChild)).toBe(true);
    expect(doc.head.children[1]?.localName).toBe('title');
  });

  it('creates <head> for a text/html fragment without one', () => {
    const doc = parse(sanitizeBookDocument('<p>Oi</p>', HTML), HTML);
    expect(cspMeta(doc.head.firstElementChild)).toBe(true);
    expect(doc.body.textContent).toBe('Oi');
  });

  it('does not add a CSP meta to a standalone SVG (a <head> does not exist there)', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>`;
    const out = sanitizeBookDocument(svg, SVG);
    const doc = parse(out, SVG);
    expect(doc.documentElement.localName).toBe('svg');
    expect(all(doc, 'meta')).toHaveLength(0);
    expect(all(doc, 'head')).toHaveLength(0);
    expect(all(doc, 'rect')).toHaveLength(1);
  });
});

describe('sanitizeBookDocument › scripts and handlers', () => {
  it('removes inline and external <script> (XHTML and HTML)', () => {
    const head =
      '<script>parent.document.title = "x"</script><script src="scripts/evil.js"></script>';
    const xml = parse(
      sanitizeBookDocument(xhtml(head, '<script>localStorage.clear()</script><p>Oi</p>'), XHTML),
      XHTML,
    );
    expect(all(xml, 'script')).toHaveLength(0);
    expect(first(xml, 'p').textContent).toBe('Oi');

    const html = parse(
      sanitizeBookDocument(
        `<html><head>${head}</head><body><SCRIPT>1</SCRIPT><p>Oi</p></body></html>`,
        HTML,
      ),
      HTML,
    );
    expect(all(html, 'script')).toHaveLength(0);
    expect(html.body.textContent).toBe('Oi');
  });

  it('removes <script> inside an inline SVG, in the SVG namespace', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><rect width="1" height="1"/></svg>`;
    const doc = parse(sanitizeBookDocument(xhtml('', svg), XHTML), XHTML);
    expect(all(doc, 'script')).toHaveLength(0);
    expect(all(doc, 'rect')).toHaveLength(1);
  });

  it('removes <script> from a standalone SVG', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><script type="text/ecmascript">alert(1)</script><rect width="1" height="1"/></svg>`;
    const doc = parse(sanitizeBookDocument(svg, SVG), SVG);
    expect(all(doc, 'script')).toHaveLength(0);
    expect(all(doc, 'rect')).toHaveLength(1);
  });

  it('removes onerror, onload and onclick (any case, any element)', () => {
    const body =
      '<img src="a.png" onerror="x()" alt="a"/><p onclick="x()" ONMOUSEOVER="x()" class="keep">Oi</p>' +
      '<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><rect onclick="x()" width="1" height="1"/></svg>';
    const out = sanitizeBookDocument(
      `<html xmlns="${XHTML_NS}" onload="x()"><head></head><body onload="x()">${body}</body></html>`,
      XHTML,
    );
    const doc = parse(out, XHTML);
    for (const element of Array.from(doc.getElementsByTagName('*'))) {
      for (const attr of Array.from(element.attributes)) {
        expect(attr.name.toLowerCase().startsWith('on')).toBe(false);
      }
    }
    expect(first(doc, 'p').getAttribute('class')).toBe('keep');
    expect(first(doc, 'img').getAttribute('src')).toBe('a.png');

    const html = parse(
      sanitizeBookDocument(
        '<body onload="x()"><img src="a.png" onerror="x()"><p ONCLICK="x()">Oi</p></body>',
        HTML,
      ),
      HTML,
    );
    expect(html.body.hasAttribute('onload')).toBe(false);
    expect(first(html, 'img').hasAttribute('onerror')).toBe(false);
    expect(first(html, 'p').hasAttribute('onclick')).toBe(false);
  });

  it('removes SVG animations that would rewrite an href into javascript:', () => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="${XLINK_NS}">` +
      `<a xlink:href="#ok"><text>Link</text><set attributeName="xlink:href" to="javascript:alert(1)"/>` +
      `<animate attributeName="href" values="javascript:alert(1)"/><animate attributeName="opacity" from="0" to="1"/></a></svg>`;
    const doc = parse(sanitizeBookDocument(svg, SVG), SVG);
    expect(all(doc, 'set')).toHaveLength(0);
    expect(all(doc, 'animate')).toHaveLength(1);
    expect(all(doc, 'animate')[0]?.getAttribute('attributeName')).toBe('opacity');
  });
});

describe('sanitizeBookDocument › removed elements', () => {
  it('removes iframe, frame, object, embed, base and form (XHTML)', () => {
    const body =
      '<iframe src="a.xhtml"></iframe><object data="a.swf"></object><embed src="a.swf"/>' +
      '<form action="a"><input type="text"/></form><frameset><frame src="a.xhtml"/></frameset><p>Oi</p>';
    const doc = parse(sanitizeBookDocument(xhtml('<base href="a/"/>', body), XHTML), XHTML);
    for (const tag of ['iframe', 'frame', 'object', 'embed', 'base', 'form']) {
      expect(all(doc, tag), tag).toHaveLength(0);
    }
    expect(first(doc, 'p').textContent).toBe('Oi');
  });

  it('removes them from text/html too, in any case', () => {
    const html =
      '<html><head><BASE href="x/"></head><body><IFRAME src="a"></IFRAME><object data="a"></object><embed src="a"><form><p>no</p></form><p>Oi</p></body></html>';
    const doc = parse(sanitizeBookDocument(html, HTML), HTML);
    for (const tag of ['iframe', 'object', 'embed', 'base', 'form']) {
      expect(all(doc, tag), tag).toHaveLength(0);
    }
    expect(doc.body.textContent).toBe('Oi');
  });

  it('removes <iframe> and <object> inside an SVG <foreignObject>', () => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><iframe xmlns="${XHTML_NS}" src="a"/>` +
      `<object xmlns="${XHTML_NS}" data="a"/></foreignObject></svg>`;
    const doc = parse(sanitizeBookDocument(svg, SVG), SVG);
    expect(all(doc, 'iframe')).toHaveLength(0);
    expect(all(doc, 'object')).toHaveLength(0);
  });

  it('removes <meta http-equiv="refresh"> (any case) and keeps the other metas', () => {
    const head =
      '<meta http-equiv="refresh" content="0;url=https://example.invalid/"/>' +
      '<meta http-equiv="Refresh" content="5"/><meta charset="utf-8"/>' +
      '<meta http-equiv="content-type" content="text/html"/><meta name="viewport" content="width=600"/>';
    const xml = parse(sanitizeBookDocument(xhtml(head, '<p>Oi</p>'), XHTML), XHTML);
    const kept = all(xml, 'meta').filter((meta) => !cspMeta(meta));
    expect(kept.map((meta) => meta.getAttribute('http-equiv'))).not.toContain('refresh');
    expect(kept.map((meta) => meta.getAttribute('http-equiv')?.toLowerCase())).not.toContain(
      'refresh',
    );
    expect(kept).toHaveLength(3);

    const html = parse(
      sanitizeBookDocument(
        '<html><head><META HTTP-EQUIV="REFRESH" CONTENT="0;url=//example.invalid"></head><body>Oi</body></html>',
        HTML,
      ),
      HTML,
    );
    expect(all(html, 'meta').filter((meta) => !cspMeta(meta))).toHaveLength(0);
  });
});

describe('sanitizeBookDocument › URLs', () => {
  it('removes external and javascript: URLs from img src, srcset, video poster, body background, link href and SVG image xlink:href', () => {
    const body =
      '<img src="https://example.invalid/x.png" alt="x"/>' +
      '<img srcset="https://example.invalid/x.png 1x, https://example.invalid/y.png 2x" alt="y"/>' +
      '<video poster="https://example.invalid/p.png" src="//example.invalid/v.mp4"></video>' +
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="' +
      XLINK_NS +
      '">' +
      '<image xlink:href="https://example.invalid/i.png" width="1" height="1"/>' +
      '<image href="//example.invalid/i2.png" width="1" height="1"/>' +
      '<use xlink:href="javascript:alert(1)"/></svg>';
    const out = sanitizeBookDocument(
      `<html xmlns="${XHTML_NS}"><head><link rel="stylesheet" href="https://example.invalid/a.css"/></head><body background="https://example.invalid/bg.png">${body}</body></html>`,
      XHTML,
    );
    const doc = parse(out, XHTML);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('javascript:');
    expect(first(doc, 'link').hasAttribute('href')).toBe(false);
    expect(first(doc, 'body').hasAttribute('background')).toBe(false);
    expect(first(doc, 'img').hasAttribute('src')).toBe(false);
    expect(all(doc, 'img')[1]?.hasAttribute('srcset')).toBe(false);
    expect(first(doc, 'video').hasAttribute('poster')).toBe(false);
    expect(first(doc, 'video').hasAttribute('src')).toBe(false);
    for (const image of all(doc, 'image')) {
      expect(image.hasAttribute('href')).toBe(false);
      expect(image.hasAttributeNS(XLINK_NS, 'href')).toBe(false);
    }
    expect(first(doc, 'use').hasAttributeNS(XLINK_NS, 'href')).toBe(false);
  });

  it('removes external xlink:href / href from a standalone SVG', () => {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="${XLINK_NS}">` +
      '<image xlink:href="https://example.invalid/i.png" width="1" height="1"/>' +
      '<image xlink:href="art.png" width="1" height="1"/>' +
      '<use xlink:href="#shape"/><use href="#shape"/>' +
      '<a xlink:href="https://example.invalid/page"><text>t</text></a></svg>';
    const out = sanitizeBookDocument(svg, SVG);
    const doc = parse(out, SVG);
    expect(out).not.toContain('example.invalid');
    const images = all(doc, 'image');
    expect(images[0]?.hasAttributeNS(XLINK_NS, 'href')).toBe(false);
    expect(images[1]?.getAttributeNS(XLINK_NS, 'href')).toBe('art.png');
    expect(
      all(doc, 'use').map(
        (use) => use.getAttributeNS(XLINK_NS, 'href') ?? use.getAttribute('href'),
      ),
    ).toEqual(['#shape', '#shape']);
  });

  it('keeps <a href="https://…"> (and // links), and keeps local URLs', () => {
    const body =
      '<a href="https://example.invalid/page">ext</a><a href="//example.invalid/p2">ext2</a>' +
      '<a href="chapter2.xhtml#top">local</a><a href="#note">note</a>' +
      '<img src="images/a.png" alt="a"/><img src="../images/b.png" alt="b"/><img src="/abs/c.png" alt="c"/>' +
      '<img src="blob:https://app.example/1b2c" alt="d"/><img src="data:image/png;base64,AAAA" alt="e"/>' +
      '<img srcset="a.png 1x, b.png 2x" alt="f"/>' +
      '<img srcset="data:image/png;base64,AAAA 1x, c.png 2x" alt="g"/>';
    const out = sanitizeBookDocument(
      xhtml('<link rel="stylesheet" href="style.css"/>', body),
      XHTML,
    );
    const doc = parse(out, XHTML);
    expect(all(doc, 'a').map((a) => a.getAttribute('href'))).toEqual([
      'https://example.invalid/page',
      '//example.invalid/p2',
      'chapter2.xhtml#top',
      '#note',
    ]);
    expect(
      all(doc, 'img').map((img) => img.getAttribute('src') ?? img.getAttribute('srcset')),
    ).toEqual([
      'images/a.png',
      '../images/b.png',
      '/abs/c.png',
      'blob:https://app.example/1b2c',
      'data:image/png;base64,AAAA',
      'a.png 1x, b.png 2x',
      'data:image/png;base64,AAAA 1x, c.png 2x',
    ]);
    expect(first(doc, 'link').getAttribute('href')).toBe('style.css');
  });

  it('removes the href of <a href="javascript:…">, whatever the case', () => {
    const body =
      '<a href="javascript:alert(1)">a</a><a href="JaVaScRiPt:alert(1)">b</a>' +
      '<a href="  JAVASCRIPT:alert(1)">c</a><a href="https://example.invalid/ok">d</a>';
    const doc = parse(sanitizeBookDocument(xhtml('', body), XHTML), XHTML);
    const anchors = all(doc, 'a');
    expect(anchors.map((a) => a.hasAttribute('href'))).toEqual([false, false, false, true]);
    expect(anchors.map((a) => a.textContent)).toEqual(['a', 'b', 'c', 'd']);
  });

  it.each([
    ['https', 'https://example.invalid/x.png'],
    ['uppercase scheme', 'HTTP://example.invalid/x.png'],
    ['protocol-relative', '//example.invalid/x.png'],
    ['backslashes', '\\\\example.invalid/x.png'],
    ['javascript:', 'javascript:alert(1)'],
    ['mixed-case javascript:', 'JaVaScRiPt:alert(1)'],
    ['leading whitespace', '  \t javascript:alert(1)'],
    ['leading control characters', '\u0001\u0002 https://example.invalid/x.png'],
    ['newline inside the scheme', 'java\nscript:alert(1)'],
    ['tab inside the scheme', 'ht\ttps://example.invalid/x.png'],
  ])('removes %s URLs from src (ignoring junk characters)', (_label, url) => {
    const out = sanitizeBookDocument(`<html><body><img src="${url}" alt="x"></body></html>`, HTML);
    expect(first(parse(out, HTML), 'img').hasAttribute('src')).toBe(false);
  });

  it('removes a srcset when any candidate is external, however it is spaced', () => {
    const cases = [
      'a.png 1x, https://example.invalid/b.png 2x',
      'a.png 1x,//example.invalid/b.png 2x',
      'HTTPS://example.invalid/a.png',
      'a.png 1x,\nJaVaScRiPt:alert(1) 2x',
    ];
    for (const srcset of cases) {
      const out = sanitizeBookDocument(
        `<html><body><img srcset="${srcset}" alt="x"></body></html>`,
        HTML,
      );
      expect(first(parse(out, HTML), 'img').hasAttribute('srcset'), srcset).toBe(false);
    }
  });

  it('removes external href from anything that is not an HTML <a> (<area>, <link>, SVG <a>)', () => {
    const body =
      '<map name="m"><area href="https://example.invalid/a" alt="a"/></map>' +
      `<svg xmlns="http://www.w3.org/2000/svg"><a href="https://example.invalid/s"><text>t</text></a></svg>`;
    const out = sanitizeBookDocument(xhtml('', body), XHTML);
    expect(out).not.toContain('example.invalid');
  });
});

describe('sanitizeBookDocument › parser errors', () => {
  it('returns the safe page (CSP + PT-BR message) for malformed XHTML, never the book content', () => {
    const out = sanitizeBookDocument(
      `<html xmlns="${XHTML_NS}"><body><script>alert(1)</script><p>segredo</body></html>`,
      XHTML,
    );
    expect(out).not.toContain('script');
    expect(out).not.toContain('segredo');
    const doc = parse(out, XHTML);
    expect(cspMeta(first(doc, 'head').firstElementChild)).toBe(true);
    expect(first(doc, 'body').textContent).toBe(EPUB_LABELS.sectionUnavailable);
    expect(EPUB_LABELS.sectionUnavailable).toBe('Não foi possível exibir esta parte do livro.');
  });

  it('returns the safe page for malformed SVG and for text that is not XML at all', () => {
    for (const [text, type] of [
      ['<svg xmlns="http://www.w3.org/2000/svg"><g></svg>', SVG],
      ['isto não é xml', XHTML],
      ['', XHTML],
    ] as const) {
      const out = sanitizeBookDocument(text, type);
      const doc = parse(out, XHTML);
      expect(first(doc, 'body').textContent, text).toBe(EPUB_LABELS.sectionUnavailable);
    }
  });

  it('returns the safe page for a type it does not handle (never unsanitized content)', () => {
    const out = sanitizeBookDocument('<p>oi</p>', 'application/octet-stream');
    expect(parse(out, XHTML).documentElement.textContent).toContain(EPUB_LABELS.sectionUnavailable);
  });

  it('returns the safe page when an XHTML document is not an <html> document', () => {
    const out = sanitizeBookDocument('<romance><capitulo>Oi</capitulo></romance>', XHTML);
    const doc = parse(out, XHTML);
    expect(first(doc, 'body').textContent).toBe(EPUB_LABELS.sectionUnavailable);
    expect(out).not.toContain('capitulo');
  });
});

describe('sanitizeBookCss', () => {
  it('removes @import rules, with url() or a string, quoted or not', () => {
    const css = [
      '@import url("https://example.invalid/a.css");',
      "@import url('//example.invalid/b.css') screen;",
      '@import url(https://example.invalid/c.css);',
      '@import "https://example.invalid/d.css";',
      "@import 'local.css';",
      '@import url(local2.css);',
      '@IMPORT URL("data:text/css;base64,QUFB");',
      'p { color: red; }',
    ].join('\n');
    const out = sanitizeBookCss(css);
    expect(out).not.toMatch(/@import/i);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('base64');
    expect(out.trim()).toBe('p { color: red; }');
  });

  it('does not eat the rules that follow an @import', () => {
    const out = sanitizeBookCss(
      '@import url("https://example.invalid/a.css");h1{color:red}@import "b.css"\n;p{margin:0}',
    );
    expect(out).toBe('h1{color:red}p{margin:0}');
  });

  it('replaces remote url() values with none (quoted or not, any case, any property)', () => {
    const css = [
      'body { background: url(https://example.invalid/c.png) no-repeat; }',
      "h1 { background-image: url('//example.invalid/e.png'); }",
      'p { background: URL( "HTTPS://example.invalid/f.png" ); }',
      'div { background: url( http://example.invalid/g.png ); }',
      "@font-face { font-family: X; src: url('https://example.invalid/x.woff2') format('woff2'); }",
    ].join('\n');
    const out = sanitizeBookCss(css);
    expect(out).not.toContain('example.invalid');
    expect(out).toContain('background: none no-repeat;');
    expect(out).toContain('background-image: none;');
    expect(out).toContain('p { background: none; }');
    expect(out).toContain('div { background: none; }');
    expect(out).toContain("src: none format('woff2')");
  });

  it('keeps local, blob: and data: url() values', () => {
    const css = [
      'a { background: url(images/a.png); }',
      'b { background: url("../images/b.png"); }',
      "c { background: url('/abs/c.png'); }",
      'd { background: url(blob:https://app.example/1b2c); }',
      'e { background: url("data:image/png;base64,AAAA"); }',
      "@font-face { font-family: Y; src: url('blob:https://app.example/9f') format('woff2'); }",
    ].join('\n');
    expect(sanitizeBookCss(css)).toBe(css);
  });
});

// --- Fixtures ---

interface FixtureEntry {
  name: string;
  text: string;
}

async function readFixture(name: string): Promise<{ entries: FixtureEntry[]; blob: Blob }> {
  const bytes = readFileSync(path.resolve(__dirname, '__fixtures__', name));
  const blob = new Blob([new Uint8Array(bytes)], { type: 'application/epub+zip' });
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  try {
    const entries: FixtureEntry[] = [];
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      entries.push({ name: entry.filename, text: await entry.getData(new TextWriter()) });
    }
    return { entries, blob };
  } finally {
    await reader.close();
  }
}

function mediaTypeOf(name: string): typeof XHTML | typeof SVG | null {
  if (/\.(?:xhtml|html|htm)$/i.test(name)) return XHTML;
  // chapter2.xml of malicious.epub is an XHTML spine item declared as `text/xml`
  if (/^OEBPS\/chapter\d+\.xml$/.test(name)) return XHTML;
  if (/\.svg$/i.test(name)) return SVG;
  return null;
}

const EXTERNAL = /^\s*(?:https?:|\/\/|javascript:)/i;

/** No script, no handler, no external URL (except `<a href>`; but never `javascript:`). */
function expectSafeDocument(output: string, type: typeof XHTML | typeof SVG, where: string): void {
  const doc = parse(output, type);
  for (const tag of ['script', 'iframe', 'frame', 'object', 'embed', 'base', 'form']) {
    expect(all(doc, tag), `${where}: <${tag}>`).toHaveLength(0);
  }
  for (const element of Array.from(doc.getElementsByTagName('*'))) {
    const isAnchor = element.localName === 'a' && element.namespaceURI === XHTML_NS;
    for (const attr of Array.from(element.attributes)) {
      const label = `${where}: <${element.localName} ${attr.name}>`;
      expect(attr.localName.toLowerCase().startsWith('on'), label).toBe(false);
      if (['src', 'srcset', 'poster', 'background'].includes(attr.localName)) {
        expect(EXTERNAL.test(attr.value), label).toBe(false);
      }
      if (attr.localName === 'href') {
        if (isAnchor) expect(/^\s*javascript:/i.test(attr.value), label).toBe(false);
        else expect(EXTERNAL.test(attr.value), label).toBe(false);
      }
    }
    if (element.localName === 'meta') {
      expect(element.getAttribute('http-equiv')?.toLowerCase(), where).not.toBe('refresh');
    }
  }
  if (type === XHTML) {
    expect(cspMeta(first(doc, 'head').firstElementChild), `${where}: CSP first`).toBe(true);
  }
}

describe.each(['malicious.epub', 'no-toc.epub', 'fixed-layout.epub'])('fixture %s', (fixture) => {
  it('is safe after every XHTML, SVG and CSS file goes through the sanitizer', async () => {
    const { entries } = await readFixture(fixture);
    let documents = 0;
    for (const { name, text } of entries) {
      const type = mediaTypeOf(name);
      if (type) {
        expectSafeDocument(sanitizeBookDocument(text, type), type, `${fixture}/${name}`);
        documents += 1;
      } else if (name.endsWith('.css')) {
        const css = sanitizeBookCss(text);
        expect(css, name).not.toMatch(/@import/i);
        expect(css, name).not.toMatch(/url\(\s*["']?\s*(?:https?:|\/\/)/i);
      }
    }
    expect(documents).toBeGreaterThan(1);
  });
});

describe('malicious.epub', () => {
  it('only uses example.invalid hosts and carries a script item in the manifest', async () => {
    const { entries } = await readFixture('malicious.epub');
    for (const { name, text } of entries) {
      for (const match of text.matchAll(/(?:https?:)?\/\/([a-z0-9.-]+)/gi)) {
        const host = match[1] ?? '';
        const isNamespace = /^(?:www\.w3\.org|www\.idpf\.org|purl\.org|www\.daisy\.org)$/.test(
          host,
        );
        expect(isNamespace || host === 'example.invalid', `${name}: ${host}`).toBe(true);
      }
    }
    const opf = entries.find((entry) => entry.name === 'OEBPS/content.opf')?.text ?? '';
    expect(opf).toContain('href="scripts/evil.js" media-type="application/javascript"');
    expect(entries.some((entry) => entry.name === 'OEBPS/scripts/evil.js')).toBe(true);
  });

  it('chapter: nothing runs and nothing goes out, but the normal external link stays', async () => {
    const { entries } = await readFixture('malicious.epub');
    const chapter = entries.find((entry) => entry.name === 'OEBPS/chapter1.xhtml')?.text ?? '';
    expect(chapter).toContain('<script>');
    const out = sanitizeBookDocument(chapter, XHTML);
    const doc = parse(out, XHTML);

    expect(out.match(/example\.invalid/g)).toHaveLength(1);
    const anchors = all(doc, 'a');
    expect(anchors.map((a) => a.getAttribute('href'))).toEqual([
      'https://example.invalid/page',
      null,
    ]);
    expect(all(doc, 'link').map((link) => link.getAttribute('href'))).toEqual([null, 'style.css']);
    expect(all(doc, 'img').map((img) => img.getAttribute('src'))).toEqual([null, null, 'art.svg']);
    expect(first(doc, 'body').textContent).toContain('Um link externo normal');
  });

  it('declares chapters 2 and 3 with unusual manifest media types, both linear and in the toc', async () => {
    const { entries } = await readFixture('malicious.epub');
    const opf = entries.find((entry) => entry.name === 'OEBPS/content.opf')?.text ?? '';
    expect(opf).toContain('<item id="chapter2" href="chapter2.xml" media-type="text/xml"/>');
    expect(opf).toContain(
      '<item id="chapter3" href="chapter3.xhtml" media-type="Application/XHTML+XML"/>',
    );
    expect(opf).toContain('<itemref idref="chapter2"/>');
    expect(opf).toContain('<itemref idref="chapter3"/>');
    expect(opf).not.toContain('linear="no"');
    const nav = entries.find((entry) => entry.name === 'OEBPS/nav.xhtml')?.text ?? '';
    expect(nav).toContain('href="chapter2.xml"');
    expect(nav).toContain('href="chapter3.xhtml"');
  });

  it.each([
    ['OEBPS/chapter2.xml', 'https://example.invalid/x3.png'],
    ['OEBPS/chapter3.xhtml', 'https://example.invalid/x4.png'],
  ])('%s: script, onload and remote image are gone, the CSP is first', async (file, remote) => {
    const { entries } = await readFixture('malicious.epub');
    const chapter = entries.find((entry) => entry.name === file)?.text ?? '';
    expect(chapter).toContain('<script>');
    expect(chapter).toContain('onload=');
    expect(chapter).toContain(`src="${remote}"`);
    expect(chapter).toContain('localStorage.setItem');
    expect(chapter).toContain('Este capítulo também é um arquivo de teste');

    const out = sanitizeBookDocument(chapter, XHTML);
    const doc = parse(out, XHTML);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('localStorage');
    expect(out).not.toContain('pwned');
    expect(all(doc, 'script')).toHaveLength(0);
    expect(first(doc, 'body').hasAttribute('onload')).toBe(false);
    expect(first(doc, 'img').hasAttribute('src')).toBe(false);
    expect(cspMeta(first(doc, 'head').firstElementChild)).toBe(true);
    expect(first(doc, 'body').textContent).toContain('Este capítulo também é um arquivo de teste');
  });

  it('local CSS: remote @import and url() are gone, local url() stays', async () => {
    const { entries } = await readFixture('malicious.epub');
    const css = entries.find((entry) => entry.name === 'OEBPS/style.css')?.text ?? '';
    expect(css).toContain('@import url("https://example.invalid/b.css")');
    const out = sanitizeBookCss(css);
    expect(out).not.toContain('@import');
    expect(out).not.toContain('example.invalid');
    expect(out).toContain('background: none no-repeat;');
    expect(out).toContain('url(art.svg)');
  });

  it('standalone SVG: script, handler, remote image and javascript: link are gone', async () => {
    const { entries } = await readFixture('malicious.epub');
    const svg = entries.find((entry) => entry.name === 'OEBPS/art.svg')?.text ?? '';
    const out = sanitizeBookDocument(svg, SVG);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('script');
    expect(out).not.toContain('onload');
    expect(all(parse(out, SVG), 'rect')).toHaveLength(1);
  });
});

// --- Book structure of the fixtures (foliate's own parser) ---

interface BookShape {
  toc?: unknown[] | null;
  sections?: unknown[];
  rendition?: { layout?: string };
}

/** Same shape as `createZipLoader` in features/import/epub.ts. */
async function openBook(name: string): Promise<{ book: BookShape; close: () => Promise<void> }> {
  const { blob } = await readFixture(name);
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  const map = new Map((await reader.getEntries()).map((entry) => [entry.filename, entry] as const));
  const loader: FoliateLoader = {
    loadText: (path) => {
      const entry = map.get(path);
      return entry && !entry.directory ? entry.getData(new TextWriter()) : null;
    },
    loadBlob: () => null,
    getSize: (path) => map.get(path)?.uncompressedSize ?? 0,
  };
  const epub = await new EPUB(loader).init();
  return {
    book: epub as unknown as BookShape,
    close: async () => {
      epub.destroy();
      await reader.close();
    },
  };
}

describe('fixture structure', () => {
  it('no-toc.epub opens with 2 sections and an empty toc', async () => {
    const { book, close } = await openBook('no-toc.epub');
    try {
      expect(book.sections).toHaveLength(2);
      expect(book.toc ?? []).toHaveLength(0);
    } finally {
      await close();
    }
  });

  it('fixed-layout.epub is pre-paginated with 3 pages and a 3-entry toc', async () => {
    const { book, close } = await openBook('fixed-layout.epub');
    try {
      expect(book.rendition?.layout).toBe('pre-paginated');
      expect(book.sections).toHaveLength(3);
      expect(book.toc).toHaveLength(3);
    } finally {
      await close();
    }
  });

  it('malicious.epub opens with 3 sections and a 3-entry toc', async () => {
    const { book, close } = await openBook('malicious.epub');
    try {
      expect(book.sections).toHaveLength(3);
      expect(book.toc).toHaveLength(3);
    } finally {
      await close();
    }
  });
});
