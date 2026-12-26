import { act, renderHook, waitFor } from '@testing-library/react';
import type { WorkFile } from '@estante/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFileStore, type FileStore } from '../../../data/file-store';
import { MemoryFileStore } from '../../../data/file-store/memory-file-store';

const mocks = vi.hoisted(() => {
  class PasswordException extends Error {
    constructor(message: string) {
      super(message);
      this.name = 'PasswordException';
    }
  }
  class FileRangeTransport {
    constructor(readonly file: File) {}
  }
  return {
    PasswordException,
    FileRangeTransport,
    getDocument: vi.fn(),
    ensurePdfWorker: vi.fn(),
  };
});

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  getDocument: mocks.getDocument,
  PasswordException: mocks.PasswordException,
}));
vi.mock('../../import/pdf', () => ({
  ensurePdfWorker: mocks.ensurePdfWorker,
  FileRangeTransport: mocks.FileRangeTransport,
}));

import { PDF_ASSET_URLS, usePdfDocument } from './open-document';

const STORAGE_KEY = 'files/01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a6b.pdf';

function makeFile(id: string, storageKey = STORAGE_KEY): WorkFile {
  return {
    id,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    deletedAt: null,
    ownerId: null,
    workId: '01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a6c',
    fileName: 'book.pdf',
    format: 'pdf',
    originalFormat: 'pdf',
    // The size of the stored blob below: a smaller one counts as missing.
    sizeBytes: 8,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey,
    coverKey: null,
    label: 'Livro',
    title: null,
    number: null,
    volume: null,
    sortIndex: 0,
    pageCount: null,
    importedAt: '2026-01-01T00:00:00Z',
  };
}

const FILE_A = makeFile('01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a01');
const FILE_B = makeFile(
  '01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a02',
  'files/01937a2b-7c4d-7e8f-9a0b-1c2d3e4f5a02.pdf',
);

let order: string[];
let store: MemoryFileStore;

interface MockPage {
  pageNumber: number;
  getViewport: ReturnType<typeof vi.fn>;
  cleanup: ReturnType<typeof vi.fn>;
}

function makePage(pageNumber: number): MockPage {
  return {
    pageNumber,
    getViewport: vi.fn(({ scale }: { scale: number }) => ({
      width: 612 * scale,
      height: 792 * scale,
    })),
    cleanup: vi.fn(() => {
      order.push(`cleanup:${pageNumber}`);
    }),
  };
}

function makePdf(numPages: number) {
  const pages = new Map<number, MockPage>();
  return {
    numPages,
    pages,
    getPage: vi.fn(async (pageNumber: number) => {
      const page = makePage(pageNumber);
      pages.set(pageNumber, page);
      return page;
    }),
  };
}

function mockOpen(pdf: ReturnType<typeof makePdf> | Error) {
  const task = {
    promise: pdf instanceof Error ? Promise.reject(pdf) : Promise.resolve(pdf),
    destroy: vi.fn(async () => {
      order.push('destroy');
    }),
  };
  // A rejected promise nobody awaits yet must not trip the unhandled-rejection detector.
  task.promise.catch(() => undefined);
  mocks.getDocument.mockReturnValueOnce(task);
  return task;
}

beforeEach(() => {
  order = [];
  mocks.getDocument.mockReset();
  mocks.ensurePdfWorker.mockReset();
  store = new MemoryFileStore();
  setFileStore(store);
});

afterEach(() => {
  setFileStore(null);
});

async function seed(key = STORAGE_KEY): Promise<void> {
  await store.put(key, new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
}

describe('PDF_ASSET_URLS', () => {
  it('points at the three same-origin asset folders, each with a trailing slash', () => {
    expect(PDF_ASSET_URLS.cMapUrl).toMatch(/assets\/pdfjs\/cmaps\/$/);
    expect(PDF_ASSET_URLS.standardFontDataUrl).toMatch(/assets\/pdfjs\/standard_fonts\/$/);
    expect(PDF_ASSET_URLS.wasmUrl).toMatch(/assets\/pdfjs\/wasm\/$/);
    for (const url of Object.values(PDF_ASSET_URLS)) expect(url.startsWith('/')).toBe(true);
  });
});

describe('usePdfDocument', () => {
  it('reports a blob smaller than the recorded size as missing, without opening it', async () => {
    await seed();
    const truncated = { ...FILE_A, sizeBytes: FILE_A.sizeBytes + 1 };

    const view = renderHook(() => usePdfDocument(truncated, null));

    await waitFor(() => expect(view.result.current.status).toBe('missing'));
    expect(mocks.getDocument).not.toHaveBeenCalled();
  });

  it('opens with the exact getDocument parameters (range transport, flags, local assets)', async () => {
    await seed();
    mockOpen(makePdf(3));

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));

    expect(mocks.ensurePdfWorker).toHaveBeenCalledTimes(1);
    expect(mocks.getDocument).toHaveBeenCalledTimes(1);
    const params = mocks.getDocument.mock.calls[0]![0] as Record<string, unknown>;
    expect(params).toEqual({
      range: expect.any(mocks.FileRangeTransport),
      disableRange: false,
      disableStream: true,
      disableAutoFetch: true,
      disableWorkerRendering: true,
      cMapUrl: PDF_ASSET_URLS.cMapUrl,
      cMapPacked: true,
      standardFontDataUrl: PDF_ASSET_URLS.standardFontDataUrl,
      wasmUrl: PDF_ASSET_URLS.wasmUrl,
      enableXfa: false,
    });
    expect(params).not.toHaveProperty('url');
    expect(params).not.toHaveProperty('data');
    const transport = params.range as InstanceType<typeof mocks.FileRangeTransport>;
    expect(transport.file).toBeInstanceOf(File);
    expect(store.calls).toEqual([
      { method: 'put', key: STORAGE_KEY },
      { method: 'get', key: STORAGE_KEY },
    ]);
  });

  it('fetches only the initial page of a 300-page document (page 1 by default)', async () => {
    await seed();
    const pdf = makePdf(300);
    mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));

    expect(pdf.getPage).toHaveBeenCalledTimes(1);
    expect(pdf.getPage).toHaveBeenCalledWith(1);
    expect(view.result.current).toMatchObject({
      status: 'ready',
      numPages: 300,
      initialPageNumber: 1,
      initialPageSize: { width: 612, height: 792 },
    });
    expect(pdf.pages.get(1)!.getViewport).toHaveBeenCalledWith({ scale: 1 });
  });

  it('loads the restored page only', async () => {
    await seed();
    const pdf = makePdf(300);
    mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, 150));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));

    expect(pdf.getPage).toHaveBeenCalledTimes(1);
    expect(pdf.getPage).toHaveBeenCalledWith(150);
    expect(view.result.current).toMatchObject({ initialPageNumber: 150 });
  });

  it.each([
    [999, 300],
    [0, 1],
    [-4, 1],
    [Number.NaN, 1],
    [null, 1],
    [12.9, 12],
  ])('clamps the requested page %s to %s', async (requested, expected) => {
    await seed();
    const pdf = makePdf(300);
    mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, requested));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));

    expect(pdf.getPage).toHaveBeenCalledTimes(1);
    expect(pdf.getPage).toHaveBeenCalledWith(expected);
    expect(view.result.current).toMatchObject({ initialPageNumber: expected });
  });

  it('does not reopen the document when the requested page changes later', async () => {
    await seed();
    mockOpen(makePdf(10));

    const view = renderHook(({ page }) => usePdfDocument(FILE_A, page), {
      initialProps: { page: 3 as number | null },
    });
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    view.rerender({ page: 7 });

    expect(mocks.getDocument).toHaveBeenCalledTimes(1);
    expect(view.result.current).toMatchObject({ initialPageNumber: 3 });
  });

  it('memoizes getPage: one pdf.getPage call per page number', async () => {
    await seed();
    const pdf = makePdf(300);
    mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    if (view.result.current.status !== 'ready') throw new Error('not ready');
    const { getPage } = view.result.current;

    const [first, again, other] = await Promise.all([getPage(1), getPage(1), getPage(42)]);

    expect(first).toBe(again);
    expect(other).not.toBe(first);
    expect(pdf.getPage.mock.calls.map(([n]) => n)).toEqual([1, 42]);
    expect(await getPage(42)).toBe(other);
    expect(pdf.getPage).toHaveBeenCalledTimes(2);
  });

  it('does not cache a rejected getPage: the page can load again', async () => {
    await seed();
    const pdf = makePdf(300);
    mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    if (view.result.current.status !== 'ready') throw new Error('not ready');
    const { getPage } = view.result.current;

    pdf.getPage.mockRejectedValueOnce(new Error('network hiccup'));
    await expect(getPage(7)).rejects.toThrow('network hiccup');

    const page = await getPage(7);
    expect(page).toMatchObject({ pageNumber: 7 });
    expect(pdf.getPage.mock.calls.filter(([n]) => n === 7)).toHaveLength(2);
    // Once loaded it is memoized again.
    expect(await getPage(7)).toBe(page);
    expect(pdf.getPage.mock.calls.filter(([n]) => n === 7)).toHaveLength(2);
  });

  it('cleans every loaded page, then destroys the loading task, on unmount', async () => {
    await seed();
    const pdf = makePdf(300);
    const task = mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    if (view.result.current.status !== 'ready') throw new Error('not ready');
    await view.result.current.getPage(5);

    view.unmount();

    expect(order).toEqual(['cleanup:1', 'cleanup:5', 'destroy']);
    expect(task.destroy).toHaveBeenCalledTimes(1);
  });

  it('destroys the task when unmounted while the document is still loading', async () => {
    await seed();
    let resolveDocument: (pdf: ReturnType<typeof makePdf>) => void = () => undefined;
    const pdf = makePdf(5);
    const task = {
      promise: new Promise<ReturnType<typeof makePdf>>((resolve) => {
        resolveDocument = resolve;
      }),
      destroy: vi.fn(async () => {
        order.push('destroy');
      }),
    };
    mocks.getDocument.mockReturnValueOnce(task);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(mocks.getDocument).toHaveBeenCalledTimes(1));
    view.unmount();
    expect(task.destroy).toHaveBeenCalledTimes(1);

    // The late result is ignored: no page is fetched and no state is set after unmount.
    await act(async () => {
      resolveDocument(pdf);
      await Promise.resolve();
    });
    expect(pdf.getPage).not.toHaveBeenCalled();
    expect(view.result.current).toEqual({ status: 'loading' });
  });

  it('does not open the document when unmounted while reading the blob', async () => {
    let release: () => void = () => undefined;
    const slowStore: FileStore = {
      put: async () => undefined,
      delete: async () => undefined,
      usage: async () => ({ usedBytes: 0, quotaBytes: null }),
      get: () =>
        new Promise<File>((resolve) => {
          release = () => resolve(new File(['%PDF-1.4'], 'a.pdf'));
        }),
    };
    setFileStore(slowStore);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    view.unmount();
    await act(async () => {
      release();
      await Promise.resolve();
    });

    expect(mocks.getDocument).not.toHaveBeenCalled();
  });

  it('reopens and cleans the previous document when file.id changes', async () => {
    await seed();
    await seed(FILE_B.storageKey);
    const pdfA = makePdf(4);
    const pdfB = makePdf(9);
    const taskA = mockOpen(pdfA);
    mockOpen(pdfB);

    const view = renderHook(({ file }) => usePdfDocument(file, null), {
      initialProps: { file: FILE_A },
    });
    await waitFor(() => expect(view.result.current.status).toBe('ready'));

    view.rerender({ file: FILE_B });
    // The previous file's state is never shown for the new file.
    expect(view.result.current).toEqual({ status: 'loading' });
    expect(taskA.destroy).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['cleanup:1', 'destroy']);

    await waitFor(() => expect(view.result.current.status).toBe('ready'));
    expect(view.result.current).toMatchObject({ numPages: 9 });
  });

  it('reports "missing" when the store raises NotFoundError', async () => {
    setFileStore({
      put: async () => undefined,
      delete: async () => undefined,
      usage: async () => ({ usedBytes: 0, quotaBytes: null }),
      get: async () => {
        throw new DOMException('A requested file or directory could not be found', 'NotFoundError');
      },
    });

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current).toEqual({ status: 'missing' }));
    expect(mocks.getDocument).not.toHaveBeenCalled();
  });

  it('reports "password" for a PasswordException (instance or by name)', async () => {
    await seed();
    mockOpen(new mocks.PasswordException('No password given'));

    const byInstance = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(byInstance.result.current).toEqual({ status: 'password' }));
    byInstance.unmount();

    const named = Object.assign(new Error('needs a password'), { name: 'PasswordException' });
    mockOpen(named);
    const byName = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(byName.result.current).toEqual({ status: 'password' }));
  });

  it('reports "corrupt" for an invalid PDF, an unreadable store, or zero pages', async () => {
    await seed();
    const invalid = Object.assign(new Error('Invalid PDF structure.'), {
      name: 'InvalidPDFException',
    });
    mockOpen(invalid);
    const first = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(first.result.current).toEqual({ status: 'corrupt' }));
    first.unmount();

    const empty = makePdf(0);
    mockOpen(empty);
    const second = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(second.result.current).toEqual({ status: 'corrupt' }));
    expect(empty.getPage).not.toHaveBeenCalled();
    second.unmount();

    // A lookup that fails for any reason other than NotFoundError.
    vi.spyOn(store, 'get').mockRejectedValueOnce(new Error('unreadable'));
    const third = renderHook(() => usePdfDocument(FILE_B, null));
    await waitFor(() => expect(third.result.current).toEqual({ status: 'corrupt' }));
  });

  it('reports "corrupt" when the initial page cannot be read', async () => {
    await seed();
    const pdf = makePdf(3);
    pdf.getPage.mockRejectedValueOnce(new Error('bad page tree'));
    mockOpen(pdf);

    const view = renderHook(() => usePdfDocument(FILE_A, null));
    await waitFor(() => expect(view.result.current).toEqual({ status: 'corrupt' }));
  });
});
