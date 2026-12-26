import { useEffect, useState } from 'react';
import { BlobReader, BlobWriter, ZipReader, type Entry, type FileEntry } from '@zip.js/zip.js';
import type { WorkFile } from '@estante/shared';
import { getFileStore } from '../../../data/file-store';
import { isPageEntry, sortPageNames } from '../../import/comic-info';
import type { CbzDocument, PageSource } from './types';

/** Extractions allowed at once across one source; the others wait in a queue (spec 07). */
export const MAX_CONCURRENT_EXTRACTIONS = 3;

// Same extension → MIME table as `features/import/cbz.ts` (not exported there).
const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
};

function mimeOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return IMAGE_MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? '';
}

export function createAbortError(): DOMException {
  return new DOMException('The page extraction was aborted.', 'AbortError');
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/**
 * The pages of a zip, exactly as `features/import/cbz.ts` builds them: directories dropped,
 * `isPageEntry` kept, the **first** entry wins on a duplicate name, then `sortPageNames`.
 * Saved `pageIndex` values depend on this order matching the import.
 */
export function buildPageList(entries: readonly Entry[]): FileEntry[] {
  const byName = new Map<string, FileEntry>();
  for (const entry of entries) {
    if (entry.directory) continue;
    if (isPageEntry(entry.filename) && !byName.has(entry.filename)) {
      byName.set(entry.filename, entry);
    }
  }
  const pages: FileEntry[] = [];
  for (const name of sortPageNames([...byName.keys()])) {
    const entry = byName.get(name);
    if (entry) pages.push(entry);
  }
  return pages;
}

interface QueuedTask {
  start(): void;
  cancel(): void;
}

/** Runs tasks with at most `limit` in flight; a task aborted while queued never starts. */
export function createExtractionLimiter(
  limit: number,
): <T>(task: () => Promise<T>, signal: AbortSignal) => Promise<T> {
  let running = 0;
  const waiting: QueuedTask[] = [];

  function startNext(): void {
    while (running < limit) {
      const next = waiting.shift();
      if (!next) return;
      next.start();
    }
  }

  return function run<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) return Promise.reject(createAbortError());

    return new Promise<T>((resolve, reject) => {
      const queued: QueuedTask = {
        start() {
          signal.removeEventListener('abort', onAbort);
          running += 1;
          let promise: Promise<T>;
          try {
            promise = task();
          } catch (error) {
            promise = Promise.reject(error instanceof Error ? error : new Error(String(error)));
          }
          // The slot is released (and the next task started) before the caller hears back.
          promise
            .finally(() => {
              running -= 1;
              startNext();
            })
            .then(resolve, reject);
        },
        cancel() {
          reject(createAbortError());
        },
      };

      function onAbort(): void {
        const index = waiting.indexOf(queued);
        if (index < 0) return;
        waiting.splice(index, 1);
        queued.cancel();
      }

      signal.addEventListener('abort', onAbort, { once: true });
      waiting.push(queued);
      startNext();
    });
  };
}

/** What a page source needs from a zip entry (a `FileEntry` satisfies it). */
export interface PageEntry {
  filename: string;
  getData(writer: BlobWriter, options?: { signal?: AbortSignal }): Promise<Blob>;
}

/** The pages as a `PageSource`: at most `MAX_CONCURRENT_EXTRACTIONS` extractions at once. */
export function createPageSource(pages: readonly PageEntry[]): PageSource {
  const run = createExtractionLimiter(MAX_CONCURRENT_EXTRACTIONS);
  return {
    total: pages.length,
    load(pageIndex, signal) {
      const entry = pages[pageIndex];
      if (!entry) return Promise.reject(new RangeError(`No page ${pageIndex}`));
      return run(async () => {
        try {
          const blob = await entry.getData(new BlobWriter(mimeOf(entry.filename)), { signal });
          if (signal.aborted) throw createAbortError();
          return blob;
        } catch (error) {
          if (signal.aborted) throw createAbortError();
          throw error;
        }
      }, signal);
    },
  };
}

type Settled = Pick<CbzDocument, 'status' | 'total' | 'source'>;

interface TaggedState extends Settled {
  /** The storage key this state was produced for. */
  storageKey: string;
}

const LOADING: Settled = { status: 'loading', total: 0, source: null };

function isNotFoundError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

/**
 * Opens a `.cbz` for reading: `FileStore.get` → `ZipReader` (kept open while mounted, closed on
 * unmount or when the file changes) → the import's page list. Pages are read through `source.load`.
 */
export function useCbzDocument(file: WorkFile): CbzDocument {
  const { storageKey, sizeBytes } = file;
  const [state, setState] = useState<TaggedState | null>(null);

  useEffect(() => {
    let cancelled = false;
    let reader: ZipReader<Blob> | null = null;

    const closeReader = (zip: ZipReader<Blob>): void => {
      void zip.close().catch(() => undefined);
    };
    const publish = (settled: Settled): void => {
      if (!cancelled) setState({ storageKey, ...settled });
    };

    async function open(): Promise<void> {
      let blob: Blob;
      try {
        blob = await getFileStore().get(storageKey);
      } catch (error) {
        publish({ status: isNotFoundError(error) ? 'missing' : 'corrupt', total: 0, source: null });
        return;
      }
      if (cancelled) return;
      // A write cut in the middle: the file counts as missing, so it can be imported again.
      if (blob.size < sizeBytes) {
        publish({ status: 'missing', total: 0, source: null });
        return;
      }

      const zip = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
      let entries: Entry[];
      try {
        entries = await zip.getEntries();
      } catch {
        closeReader(zip);
        publish({ status: 'corrupt', total: 0, source: null });
        return;
      }
      if (cancelled) {
        // Abandoned while opening (StrictMode remount, fast file change): nobody will close it.
        closeReader(zip);
        return;
      }

      const pages = buildPageList(entries);
      if (pages.length === 0) {
        closeReader(zip);
        publish({ status: 'empty', total: 0, source: null });
        return;
      }
      // The import rejects password-protected pages; a blob that has them cannot be read either.
      if (pages.some((entry) => entry.encrypted)) {
        closeReader(zip);
        publish({ status: 'corrupt', total: 0, source: null });
        return;
      }
      reader = zip;
      publish({ status: 'ready', total: pages.length, source: createPageSource(pages) });
    }

    void open();

    return () => {
      cancelled = true;
      if (reader) closeReader(reader);
      reader = null;
    };
  }, [storageKey, sizeBytes]);

  // A state produced for another file is never shown: it is "loading" until the new one settles.
  const current = state && state.storageKey === storageKey ? state : LOADING;
  return { status: current.status, total: current.total, source: current.source };
}
