import {
  BlobReader,
  BlobWriter,
  ZipReader,
  ZipWriter,
  type Entry,
  type FileEntry,
} from '@zip.js/zip.js';
import { renderHook, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkFile } from '@estante/shared';
import { resetDbForTests } from '../../../data/db';
import { setFileStore, type FileStore } from '../../../data/file-store';
import { MemoryFileStore } from '../../../data/file-store/memory-file-store';
import { createWorkWithFiles } from '../../../data/repos/test-fixtures';
import { readCbz } from '../../import/cbz';
import { isPageEntry, sortPageNames } from '../../import/comic-info';
import { fakeImage, makeZip } from '../../import/test-helpers';
import {
  MAX_CONCURRENT_EXTRACTIONS,
  buildPageList,
  createAbortError,
  createExtractionLimiter,
  createPageSource,
  isAbortError,
  useCbzDocument,
  type PageEntry,
} from './use-cbz-document';
import type { CbzDocument } from './types';

const STORAGE_KEY = 'files/reader-test.cbz';

let baseFile: WorkFile;
let store: MemoryFileStore;

beforeEach(async () => {
  await resetDbForTests();
  const { files } = await createWorkWithFiles(1);
  baseFile = { ...files[0]!, storageKey: STORAGE_KEY };
  store = new MemoryFileStore();
  setFileStore(store);
});

afterEach(() => {
  setFileStore(null);
  vi.restoreAllMocks();
});

/** `loadFixture` resolves paths with `import.meta.url`, which is not a file URL under jsdom. */
function loadCbzFixture(name: string): File {
  const bytes = readFileSync(resolvePath(import.meta.dirname, '../../import/__fixtures__', name));
  return new File([new Uint8Array(bytes)], name);
}

function readBlob(blob: Blob): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve([...new Uint8Array(reader.result as ArrayBuffer)]);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

async function openDocument(blob: Blob, file: WorkFile = baseFile) {
  await store.put(file.storageKey, blob);
  const view = renderHook(() => useCbzDocument(file));
  await waitFor(() => expect(view.result.current.status).not.toBe('loading'));
  return view;
}

/** Pages as an independent reading of the zip (not through `buildPageList`): name → first entry. */
async function independentPages(blob: Blob): Promise<{ names: string[]; bytes: number[][] }> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });
  try {
    const entries = (await reader.getEntries()).filter(
      (entry): entry is FileEntry => !entry.directory,
    );
    const firstByName = new Map<string, FileEntry>();
    for (const entry of entries) {
      if (isPageEntry(entry.filename) && !firstByName.has(entry.filename)) {
        firstByName.set(entry.filename, entry);
      }
    }
    const names = sortPageNames([...firstByName.keys()]);
    const bytes: number[][] = [];
    for (const name of names) {
      bytes.push(await readBlob(await firstByName.get(name)!.getData(new BlobWriter())));
    }
    return { names, bytes };
  } finally {
    await reader.close();
  }
}

async function loadAll(doc: CbzDocument): Promise<number[][]> {
  const controller = new AbortController();
  const pages: number[][] = [];
  for (let index = 0; index < doc.total; index += 1) {
    pages.push(await readBlob(await doc.source!.load(index, controller.signal)));
  }
  return pages;
}

describe('useCbzDocument page list parity with the import', () => {
  it.each(['series-vol1.cbz', 'series-vol3.cbz', 'manga-rtl.cbz', 'no-comicinfo.cbz'])(
    '%s: same total, first page, names order and bytes as readCbz',
    async (name) => {
      const fixture = loadCbzFixture(name);
      const imported = await readCbz(fixture);
      const independent = await independentPages(fixture);

      const { result } = await openDocument(fixture);

      expect(result.current.status).toBe('ready');
      expect(result.current.total).toBe(imported.pageCount);
      expect(result.current.source?.total).toBe(imported.pageCount);
      expect(independent.names).toHaveLength(imported.pageCount);

      const pages = await loadAll(result.current);
      expect(pages).toEqual(independent.bytes);
      expect(pages[0]).toEqual(await readBlob(imported.firstPage!));
    },
  );

  it.each(['unsupported.cbz', 'pdf-renamed.cbz'])('%s cannot be opened', async (name) => {
    const { result } = await openDocument(loadCbzFixture(name));

    expect(result.current.status).toBe('corrupt');
    expect(result.current.total).toBe(0);
    expect(result.current.source).toBeNull();
  });

  it('matches the import on duplicates, nested folders, junk and non-image entries', async () => {
    // zip.js refuses two entries with one name, so the second one is renamed after writing:
    // "zzzzz.png" and "page2.png" have the same length, which keeps every offset valid.
    // (Only that same-length rename is safe: it never moves a byte of the archive.)
    const built = await makeZip([
      { name: 'ComicInfo.xml', data: '<ComicInfo><Series>Teste</Series></ComicInfo>' },
      { name: 'chapter/', data: '' },
      { name: 'chapter/page10.png', data: fakeImage(10) },
      { name: 'chapter/page2.png', data: fakeImage(2) },
      { name: 'chapter/page1.jpg', data: fakeImage(1) },
      { name: 'chapter/zzzzz.png', data: fakeImage(99) },
      { name: '__MACOSX/chapter/._page1.jpg', data: fakeImage(98) },
      { name: 'chapter/.hidden.png', data: fakeImage(97) },
      { name: 'notes.txt', data: 'not a page' },
      { name: 'cover.WEBP', data: fakeImage(5) },
    ]);
    const bytes = Uint8Array.from(await readBlob(built));
    const renamed = replaceAscii(bytes, 'chapter/zzzzz.png', 'chapter/page2.png');
    expect(renamed).toBe(2); // local header + central directory
    const zip = new File([bytes], 'duplicates.cbz');

    const imported = await readCbz(zip);
    const { result } = await openDocument(zip);

    expect(result.current.status).toBe('ready');
    expect(result.current.total).toBe(imported.pageCount);
    // "chapter/page1.jpg", "chapter/page2.png" (the FIRST one), "chapter/page10.png", "cover.WEBP".
    expect(result.current.total).toBe(4);
    expect(await loadAll(result.current)).toEqual([
      [...fakeImage(1)],
      [...fakeImage(2)],
      [...fakeImage(10)],
      [...fakeImage(5)],
    ]);
    expect(await readBlob(imported.firstPage!)).toEqual([...fakeImage(1)]);
  });

  it('buildPageList equals sortPageNames over the de-duplicated isPageEntry names', async () => {
    const zip = await makeZip([
      { name: 'b/page10.png', data: fakeImage(1) },
      { name: 'b/page9.png', data: fakeImage(2) },
      { name: 'a/page1.png', data: fakeImage(3) },
      { name: '.DS_Store', data: fakeImage(4) },
      { name: 'readme.txt', data: 'x' },
    ]);
    const reader = new ZipReader(new BlobReader(zip), { useWebWorkers: false });
    const entries: Entry[] = await reader.getEntries();
    await reader.close();

    const expected = sortPageNames(
      [...new Set(entries.filter((e) => !e.directory).map((e) => e.filename))].filter(isPageEntry),
    );

    expect(buildPageList(entries).map((entry) => entry.filename)).toEqual(expected);
    expect(expected).toEqual(['a/page1.png', 'b/page9.png', 'b/page10.png']);
  });
});

/** Replaces every occurrence of an ASCII string with another one of the same length. */
function replaceAscii(bytes: Uint8Array, from: string, to: string): number {
  const needle = [...from].map((char) => char.charCodeAt(0));
  const next = [...to].map((char) => char.charCodeAt(0));
  let count = 0;
  for (let at = 0; at <= bytes.length - needle.length; at += 1) {
    if (needle.every((byte, offset) => bytes[at + offset] === byte)) {
      next.forEach((byte, offset) => {
        bytes[at + offset] = byte;
      });
      count += 1;
    }
  }
  return count;
}

describe('useCbzDocument opening', () => {
  it('reopens a saved pageIndex on the same bytes', async () => {
    const zip = await makeZip(
      Array.from({ length: 6 }, (_, index) => ({
        name: `${index + 1}.png`,
        data: fakeImage(index + 1),
      })),
    );
    const first = await openDocument(zip);
    const savedPageIndex = 4;
    const before = await readBlob(
      await first.result.current.source!.load(savedPageIndex, new AbortController().signal),
    );
    first.unmount();

    const reopened = await openDocument(zip);
    const after = await readBlob(
      await reopened.result.current.source!.load(savedPageIndex, new AbortController().signal),
    );

    expect(after).toEqual(before);
    expect(after).toEqual([...fakeImage(5)]);
  });

  it('tags a page blob with the image MIME type of its extension', async () => {
    const zip = await makeZip([
      { name: '1.JPG', data: fakeImage(1) },
      { name: '2.webp', data: fakeImage(2) },
    ]);
    const { result } = await openDocument(zip);
    const signal = new AbortController().signal;

    expect((await result.current.source!.load(0, signal)).type).toBe('image/jpeg');
    expect((await result.current.source!.load(1, signal)).type).toBe('image/webp');
  });

  it('is corrupt for a file that is not a zip', async () => {
    const { result } = await openDocument(new File(['definitely not a zip'], 'x.cbz'));
    expect(result.current).toEqual({ status: 'corrupt', total: 0, source: null });
  });

  it('is corrupt when a page is password protected, like the import refuses it', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
    await writer.add('01.jpg', new BlobReader(new Blob([new Uint8Array(fakeImage(1))])), {
      useWebWorkers: false,
    });
    await writer.add('02.jpg', new BlobReader(new Blob([new Uint8Array(fakeImage(2))])), {
      useWebWorkers: false,
      password: 'segredo',
    });
    const zip = new File([await writer.close()], 'protected.cbz');

    const { result } = await openDocument(zip);
    expect(result.current).toEqual({ status: 'corrupt', total: 0, source: null });
  });

  it('is empty for a zip without pages', async () => {
    const { result } = await openDocument(await makeZip([{ name: 'notes.txt', data: 'x' }]));
    expect(result.current).toEqual({ status: 'empty', total: 0, source: null });
  });

  it('is missing when the blob is gone (NotFoundError from the file store)', async () => {
    const missing: FileStore = {
      put: async () => undefined,
      get: async () => {
        throw new DOMException('x', 'NotFoundError');
      },
      delete: async () => undefined,
      usage: async () => ({ usedBytes: 0, quotaBytes: null }),
    };
    setFileStore(missing);

    const view = renderHook(() => useCbzDocument(baseFile));
    await waitFor(() => expect(view.result.current.status).toBe('missing'));
    expect(view.result.current).toEqual({ status: 'missing', total: 0, source: null });
  });

  it('is missing when the blob is smaller than the recorded size (truncated)', async () => {
    const zip = loadCbzFixture('series-vol1.cbz');

    const { result } = await openDocument(zip, { ...baseFile, sizeBytes: zip.size + 1 });

    expect(result.current).toEqual({ status: 'missing', total: 0, source: null });
  });

  it.each([0, -1])(
    'opens a blob that is not smaller than recorded (difference %i)',
    async (less) => {
      const zip = loadCbzFixture('series-vol1.cbz');

      const { result } = await openDocument(zip, { ...baseFile, sizeBytes: zip.size + less });

      expect(result.current.status).toBe('ready');
    },
  );

  it('is corrupt when the file store fails in any other way', async () => {
    vi.spyOn(store, 'get').mockRejectedValue(new Error('unreadable'));
    const view = renderHook(() => useCbzDocument(baseFile));
    await waitFor(() => expect(view.result.current.status).toBe('corrupt'));
  });

  it('is loading until the zip is read, with no source', async () => {
    const zip = await makeZip([{ name: '1.png', data: fakeImage(1) }]);
    await store.put(STORAGE_KEY, zip);

    const view = renderHook(() => useCbzDocument(baseFile));

    expect(view.result.current).toEqual({ status: 'loading', total: 0, source: null });
    await waitFor(() => expect(view.result.current.status).toBe('ready'));
  });

  it('trusts the page list over WorkFile.pageCount', async () => {
    const zip = await makeZip([
      { name: '1.png', data: fakeImage(1) },
      { name: '2.png', data: fakeImage(2) },
    ]);
    const { result } = await openDocument(zip, { ...baseFile, pageCount: 40 });
    expect(result.current.total).toBe(2);
  });

  it('never shows the previous file while another one opens', async () => {
    const one = await makeZip([{ name: '1.png', data: fakeImage(1) }]);
    const three = await makeZip([1, 2, 3].map((n) => ({ name: `${n}.png`, data: fakeImage(n) })));
    const otherFile: WorkFile = { ...baseFile, storageKey: 'files/other.cbz' };
    await store.put(otherFile.storageKey, three);
    const view = await openDocument(one);
    expect(view.result.current.total).toBe(1);

    const seen: CbzDocument[] = [];
    view.rerender();
    const second = renderHook(() => {
      const doc = useCbzDocument(otherFile);
      seen.push(doc);
      return doc;
    });
    await waitFor(() => expect(second.result.current.status).toBe('ready'));

    expect(seen[0]?.status).toBe('loading');
    expect(second.result.current.total).toBe(3);
  });
});

describe('useCbzDocument lifecycle', () => {
  it('closes the zip reader on unmount', async () => {
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');
    const zip = await makeZip([{ name: '1.png', data: fakeImage(1) }]);
    const view = await openDocument(zip);
    // makeZip / independent readers may close too: only count from here.
    closeSpy.mockClear();

    view.unmount();

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('keeps the reader open while mounted: pages stay readable after the document is ready', async () => {
    const zip = await makeZip([
      { name: '1.png', data: fakeImage(1) },
      { name: '2.png', data: fakeImage(2) },
    ]);
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');
    const { result } = await openDocument(zip);

    expect(closeSpy).not.toHaveBeenCalled();
    expect(
      await readBlob(await result.current.source!.load(1, new AbortController().signal)),
    ).toEqual([...fakeImage(2)]);
  });

  it('closes the reader of an open that was abandoned while reading the central directory', async () => {
    const zip = await makeZip([{ name: '1.png', data: fakeImage(1) }]);
    await store.put(STORAGE_KEY, zip);
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');
    const getEntries = ZipReader.prototype.getEntries;
    const view = renderHook(() => useCbzDocument(baseFile));
    // Unmount (StrictMode remount, fast file change) while getEntries() is in flight.
    vi.spyOn(ZipReader.prototype, 'getEntries').mockImplementation(function (
      this: ZipReader<unknown>,
      ...args: Parameters<typeof getEntries>
    ) {
      view.unmount();
      return getEntries.apply(this, args);
    });
    closeSpy.mockClear();

    await waitFor(() => expect(closeSpy).toHaveBeenCalledTimes(1));
  });

  it('opens no reader when abandoned while the file store is still answering', async () => {
    const zip = await makeZip([{ name: '1.png', data: fakeImage(1) }]);
    await store.put(STORAGE_KEY, zip);
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');
    const getEntries = vi.spyOn(ZipReader.prototype, 'getEntries');
    closeSpy.mockClear();

    renderHook(() => useCbzDocument(baseFile)).unmount();
    await new Promise((done) => setTimeout(done, 50));

    expect(getEntries).not.toHaveBeenCalled();
    expect(closeSpy).not.toHaveBeenCalled();
  });

  it('closes the old reader when the file changes', async () => {
    const zip = await makeZip([{ name: '1.png', data: fakeImage(1) }]);
    const otherFile: WorkFile = { ...baseFile, storageKey: 'files/second.cbz' };
    await store.put(otherFile.storageKey, zip);
    const view = await openDocument(zip);
    const closeSpy = vi.spyOn(ZipReader.prototype, 'close');

    const second = renderHook(({ file }) => useCbzDocument(file), {
      initialProps: { file: baseFile },
    });
    await waitFor(() => expect(second.result.current.status).toBe('ready'));
    closeSpy.mockClear();
    second.rerender({ file: otherFile });
    await waitFor(() => expect(second.result.current.status).toBe('ready'));

    expect(closeSpy).toHaveBeenCalledTimes(1);
    view.unmount();
    second.unmount();
  });
});

describe('createExtractionLimiter', () => {
  interface Deferred {
    started: boolean;
    resolve(): void;
    reject(error: Error): void;
  }

  function setup(count: number) {
    const limiter = createExtractionLimiter(MAX_CONCURRENT_EXTRACTIONS);
    const order: number[] = [];
    let inFlight = 0;
    let peak = 0;
    const tasks: Deferred[] = [];
    const controllers: AbortController[] = [];
    const results: Promise<number>[] = [];

    for (let index = 0; index < count; index += 1) {
      const controller = new AbortController();
      controllers.push(controller);
      const deferred: Deferred = {
        started: false,
        resolve: () => undefined,
        reject: () => undefined,
      };
      tasks.push(deferred);
      results.push(
        limiter(
          () =>
            new Promise<number>((resolve, reject) => {
              deferred.started = true;
              order.push(index);
              inFlight += 1;
              peak = Math.max(peak, inFlight);
              deferred.resolve = () => {
                inFlight -= 1;
                resolve(index);
              };
              deferred.reject = (error) => {
                inFlight -= 1;
                reject(error);
              };
            }),
          controller.signal,
        ),
      );
    }
    return { order, tasks, controllers, results, peak: () => peak };
  }

  it('runs at most 3 at once and starts the queue in order', async () => {
    const { order, tasks, results, peak } = setup(7);
    expect(order).toEqual([0, 1, 2]);

    tasks[1]!.resolve();
    await results[1];
    expect(order).toEqual([0, 1, 2, 3]);

    tasks[0]!.resolve();
    tasks[2]!.resolve();
    await Promise.all([results[0], results[2]]);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);

    for (const index of [3, 4, 5]) tasks[index]!.resolve();
    await Promise.all([results[3], results[4], results[5]]);
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6]);
    tasks[6]!.resolve();
    expect(await Promise.all(results)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(peak()).toBe(3);
  });

  it('frees the slot when a task fails', async () => {
    const { order, tasks, results } = setup(4);
    const failed = results[0]!.catch((error: unknown) => error);

    tasks[0]!.reject(new Error('boom'));

    expect(await failed).toBeInstanceOf(Error);
    expect(order).toEqual([0, 1, 2, 3]);
  });

  it('rejects a queued request with an AbortError without ever starting it', async () => {
    const { order, tasks, controllers, results } = setup(5);
    const queued = results[3]!.catch((error: unknown) => error);

    controllers[3]!.abort();

    const error = await queued;
    expect(isAbortError(error)).toBe(true);
    tasks[0]!.resolve();
    tasks[1]!.resolve();
    await Promise.all([results[0], results[1]]);
    expect(order).toEqual([0, 1, 2, 4]);
    expect(tasks[3]!.started).toBe(false);
  });

  it('rejects at once when the signal is already aborted', async () => {
    const limiter = createExtractionLimiter(3);
    const controller = new AbortController();
    controller.abort();
    const task = vi.fn(async () => 1);

    await expect(limiter(task, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(task).not.toHaveBeenCalled();
  });
});

describe('createPageSource', () => {
  function fakeEntries(count: number) {
    const resolvers: Array<(blob: Blob) => void> = [];
    const getData = vi.fn(
      (_writer: BlobWriter, options?: { signal?: AbortSignal }) =>
        new Promise<Blob>((resolve, reject) => {
          const index = resolvers.length;
          resolvers.push(resolve);
          options?.signal?.addEventListener('abort', () => reject(new Error(`aborted ${index}`)));
        }),
    );
    const entries: PageEntry[] = Array.from({ length: count }, (_, index) => ({
      filename: `${index + 1}.png`,
      getData,
    }));
    return { entries, getData, resolvers };
  }

  it('has at most 3 getData calls in flight, the rest wait', async () => {
    const { entries, getData, resolvers } = fakeEntries(6);
    const source = createPageSource(entries);
    const signal = new AbortController().signal;

    const loads = entries.map((_, index) => source.load(index, signal));
    expect(getData).toHaveBeenCalledTimes(3);

    expect(source.total).toBe(6);

    resolvers[0]!(new Blob(['a']));
    await loads[0];
    expect(getData).toHaveBeenCalledTimes(4);

    for (let index = 1; index < 6; index += 1) {
      await vi.waitFor(() => expect(resolvers[index]).toBeDefined());
      resolvers[index]!(new Blob(['x']));
    }
    await Promise.all(loads);
    expect(getData).toHaveBeenCalledTimes(6);
  });

  it('never calls getData for a request aborted while queued', async () => {
    const { entries, getData, resolvers } = fakeEntries(5);
    const source = createPageSource(entries);
    const queuedController = new AbortController();

    const running = [0, 1, 2].map((index) => source.load(index, new AbortController().signal));
    const queued = source.load(3, queuedController.signal);
    queuedController.abort();

    await expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    expect(getData).toHaveBeenCalledTimes(3);
    for (const resolveData of resolvers) resolveData(new Blob(['x']));
    await Promise.all(running);
    // The slot of the aborted request is not consumed: the next one still starts.
    const next = source.load(4, new AbortController().signal);
    await vi.waitFor(() => expect(getData).toHaveBeenCalledTimes(4));
    resolvers[3]!(new Blob(['x']));
    await next;
  });

  it('normalizes a failure caused by an abort into an AbortError', async () => {
    const { entries } = fakeEntries(1);
    const source = createPageSource(entries);
    const controller = new AbortController();

    const pending = source.load(0, controller.signal);
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(isAbortError(createAbortError())).toBe(true);
  });

  it('rejects an unknown page index', async () => {
    const source = createPageSource(fakeEntries(1).entries);
    await expect(source.load(5, new AbortController().signal)).rejects.toBeInstanceOf(RangeError);
  });
});
