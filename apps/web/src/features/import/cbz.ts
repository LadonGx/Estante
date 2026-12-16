import { BlobReader, BlobWriter, TextWriter, ZipReader, type FileEntry } from '@zip.js/zip.js';

import { isPageEntry, parseComicInfo, sortPageNames } from './comic-info';
import { IMPORT_ERROR_MESSAGES, type ComicInfo } from './messages';
import { ImportAdapterError } from './types';

export interface CbzContent {
  pageCount: number;
  comicInfo: ComicInfo | null;
  /** Bytes of the first page in natural order, or `null` when there are no pages or it is unreadable. */
  firstPage: Blob | null;
}

const COMIC_INFO_FILE = 'comicinfo.xml';

const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

function baseName(path: string): string {
  const segments = path.split(/[\\/]/);
  return segments[segments.length - 1] ?? '';
}

function mimeOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return IMAGE_MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? '';
}

function isUsable(path: string): boolean {
  return !path.split(/[\\/]/).some((segment) => segment === '__MACOSX' || segment.startsWith('.'));
}

/** `ComicInfo.xml` at any depth (case-insensitive); the shallowest one wins, the root first. */
function findComicInfoEntry(entries: readonly FileEntry[]): FileEntry | null {
  let best: FileEntry | null = null;
  let bestDepth = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    if (!isUsable(entry.filename) || baseName(entry.filename).toLowerCase() !== COMIC_INFO_FILE) {
      continue;
    }
    const depth = entry.filename.split(/[\\/]/).length;
    if (depth < bestDepth) {
      best = entry;
      bestDepth = depth;
    }
  }
  return best;
}

async function readComicInfo(entry: FileEntry | null): Promise<ComicInfo | null> {
  if (!entry) return null;
  try {
    return parseComicInfo(await entry.getData(new TextWriter()));
  } catch {
    return null;
  }
}

async function readFirstPage(entry: FileEntry | undefined): Promise<Blob | null> {
  if (!entry) return null;
  try {
    return await entry.getData(new BlobWriter(mimeOf(entry.filename)));
  } catch {
    return null;
  }
}

/**
 * Reads a cbz with random access (`BlobReader`): the central directory, `ComicInfo.xml` and the
 * data of the first page only. Throws `ImportAdapterError('corrupt')` when the directory is
 * unreadable and `ImportAdapterError('encrypted')` when a page or `ComicInfo.xml` is password protected.
 */
export async function readCbz(file: Blob): Promise<CbzContent> {
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    let entries: FileEntry[];
    try {
      entries = (await reader.getEntries()).filter((entry): entry is FileEntry => !entry.directory);
    } catch {
      throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
    }

    const byName = new Map<string, FileEntry>();
    for (const entry of entries) {
      if (isPageEntry(entry.filename) && !byName.has(entry.filename)) {
        byName.set(entry.filename, entry);
      }
    }
    const comicInfoEntry = findComicInfoEntry(entries);
    const needsPassword = [...byName.values(), ...(comicInfoEntry ? [comicInfoEntry] : [])].some(
      (entry) => entry.encrypted,
    );
    if (needsPassword) {
      throw new ImportAdapterError('encrypted', IMPORT_ERROR_MESSAGES.encrypted);
    }
    const pageNames = sortPageNames([...byName.keys()]);
    const firstName = pageNames[0];

    return {
      pageCount: pageNames.length,
      comicInfo: await readComicInfo(comicInfoEntry),
      firstPage: await readFirstPage(firstName === undefined ? undefined : byName.get(firstName)),
    };
  } finally {
    await reader.close().catch(() => undefined);
  }
}
