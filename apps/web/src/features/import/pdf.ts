import {
  getDocument,
  GlobalWorkerOptions,
  PasswordException,
  PDFDataRangeTransport,
  VerbosityLevel,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
  type PDFPageProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { makeThumbnail, THUMBNAIL_WIDTH } from './cover';
import { IMPORT_ERROR_MESSAGES } from './messages';
import { ImportAdapterError, type BookMetadata } from './types';

const MAX_RENDER_SCALE = 4;

let workerConfigured = false;

export function ensurePdfWorker(): void {
  if (workerConfigured) return;
  if (!GlobalWorkerOptions.workerSrc) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  workerConfigured = true;
}

/**
 * Serves byte ranges directly from a local `File` via `file.slice(begin, end)`,
 * avoiding copying the full PDF buffer into main-thread memory.
 */
export class FileRangeTransport extends PDFDataRangeTransport {
  private readonly file: File;
  private aborted = false;

  constructor(file: File) {
    super(file.size, null, true);
    this.file = file;
  }

  override requestDataRange(begin: number, end: number): void {
    if (this.aborted) return;
    void this.file
      .slice(begin, end)
      .arrayBuffer()
      .then((buffer) => {
        if (!this.aborted) {
          this.onDataRange(begin, new Uint8Array(buffer));
        }
      })
      .catch(() => {
        if (!this.aborted) {
          this.onDataRange(begin, new Uint8Array(0));
        }
      });
  }

  override abort(): void {
    this.aborted = true;
  }
}

function readInfoString(info: unknown, key: string): string | null {
  if (typeof info !== 'object' || info === null || !(key in info)) {
    return null;
  }
  const value = (info as Record<string, unknown>)[key];
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isPasswordError(error: unknown): boolean {
  if (error instanceof PasswordException) {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'name' in error) {
    return (error as { name: unknown }).name === 'PasswordException';
  }
  return false;
}

async function renderFirstPageThumbnail(pdf: PDFDocumentProxy): Promise<Blob | null> {
  if (pdf.numPages < 1 || typeof document === 'undefined') {
    return null;
  }

  let page: PDFPageProxy | undefined;
  const canvas = document.createElement('canvas');
  try {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      return null;
    }

    page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    if (baseViewport.width <= 0 || baseViewport.height <= 0) {
      return null;
    }

    const scale = Math.min(THUMBNAIL_WIDTH / baseViewport.width, MAX_RENDER_SCALE);
    const viewport = page.getViewport({ scale });
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));

    const renderTask = page.render({ canvas, viewport });
    await renderTask.promise;

    return await makeThumbnail(canvas);
  } catch {
    return null;
  } finally {
    page?.cleanup();
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Reads PDF page count, metadata (title/author) and page-1 cover thumbnail on the main thread
 * while PDF.js parses the document in its own worker. Always destroys the loading task afterwards.
 */
export async function readPdf(file: File): Promise<BookMetadata> {
  if (file.size === 0) {
    throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
  }

  ensurePdfWorker();

  let loadingTask: PDFDocumentLoadingTask | undefined;

  try {
    loadingTask = getDocument({
      range: new FileRangeTransport(file),
      disableRange: false,
      disableStream: true,
      disableAutoFetch: true,
      verbosity: VerbosityLevel.ERRORS,
    });

    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages;

    let title: string | null = null;
    let authors: string[] = [];
    try {
      const metadata = await pdf.getMetadata();
      title = readInfoString(metadata.info, 'Title');
      const author = readInfoString(metadata.info, 'Author');
      authors = author !== null ? [author] : [];
    } catch {
      title = null;
      authors = [];
    }

    const cover = await renderFirstPageThumbnail(pdf);

    return {
      title,
      authors,
      description: null,
      series: null,
      seriesIndex: null,
      pageCount,
      cover,
    };
  } catch (error) {
    if (error instanceof ImportAdapterError) {
      throw error;
    }
    if (isPasswordError(error)) {
      throw new ImportAdapterError('encrypted', IMPORT_ERROR_MESSAGES.encrypted);
    }
    throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
  } finally {
    if (loadingTask) {
      await loadingTask.destroy().catch(() => undefined);
    }
  }
}
