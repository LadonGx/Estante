import { useEffect, useRef, useState } from 'react';
import {
  getDocument,
  PasswordException,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { WorkFile } from '@estante/shared';
import { getFileStore } from '../../../data/file-store';
import { ensurePdfWorker, FileRangeTransport } from '../../import/pdf';
import type { PdfPageSize } from './types';

/** Same-origin engine assets copied by the `pdfjsAssets` Vite plugin (never a remote URL). */
export const PDF_ASSET_URLS = {
  cMapUrl: `${import.meta.env.BASE_URL}assets/pdfjs/cmaps/`,
  standardFontDataUrl: `${import.meta.env.BASE_URL}assets/pdfjs/standard_fonts/`,
  wasmUrl: `${import.meta.env.BASE_URL}assets/pdfjs/wasm/`,
} as const;

export type PdfDocumentState =
  | { status: 'loading' }
  | { status: 'missing' | 'password' | 'corrupt' }
  | {
      status: 'ready';
      pdf: PDFDocumentProxy;
      numPages: number;
      /** `requestedPageNumber` clamped to 1..numPages (null/invalid → 1). */
      initialPageNumber: number;
      /** Scale-1 size of the initial page (the only page loaded before `ready`). */
      initialPageSize: PdfPageSize;
      /** Memoized `pdf.getPage(n)`: one call per page number for the document's lifetime. */
      getPage(pageNumber: number): Promise<PDFPageProxy>;
    };

type SettledState = Exclude<PdfDocumentState, { status: 'loading' }>;

const LOADING: PdfDocumentState = { status: 'loading' };

function isNotFoundError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'NotFoundError';
}

function isPasswordError(error: unknown): boolean {
  if (error instanceof PasswordException) return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: unknown }).name === 'PasswordException'
  );
}

function clampInitialPage(requested: number | null, numPages: number): number {
  if (requested === null || !Number.isFinite(requested)) return 1;
  return Math.min(Math.max(Math.trunc(requested), 1), numPages);
}

/**
 * Opens `file` for reading: `FileStore.get` → worker → `getDocument` over a range transport.
 * Only the initial page is fetched before `ready`; every other page is loaded on demand through
 * the memoized `getPage`. Unmount (or a changed file) cleans loaded pages, then destroys the task.
 */
export function usePdfDocument(
  file: WorkFile,
  requestedPageNumber: number | null,
): PdfDocumentState {
  const fileId = file.id;
  const { storageKey, sizeBytes } = file;
  const [tagged, setTagged] = useState<{ fileId: string; state: SettledState } | null>(null);

  // The saved page only matters while opening; later progress updates must not reopen the file.
  const requestedRef = useRef(requestedPageNumber);
  useEffect(() => {
    requestedRef.current = requestedPageNumber;
  }, [requestedPageNumber]);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: PDFDocumentLoadingTask | null = null;
    const loadedPages = new Set<PDFPageProxy>();

    const publish = (state: SettledState): void => {
      if (!cancelled) setTagged({ fileId, state });
    };

    async function open(): Promise<void> {
      let blob: File;
      try {
        blob = await getFileStore().get(storageKey);
      } catch (error) {
        publish({ status: isNotFoundError(error) ? 'missing' : 'corrupt' });
        return;
      }
      if (cancelled) return;
      // A write cut in the middle: the file counts as missing, so it can be imported again.
      if (blob.size < sizeBytes) {
        publish({ status: 'missing' });
        return;
      }

      try {
        ensurePdfWorker();
        const task = getDocument({
          range: new FileRangeTransport(blob),
          disableRange: false,
          disableStream: true,
          disableAutoFetch: true,
          disableWorkerRendering: true,
          ...PDF_ASSET_URLS,
          cMapPacked: true,
          enableXfa: false,
        });
        loadingTask = task;
        const pdf = await task.promise;
        if (cancelled) return;

        const { numPages } = pdf;
        if (!(numPages >= 1)) {
          publish({ status: 'corrupt' });
          return;
        }

        const pages = new Map<number, Promise<PDFPageProxy>>();
        const getPage = (pageNumber: number): Promise<PDFPageProxy> => {
          let promise = pages.get(pageNumber);
          if (!promise) {
            promise = pdf.getPage(pageNumber).then(
              (page) => {
                if (!cancelled) loadedPages.add(page);
                return page;
              },
              (error: unknown) => {
                // A failure is not cached: the page can be requested again when it remounts.
                pages.delete(pageNumber);
                throw error;
              },
            );
            pages.set(pageNumber, promise);
          }
          return promise;
        };

        const initialPageNumber = clampInitialPage(requestedRef.current, numPages);
        const initialPage = await getPage(initialPageNumber);
        if (cancelled) return;
        const viewport = initialPage.getViewport({ scale: 1 });

        publish({
          status: 'ready',
          pdf,
          numPages,
          initialPageNumber,
          initialPageSize: { width: viewport.width, height: viewport.height },
          getPage,
        });
      } catch (error) {
        publish({ status: isPasswordError(error) ? 'password' : 'corrupt' });
      }
    }

    void open();

    return () => {
      cancelled = true;
      for (const page of loadedPages) page.cleanup();
      loadedPages.clear();
      // Also aborts the range transport; harmless when the document is still loading.
      void loadingTask?.destroy().catch(() => undefined);
      loadingTask = null;
    };
  }, [fileId, storageKey, sizeBytes]);

  // A state produced for another file is never shown: it is "loading" until the new one settles.
  return tagged !== null && tagged.fileId === fileId ? tagged.state : LOADING;
}
