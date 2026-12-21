import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EPUB_LABELS } from '../../../constants/labels';
import { EPUB, type FoliateLoader } from '../../../vendor/foliate-js/epub.js';
import { BOOK_CSP, sanitizeBookCss, sanitizeBookDocument, tokenizeCss } from './sanitize';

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

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_OPEN = `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" width="10" height="10">`;
const SCRIPT_DATA = 'data:text/html,%3Cscript%3Eparent.document.title%3D1%3C%2Fscript%3E';

function processingInstructions(doc: Document): ProcessingInstruction[] {
  const found: ProcessingInstruction[] = [];
  const visit = (node: Node): void => {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 7) found.push(child as ProcessingInstruction);
      visit(child);
    });
  };
  visit(doc);
  return found;
}

describe('sanitizeBookDocument › processing instructions', () => {
  const html = (prolog: string, body = '<p>Oi</p>') =>
    `<?xml version="1.0" encoding="utf-8"?>${prolog}<html xmlns="${XHTML_NS}"><head><title>T</title></head><body>${body}</body></html>`;

  it.each([
    ['remote stylesheet', '<?xml-stylesheet href="https://example.invalid/pi.css"?>'],
    [
      'remote css stylesheet',
      '<?xml-stylesheet type="text/css" href="https://example.invalid/pi.css"?>',
    ],
    ['protocol-relative', '<?xml-stylesheet type="text/css" href="//example.invalid/pi.css"?>'],
    ['data: css', '<?xml-stylesheet type="text/css" href="data:text/css,p%7Bcolor:red%7D"?>'],
    ['data: XSL', `<?xml-stylesheet type="text/xsl" href="${SCRIPT_DATA}"?>`],
    [
      'XSL even from a blob: URL',
      '<?xml-stylesheet type="text/xsl" href="blob:https://app.example/1"?>',
    ],
    ['stylesheet without a type', '<?xml-stylesheet href="blob:https://app.example/1"?>'],
    ['relative stylesheet', '<?xml-stylesheet type="text/css" href="style.css"?>'],
    [
      'ambiguous duplicate type',
      '<?xml-stylesheet type="text/css" type="text/xsl" href="blob:https://app.example/1"?>',
    ],
    ['unknown processing instruction', '<?php echo 1 ?>'],
  ])('removes a %s PI and keeps the CSP meta first in <head>', (_label, pi) => {
    const out = sanitizeBookDocument(html(pi), XHTML);
    const doc = parse(out, XHTML);
    expect(processingInstructions(doc)).toHaveLength(0);
    expect(out).not.toContain('<?');
    expect(out).not.toContain('example.invalid');
    expect(cspMeta(first(doc, 'head').firstElementChild)).toBe(true);
    expect(first(doc, 'p').textContent).toBe('Oi');
  });

  it('keeps a text/css xml-stylesheet whose href is a blob: URL (foliate rewrites local sheets)', () => {
    const pi = '<?xml-stylesheet type="text/css" href="blob:https://app.example/1b2c"?>';
    const out = sanitizeBookDocument(
      html(`${pi}<?xml-stylesheet href="https://example.invalid/pi.css"?>`),
      XHTML,
    );
    const doc = parse(out, XHTML);
    const kept = processingInstructions(doc);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.target).toBe('xml-stylesheet');
    expect(kept[0]?.data).toContain('blob:https://app.example/1b2c');
    expect(out).not.toContain('example.invalid');
    expect(cspMeta(first(doc, 'head').firstElementChild)).toBe(true);
  });

  it('removes PIs anywhere in the document, not only before the root', () => {
    const out = sanitizeBookDocument(
      html('', '<p>Oi<?xml-stylesheet href="https://example.invalid/x.css"?></p>') +
        '<?xml-stylesheet href="https://example.invalid/after.css"?>',
      XHTML,
    );
    expect(out).not.toContain('example.invalid');
    expect(processingInstructions(parse(out, XHTML))).toHaveLength(0);
  });

  it('removes them from a standalone SVG too, and keeps a blob: css one', () => {
    const svg = (pi: string) =>
      `<?xml version="1.0"?>${pi}${SVG_OPEN}<rect width="1" height="1"/></svg>`;
    const removed = sanitizeBookDocument(
      svg('<?xml-stylesheet type="text/css" href="https://example.invalid/pi.css"?>'),
      SVG,
    );
    expect(removed).not.toContain('example.invalid');
    expect(processingInstructions(parse(removed, SVG))).toHaveLength(0);

    const kept = sanitizeBookDocument(
      svg('<?xml-stylesheet type="text/css" href="blob:https://app.example/1"?>'),
      SVG,
    );
    expect(processingInstructions(parse(kept, SVG))).toHaveLength(1);
  });
});

describe('sanitizeBookDocument › inline CSS', () => {
  it('sanitizes <style> text and style attributes in XHTML', () => {
    const body =
      '<style>@import "https://example.invalid/leak.css"; p { background: url(https://example.invalid/p.png); color: red } q { background: url(local.png) }</style>' +
      '<p style="background:url(//example.invalid/q.png) no-repeat; color: blue">Oi</p>';
    const out = sanitizeBookDocument(xhtml('', body), XHTML);
    const doc = parse(out, XHTML);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('@import');
    expect(first(doc, 'style').textContent).toContain('p { background: none; color: red }');
    expect(first(doc, 'style').textContent).toContain('url(local.png)');
    expect(first(doc, 'p').getAttribute('style')).toBe('background:none no-repeat; color: blue');
  });

  it('sanitizes <style> text and style attributes in text/html', () => {
    const out = sanitizeBookDocument(
      '<html><head><style>@import url(https://example.invalid/a.css); h1{background:URL("HTTPS://example.invalid/h.png")}</style></head>' +
        '<body><p style="background-image:url( http://example.invalid/b.png )">Oi</p></body></html>',
      HTML,
    );
    const doc = parse(out, HTML);
    expect(out).not.toContain('example.invalid');
    expect(first(doc, 'style').textContent?.trim()).toBe('h1{background:none}');
    expect(first(doc, 'p').getAttribute('style')).toBe('background-image:none');
  });

  it('sanitizes <style> and style in an SVG document (which has no CSP)', () => {
    const svg =
      `${SVG_OPEN}<style>@import "https://example.invalid/leak.css"; rect { fill: url(https://example.invalid/p.svg#x) } circle { fill: url(#grad) }</style>` +
      '<rect width="1" height="1" style="fill:url(https://example.invalid/q.svg#x); stroke: url(#grad)"/></svg>';
    const out = sanitizeBookDocument(svg, SVG);
    const doc = parse(out, SVG);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('@import');
    expect(first(doc, 'style').textContent).toContain('rect { fill: none }');
    expect(first(doc, 'style').textContent).toContain('circle { fill: url(#grad) }');
    expect(first(doc, 'rect').getAttribute('style')).toBe('fill:none; stroke: url(#grad)');
  });

  it.each([
    'fill',
    'stroke',
    'filter',
    'mask',
    'clip-path',
    'marker-start',
    'marker-end',
    'cursor',
  ])(
    'drops the SVG %s attribute when it holds a remote url(), and keeps a local one',
    (attribute) => {
      const svg =
        `${SVG_OPEN}<rect ${attribute}="url(https://example.invalid/x.svg#a)" width="1" height="1"/>` +
        `<rect ${attribute}="url( //example.invalid/y.svg#a ) red" width="1" height="1"/>` +
        `<rect ${attribute}="url(#local)" width="1" height="1"/></svg>`;
      const out = sanitizeBookDocument(svg, SVG);
      const rects = all(parse(out, SVG), 'rect');
      expect(out).not.toContain('example.invalid');
      expect(rects.map((rect) => rect.getAttribute(attribute))).toEqual([
        null,
        null,
        'url(#local)',
      ]);
    },
  );

  it('drops a remote url() from animation values and from attributes of XHTML elements', () => {
    const svg =
      `${SVG_OPEN}<rect width="1" height="1"><set attributeName="fill" to="url(https://example.invalid/a.svg#x)"/>` +
      '<animate attributeName="filter" values="url(#a);url(//example.invalid/b.svg#x)"/></rect></svg>';
    const out = sanitizeBookDocument(svg, SVG);
    expect(out).not.toContain('example.invalid');
    expect(all(parse(out, SVG), 'set')[0]?.hasAttribute('to')).toBe(false);
    expect(all(parse(out, SVG), 'animate')[0]?.hasAttribute('values')).toBe(false);
  });

  it('keeps ordinary attributes that merely mention url or @import', () => {
    const out = sanitizeBookDocument(
      xhtml('', '<p title="o @import e url(x) são palavras" class="a b">Oi</p>'),
      XHTML,
    );
    expect(first(parse(out, XHTML), 'p').getAttribute('title')).toBe(
      'o @import e url(x) são palavras',
    );
  });

  it('removes xml:base, which would make every relative URL remote', () => {
    const svg = `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" xml:base="https://example.invalid/"><image xlink:href="a.png" width="1" height="1"/></svg>`;
    const out = sanitizeBookDocument(svg, SVG);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('xml:base');
  });
});

describe('sanitizeBookCss › hidden remote URLs', () => {
  it('sees through CSS escapes, tabs and newlines inside the url', () => {
    const css = [
      'a { background: url(\\68 ttps://example.invalid/a.png); }',
      'b { background: url("\\68ttps://example.invalid/b.png"); }',
      'c { background: url("ht\ttps://example.invalid/c.png"); }',
      'd { background: url("\\2f \\2f example.invalid/d.png"); }',
      "e { background: url('\\\nhttps://example.invalid/e.png'); }",
      'f { background: url(local.png); }',
    ].join('\n');
    const out = sanitizeBookCss(css);
    expect(out).not.toContain('example.invalid');
    expect(out.match(/none/g)).toHaveLength(5);
    expect(out).toContain('url(local.png)');
  });

  it('replaces image-set() with a remote string by none and keeps a local one', () => {
    const out = sanitizeBookCss(
      'a { background: image-set("https://example.invalid/a.png" 1x, "b.png" 2x); }\n' +
        'b { background: -webkit-image-set(url(c.png) 1x, "//example.invalid/d.png" 2x); }\n' +
        'c { background: image-set("local.png" 1x, "local2.png" 2x); }',
    );
    expect(out).not.toContain('example.invalid');
    expect(out).toContain('a { background: none; }');
    expect(out).toContain('b { background: none; }');
    expect(out).toContain('image-set("local.png" 1x, "local2.png" 2x)');
  });
});

const EXTERNAL_CSS_VALUE = /^(?:https?:|\/\/)/i;

function decodeAllCssEscapes(css: string): string {
  return css.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([\s\S]))/gi, (_match, hex, other) =>
    typeof hex === 'string' ? String.fromCodePoint(parseInt(hex, 16) || 0xfffd) : String(other),
  );
}

/**
 * Property check: re-tokenizing sanitized CSS finds no `import` at-keyword, no external string,
 * url token or bad url, and a naive decode of every escape finds no `@import` / remote url().
 */
function expectNoRemoteCss(css: string, where: string): void {
  const tokens = tokenizeCss(css);
  expect(tokens.map((token) => css.slice(token.start, token.end)).join(''), where).toBe(css);
  for (const token of tokens) {
    const label = `${where}: ${token.type} ${token.value}`;
    expect(token.type === 'at-keyword' && token.value.toLowerCase() === 'import', label).toBe(
      false,
    );
    expect(token.type, label).not.toBe('bad-url');
    if (token.type === 'string' || token.type === 'url') {
      expect(EXTERNAL_CSS_VALUE.test(token.value.replace(/[\t\n\r]/g, '').trim()), label).toBe(
        false,
      );
    }
  }
  const decoded = decodeAllCssEscapes(css).toLowerCase();
  expect(decoded, where).not.toContain('@import');
  expect(decoded, where).not.toMatch(/(?:url|src|image-set)\(\s*["']?\s*(?:https?:|\/\/)/);
}

describe('sanitizeBookCss › escaped and hidden forms (tokenizer)', () => {
  // [label, css, expected output]
  const HIDDEN: [string, string, string][] = [
    ['escaped at-keyword', '@\\69mport "https://example.invalid/track.css";', ''],
    ['mixed-case escaped at-keyword', '@IMP\\4fRT url(https://example.invalid/track.css);', ''],
    ['six-digit escape', '@\\000069mport "https://example.invalid/a.css";', ''],
    ['escape ended by a space', '@im\\70 ort "https://example.invalid/a.css";', ''],
    ['comment after the at-keyword', '@import/**/"https://example.invalid/a.css";', ''],
    [
      'comment inside the prelude',
      '@import /* x */ url(/* y */ "https://example.invalid/a.css") screen;',
      '',
    ],
    [
      'import inside a block',
      '@media print { @\\69mport url("https://example.invalid/a.css"); p { color: red } }',
      '@media print {  p { color: red } }',
    ],
    [
      'import ended by the block end',
      '@media print { @import "https://example.invalid/a.css" }',
      '@media print { }',
    ],
    ['import without a semicolon', '@import "https://example.invalid/a.css"', ''],
    [
      'escaped function name',
      'a { background: u\\72l(https://example.invalid/a.png) }',
      'a { background: none }',
    ],
    [
      'escaped name ended by a space',
      'a { background: \\75 rl("https://example.invalid/a.png") }',
      'a { background: none }',
    ],
    [
      'escaped scheme',
      'a { background: url(ht\\74ps://example.invalid/a.png) }',
      'a { background: none }',
    ],
    [
      'escaped slashes',
      'a { background: url("\\2f \\2f example.invalid/a.png") }',
      'a { background: none }',
    ],
    [
      'quoted with spaces',
      'a { background: url(  "https://example.invalid/a.png"  ) }',
      'a { background: none }',
    ],
    ['uppercase name', 'a { background: URL(//example.invalid/a.png) }', 'a { background: none }'],
    ['bad url', 'a { background: url(https://example.invalid/a b.png) }', 'a { background: none }'],
    [
      'escaped colon in image-set',
      'a { background: image-set("https\\3a//example.invalid/a.png" 1x) }',
      'a { background: none }',
    ],
    [
      'image-set url()',
      'a { background: IMAGE-SET(url(https://example.invalid/a.png) 1x) }',
      'a { background: none }',
    ],
    [
      'prefixed image-set',
      'a { background: -webkit-image-set("//example.invalid/a.png" 1x) }',
      'a { background: none }',
    ],
    [
      'escaped image-set name',
      'a { background: image\\2d set("https://example.invalid/a.png" 1x) }',
      'a { background: none }',
    ],
    ['src()', 'a { background: src("https://example.invalid/a.png") }', 'a { background: none }'],
    [
      'escaped src()',
      'a { background: \\73 rc("//example.invalid/a.png") }',
      'a { background: none }',
    ],
  ];

  const svg = (inner: string): string =>
    `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" width="10" height="10">${inner}</svg>`;
  const escapeText = (css: string): string =>
    css.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const escapeAttribute = (css: string): string => escapeText(css).replace(/"/g, '&quot;');

  it.each(HIDDEN)('text/css resource: %s', (_label, css, expected) => {
    const out = sanitizeBookCss(css);
    expect(out).toBe(expected);
    expect(out).not.toContain('example.invalid');
    expectNoRemoteCss(out, css);
  });

  it.each(HIDDEN)('<style> of an SVG document: %s', (_label, css, expected) => {
    const out = sanitizeBookDocument(svg(`<style>${escapeText(css)}</style>`), SVG);
    expect(out).not.toContain('example.invalid');
    const text = first(parse(out, SVG), 'style').textContent ?? '';
    expect(text).toBe(expected);
    expectNoRemoteCss(text, css);
  });

  it.each(HIDDEN)('style attribute: %s', (_label, css, expected) => {
    const out = sanitizeBookDocument(svg(`<rect style="${escapeAttribute(css)}"/>`), SVG);
    expect(out).not.toContain('example.invalid');
    const value = first(parse(out, SVG), 'rect').getAttribute('style') ?? '';
    expect(value).toBe(expected);
    expectNoRemoteCss(value, css);
  });

  it('keeps everything else byte-identical', () => {
    const untouched = [
      'p::before { content: "\\201C"; }',
      'p::after { content: "she said \\"hi\\" and left"; }',
      "q { content: 'it\\'s'; font-family: \"A\\ B\", serif }",
      'a { background: url(im\\61ge.png) }',
      'a { background: url( "local.png" ) no-repeat }',
      '@media (min-width: 600px) { p { color: red; margin: 0 .5em 1e3px -2% } }',
      '@font-face { font-family: X; src: url(blob:https://app.example/9f) format("woff2"); }',
      '@font-face { font-family: Y; src: url("blob:https://app.example/9f"), url(data:font/woff2;base64,AAAA); }',
      'p { background: url(data:image/png;base64,AAAA) }',
      'a { background: image-set("local.png" 1x, url(local2.png) 2x) }',
      '/* @import "https://example.invalid/x.css" and url(https://example.invalid/y.png) */ p { color: red }',
      'p { content: "@import url(https://example.invalid/x.css)" }',
      'p { content: "https://example.invalid/not-a-fetch" }',
      '@charset "utf-8";\n@namespace svg url(http://www.w3.org/2000/svg);\nsvg|a { color: red }',
      'a:not(.b)[href^="https://example.invalid"] { color: #abc }',
      '.\\31 0 { color: red } #\\#id { color: blue } p { width: calc(1px + (2px * 3)) }',
      'p { color: red ',
      'p { content: "unterminated',
      '<!-- p { color: red } -->',
    ];
    for (const css of untouched) {
      expect(sanitizeBookCss(css), css).toBe(css);
    }
    const style = sanitizeBookDocument(
      svg(`<style>${escapeText(untouched[5] ?? '')}</style>`),
      SVG,
    );
    expect(first(parse(style, SVG), 'style').textContent).toBe(untouched[5]);
  });

  it('keeps the rules that follow a removed @import', () => {
    expect(sanitizeBookCss('@\\69mport "https://example.invalid/a.css";\nh1 { color: red }')).toBe(
      '\nh1 { color: red }',
    );
    expect(
      sanitizeBookCss('@import url("a;b") screen;p{margin:0}@import "c.css" print{}q{top:0}'),
    ).toBe('p{margin:0}q{top:0}');
  });

  it('does not treat attribute text that is not a style sheet as CSS to rewrite', () => {
    const out = sanitizeBookDocument(
      svg('<text title="@import is a rule; u\\72l(x) too">t</text>'),
      SVG,
    );
    expect(first(parse(out, SVG), 'text').getAttribute('title')).toBe(
      '@import is a rule; u\\72l(x) too',
    );
  });

  it('tokenizes into contiguous tokens that cover the whole text', () => {
    for (const [, css] of HIDDEN) {
      const tokens = tokenizeCss(css);
      expect(tokens[0]?.start).toBe(0);
      expect(tokens[tokens.length - 1]?.end).toBe(css.length);
      tokens.slice(1).forEach((token, index) => {
        expect(token.start).toBe(tokens[index]?.end);
      });
    }
  });
});

describe('sanitizeBookDocument › data: URLs', () => {
  it('removes data: text/html targets from <area href> and from SVG <a> / <use> / <link>', () => {
    const body =
      `<map name="m"><area shape="rect" coords="0,0,1,1" href="${SCRIPT_DATA}" alt="a"/></map>` +
      `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}">` +
      `<a xlink:href="${SCRIPT_DATA}"><text>t</text></a>` +
      `<a href="data:image/svg+xml,%3Csvg%2F%3E"><text>t</text></a>` +
      '<use xlink:href="data:image/png;base64,AAAA"/>' +
      '<use xlink:href="data:image/svg+xml,%3Csvg%2F%3E"/></svg>';
    const out = sanitizeBookDocument(
      xhtml('<link rel="stylesheet" href="data:text/css,p%7B%7D"/>', body),
      XHTML,
    );
    const doc = parse(out, XHTML);
    // (the CSP meta itself mentions `data:`, so look for the data URLs of the book)
    expect(out).not.toMatch(/data:(?:text|image|application)/i);
    expect(first(doc, 'area').hasAttribute('href')).toBe(false);
    expect(first(doc, 'link').hasAttribute('href')).toBe(false);
  });

  it('removes data: targets from a standalone SVG <a>, whatever the namespace form', () => {
    const svg =
      `${SVG_OPEN}<a xlink:href="${SCRIPT_DATA}"><text>a</text></a>` +
      `<a href="  DaTa:text/html,x"><text>b</text></a>` +
      '<a xlink:href="data:application/xhtml+xml,x"><text>c</text></a></svg>';
    const out = sanitizeBookDocument(svg, SVG);
    expect(out.toLowerCase()).not.toContain('data:');
  });

  it('keeps a raster data: URL on an SVG <image>, but not svg, html, or other types', () => {
    const svg =
      `${SVG_OPEN}<image xlink:href="data:image/png;base64,AAAA" width="1" height="1"/>` +
      '<image href="data:image/jpeg;base64,AAAA" width="1" height="1"/>' +
      '<image href="data:image/webp;base64,AAAA" width="1" height="1"/>' +
      '<image xlink:href="data:image/svg+xml,%3Csvg%2F%3E" width="1" height="1"/>' +
      `<image xlink:href="${SCRIPT_DATA}" width="1" height="1"/>` +
      '<image href="data:application/xml,x" width="1" height="1"/></svg>';
    const images = all(parse(sanitizeBookDocument(svg, SVG), SVG), 'image');
    const refs = images.map(
      (image) => image.getAttributeNS(XLINK_NS, 'href') ?? image.getAttribute('href'),
    );
    expect(refs).toEqual([
      'data:image/png;base64,AAAA',
      'data:image/jpeg;base64,AAAA',
      'data:image/webp;base64,AAAA',
      null,
      null,
      null,
    ]);
  });

  it('drops data: from <a href> in XHTML and HTML, but keeps mailto:, tel: and http(s)', () => {
    const body =
      `<a href="${SCRIPT_DATA}">a</a><a href=" DATA:text/html,x">b</a>` +
      '<a href="mailto:oi@example.invalid">c</a><a href="tel:+5511999999999">d</a><a href="https://example.invalid/p">e</a>';
    const hrefs = (doc: Document) => all(doc, 'a').map((a) => a.getAttribute('href'));
    const expected = [
      null,
      null,
      'mailto:oi@example.invalid',
      'tel:+5511999999999',
      'https://example.invalid/p',
    ];
    expect(hrefs(parse(sanitizeBookDocument(xhtml('', body), XHTML), XHTML))).toEqual(expected);
    expect(
      hrefs(parse(sanitizeBookDocument(`<html><body>${body}</body></html>`, HTML), HTML)),
    ).toEqual(expected);
  });

  it('keeps data: in src only for image, audio, video and font types', () => {
    const cases: [string, boolean][] = [
      ['data:image/png;base64,AAAA', true],
      ['data:image/svg+xml,%3Csvg%2F%3E', true],
      ['data:audio/mpeg;base64,AAAA', true],
      ['data:video/mp4;base64,AAAA', true],
      ['data:font/woff2;base64,AAAA', true],
      [SCRIPT_DATA, false],
      ['data:text/plain,hi', false],
      ['data:application/xhtml+xml,x', false],
      ['data:,hi', false],
      ['DATA:Text/Html,x', false],
    ];
    for (const [src, kept] of cases) {
      const out = sanitizeBookDocument(
        `<html><body><img src="${src}" alt="x"></body></html>`,
        HTML,
      );
      expect(first(parse(out, HTML), 'img').hasAttribute('src'), src).toBe(kept);
    }
    const media = sanitizeBookDocument(
      '<html><body><video src="data:video/mp4;base64,AAAA" poster="data:image/png;base64,AAAA"></video>' +
        `<audio src="${SCRIPT_DATA}"></audio><video poster="${SCRIPT_DATA}"></video></body></html>`,
      HTML,
    );
    const doc = parse(media, HTML);
    const [firstVideo, secondVideo] = all(doc, 'video');
    expect(firstVideo?.getAttribute('src')).toBe('data:video/mp4;base64,AAAA');
    expect(firstVideo?.getAttribute('poster')).toBe('data:image/png;base64,AAAA');
    expect(secondVideo?.hasAttribute('poster')).toBe(false);
    expect(first(doc, 'audio').hasAttribute('src')).toBe(false);
  });

  it('drops a srcset with a data: candidate that is not an image', () => {
    const cases: [string, boolean][] = [
      ['data:image/png;base64,AAAA 1x, c.png 2x', true],
      [`a.png 1x, ${SCRIPT_DATA} 2x`, false],
      [`${SCRIPT_DATA} 1x`, false],
    ];
    for (const [srcset, kept] of cases) {
      const out = sanitizeBookDocument(
        `<html><body><img srcset="${srcset}" alt="x"></body></html>`,
        HTML,
      );
      expect(first(parse(out, HTML), 'img').hasAttribute('srcset'), srcset).toBe(kept);
    }
  });

  it.each([
    ['ftp:', 'ftp://example.invalid/a.css'],
    ['file:', 'file:///etc/hosts'],
    ['ws:', 'ws://example.invalid/'],
    ['vbscript:', 'vbscript:msgbox(1)'],
    ['about:', 'about:blank'],
  ])('drops a %s URL from href and src of non-anchor elements', (_label, url) => {
    const svg = `${SVG_OPEN}<image xlink:href="${url}" width="1" height="1"/><image href="local.png" width="1" height="1"/></svg>`;
    const images = all(parse(sanitizeBookDocument(svg, SVG), SVG), 'image');
    expect(images[0]?.hasAttributeNS(XLINK_NS, 'href')).toBe(false);
    expect(images[1]?.getAttribute('href')).toBe('local.png');
    const out = sanitizeBookDocument(`<html><body><img src="${url}" alt="x"></body></html>`, HTML);
    expect(first(parse(out, HTML), 'img').hasAttribute('src')).toBe(false);
  });
});

describe('sanitizeBookDocument › SVG documents (no CSP)', () => {
  it('can neither run script nor reach the network', () => {
    const svg =
      '<?xml version="1.0"?><?xml-stylesheet type="text/css" href="https://example.invalid/pi.css"?>' +
      `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" width="10" height="10" onload="x()">` +
      '<style>@import "https://example.invalid/leak.css"; rect { fill: url(https://example.invalid/p.svg#x) }</style>' +
      '<script>parent.document.title = 1</script>' +
      '<rect width="1" height="1" style="fill:url(https://example.invalid/q.svg#x)" filter="url(https://example.invalid/f.svg#x)"/>' +
      `<a xlink:href="${SCRIPT_DATA}"><text>t</text></a>` +
      '<a xlink:href="javascript:alert(1)"><text>u</text></a>' +
      '<image xlink:href="https://example.invalid/i.png" width="1" height="1"/></svg>';
    const out = sanitizeBookDocument(svg, SVG);
    const doc = parse(out, SVG);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('script');
    expect(out).not.toContain('data:');
    expect(out).not.toContain('javascript:');
    expect(out).not.toContain('@import');
    expect(out).not.toContain('onload');
    expect(processingInstructions(doc)).toHaveLength(0);
    expect(all(doc, 'meta')).toHaveLength(0);
    expect(all(doc, 'text')).toHaveLength(2);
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
const REMOTE_CSS = /url\(\s*["']?\s*(?:https?:|\/\/)/i;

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
    if (element.localName === 'style') {
      expect(element.textContent, `${where}: <style>`).not.toMatch(REMOTE_CSS);
      expect(element.textContent, `${where}: <style>`).not.toMatch(/@import/i);
    }
  }
  // Remote `url()` in any attribute (style, fill, filter...), no `data:` navigation targets, and
  // no processing instruction except a local blob: stylesheet.
  for (const element of Array.from(doc.getElementsByTagName('*'))) {
    for (const attr of Array.from(element.attributes)) {
      expect(attr.value, `${where}: ${attr.name}`).not.toMatch(REMOTE_CSS);
      if (attr.localName === 'href' && element.localName !== 'image') {
        expect(attr.value, `${where}: ${attr.name}`).not.toMatch(/^\s*data:/i);
      }
    }
  }
  for (const pi of processingInstructions(doc)) {
    expect(pi.data, `${where}: <?${pi.target}?>`).toMatch(/href=["']blob:/);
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
        expectNoRemoteCss(css, name);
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
    expect(all(doc, 'img').map((img) => img.getAttribute('src'))).toEqual([
      null,
      null,
      'art.svg',
      null,
    ]);
    expect(first(doc, 'body').textContent).toContain('Um link externo normal');
    // root-level <?xml-stylesheet?> and <area href="data:text/html,…">
    expect(chapter).toContain('<?xml-stylesheet href="https://example.invalid/pi.css"?>');
    expect(chapter).toContain('<area ');
    expect(processingInstructions(doc)).toHaveLength(0);
    expect(first(doc, 'area').hasAttribute('href')).toBe(false);
    expect(out).not.toMatch(/data:(?:text|image|application)/i);
    expect(cspMeta(first(doc, 'head').firstElementChild)).toBe(true);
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

  it('declares an SVG spine section (linear, in the toc) that has no CSP of its own', async () => {
    const { entries } = await readFixture('malicious.epub');
    const opf = entries.find((entry) => entry.name === 'OEBPS/content.opf')?.text ?? '';
    expect(opf).toContain('<item id="page-svg" href="page-svg.svg" media-type="image/svg+xml"/>');
    expect(opf).toContain('<itemref idref="page-svg"/>');
    const nav = entries.find((entry) => entry.name === 'OEBPS/nav.xhtml')?.text ?? '';
    expect(nav).toContain('href="page-svg.svg"');
  });

  it('page-svg.svg: no script, no network, no PI, no data: link, and no CSP is added', async () => {
    const { entries } = await readFixture('malicious.epub');
    const svg = entries.find((entry) => entry.name === 'OEBPS/page-svg.svg')?.text ?? '';
    for (const payload of [
      '<?xml-stylesheet type="text/css" href="https://example.invalid/pi.css"?>',
      '@import "https://example.invalid/leak.css"',
      'fill: url(https://example.invalid/p.svg#x)',
      '@\\69mport "https://example.invalid/escaped.css";',
      'fill: u\\72l(https://example.invalid/escaped.svg#x)',
      'style="fill:url(https://example.invalid/q.svg#x)"',
      'filter="url(https://example.invalid/f.svg#x)"',
      '<a xlink:href="data:text/html,',
      '<script>',
    ]) {
      expect(svg, payload).toContain(payload);
    }
    const out = sanitizeBookDocument(svg, SVG);
    const doc = parse(out, SVG);
    expect(out).not.toContain('example.invalid');
    expect(out).not.toContain('data:');
    expect(out).not.toContain('@import');
    expect(out).not.toContain('script');
    expect(processingInstructions(doc)).toHaveLength(0);
    expect(all(doc, 'meta')).toHaveLength(0);
    expect(first(doc, 'rect').getAttribute('style')).toBe('fill:none');
    expect(first(doc, 'rect').hasAttribute('filter')).toBe(false);
    expect(first(doc, 'text').textContent).toBe('Página SVG de teste');
    // the escaped @import and u\72l() are gone too; the sheet left is only harmless CSS
    const style = first(doc, 'style').textContent ?? '';
    expectNoRemoteCss(style, 'page-svg.svg <style>');
    expect(style.replace(/\s+/g, ' ').trim()).toBe('rect { fill: none } rect { fill: none }');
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

  it('malicious.epub opens with 4 sections and a 4-entry toc', async () => {
    const { book, close } = await openBook('malicious.epub');
    try {
      expect(book.sections).toHaveLength(4);
      expect(book.toc).toHaveLength(4);
    } finally {
      await close();
    }
  });
});
