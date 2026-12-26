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

/** Minimal safe page for sections that cannot be shown. Same CSP, no book content at all. */
export function safeUnavailablePage(): string {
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

// --- CSS ---
//
// Regexes cannot sanitize CSS: the browser decodes escapes in at-keywords and function names
// (`@\69mport`, `u\72l(`), skips comments between tokens (`@import/**/"…"`), and so on. So the
// text is tokenized following CSS Syntax Level 3 §4, decisions are taken on the decoded token
// names and values, and the output is rebuilt from slices of the original text: anything that is
// not touched stays byte-identical.

type CssTokenType =
  | 'whitespace'
  | 'comment'
  | 'ident'
  | 'function'
  | 'at-keyword'
  | 'hash'
  | 'string'
  | 'bad-string'
  | 'url'
  | 'bad-url'
  | 'number'
  | 'delim'
  | 'cdo'
  | 'cdc'
  | '('
  | ')'
  | '['
  | ']'
  | '{'
  | '}'
  | ';'
  | ','
  | ':';

/** `value` is the decoded name (ident, function, at-keyword, hash), string or url. */
export interface CssToken {
  type: CssTokenType;
  start: number;
  end: number;
  value: string;
}

const HEX_DIGIT = /[0-9a-f]/i;
const ASCII_UPPER = /[A-Z]/g;

function asciiLower(text: string): string {
  return text.replace(ASCII_UPPER, (letter) => letter.toLowerCase());
}

function isCssNewline(char: string): boolean {
  return char === '\n' || char === '\r' || char === '\f';
}

function isCssWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || isCssNewline(char);
}

function isCssDigit(char: string): boolean {
  return char >= '0' && char <= '9' && char.length === 1;
}

function isCssIdentStart(char: string): boolean {
  if (char === '') return false;
  return /[A-Za-z_]/.test(char) || char.charCodeAt(0) >= 0x80 || char === '\0';
}

function isCssIdentChar(char: string): boolean {
  return isCssIdentStart(char) || isCssDigit(char) || char === '-';
}

function isCssNonPrintable(char: string): boolean {
  const code = char.charCodeAt(0);
  return (
    (code <= 0x08 && char !== '') ||
    code === 0x0b ||
    (code >= 0x0e && code <= 0x1f) ||
    code === 0x7f
  );
}

/** Exported for tests. Tokens cover the whole text, in order, with no gaps. */
export function tokenizeCss(css: string): CssToken[] {
  const tokens: CssToken[] = [];
  const length = css.length;
  let pos = 0;

  // '' stands for EOF.
  const at = (index: number): string => (index < length ? css.charAt(index) : '');

  const validEscape = (index: number): boolean =>
    at(index) === '\\' && !isCssNewline(at(index + 1));

  const wouldStartIdent = (index: number): boolean => {
    const first = at(index);
    if (first === '-') {
      const second = at(index + 1);
      return isCssIdentStart(second) || second === '-' || validEscape(index + 1);
    }
    if (isCssIdentStart(first)) return true;
    return first === '\\' && validEscape(index);
  };

  const wouldStartNumber = (index: number): boolean => {
    const first = at(index);
    if (first === '+' || first === '-') {
      return isCssDigit(at(index + 1)) || (at(index + 1) === '.' && isCssDigit(at(index + 2)));
    }
    if (first === '.') return isCssDigit(at(index + 1));
    return isCssDigit(first);
  };

  // `pos` is just after the backslash.
  const consumeEscape = (): string => {
    const char = at(pos);
    if (char === '') return '\ufffd';
    if (HEX_DIGIT.test(char)) {
      let hex = '';
      while (hex.length < 6 && HEX_DIGIT.test(at(pos))) {
        hex += at(pos);
        pos += 1;
      }
      if (at(pos) === '\r' && at(pos + 1) === '\n') pos += 2;
      else if (isCssWhitespace(at(pos))) pos += 1;
      const code = parseInt(hex, 16);
      const invalid = code === 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff);
      return invalid ? '\ufffd' : String.fromCodePoint(code);
    }
    pos += 1;
    return char;
  };

  const consumeName = (): string => {
    let name = '';
    for (;;) {
      const char = at(pos);
      if (isCssIdentChar(char)) {
        name += char;
        pos += 1;
      } else if (validEscape(pos)) {
        pos += 1;
        name += consumeEscape();
      } else {
        return name;
      }
    }
  };

  const consumeNumber = (): void => {
    if (at(pos) === '+' || at(pos) === '-') pos += 1;
    while (isCssDigit(at(pos))) pos += 1;
    if (at(pos) === '.' && isCssDigit(at(pos + 1))) {
      pos += 1;
      while (isCssDigit(at(pos))) pos += 1;
    }
    const exponent = at(pos);
    if (exponent === 'e' || exponent === 'E') {
      const next = at(pos + 1);
      if (isCssDigit(next) || ((next === '+' || next === '-') && isCssDigit(at(pos + 2)))) {
        pos += 2;
        while (isCssDigit(at(pos))) pos += 1;
      }
    }
  };

  // `pos` is on the opening quote.
  const consumeString = (): { value: string; bad: boolean } => {
    const quote = at(pos);
    pos += 1;
    let value = '';
    for (;;) {
      const char = at(pos);
      if (char === '') return { value, bad: false };
      if (char === quote) {
        pos += 1;
        return { value, bad: false };
      }
      if (isCssNewline(char)) return { value, bad: true };
      if (char === '\\') {
        const next = at(pos + 1);
        if (next === '') {
          pos += 1;
        } else if (isCssNewline(next)) {
          pos += next === '\r' && at(pos + 2) === '\n' ? 3 : 2;
        } else {
          pos += 1;
          value += consumeEscape();
        }
      } else {
        value += char;
        pos += 1;
      }
    }
  };

  const consumeBadUrlRemnants = (): void => {
    for (;;) {
      const char = at(pos);
      if (char === ')') {
        pos += 1;
        return;
      }
      if (char === '') return;
      if (validEscape(pos)) {
        pos += 1;
        consumeEscape();
      } else {
        pos += 1;
      }
    }
  };

  // `pos` is after `url(` and its leading whitespace.
  const consumeUrl = (): { value: string; bad: boolean } => {
    let value = '';
    for (;;) {
      const char = at(pos);
      if (char === ')') {
        pos += 1;
        return { value, bad: false };
      }
      if (char === '') return { value, bad: false };
      if (isCssWhitespace(char)) {
        while (isCssWhitespace(at(pos))) pos += 1;
        if (at(pos) === ')') {
          pos += 1;
          return { value, bad: false };
        }
        if (at(pos) === '') return { value, bad: false };
        consumeBadUrlRemnants();
        return { value, bad: true };
      }
      if (char === '"' || char === "'" || char === '(' || isCssNonPrintable(char)) {
        consumeBadUrlRemnants();
        return { value, bad: true };
      }
      if (char === '\\') {
        if (!validEscape(pos)) {
          consumeBadUrlRemnants();
          return { value, bad: true };
        }
        pos += 1;
        value += consumeEscape();
      } else {
        value += char;
        pos += 1;
      }
    }
  };

  const push = (type: CssTokenType, start: number, value = ''): void => {
    tokens.push({ type, start, end: pos, value });
  };

  const consumeIdentLike = (start: number): void => {
    const name = consumeName();
    if (asciiLower(name) === 'url' && at(pos) === '(') {
      pos += 1;
      while (isCssWhitespace(at(pos)) && isCssWhitespace(at(pos + 1))) pos += 1;
      const first = at(pos);
      const second = at(pos + 1);
      const quoted = first === '"' || first === "'";
      if (quoted || (isCssWhitespace(first) && (second === '"' || second === "'"))) {
        push('function', start, name);
        return;
      }
      while (isCssWhitespace(at(pos))) pos += 1;
      const url = consumeUrl();
      push(url.bad ? 'bad-url' : 'url', start, url.value);
    } else if (at(pos) === '(') {
      pos += 1;
      push('function', start, name);
    } else {
      push('ident', start, name);
    }
  };

  const SINGLE_CHAR_TOKENS = '()[]{};,:';

  while (pos < length) {
    const start = pos;
    const char = at(pos);

    if (char === '/' && at(pos + 1) === '*') {
      const close = css.indexOf('*/', pos + 2);
      pos = close === -1 ? length : close + 2;
      push('comment', start);
    } else if (isCssWhitespace(char)) {
      while (isCssWhitespace(at(pos))) pos += 1;
      push('whitespace', start);
    } else if (char === '"' || char === "'") {
      const string = consumeString();
      push(string.bad ? 'bad-string' : 'string', start, string.value);
    } else if (char === '#') {
      pos += 1;
      if (isCssIdentChar(at(pos)) || validEscape(pos)) {
        push('hash', start, consumeName());
      } else {
        push('delim', start);
      }
    } else if (SINGLE_CHAR_TOKENS.includes(char)) {
      pos += 1;
      push(char as CssTokenType, start);
    } else if (
      isCssDigit(char) ||
      ((char === '+' || char === '-' || char === '.') && wouldStartNumber(pos))
    ) {
      consumeNumber();
      if (wouldStartIdent(pos)) consumeName();
      else if (at(pos) === '%') pos += 1;
      push('number', start);
    } else if (char === '-' && css.startsWith('-->', pos)) {
      pos += 3;
      push('cdc', start);
    } else if (char === '<' && css.startsWith('<!--', pos)) {
      pos += 4;
      push('cdo', start);
    } else if (char === '@') {
      pos += 1;
      if (wouldStartIdent(pos)) push('at-keyword', start, consumeName());
      else push('delim', start);
    } else if (
      isCssIdentStart(char) ||
      (char === '-' && wouldStartIdent(pos)) ||
      validEscape(pos)
    ) {
      consumeIdentLike(start);
    } else {
      pos += 1;
      push('delim', start);
    }
  }
  return tokens;
}

/** Index of the token that closes the block opened at `index` (`tokens.length` if unclosed). */
function findCssClose(tokens: readonly CssToken[], index: number): number {
  const closers: string[] = [];
  for (let i = index; i < tokens.length; i += 1) {
    const type = tokens[i]?.type;
    if (type === 'function' || type === '(') closers.push(')');
    else if (type === '[') closers.push(']');
    else if (type === '{') closers.push('}');
    else if (type === closers[closers.length - 1]) {
      closers.pop();
      if (closers.length === 0) return i;
    }
  }
  return tokens.length;
}

/** Index of the first token after the at-rule that starts at `index` (`;` or `{}` block). */
function cssAtRuleEnd(tokens: readonly CssToken[], index: number): number {
  let i = index + 1;
  while (i < tokens.length) {
    const type = tokens[i]?.type;
    if (type === ';') return i + 1;
    if (type === '{') return findCssClose(tokens, i) + 1;
    if (type === '}') return i; // closes the enclosing block: not part of this rule
    if (type === 'function' || type === '(' || type === '[') i = findCssClose(tokens, i) + 1;
    else i += 1;
  }
  return i;
}

function isExternalCssUrl(decoded: string): boolean {
  return /^(?:https?:|\/\/)/i.test(normalizeUrl(decoded));
}

function hasExternalCssReference(tokens: readonly CssToken[], from: number, to: number): boolean {
  for (let i = from; i < to; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (token.type === 'bad-url') return true;
    if ((token.type === 'string' || token.type === 'url') && isExternalCssUrl(token.value)) {
      return true;
    }
  }
  return false;
}

/** Functions whose strings are fetched: `url("…")`, `src("…")`, `image-set(…)`. */
const CSS_FETCHING_FUNCTIONS: ReadonlySet<string> = new Set([
  'url',
  'src',
  'image-set',
  '-webkit-image-set',
]);

function processCss(css: string, removeImports: boolean): string {
  const tokens = tokenizeCss(css);
  let out = '';
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (!token) break;

    if (removeImports && token.type === 'at-keyword' && asciiLower(token.value) === 'import') {
      i = cssAtRuleEnd(tokens, i);
    } else if (token.type === 'at-keyword' && asciiLower(token.value) === 'namespace') {
      // The namespace of `@namespace svg url(http://www.w3.org/2000/svg)` is a name, not a fetch.
      const end = cssAtRuleEnd(tokens, i);
      out += css.slice(token.start, tokens[end]?.start ?? css.length);
      i = end;
    } else if (
      token.type === 'bad-url' ||
      (token.type === 'url' && isExternalCssUrl(token.value))
    ) {
      out += 'none';
      i += 1;
    } else if (token.type === 'function' && CSS_FETCHING_FUNCTIONS.has(asciiLower(token.value))) {
      const close = findCssClose(tokens, i);
      if (hasExternalCssReference(tokens, i + 1, close)) {
        out += 'none';
        i = close + 1;
      } else {
        out += css.slice(token.start, token.end);
        i += 1;
      }
    } else {
      out += css.slice(token.start, token.end);
      i += 1;
    }
  }
  return out;
}

/** Remote `url()` / `src()` / `image-set()` only: attribute values are not style sheets. */
function replaceExternalCssUrls(css: string): string {
  return css.includes('(') ? processCss(css, false) : css;
}

/**
 * Removes `@import` rules and turns `url(...)`, `src("…")` and `image-set(…)` values that point to
 * `http:`, `https:` or `//` into `none`, whatever the escapes, comments, tabs or newlines used to
 * hide them (decisions are taken on decoded CSS tokens). Local, `blob:` and `data:` URLs and all
 * other CSS stay byte-identical. (The CSP blocks remote loads anyway in XHTML/HTML; an SVG
 * document has no CSP, so there this is the only barrier.)
 */
export function sanitizeBookCss(text: string): string {
  return processCss(text, true);
}
