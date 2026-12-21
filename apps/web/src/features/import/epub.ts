import {
  BlobReader,
  BlobWriter,
  configure,
  TextWriter,
  ZipReader,
  type Entry,
} from '@zip.js/zip.js';
import {
  EPUB,
  type FoliateAuthorEntry,
  type FoliateCollectionEntry,
  type FoliateLanguageMap,
  type FoliateLoader,
} from '../../vendor/foliate-js/epub.js';
import { makeThumbnail } from './cover';
import { IMPORT_ERROR_MESSAGES } from './messages';
import { ImportAdapterError, type BookMetadata } from './types';

const CONTAINER_NS = 'urn:oasis:names:tc:opendocument:xmlns:container';
const OPF_NS = 'http://www.idpf.org/2007/opf';
const OPF_MEDIA_TYPE = 'application/oebps-package+xml';

let zipConfigured = false;

function ensureZipConfigured(): void {
  if (zipConfigured) return;
  configure({ useWebWorkers: false });
  zipConfigured = true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractLocalizedText(value: FoliateLanguageMap | unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (isRecord(value)) {
    for (const entry of Object.values(value)) {
      if (typeof entry === 'string') {
        const trimmed = entry.trim();
        if (trimmed.length > 0) {
          return trimmed;
        }
      }
    }
  }
  return null;
}

function extractAuthors(raw: FoliateAuthorEntry | FoliateAuthorEntry[] | undefined): string[] {
  if (raw === undefined) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const authors: string[] = [];

  for (const item of list) {
    let name: string | null = null;
    if (typeof item === 'string') {
      name = extractLocalizedText(item);
    } else if (isRecord(item)) {
      // foliate's `tidy()` unwraps `{ name: X }` to `X`, which can be a language map
      name = 'name' in item ? extractLocalizedText(item.name) : extractLocalizedText(item);
    }
    if (name !== null) {
      authors.push(name);
    }
  }

  return authors;
}

function stripHtmlToPlainText(raw: string | undefined): string | null {
  if (!raw) return null;
  // Insert spaces at block/line-break boundaries so adjacent paragraphs do not glue together.
  const spaced = raw.replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6]|blockquote)>/gi, ' ');
  const doc = new DOMParser().parseFromString(spaced, 'text/html');
  const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length > 0 ? text : null;
}

function parseSeriesIndex(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractSeriesFromFoliate(
  raw: FoliateCollectionEntry | FoliateCollectionEntry[] | null | undefined,
): { series: string | null; seriesIndex: number | null } {
  if (raw === null || raw === undefined) {
    return { series: null, seriesIndex: null };
  }
  const items = Array.isArray(raw) ? raw : [raw];
  for (const item of items) {
    if (typeof item === 'string') {
      const name = extractLocalizedText(item);
      if (name !== null) {
        return { series: name, seriesIndex: null };
      }
      continue;
    }
    if (isRecord(item)) {
      const name = extractLocalizedText(item.name);
      if (name !== null) {
        return { series: name, seriesIndex: parseSeriesIndex(item.position) };
      }
    }
  }
  return { series: null, seriesIndex: null };
}

function getElementsByTag(doc: Document, ns: string, localName: string): Element[] {
  const byNs = Array.from(doc.getElementsByTagNameNS(ns, localName));
  if (byNs.length > 0) return byNs;
  return Array.from(doc.getElementsByTagName(localName));
}

function parseXml(xml: string): Document | null {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return null;
  return doc;
}

/**
 * Workaround for a known operator-precedence bug in vendored `foliate-js/epub.js` (~line 278):
 * `belongsTo.series?.map(makeCollection) ?? legacyMeta?.['calibre:series'] ? { ... } : null`
 * evaluates the ternary over the EPUB 3 array and returns `{ name: undefined, position: NaN }`.
 * When foliate gives no series name, we read the OPF `belongs-to-collection` metadata directly.
 */
async function readEpub3SeriesFallback(
  loader: FoliateLoader,
): Promise<{ series: string | null; seriesIndex: number | null }> {
  const containerXml = await loader.loadText('META-INF/container.xml');
  if (!containerXml) return { series: null, seriesIndex: null };

  const containerDoc = parseXml(containerXml);
  if (!containerDoc) return { series: null, seriesIndex: null };

  const rootfile = getElementsByTag(containerDoc, CONTAINER_NS, 'rootfile').find(
    (el) => el.getAttribute('media-type') === OPF_MEDIA_TYPE,
  );
  const opfPath = rootfile?.getAttribute('full-path');
  if (!opfPath) return { series: null, seriesIndex: null };

  const opfXml = await loader.loadText(opfPath);
  if (!opfXml) return { series: null, seriesIndex: null };

  const opfDoc = parseXml(opfXml);
  if (!opfDoc) return { series: null, seriesIndex: null };

  const metas = getElementsByTag(opfDoc, OPF_NS, 'meta');
  const refinements = new Map<string, Element[]>();

  for (const meta of metas) {
    const refines = meta.getAttribute('refines')?.trim();
    if (!refines) continue;
    const list = refinements.get(refines);
    if (list) {
      list.push(meta);
    } else {
      refinements.set(refines, [meta]);
    }
  }

  interface CollectionCandidate {
    name: string;
    collectionType: string | null;
    position: number | null;
  }

  const candidates: CollectionCandidate[] = [];
  for (const meta of metas) {
    if (meta.getAttribute('property')?.trim() !== 'belongs-to-collection') continue;
    const name = (meta.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (name.length === 0) continue;

    const id = meta.getAttribute('id')?.trim();
    const refinedBy = id ? (refinements.get(`#${id}`) ?? []) : [];

    let collectionType: string | null = null;
    let position: number | null = null;

    for (const ref of refinedBy) {
      const prop = ref.getAttribute('property')?.trim();
      const text = (ref.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (prop === 'collection-type' && text.length > 0) {
        collectionType = text.toLowerCase();
      } else if (prop === 'group-position' && position === null) {
        position = parseSeriesIndex(text);
      }
    }

    candidates.push({ name, collectionType, position });
  }

  const chosen = candidates.find((c) => c.collectionType === 'series') ?? candidates[0];
  if (!chosen) return { series: null, seriesIndex: null };

  return { series: chosen.name, seriesIndex: chosen.position };
}

export async function createZipLoader(file: File): Promise<{
  loader: FoliateLoader;
  reader: ZipReader<Blob>;
}> {
  ensureZipConfigured();
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const entries = await reader.getEntries();
    const map = new Map<string, Entry>(entries.map((entry) => [entry.filename, entry]));

    const loadText: FoliateLoader['loadText'] = (name) => {
      const entry = map.get(name);
      if (!entry || entry.directory) return null;
      return entry.getData(new TextWriter());
    };

    const loadBlob: FoliateLoader['loadBlob'] = (name, type) => {
      const entry = map.get(name);
      if (!entry || entry.directory) return null;
      return entry.getData(new BlobWriter(type));
    };

    const getSize: FoliateLoader['getSize'] = (name) => map.get(name)?.uncompressedSize ?? 0;

    return { loader: { loadText, loadBlob, getSize }, reader };
  } catch (error) {
    await reader.close().catch(() => undefined);
    throw error;
  }
}

/**
 * Reads EPUB metadata and cover thumbnail on the main thread via foliate-js over a random-access
 * zip.js reader (only `container.xml`, OPF and the cover entry are read).
 */
export async function readEpub(file: File): Promise<BookMetadata> {
  if (file.size === 0) {
    throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
  }

  let reader: ZipReader<Blob> | undefined;
  let book: EPUB | undefined;

  try {
    const zip = await createZipLoader(file);
    reader = zip.reader;

    book = await new EPUB(zip.loader).init();
    const metadata = book.metadata;

    const title = extractLocalizedText(metadata?.title);
    const authors = extractAuthors(metadata?.author);
    const description = stripHtmlToPlainText(metadata?.description);

    let { series, seriesIndex } = extractSeriesFromFoliate(metadata?.belongsTo?.series);
    if (series === null) {
      ({ series, seriesIndex } = await readEpub3SeriesFallback(zip.loader));
    }

    let coverBlob: Blob | null = null;
    try {
      coverBlob = await book.getCover();
    } catch {
      coverBlob = null;
    }

    const cover = coverBlob && coverBlob.size > 0 ? await makeThumbnail(coverBlob) : null;

    return {
      title,
      authors,
      description,
      series,
      seriesIndex,
      pageCount: null,
      cover,
    };
  } catch (error) {
    if (error instanceof ImportAdapterError) {
      throw error;
    }
    throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
  } finally {
    book?.destroy();
    if (reader) {
      await reader.close().catch(() => undefined);
    }
  }
}
