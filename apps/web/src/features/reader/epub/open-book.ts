import type {
  EPUB,
  FoliateTransformDataDetail,
  FoliateTransformLoadDetail,
} from '../../../vendor/foliate-js/epub.js';
import type { View } from '../../../vendor/foliate-js/view.js';
import { sanitizeBookCss, sanitizeBookDocument } from './sanitize';

const XHTML_TYPE = 'application/xhtml+xml';
const HTML_TYPE = 'text/html';
const SVG_TYPE = 'image/svg+xml';
const CSS_TYPE = 'text/css';

// Loose on purpose (not anchored): any spelling that mentions a script language is refused.
const SCRIPT_TYPE = /\/(x-)?(javascript|ecmascript|jscript|livescript)/;

/** A well-formed `type/subtype` made of RFC 2045 token characters only. */
const MIME_ESSENCE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/;

/** Passive types besides `image/*` (but SVG), `font/*`, `audio/*` and `video/*`. */
const PASSIVE_ESSENCES: ReadonlySet<string> = new Set([
  'text/plain',
  'application/octet-stream',
  'application/font-woff',
  'application/font-woff2',
  'application/font-sfnt',
  'application/vnd.ms-opentype',
  'application/x-font-ttf',
  'application/x-font-otf',
  'application/x-font-truetype',
  'application/x-font-opentype',
]);
const PASSIVE_KINDS: ReadonlySet<string> = new Set(['image', 'font', 'audio', 'video']);

/**
 * `type` without parameters, surrounding spaces and case: browsers compare MIME types
 * case-insensitively, foliate (`epub.js` `MIME`) compares them exactly, so the two disagree on
 * `Text/XML` or `application/xhtml+xml; charset=utf-8`. Other whitespace is kept, so a type with
 * a tab or a control character does not look well-formed.
 */
function mimeEssence(type: unknown): string {
  if (typeof type !== 'string') return '';
  // `new Blob([data], { type })` turns a type with any character outside U+0020-U+007E (parameters
  // included) into "", which the browser then sniffs: such a type is not trusted as anything.
  if (/[^\u0020-\u007e]/.test(type)) return '';
  return (type.split(';')[0] ?? '').replace(/^ +| +$/g, '').toLowerCase();
}

function isPassiveType(essence: string): boolean {
  if (!MIME_ESSENCE.test(essence) || essence === SVG_TYPE) return false;
  const [kind = ''] = essence.split('/');
  return PASSIVE_KINDS.has(kind) || PASSIVE_ESSENCES.has(essence);
}

type Handling =
  | { kind: 'document'; parseAs: string; type: string }
  | { kind: 'css' }
  | { kind: 'passive'; type: string };

/**
 * What the `data` hook does with a resource. An allowlist: only a well-formed passive type
 * (images, fonts, audio, video, plain text, octet-stream) is left alone. Everything else is
 * treated as a document and sanitized, because `new Blob([data], { type })` turns an invalid type
 * into `""` and the browser then sniffs the blob (`unknown/unknown`, `*` / `*`, `application/unknown`
 * and the like are sniffed as HTML too), which would run script without our CSP.
 */
function handlingOf(essence: string): Handling {
  if (essence === XHTML_TYPE || essence === HTML_TYPE || essence === SVG_TYPE) {
    return { kind: 'document', parseAs: essence, type: essence };
  }
  if (essence === CSS_TYPE) return { kind: 'css' };
  if (isPassiveType(essence)) return { kind: 'passive', type: essence };
  // Not an XHTML root, or not a document at all: `sanitizeBookDocument` answers with its safe page.
  return { kind: 'document', parseAs: XHTML_TYPE, type: XHTML_TYPE };
}

function isScriptType(type: unknown): boolean {
  if (typeof type !== 'string') return false;
  const lower = type.toLowerCase();
  return SCRIPT_TYPE.test(lower) || mimeEssence(lower) === 'module';
}

export interface OpenedEpub {
  book: EPUB;
  /** `book.destroy()` and the zip reader's `close()`; safe to call more than once. */
  close(): Promise<void>;
}

async function textOf(data: unknown): Promise<string> {
  if (typeof data === 'string') return data;
  if (data instanceof Blob) return data.text();
  throw new TypeError('Unexpected book resource data');
}

/**
 * Wires foliate's official rewrite hook (`book.transformTarget`, spec 08 › Security) so that book
 * content never runs code nor touches the network:
 * - `load`: script items of the manifest are never loaded;
 * - `data`: documents (XHTML, HTML, SVG) and CSS go through the sanitizer before foliate turns
 *   them into a `blob:` URL. `detail.data` may be a string, a blob or a promise of either; a
 *   rejection is kept (foliate handles it).
 * It has to be installed before `view.open(book)`, so no section is ever loaded unsanitized.
 */
export function installBookSecurity(book: Pick<EPUB, 'transformTarget'>): void {
  const target = book.transformTarget;

  target.addEventListener('load', (event) => {
    const detail = (event as CustomEvent<FoliateTransformLoadDetail>).detail;
    // foliate's own script check (`MIME.JS`) is case-sensitive: `Application/JavaScript` passes it.
    if (detail.isScript || isScriptType(detail.type)) detail.allow = false;
  });

  target.addEventListener('data', (event) => {
    const detail = (event as CustomEvent<FoliateTransformDataDetail>).detail;
    const handling = handlingOf(mimeEssence(detail.type));
    if (handling.kind === 'document') {
      const { parseAs } = handling;
      detail.data = Promise.resolve(detail.data)
        .then(textOf)
        .then((text) => sanitizeBookDocument(text, parseAs));
      // The blob is created with this type: never a variant the browser renders differently.
      detail.type = handling.type;
    } else if (handling.kind === 'css') {
      detail.data = Promise.resolve(detail.data)
        .then(textOf)
        .then((text) => sanitizeBookCss(text));
      detail.type = CSS_TYPE;
    } else {
      // Canonical, so the blob never gets a type the browser reads differently from us.
      detail.type = handling.type;
    }
  });
}

/**
 * Opens an EPUB blob for reading: zip loader of the import → `new EPUB(loader).init()`, with the
 * security hooks installed. Never `makeBook()` (it builds a second zip reader that nobody closes).
 * The zip is closed again when `init()` fails or the book has no sections.
 */
export async function openEpub(blob: Blob): Promise<OpenedEpub> {
  // Loaded on demand, like the import does: the EPUB engine stays out of the main bundle.
  const [{ createZipLoader }, { EPUB: EpubBook }] = await Promise.all([
    import('../../import/epub'),
    import('../../../vendor/foliate-js/epub.js'),
  ]);
  const { loader, reader } = await createZipLoader(new File([blob], 'book.epub'));
  const closeZip = (): Promise<void> => reader.close().catch(() => undefined);

  let book: EPUB;
  try {
    book = await new EpubBook(loader).init();
  } catch (error) {
    await closeZip();
    throw error;
  }
  installBookSecurity(book);
  if (book.sections.length === 0) {
    book.destroy();
    await closeZip();
    throw new Error('The EPUB has no sections');
  }

  let closing: Promise<void> | null = null;
  return {
    book,
    close() {
      closing ??= (async () => {
        try {
          book.destroy();
        } finally {
          await closeZip();
        }
      })();
      return closing;
    },
  };
}

/** The `<foliate-view>` element, created once its module is loaded (the seam tests mock). */
export async function createBookView(): Promise<View> {
  const { View: ViewElement } = await import('../../../vendor/foliate-js/view.js');
  const element = document.createElement('foliate-view');
  if (!(element instanceof ViewElement)) throw new Error('foliate-view is not registered');
  return element;
}
