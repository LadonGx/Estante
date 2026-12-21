// Sanitizer for EPUB content (spec 08 › Security, items 2 and 3). Pure: no DOM globals other than
// `DOMParser` / `XMLSerializer`. Wired into foliate's `book.transformTarget` by the reader.
//
// foliate renders sections in an `<iframe sandbox="allow-same-origin allow-scripts">`, so anything
// that survives here runs with the app's origin. Unsanitized content is never returned.

import { EPUB_LABELS } from '../../../constants/labels';

export const BOOK_CSP =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline' blob:; font-src blob: data:; media-src blob: data:";

const XHTML_NS = 'http://www.w3.org/1999/xhtml';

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

/** Attributes that load a resource: external URLs are dropped from them on every element. */
const RESOURCE_ATTRIBUTES: ReadonlySet<string> = new Set(['src', 'srcset', 'poster', 'background']);

/** SVG animation elements that can rewrite an `href` into `javascript:` at runtime. */
const ANIMATION_ELEMENTS: ReadonlySet<string> = new Set(['set', 'animate']);

// Leading whitespace and C0 control characters are ignored by URL parsers; tab, LF and CR are
// stripped from anywhere in the value (so `java\nscript:` is `javascript:`).
// eslint-disable-next-line no-control-regex
const URL_LEADING_JUNK = /^[\u0000-\u0020]+/;
// eslint-disable-next-line no-control-regex
const URL_INNER_JUNK = /[\t\n\r\u0000]/g;
const EXTERNAL_URL = /^(?:https?:|\/\/|javascript:)/i;
const SCRIPT_URL = /^javascript:/i;
// A srcset candidate starts the value or follows a comma.
const EXTERNAL_SRCSET_CANDIDATE = /(?:^|,)\s*(?:https?:|\/\/|javascript:)/i;

// Backslashes count as slashes for URL parsers (`\\host` is protocol-relative).
function normalizeUrl(value: string): string {
  return value.replace(URL_INNER_JUNK, '').replace(URL_LEADING_JUNK, '').replace(/\\/g, '/');
}

function isExternalUrl(value: string): boolean {
  return EXTERNAL_URL.test(normalizeUrl(value));
}

function isScriptUrl(value: string): boolean {
  return SCRIPT_URL.test(normalizeUrl(value));
}

function isExternalSrcset(value: string): boolean {
  const normalized = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\t\n\r\f\u0000]/g, ' ')
    .replace(/\\/g, '/');
  return EXTERNAL_SRCSET_CANDIDATE.test(normalized);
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
    } else if (name === 'srcset') {
      remove = isExternalSrcset(attr.value);
    } else if (RESOURCE_ATTRIBUTES.has(name)) {
      remove = isExternalUrl(attr.value);
    } else if (name === 'href') {
      // `<a href>` keeps http(s) and `//` links (the reader asks before opening them);
      // anything else (`<link>`, SVG `<image>`/`<use>`/`<a>`, `<area>`...) may not point out.
      remove = isAnchor ? isScriptUrl(attr.value) : isExternalUrl(attr.value);
    }

    if (remove) element.removeAttributeNode(attr);
  }
}

/**
 * Sanitizes one XHTML / HTML / SVG document of the book.
 *
 * SVG: a standalone SVG has no `<head>`, and a CSP `<meta>` does nothing there, so no CSP is
 * inserted; every removal still applies (`<script>`, `on*`, external `href` / `xlink:href`, ...).
 * The documents rendered in the iframe are XHTML/HTML, which do get the CSP.
 */
export function sanitizeBookDocument(text: string, type: string): string {
  const doc = parse(text, type);
  if (!doc) return safeUnavailablePage();

  if (type !== SVG_TYPE && !insertCsp(doc)) return safeUnavailablePage();

  for (const element of Array.from(doc.getElementsByTagName('*'))) {
    if (isRemovedElement(element)) {
      element.remove();
    } else {
      sanitizeAttributes(element);
    }
  }

  if (type === HTML_TYPE) return '<!DOCTYPE html>' + doc.documentElement.outerHTML;
  return new XMLSerializer().serializeToString(doc);
}

// `@import` + (`url(...)` or a string) + optional media list, through `;` (or the end of the rule
// block / the text for a missing semicolon). Quoted parts may contain `;`.
const CSS_IMPORT =
  /@import(?![\w-])(?:\s*url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|\s*"[^"]*"|\s*'[^']*')?[^;{}]*(?:;|(?=\})|$)/gi;
const CSS_EXTERNAL_URL =
  /url\(\s*(?:"\s*(?:https?:|\/\/)[^"]*"|'\s*(?:https?:|\/\/)[^']*'|(?:https?:|\/\/)[^)]*)\s*\)/gi;

/**
 * Removes `@import` rules and turns `url(...)` values that point to `http:`, `https:` or `//`
 * into `none`. Local, `blob:` and `data:` URLs stay. (The CSP blocks them anyway; this keeps the
 * console clean.)
 */
export function sanitizeBookCss(text: string): string {
  return text.replace(CSS_IMPORT, '').replace(CSS_EXTERNAL_URL, 'none');
}
