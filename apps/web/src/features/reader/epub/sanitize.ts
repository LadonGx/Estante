// Sanitizer for EPUB content (spec 08 › Security, items 2 and 3). Pure: no DOM globals other than
// `DOMParser` / `XMLSerializer` / `NodeFilter`. Wired into foliate's `book.transformTarget` by the
// reader.
//
// foliate renders sections in an `<iframe sandbox="allow-same-origin allow-scripts">`, so anything
// that survives here runs with the app's origin. Unsanitized content is never returned.

import { EPUB_LABELS } from '../../../constants/labels';

export const BOOK_CSP =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; media-src blob: data:";

const XHTML_NS = 'http://www.w3.org/1999/xhtml';
const SVG_NS = 'http://www.w3.org/2000/svg';

const XHTML_TYPE = 'application/xhtml+xml';
const HTML_TYPE = 'text/html';
const SVG_TYPE = 'image/svg+xml';

/** Elements removed from every document, in any namespace (HTML, SVG, MathML...). */
const REMOVED_ELEMENTS: ReadonlySet<string> = new Set([
  'script',
  'iframe',
  'frame',
  'object',
  'embed',
  'base',
  'form',
]);

/** Attributes that load a resource: only local URLs and media `data:` URLs may stay. */
const RESOURCE_ATTRIBUTES: ReadonlySet<string> = new Set(['src', 'poster', 'background']);

/** Attributes with a list of `url [descriptor]` candidates. */
const SRCSET_ATTRIBUTES: ReadonlySet<string> = new Set(['srcset', 'imagesrcset']);

/** SVG animation elements that can rewrite an `href` into `javascript:` at runtime. */
const ANIMATION_ELEMENTS: ReadonlySet<string> = new Set(['set', 'animate']);

// Leading whitespace and C0 control characters are ignored by URL parsers; tab, LF and CR are
// stripped from anywhere in the value (so `java\nscript:` is `javascript:`).
// eslint-disable-next-line no-control-regex
const URL_LEADING_JUNK = /^[\u0000-\u0020]+/;
// eslint-disable-next-line no-control-regex
const URL_INNER_JUNK = /[\t\n\r\u0000]/g;
const SCHEME = /^([a-z][a-z0-9+.-]*):/i;
const SCRIPT_URL = /^(?:javascript|vbscript):/i;
const DATA_URL = /^data:/i;
/** `data:` types that cannot run script or navigate: images, audio, video and fonts. */
const MEDIA_DATA_URL = /^data:(?:image|audio|video|font)\/[a-z0-9.+-]+/i;
/** Raster image `data:` URLs (never SVG: it is a document) allowed on an SVG `<image href>`. */
const RASTER_DATA_URL = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp)[;,]/i;
// One srcset candidate URL: the first token, or the first token after a comma.
const SRCSET_CANDIDATE = /(?:^|,)\s*(\S+)/g;

// Backslashes count as slashes for URL parsers (`\\host` is protocol-relative).
function normalizeUrl(value: string): string {
  return value.replace(URL_INNER_JUNK, '').replace(URL_LEADING_JUNK, '').replace(/\\/g, '/');
}

/** Relative URL, fragment or `blob:` (what foliate rewrites local resources to). */
function isLocalUrl(normalized: string): boolean {
  if (normalized.startsWith('//')) return false;
  const scheme = SCHEME.exec(normalized);
  return scheme === null || scheme[1]?.toLowerCase() === 'blob';
}

function isAllowedResourceUrl(value: string): boolean {
  const url = normalizeUrl(value);
  return isLocalUrl(url) || MEDIA_DATA_URL.test(url);
}

function isAllowedSrcset(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  const normalized = value.replace(/[\t\n\r\f\u0000]/g, ' ');
  for (const match of normalized.matchAll(SRCSET_CANDIDATE)) {
    if (!isAllowedResourceUrl(match[1] ?? '')) return false;
  }
  return true;
}

function isSvgImage(element: Element): boolean {
  return element.localName === 'image' && element.namespaceURI === SVG_NS;
}

function isAllowedHref(element: Element, value: string): boolean {
  const url = normalizeUrl(value);
  return isLocalUrl(url) || (isSvgImage(element) && RASTER_DATA_URL.test(url));
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Minimal safe page for sections that cannot be parsed. Same CSP, no book content at all. */
function safeUnavailablePage(): string {
  return (
    `<html xmlns="${XHTML_NS}">` +
    `<head><meta http-equiv="Content-Security-Policy" content="${BOOK_CSP}"/><title></title></head>` +
    `<body><p>${escapeXml(EPUB_LABELS.sectionUnavailable)}</p></body>` +
    `</html>`
  );
}

function parse(text: string, type: string): Document | null {
  try {
    if (type !== XHTML_TYPE && type !== HTML_TYPE && type !== SVG_TYPE) return null;
    const doc = new DOMParser().parseFromString(text, type);
    if (doc.getElementsByTagName('parsererror').length > 0) return null;
    if (!doc.documentElement) return null;
    return doc;
  } catch {
    return null;
  }
}

function insertCsp(doc: Document): boolean {
  const root = doc.documentElement;
  if (root.localName.toLowerCase() !== 'html') return false;

  let head = Array.from(root.children).find((child) => child.localName.toLowerCase() === 'head');
  if (!head) {
    head = doc.createElementNS(XHTML_NS, 'head');
    root.insertBefore(head, root.firstChild);
  }
  const meta = doc.createElementNS(XHTML_NS, 'meta');
  meta.setAttribute('http-equiv', 'Content-Security-Policy');
  meta.setAttribute('content', BOOK_CSP);
  head.insertBefore(meta, head.firstChild);
  return true;
}

function hasAttribute(element: Element, name: string, value: string): boolean {
  return Array.from(element.attributes).some(
    (attr) => attr.localName.toLowerCase() === name && attr.value.trim().toLowerCase() === value,
  );
}

function isRemovedElement(element: Element): boolean {
  const name = element.localName.toLowerCase();
  if (REMOVED_ELEMENTS.has(name)) return true;
  if (name === 'meta') return hasAttribute(element, 'http-equiv', 'refresh');
  if (ANIMATION_ELEMENTS.has(name)) {
    return Array.from(element.attributes).some(
      (attr) =>
        attr.localName.toLowerCase() === 'attributename' && /(?:^|:)href$/i.test(attr.value.trim()),
    );
  }
  return false;
}

function isHtmlAnchor(element: Element): boolean {
  return element.localName.toLowerCase() === 'a' && element.namespaceURI === XHTML_NS;
}

function sanitizeAttributes(element: Element): void {
  const isAnchor = isHtmlAnchor(element);
  for (const attr of Array.from(element.attributes)) {
    const name = attr.localName.toLowerCase();
    let remove = false;

    if (name.startsWith('on')) {
      remove = true;
    } else if (name === 'style') {
      const css = sanitizeBookCss(attr.value);
      if (css !== attr.value) attr.value = css;
    } else if (attr.name.toLowerCase() === 'xml:base') {
      // A remote base would turn every relative URL of the document into a remote one.
      remove = true;
    } else if (SRCSET_ATTRIBUTES.has(name)) {
      remove = !isAllowedSrcset(attr.value);
    } else if (RESOURCE_ATTRIBUTES.has(name)) {
      remove = !isAllowedResourceUrl(attr.value);
    } else if (name === 'href') {
      // `<a href>` keeps http(s) and `//` links (the reader asks before opening them) but never a
      // script or `data:` target. Anything else (`<link>`, SVG `<image>`/`<use>`/`<a>`, `<area>`...)
      // may only point at local resources (and a raster `data:` URL on an SVG `<image>`).
      remove = isAnchor
        ? SCRIPT_URL.test(normalizeUrl(attr.value)) || DATA_URL.test(normalizeUrl(attr.value))
        : !isAllowedHref(element, attr.value);
    } else {
      // Presentation attributes (`fill`, `filter`, `mask`, `clip-path`, `marker-*`, `cursor`...)
      // and animation values can carry `url(...)`.
      remove = replaceExternalCssUrls(attr.value) !== attr.value;
    }

    if (remove) element.removeAttributeNode(attr);
  }
}

const PSEUDO_ATTRIBUTE = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Only `<?xml-stylesheet type="text/css" href="blob:…"?>` (foliate's rewrite of a local sheet). */
function isLocalStylesheetPi(pi: ProcessingInstruction): boolean {
  if (pi.target !== 'xml-stylesheet') return false;
  const pseudo = new Map<string, string>();
  for (const match of pi.data.matchAll(PSEUDO_ATTRIBUTE)) {
    const key = (match[1] ?? '').toLowerCase();
    if (pseudo.has(key)) return false; // ambiguous: browsers and we could disagree on which wins
    pseudo.set(key, match[2] ?? match[3] ?? '');
  }
  return (
    (pseudo.get('type') ?? '').trim().toLowerCase() === 'text/css' &&
    /^blob:/i.test(normalizeUrl(pseudo.get('href') ?? ''))
  );
}

/** Every processing instruction goes (an `xml-stylesheet` could fetch a remote or XSL document). */
function sanitizeProcessingInstructions(doc: Document): void {
  const walker = doc.createTreeWalker(doc, NodeFilter.SHOW_PROCESSING_INSTRUCTION);
  const found: ProcessingInstruction[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    found.push(node as ProcessingInstruction);
  }
  for (const pi of found) {
    if (!isLocalStylesheetPi(pi)) pi.remove();
  }
}

/**
 * Sanitizes one XHTML / HTML / SVG document of the book.
 *
 * SVG: a standalone SVG has no `<head>`, and a CSP `<meta>` does nothing there, so no CSP is
 * inserted. SVG sections are loaded straight into the iframe without any CSP, so every removal
 * matters twice: scripts, `on*`, processing instructions, `<style>` / `style` / presentation
 * attributes with remote `url()`, and every non-local or non-image `href` / `xlink:href`.
 * The documents rendered in the iframe as XHTML/HTML also get the CSP.
 */
export function sanitizeBookDocument(text: string, type: string): string {
  const doc = parse(text, type);
  if (!doc) return safeUnavailablePage();

  if (type !== SVG_TYPE && !insertCsp(doc)) return safeUnavailablePage();

  for (const element of Array.from(doc.getElementsByTagName('*'))) {
    if (isRemovedElement(element)) {
      element.remove();
      continue;
    }
    sanitizeAttributes(element);
    if (element.localName.toLowerCase() === 'style') {
      const css = sanitizeBookCss(element.textContent ?? '');
      if (css !== element.textContent) element.textContent = css;
    }
  }
  sanitizeProcessingInstructions(doc);

  if (type === HTML_TYPE) return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
  return new XMLSerializer().serializeToString(doc);
}

// `@import` + (`url(...)` or a string) + optional media list, through `;` (or the end of the rule
// block / the text for a missing semicolon). Quoted parts may contain `;`.
const CSS_IMPORT =
  /@import(?![\w-])(?:\s*url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|\s*"[^"]*"|\s*'[^']*')?[^;{}]*(?:;|(?=\})|$)/gi;
const CSS_URL_FUNCTION =
  /url\(\s*(?:"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'|((?:[^)\\]|\\[\s\S])*))\s*\)/gi;
const CSS_IMAGE_SET = /(?:-webkit-)?image-set\((?:[^()"']|"[^"]*"|'[^']*'|\([^()]*\))*\)/gi;
const CSS_STRING = /"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'/g;

function decodeCssEscapes(value: string): string {
  return value.replace(/\\(?:([0-9a-f]{1,6})[ \t\n\r\f]?|([\s\S]))/gi, (_match, hex, other) => {
    if (typeof hex === 'string') {
      const code = parseInt(hex, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
    }
    return /[\n\r\f]/.test(String(other)) ? '' : String(other);
  });
}

function isExternalCssUrl(value: string): boolean {
  return /^(?:https?:|\/\/)/i.test(normalizeUrl(decodeCssEscapes(value)));
}

function replaceExternalCssUrls(css: string): string {
  return css
    .replace(CSS_URL_FUNCTION, (match, double, single, bare) =>
      isExternalCssUrl(String(double ?? single ?? bare ?? '')) ? 'none' : match,
    )
    .replace(CSS_IMAGE_SET, (match) =>
      Array.from(match.matchAll(CSS_STRING)).some((string) =>
        isExternalCssUrl(string[1] ?? string[2] ?? ''),
      )
        ? 'none'
        : match,
    );
}

/**
 * Removes `@import` rules and turns `url(...)` values (and `image-set("…")` strings) that point to
 * `http:`, `https:` or `//` into `none`, seeing through CSS escapes, tabs and newlines. Local,
 * `blob:` and `data:` URLs stay. (The CSP blocks them anyway in XHTML/HTML; an SVG document has no
 * CSP, so there this is the only barrier.)
 */
export function sanitizeBookCss(text: string): string {
  return replaceExternalCssUrls(text.replace(CSS_IMPORT, ''));
}
