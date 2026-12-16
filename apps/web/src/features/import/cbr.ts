import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { naturalCompare } from '@estante/shared';

import { isPageEntry } from './comic-info';
import { IMPORT_ERROR_MESSAGES } from './messages';
import { ImportAdapterError } from './types';

/** One file inside a RAR archive. `name` is the full path with `/` separators. */
export interface RarEntry {
  name: string;
  data: Blob;
}

/** An opened RAR archive. `close` must always be called. */
export interface RarArchive {
  /** `null` when it cannot be determined. */
  hasEncryptedData(): Promise<boolean | null>;
  /** Every file entry (directories are not listed). */
  extractAll(): Promise<RarEntry[]>;
  close(): Promise<void>;
}

/** The only door to libarchive.js: tests and the queue's tests pass a fake or a spy here. */
export interface RarExtractor {
  open(file: File): Promise<RarArchive>;
}

export interface ConvertCbrDeps {
  extractor?: RarExtractor;
}

// Structural subset of libarchive.js, so the real module and a Node build both fit.
interface LibarchiveReader {
  hasEncryptedData(): Promise<boolean | null>;
  extractFiles(): Promise<unknown>;
  close(): Promise<void>;
}

export interface LibarchiveApi {
  open(file: File): Promise<LibarchiveReader>;
}

/** Walks the nested `{ dir: { 'a.jpg': File } }` object `extractFiles()` returns. */
function flattenFiles(tree: unknown, prefix = ''): RarEntry[] {
  if (typeof tree !== 'object' || tree === null) return [];
  const entries: RarEntry[] = [];
  for (const [key, value] of Object.entries(tree)) {
    if (value instanceof Blob) {
      entries.push({ name: `${prefix}${key}`, data: value });
    } else {
      entries.push(...flattenFiles(value, `${prefix}${key}/`));
    }
  }
  return entries;
}

/** Adapts libarchive.js (or its Node build) to `RarExtractor`. */
export function createLibarchiveExtractor(archive: LibarchiveApi): RarExtractor {
  return {
    async open(file) {
      const reader = await archive.open(file);
      return {
        hasEncryptedData: () => reader.hasEncryptedData(),
        extractAll: async () => flattenFiles(await reader.extractFiles()),
        close: () => reader.close(),
      };
    },
  };
}

let libarchiveReady: Promise<LibarchiveApi> | null = null;

/** Loads libarchive.js once; its own worker is spawned per `Archive.open`. */
function loadLibarchive(): Promise<LibarchiveApi> {
  libarchiveReady ??= (async () => {
    const [{ Archive }, { default: workerUrl }] = await Promise.all([
      import('libarchive.js'),
      import('libarchive.js/dist/worker-bundle.js?url'),
    ]);
    Archive.init({ workerUrl });
    return Archive;
  })();
  return libarchiveReady;
}

/** Default extractor: libarchive.js in the browser (needs `Worker`). */
export const libarchiveExtractor: RarExtractor = {
  async open(file) {
    return createLibarchiveExtractor(await loadLibarchive()).open(file);
  },
};

/** libarchive reports a missing passphrase only through the message of the error it throws. */
const ENCRYPTION_ERROR = /passphrase|password|encrypt/i;

function toAdapterError(error: unknown): ImportAdapterError {
  if (error instanceof ImportAdapterError) return error;
  const message = error instanceof Error ? error.message : '';
  return ENCRYPTION_ERROR.test(message)
    ? new ImportAdapterError('encrypted', IMPORT_ERROR_MESSAGES.encrypted)
    : new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
}

/** Reads a RAR5 variable-length integer; `null` when the bytes end first. */
function readVint(bytes: Uint8Array, start: number): { value: number; next: number } | null {
  let value = 0;
  let multiplier = 1;
  for (let index = start; index < bytes.length && index < start + 8; index += 1) {
    const byte = bytes[index] ?? 0;
    value += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return { value, next: index + 1 };
    multiplier *= 128;
  }
  return null;
}

const RAR5_HEADER_ENCRYPTION = 4;
const RAR5_FILE_HEADER = 2;
const RAR5_EXTRA_FILE_ENCRYPTION = 1;
const RAR5_FLAG_EXTRA_AREA = 0x01;
const RAR5_FLAG_DATA_AREA = 0x02;

/** RAR5: the archive has an encryption header, or its first file header carries an encryption record. */
function isEncryptedRar5(bytes: Uint8Array): boolean {
  let offset = 8; // signature
  for (;;) {
    // CRC32 (4), header size, then the header: type, flags, [extra size], [data size], ...
    const size = readVint(bytes, offset + 4);
    const type = size ? readVint(bytes, size.next) : null;
    const flags = type ? readVint(bytes, type.next) : null;
    if (!size || !type || !flags) return false;
    if (type.value === RAR5_HEADER_ENCRYPTION) return true;

    let cursor = flags.next;
    let extraSize = 0;
    let dataSize = 0;
    if (flags.value & RAR5_FLAG_EXTRA_AREA) {
      const extra = readVint(bytes, cursor);
      if (!extra) return false;
      extraSize = extra.value;
      cursor = extra.next;
    }
    if (flags.value & RAR5_FLAG_DATA_AREA) {
      const data = readVint(bytes, cursor);
      if (!data) return false;
      dataSize = data.value;
    }

    const headerEnd = size.next + size.value;
    if (type.value === RAR5_FILE_HEADER) {
      // Any inconsistency in a (possibly corrupt) header returns false: libarchive decides.
      if (extraSize > size.value || headerEnd > bytes.length) return false;
      // The extra area is the tail of the header: records of (size, type, data).
      let record = headerEnd - extraSize;
      if (record < cursor) return false;
      while (record < headerEnd) {
        const recordSize = readVint(bytes, record);
        const recordType = recordSize ? readVint(bytes, recordSize.next) : null;
        if (!recordSize || !recordType) return false;
        if (recordType.value === RAR5_EXTRA_FILE_ENCRYPTION) return true;
        const next = recordSize.next + recordSize.value;
        if (next <= record || next > headerEnd) return false;
        record = next;
      }
      return false; // only the first file is checked
    }
    offset = headerEnd + dataSize;
  }
}

/** RAR4: the main header carries the password flag (0x0080) when the headers are encrypted. */
function isEncryptedRar4(bytes: Uint8Array): boolean {
  const flags = (bytes[10] ?? 0) | ((bytes[11] ?? 0) << 8);
  return bytes[9] === 0x73 && (flags & 0x0080) !== 0;
}

/**
 * Whether a RAR (first bytes of the file) is password protected. libarchive cannot read those and
 * fails with unrelated messages, so they are recognised up front from the headers.
 */
export function isEncryptedRar(head: Uint8Array): boolean {
  const isRar5 = head[6] === 0x01 && head[7] === 0x00;
  return isRar5 ? isEncryptedRar5(head) : isEncryptedRar4(head);
}

async function readRar(extractor: RarExtractor, file: Blob): Promise<RarEntry[]> {
  let archive: RarArchive | undefined;
  try {
    const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
    if (isEncryptedRar(head)) {
      throw new ImportAdapterError('encrypted', IMPORT_ERROR_MESSAGES.encrypted);
    }
    const source = file instanceof File ? file : new File([file], 'archive.cbr');
    archive = await extractor.open(source);
    if ((await archive.hasEncryptedData()) === true) {
      throw new ImportAdapterError('encrypted', IMPORT_ERROR_MESSAGES.encrypted);
    }
    const entries = await archive.extractAll();
    // libarchive "opens" garbage as an empty archive.
    if (entries.length === 0) {
      throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
    }
    return entries;
  } catch (error) {
    throw toAdapterError(error);
  } finally {
    await archive?.close().catch(() => undefined);
  }
}

/** Image entries first, in natural order; everything else (e.g. `ComicInfo.xml`) after them. */
function orderEntries(entries: readonly RarEntry[]): RarEntry[] {
  const seen = new Set<string>();
  const pages: RarEntry[] = [];
  const others: RarEntry[] = [];
  for (const entry of entries) {
    if (seen.has(entry.name)) continue;
    seen.add(entry.name);
    (isPageEntry(entry.name) ? pages : others).push(entry);
  }
  pages.sort((a, b) => naturalCompare(a.name, b.name));
  return [...pages, ...others];
}

/**
 * Converts a `.cbr` into a `.cbz`: every entry is extracted and re-packed with STORE (`level: 0`,
 * no recompression). Throws `ImportAdapterError` with reason `encrypted` or `corrupt`.
 */
export async function convertCbrToCbz(file: Blob, deps: ConvertCbrDeps = {}): Promise<Blob> {
  const entries = orderEntries(await readRar(deps.extractor ?? libarchiveExtractor, file));

  const writer = new ZipWriter(new BlobWriter('application/vnd.comicbook+zip'), {
    level: 0,
    useWebWorkers: false,
    keepOrder: true,
  });
  try {
    for (const entry of entries) {
      await writer.add(entry.name, new BlobReader(entry.data), {
        level: 0,
        useWebWorkers: false,
      });
    }
    return await writer.close();
  } catch (error) {
    await writer.close().catch(() => undefined);
    throw error;
  }
}
