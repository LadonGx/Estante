import { coverKey, fileKey, type FileStore } from '../../data/file-store/file-store';
import { convertCbrToCbz, type RarExtractor } from './cbr';
import { readCbz } from './cbz';
import { makeThumbnail } from './cover';
import { detectFormat } from './detect';
import { sha256OfBlob } from './hash';
import {
  IMPORT_ERROR_MESSAGES,
  type ComicInfo,
  type ImportErrorReason,
  type ImportFormat,
  type ImportWorkerRequest,
  type ImportWorkerResponse,
  type InspectRequest,
  type StoreRequest,
  type WorkerImportState,
} from './messages';
import { ImportAdapterError } from './types';

export interface ImportWorkerHandlerDeps {
  fileStore: FileStore;
  post: (message: ImportWorkerResponse) => void;
  /** RAR reader; defaults to libarchive.js. Tests pass a fake or a spy. */
  extractor?: RarExtractor;
  /** Cover maker for cbz/cbr first pages; defaults to `makeThumbnail` (null outside browsers). */
  makeThumbnail?: (source: Blob) => Promise<Blob | null>;
}

type StoredFormat = 'cbz' | 'epub' | 'pdf';

class UnsupportedFormatError extends Error {
  constructor() {
    super(IMPORT_ERROR_MESSAGES.unsupported);
    this.name = 'UnsupportedFormatError';
  }
}

function hasName(error: unknown, name: string): boolean {
  return typeof error === 'object' && error !== null && 'name' in error && error.name === name;
}

function classify(error: unknown): ImportErrorReason {
  if (error instanceof ImportAdapterError) return error.reason;
  if (error instanceof UnsupportedFormatError) return 'unsupported';
  if (hasName(error, 'QuotaExceededError')) return 'quota';
  return 'unknown';
}

function storedFormatOf(format: ImportFormat): StoredFormat {
  return format === 'cbr' ? 'cbz' : format;
}

/**
 * All the import worker logic, free of `Worker` globals so it runs in Node tests. Never throws:
 * every failure posts exactly one `error` message.
 */
export function createImportWorkerHandler(
  deps: ImportWorkerHandlerDeps,
): (message: ImportWorkerRequest) => Promise<void> {
  const { fileStore, post } = deps;
  const thumbnail = deps.makeThumbnail ?? makeThumbnail;
  /** `sourceSha256` per `fileId`, remembered between `inspect` and `store`. */
  const sourceHashes = new Map<string, string>();

  function progress(fileId: string, state: WorkerImportState, percent?: number): void {
    post(
      percent === undefined
        ? { type: 'progress', fileId, state }
        : { type: 'progress', fileId, state, percent },
    );
  }

  async function inspect({ fileId, file }: InspectRequest): Promise<void> {
    // Files are processed one at a time: only the latest inspected file can reach `store`, so
    // hashes of duplicates and failed files never pile up.
    sourceHashes.clear();
    progress(fileId, 'reading', 0);
    const format = await detectFormat(file);
    if (format === null) throw new UnsupportedFormatError();

    let lastPercent = 0;
    const sourceSha256 = await sha256OfBlob(file, (fraction) => {
      const percent = Math.round(fraction * 100);
      if (percent === lastPercent) return;
      lastPercent = percent;
      progress(fileId, 'reading', percent);
    });
    sourceHashes.set(fileId, sourceSha256);
    post({ type: 'inspected', fileId, format, sourceSha256 });
  }

  /** Best-effort cleanup: delete errors are ignored. */
  async function rollback(keys: readonly string[]): Promise<void> {
    for (const key of keys) {
      await fileStore.delete(key).catch(() => undefined);
    }
  }

  /**
   * Whether a usable cover is stored. An empty one is what an interrupted write leaves behind, so it
   * counts as missing. Only a confirmed absence does: any other lookup error is thrown.
   */
  async function hasStoredCover(key: string): Promise<boolean> {
    try {
      return (await fileStore.get(key)).size > 0;
    } catch (error) {
      if (hasName(error, 'NotFoundError')) return false;
      throw error;
    }
  }

  async function store(request: StoreRequest): Promise<void> {
    const { fileId, workFileId, file, format } = request;
    const storedFormat = storedFormatOf(format);

    let blob: Blob = file;
    if (format === 'cbr') {
      progress(fileId, 'converting');
      blob = await convertCbrToCbz(file, { extractor: deps.extractor });
    }

    progress(fileId, 'extracting');
    let cover: Blob | null = request.cover;
    let pageCount: number | null = null;
    let comicInfo: ComicInfo | null = null;
    if (storedFormat === 'cbz') {
      const content = await readCbz(blob);
      pageCount = content.pageCount;
      comicInfo = content.comicInfo;
      cover = content.firstPage ? await thumbnail(content.firstPage) : null;
    }

    const sha256 =
      format === 'cbr'
        ? await sha256OfBlob(blob)
        : (sourceHashes.get(fileId) ?? (await sha256OfBlob(file)));

    progress(fileId, 'saving');
    const storageKey = fileKey(workFileId, storedFormat);
    const coverStoreKey = coverKey(workFileId);
    // A re-import may find a cover in place. It is never written over: a failed `put` removes it.
    const hasCover = cover !== null && (await hasStoredCover(coverStoreKey));
    // Only what this call started to write is rolled back.
    const started: string[] = [];
    try {
      started.push(storageKey);
      await fileStore.put(storageKey, blob);
      if (cover && !hasCover) {
        started.push(coverStoreKey);
        await fileStore.put(coverStoreKey, cover);
      }
    } catch (error) {
      await rollback(started);
      throw error;
    }

    sourceHashes.delete(fileId);
    post({
      type: 'stored',
      fileId,
      storageKey,
      coverKey: cover ? coverStoreKey : null,
      sha256,
      sizeBytes: blob.size,
      pageCount,
      comicInfo,
    });
  }

  return async (message) => {
    try {
      if (message.type === 'inspect') await inspect(message);
      else await store(message);
    } catch (error) {
      const reason = classify(error);
      post({
        type: 'error',
        fileId: message.fileId,
        reason,
        message: IMPORT_ERROR_MESSAGES[reason],
      });
    }
  };
}
