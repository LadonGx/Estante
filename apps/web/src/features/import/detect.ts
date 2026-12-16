import { BlobReader, TextWriter, ZipReader } from '@zip.js/zip.js';

import { IMPORT_ERROR_MESSAGES, type ImportFormat } from './messages';
import { ImportAdapterError } from './types';

const EPUB_MIMETYPE = 'application/epub+zip';

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte);
}

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // PK\x03\x04
const RAR_MAGIC = [0x52, 0x61, 0x72, 0x21]; // Rar!
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46]; // %PDF

/** `epub` when the archive has a `mimetype` entry equal to `application/epub+zip`, else `cbz`. */
async function detectZipFormat(file: Blob): Promise<'epub' | 'cbz'> {
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const entries = await reader.getEntries();
    const mimetype = entries.find((entry) => !entry.directory && entry.filename === 'mimetype');
    if (!mimetype || mimetype.directory) return 'cbz';
    const content = await mimetype.getData(new TextWriter());
    return content.trim() === EPUB_MIMETYPE ? 'epub' : 'cbz';
  } catch {
    throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
  } finally {
    await reader.close().catch(() => undefined);
  }
}

/**
 * Detects the format by magic bytes, never by the file name or extension. `null` means unsupported.
 * Throws `ImportAdapterError('corrupt')` for a ZIP whose central directory cannot be read.
 */
export async function detectFormat(file: Blob): Promise<ImportFormat | null> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (startsWith(head, ZIP_MAGIC)) return detectZipFormat(file);
  if (startsWith(head, RAR_MAGIC)) return 'cbr';
  if (startsWith(head, PDF_MAGIC)) return 'pdf';
  return null;
}
