import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BlobReader, BlobWriter, ZipReader, ZipWriter } from '@zip.js/zip.js';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests } from '../../data/db';
import type { FileStore, FileStoreUsage } from '../../data/file-store';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { workFileRepo, workRepo } from '../../data/repos';
import { resetPersistentStorageRequestForTests } from '../../data/storage';
import type { RarArchive, RarEntry, RarExtractor } from './cbr';
import { readCbz } from './cbz';
import { isPageEntry } from './comic-info';
import * as coverModule from './cover';
import {
  createImportQueue,
  createLazyBrowserWorkerPort,
  setImportQueueForTests,
  type ImportQueue,
  type ImportQueueItem,
} from './import-queue';
import { IMPORT_ERROR_MESSAGES } from './messages';
import { createInProcessWorkerPort } from './test-port';
import { ImportAdapterError } from './types';

function loadFixtureFile(name: string): File {
  const bytes = readFileSync(path.resolve(__dirname, '__fixtures__', name));
  return new File([bytes], name);
}

async function buildCbzFile(
  fileName: string,
  entries: readonly { name: string; content: string | Uint8Array }[],
): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/vnd.comicbook+zip'), {
    level: 0,
    useWebWorkers: false,
  });
  for (const entry of entries) {
    const raw =
      typeof entry.content === 'string' ? new TextEncoder().encode(entry.content) : entry.content;
    await writer.add(entry.name, new BlobReader(new Blob([new Uint8Array(raw)])), {
      level: 0,
      useWebWorkers: false,
    });
  }
  const blob = await writer.close();
  return new File([blob], fileName);
}

/** Extracts the entries of `series-vol1.cbz` so a spy `RarExtractor` can serve the same content. */
async function entriesFromZipFixture(fixtureName: string): Promise<RarEntry[]> {
  const zipFile = loadFixtureFile(fixtureName);
  const reader = new ZipReader(new BlobReader(zipFile), { useWebWorkers: false });
  const entries: RarEntry[] = [];
  try {
    for (const entry of await reader.getEntries()) {
      if (entry.directory) continue;
      const data = await entry.getData(new BlobWriter());
      entries.push({ name: entry.filename, data });
    }
  } finally {
    await reader.close();
  }
  return entries;
}

function createSpyRarExtractor(entries: readonly RarEntry[]): {
  extractor: RarExtractor;
  openSpy: ReturnType<typeof vi.fn>;
} {
  const openSpy = vi.fn(async (): Promise<RarArchive> => ({
    hasEncryptedData: async () => false,
    extractAll: async () => [...entries],
    close: async () => undefined,
  }));
  return {
    extractor: { open: openSpy },
    openSpy,
  };
}

function isTerminal(item: ImportQueueItem): boolean {
  return (
    item.state === 'done' ||
    item.state === 'duplicate' ||
    item.state === 'error' ||
    item.state === 'cancelled'
  );
}

async function waitForQueueIdle(
  queue: ImportQueue,
  expectedCount: number,
): Promise<readonly ImportQueueItem[]> {
  await waitFor(
    () => {
      const items = queue.getSnapshot();
      expect(items).toHaveLength(expectedCount);
      expect(items.every(isTerminal)).toBe(true);
    },
    { timeout: 10_000 },
  );
  return queue.getSnapshot();
}

beforeAll(async () => {
  // Enables pdf.js in-process fake worker under Vitest/jsdom without spawning a browser Worker.
  // @ts-expect-error -- pdfjs-dist does not ship type declarations for the legacy worker entry
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
});

beforeEach(async () => {
  await resetDbForTests();
  resetPersistentStorageRequestForTests();
  setImportQueueForTests(null);
  setFileStore(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  setImportQueueForTests(null);
  setFileStore(null);
});

describe('import coordinator (integration with worker handler, Dexie and MemoryFileStore)', () => {
  it('imports all 4 formats from fixtures into Works and WorkFiles with covers, and requests persistent storage', async () => {
    const fileStore = new MemoryFileStore();
    setFileStore(fileStore);

    const fakeCover = new Blob(['webp-thumb'], { type: 'image/webp' });
    vi.spyOn(coverModule, 'makeThumbnail').mockResolvedValue(fakeCover);

    const rarEntries = await entriesFromZipFixture('series-vol1.cbz');
    const { extractor } = createSpyRarExtractor(rarEntries);
    const persistSpy = vi.fn(async () => true);

    const port = createInProcessWorkerPort({
      fileStore,
      extractor,
      makeThumbnail: async () => fakeCover,
    });

    // Use standalone CBZ (`no-comicinfo.cbz`) + CBR (`series-vol1.cbr`) + EPUB (`book.epub`) + PDF (`document.pdf`)
    // so none is a duplicate of another and all 4 formats land in Dexie and FileStore.
    const pdfStubCover = vi.fn(async (file: File) => {
      const { readPdf } = await import('./pdf');
      const meta = await readPdf(file);
      return { ...meta, cover: fakeCover };
    });
    const queueWithCovers = createImportQueue({
      port,
      fileStore,
      readPdf: pdfStubCover,
      ensurePersistentStorage: persistSpy,
    });

    queueWithCovers.add(
      [
        loadFixtureFile('no-comicinfo.cbz'),
        loadFixtureFile('series-vol1.cbr'),
        loadFixtureFile('book.epub'),
        loadFixtureFile('document.pdf'),
      ],
      'comic',
    );

    const items = await waitForQueueIdle(queueWithCovers, 4);
    expect(items.map((item) => item.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(persistSpy).toHaveBeenCalledTimes(1);

    const works = await workRepo.list();
    const files = await workFileRepo.list();
    expect(works).toHaveLength(4);
    expect(files).toHaveLength(4);

    // Every work and file has a cover stored in FileStore.
    for (const file of files) {
      expect(file.coverKey).toBe(`covers/${file.id}`);
      expect(fileStore.has(file.storageKey)).toBe(true);
      expect(fileStore.has(file.coverKey!)).toBe(true);
    }
    for (const work of works) {
      expect(work.coverKey).not.toBeNull();
    }

    // Verify the converted .cbr was stored as a valid .cbz with pages in natural order.
    const convertedCbr = files.find((file) => file.originalFormat === 'cbr');
    expect(convertedCbr).toBeDefined();
    expect(convertedCbr?.format).toBe('cbz');
    expect(convertedCbr?.storageKey).toBe(`files/${convertedCbr?.id}.cbz`);
    expect(convertedCbr?.sha256).not.toBe(convertedCbr?.sourceSha256);

    const storedCbzBlob = await fileStore.get(convertedCbr!.storageKey);
    const parsedCbz = await readCbz(storedCbzBlob);
    expect(parsedCbz.pageCount).toBe(3);

    const storedReader = new ZipReader(new BlobReader(storedCbzBlob), { useWebWorkers: false });
    const storedPageEntries = (await storedReader.getEntries())
      .filter((entry) => !entry.directory && isPageEntry(entry.filename))
      .map((entry) => entry.filename);
    await storedReader.close();
    expect(storedPageEntries).toEqual(['page1.png', 'page2.png', 'page10.png']);
  });

  it('marks the second import of the same file as duplicate and writes nothing', async () => {
    const fileStore = new MemoryFileStore();
    const fakeCover = new Blob(['thumb'], { type: 'image/webp' });
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => fakeCover,
    });
    const queue = createImportQueue({ port, fileStore });

    queue.add([loadFixtureFile('series-vol1.cbz')], 'comic');
    const firstSnapshot = await waitForQueueIdle(queue, 1);
    expect(firstSnapshot[0]?.state).toBe('done');

    const keysAfterFirst = fileStore.keys();
    const putCallsAfterFirst = fileStore.calls.filter((call) => call.method === 'put').length;
    expect(await workRepo.list()).toHaveLength(1);
    expect(await workFileRepo.list()).toHaveLength(1);
    expect(keysAfterFirst).toHaveLength(2);

    queue.add([loadFixtureFile('series-vol1.cbz')], 'comic');
    const secondSnapshot = await waitForQueueIdle(queue, 2);
    expect(secondSnapshot[1]?.state).toBe('duplicate');

    expect(await workRepo.list()).toHaveLength(1);
    expect(await workFileRepo.list()).toHaveLength(1);
    expect(fileStore.keys()).toEqual(keysAfterFirst);
    expect(fileStore.calls.filter((call) => call.method === 'put')).toHaveLength(
      putCallsAfterFirst,
    );
  });

  it('re-importing a .cbr already in the library marks it duplicate without calling the RAR extractor', async () => {
    const fileStore = new MemoryFileStore();
    const rarEntries = await entriesFromZipFixture('series-vol1.cbz');
    const { extractor, openSpy } = createSpyRarExtractor(rarEntries);

    const port = createInProcessWorkerPort({
      fileStore,
      extractor,
      makeThumbnail: async () => new Blob(['thumb'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore });

    queue.add([loadFixtureFile('series-vol1.cbr')], 'comic');
    const first = await waitForQueueIdle(queue, 1);
    expect(first[0]?.state).toBe('done');
    expect(openSpy).toHaveBeenCalledTimes(1);

    openSpy.mockClear();

    queue.add([loadFixtureFile('series-vol1.cbr')], 'comic');
    const second = await waitForQueueIdle(queue, 2);
    expect(second[1]?.state).toBe('duplicate');
    expect(openSpy).not.toHaveBeenCalled();
    expect(await workFileRepo.list()).toHaveLength(1);
  });

  it('detects pdf-renamed.cbz by magic bytes and imports it as a PDF document', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({ fileStore });
    const queue = createImportQueue({ port, fileStore });

    queue.add([loadFixtureFile('pdf-renamed.cbz')], 'comic');
    const items = await waitForQueueIdle(queue, 1);
    expect(items[0]?.state).toBe('done');

    const works = await workRepo.list();
    const files = await workFileRepo.list();
    expect(works).toHaveLength(1);
    expect(files).toHaveLength(1);
    expect(works[0]?.kind).toBe('document');
    expect(files[0]?.format).toBe('pdf');
    expect(files[0]?.originalFormat).toBe('pdf');
    expect(files[0]?.storageKey).toBe(`files/${files[0]?.id}.pdf`);
    expect(files[0]?.pageCount).toBe(2);
  });

  it('groups series-vol1.cbz and series-vol3.cbz into one Work while no-comicinfo.cbz becomes its own Work', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => new Blob(['thumb'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore });

    queue.add(
      [
        loadFixtureFile('series-vol1.cbz'),
        loadFixtureFile('series-vol3.cbz'),
        loadFixtureFile('no-comicinfo.cbz'),
      ],
      'comic',
    );

    const items = await waitForQueueIdle(queue, 3);
    expect(items.map((item) => item.state)).toEqual(['done', 'done', 'done']);

    const works = await workRepo.list();
    expect(works).toHaveLength(2);

    const seriesWork = works.find((work) => work.seriesKey !== null);
    const standaloneWork = works.find((work) => work.seriesKey === null);
    expect(seriesWork).toBeDefined();
    expect(standaloneWork).toBeDefined();

    const seriesFiles = await workFileRepo.listByWork(seriesWork!.id);
    const standaloneFiles = await workFileRepo.listByWork(standaloneWork!.id);
    expect(seriesFiles).toHaveLength(2);
    expect(standaloneFiles).toHaveLength(1);
  });

  it('importing Vol. 3 then Vol. 1 re-points Work.coverKey to Vol. 1 without overwriting existing work fields', async () => {
    const fileStore = new MemoryFileStore();
    let coverCounter = 0;
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => {
        coverCounter += 1;
        return new Blob([`cover-${coverCounter}`], { type: 'image/webp' });
      },
    });
    const queue = createImportQueue({ port, fileStore });

    // Build two explicit volumes so we can verify both keep-existing (Writer) and fill-missing (Summary/Genre/Year).
    const vol3 = await buildCbzFile('serie-v3.cbz', [
      {
        name: 'ComicInfo.xml',
        content: `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo>
  <Series>Crônicas do Espaço</Series>
  <Volume>3</Volume>
  <Title>Terceiro Ato</Title>
  <Writer>Autora Vol 3</Writer>
</ComicInfo>`,
      },
      { name: '01.png', content: new Uint8Array([1, 2, 3, 4]) },
    ]);

    const vol1 = await buildCbzFile('serie-v1.cbz', [
      {
        name: 'ComicInfo.xml',
        content: `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo>
  <Series>Crônicas do Espaço</Series>
  <Volume>1</Volume>
  <Title>Primeiro Ato</Title>
  <Writer>Autora Vol 1</Writer>
  <Summary>Sinopse preenchida depois</Summary>
  <Genre>Ficção Científica</Genre>
  <Year>2025</Year>
</ComicInfo>`,
      },
      { name: '01.png', content: new Uint8Array([5, 6, 7, 8]) },
    ]);

    queue.add([vol3], 'comic');
    await waitForQueueIdle(queue, 1);

    const [workAfterVol3] = await workRepo.list();
    const [fileVol3] = await workFileRepo.list();
    expect(workAfterVol3?.authors).toEqual(['Autora Vol 3']);
    expect(workAfterVol3?.description).toBeNull();
    expect(workAfterVol3?.coverKey).toBe(fileVol3?.coverKey);

    queue.add([vol1], 'comic');
    await waitForQueueIdle(queue, 2);

    const works = await workRepo.list();
    expect(works).toHaveLength(1);
    const updatedWork = works[0]!;
    const orderedFiles = await workFileRepo.listByWork(updatedWork.id);
    expect(orderedFiles.map((file) => file.volume)).toEqual([1, 3]);

    const fileVol1 = orderedFiles[0]!;
    expect(updatedWork.coverKey).toBe(fileVol1.coverKey);
    expect(updatedWork.coverKey).not.toBe(fileVol3?.coverKey);
    // Existing writer from Vol. 3 stays; missing fields from Vol. 1 are filled in.
    expect(updatedWork.authors).toEqual(['Autora Vol 3']);
    expect(updatedWork.description).toBe('Sinopse preenchida depois');
    expect(updatedWork.genres).toEqual(['Ficção Científica']);
    expect(updatedWork.year).toBe(2025);

    // Also verify with the committed fixtures `series-vol3.cbz` followed by `series-vol1.cbz`.
    await resetDbForTests();
    const fixtureQueue = createImportQueue({ port, fileStore });
    fixtureQueue.add([loadFixtureFile('series-vol3.cbz')], 'comic');
    await waitForQueueIdle(fixtureQueue, 1);
    const [fixtureWorkBefore] = await workRepo.list();
    const authorsFromFixtureVol3 = fixtureWorkBefore!.authors;

    fixtureQueue.add([loadFixtureFile('series-vol1.cbz')], 'comic');
    await waitForQueueIdle(fixtureQueue, 2);
    const [fixtureWorkAfter] = await workRepo.list();
    const fixtureOrderedFiles = await workFileRepo.listByWork(fixtureWorkAfter!.id);
    expect(fixtureWorkAfter!.coverKey).toBe(fixtureOrderedFiles[0]!.coverKey);
    if (authorsFromFixtureVol3.length > 0) {
      expect(fixtureWorkAfter!.authors).toEqual(authorsFromFixtureVol3);
    }
  });

  it('keeps the custom cover of a series when an earlier volume is imported into it', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => new Blob(['cover'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore });
    queue.add([loadFixtureFile('series-vol3.cbz')], 'comic');
    await waitForQueueIdle(queue, 1);
    const [before] = await workRepo.list();
    const customCoverKey = 'covers/work-custom';
    await fileStore.put(customCoverKey, new Blob(['custom'], { type: 'image/webp' }));
    await workRepo.update(before!.id, { customCoverKey });

    queue.add([loadFixtureFile('series-vol1.cbz')], 'comic');
    await waitForQueueIdle(queue, 2);

    const works = await workRepo.list();
    expect(works).toHaveLength(1);
    const [first] = await workFileRepo.listByWork(before!.id);
    expect(works[0]!.coverKey).toBe(first!.coverKey);
    expect(works[0]!.coverKey).not.toBe(before!.coverKey);
    expect(works[0]!.customCoverKey).toBe(customCoverKey);
    expect(await (await fileStore.get(customCoverKey)).text()).toBe('custom');
  });

  it('applies batch selector Mangá to CBZ without Manga metadata while keeping EPUB as book', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => new Blob(['thumb'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore });

    queue.add([loadFixtureFile('no-comicinfo.cbz'), loadFixtureFile('book.epub')], 'manga');
    const items = await waitForQueueIdle(queue, 2);
    expect(items.map((item) => item.state)).toEqual(['done', 'done']);

    const works = await workRepo.list();
    const files = await workFileRepo.list();
    expect(works).toHaveLength(2);

    const cbzFile = files.find((file) => file.format === 'cbz')!;
    const epubFile = files.find((file) => file.format === 'epub')!;
    const cbzWork = await workRepo.get(cbzFile.workId);
    const epubWork = await workRepo.get(epubFile.workId);

    expect(cbzWork?.kind).toBe('manga');
    expect(epubWork?.kind).toBe('book');
  });

  it('groups EPUB 2 and EPUB 3 volumes of the same series and respects ComicInfo Manga tag under HQ selector', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => new Blob(['thumb'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore });

    queue.add(
      [
        loadFixtureFile('book.epub'),
        loadFixtureFile('book-epub2.epub'),
        loadFixtureFile('manga-rtl.cbz'),
      ],
      'comic',
    );
    const items = await waitForQueueIdle(queue, 3);
    expect(items.map((item) => item.state)).toEqual(['done', 'done', 'done']);

    const works = await workRepo.list();
    expect(works).toHaveLength(2);

    const epubSeriesWork = works.find((work) => work.kind === 'book')!;
    expect(epubSeriesWork.title).toBe('Saga Teste');
    const epubFiles = await workFileRepo.listByWork(epubSeriesWork.id);
    expect(epubFiles.map((file) => file.label)).toEqual(['Vol. 1', 'Vol. 2']);

    const mangaWork = works.find((work) => work.kind === 'manga');
    expect(mangaWork).toBeDefined();
  });

  it('on QuotaExceededError rolls back partial blob, writes no Dexie row, cancels remaining queued items and keeps earlier imports', async () => {
    const backing = new MemoryFileStore();
    let putCount = 0;

    // File 1 writes 2 blobs (file + cover: putCount 1 & 2).
    // File 2 writes its main file blob (putCount 3), then throws QuotaExceededError on cover (putCount 4),
    // exercising partial-blob cleanup in step 2 as well as queue cancellation for File 3.
    const quotaFileStore: FileStore = {
      async put(key: string, data: Blob): Promise<void> {
        putCount += 1;
        if (putCount === 4) {
          throw new DOMException('Disk full', 'QuotaExceededError');
        }
        await backing.put(key, data);
      },
      get: (key) => backing.get(key),
      delete: (key) => backing.delete(key),
      usage: (): Promise<FileStoreUsage> => backing.usage(),
    };

    const port = createInProcessWorkerPort({
      fileStore: quotaFileStore,
      makeThumbnail: async () => new Blob(['thumb'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore: quotaFileStore });

    queue.add(
      [
        loadFixtureFile('series-vol1.cbz'),
        loadFixtureFile('series-vol3.cbz'),
        loadFixtureFile('no-comicinfo.cbz'),
      ],
      'comic',
    );

    const items = await waitForQueueIdle(queue, 3);
    expect(items[0]?.state).toBe('done');
    expect(items[1]?.state).toBe('error');
    expect(items[1]?.message).toBe(IMPORT_ERROR_MESSAGES.quota);
    expect(items[2]?.state).toBe('cancelled');

    // Only file 1 exists in Dexie and in FileStore (no partial blob from file 2, nothing from file 3).
    const works = await workRepo.list();
    const files = await workFileRepo.list();
    expect(works).toHaveLength(1);
    expect(files).toHaveLength(1);
    expect(backing.keys()).toEqual([files[0]!.storageKey, files[0]!.coverKey!]);
  });

  it('rolls back both file and cover blobs and aborts the Dexie transaction when Dexie fails', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({
      fileStore,
      makeThumbnail: async () => new Blob(['thumb'], { type: 'image/webp' }),
    });
    const queue = createImportQueue({ port, fileStore });

    // Fail `workFileRepo.create` AFTER `workRepo.create` has already added a Work row inside `inWorkTransaction`.
    vi.spyOn(workFileRepo, 'create').mockRejectedValueOnce(new Error('Dexie write failed'));

    queue.add([loadFixtureFile('no-comicinfo.cbz')], 'comic');
    const items = await waitForQueueIdle(queue, 1);

    expect(items[0]?.state).toBe('error');
    expect(items[0]?.message).toBe(IMPORT_ERROR_MESSAGES.unknown);

    // Both blobs written by the worker were deleted during rollback.
    expect(fileStore.keys()).toEqual([]);
    expect(fileStore.deletedKeys()).toHaveLength(2);
    expect(fileStore.deletedKeys().some((key) => key.startsWith('files/'))).toBe(true);
    expect(fileStore.deletedKeys().some((key) => key.startsWith('covers/'))).toBe(true);

    // Neither WorkFile nor the new Work survived the aborted Dexie transaction.
    expect(await workRepo.list()).toEqual([]);
    expect(await workFileRepo.list()).toEqual([]);
  });

  it('surfaces unsupported format and main-thread adapter errors in PT-BR', async () => {
    const fileStore = new MemoryFileStore();
    const port = createInProcessWorkerPort({ fileStore });
    const queue = createImportQueue({
      port,
      fileStore,
      readEpub: async () => {
        throw new ImportAdapterError('corrupt', IMPORT_ERROR_MESSAGES.corrupt);
      },
    });

    queue.add([loadFixtureFile('unsupported.cbz'), loadFixtureFile('book.epub')], 'comic');
    const items = await waitForQueueIdle(queue, 2);

    expect(items[0]).toMatchObject({
      state: 'error',
      message: 'Formato não suportado',
    });
    expect(items[1]).toMatchObject({
      state: 'error',
      message: 'Arquivo corrompido ou ilegível',
    });
    expect(await workRepo.list()).toEqual([]);
    expect(await workFileRepo.list()).toEqual([]);
  });

  it('never leaves file extensions (.cbz, .cbr, .epub, .pdf) in Work titles or fallback labels', async () => {
    const fileStore = new MemoryFileStore();
    const rarEntries = await entriesFromZipFixture('no-comicinfo.cbz');
    const { extractor } = createSpyRarExtractor(rarEntries);
    const port = createInProcessWorkerPort({ fileStore, extractor });

    // Stub EPUB/PDF metadata with null titles for untitled standalone files so filename fallback runs for all 4 extensions.
    const untitledCbz = await buildCbzFile('aventura_espacial.cbz', [
      { name: '01.png', content: new Uint8Array([9, 8, 7]) },
    ]);
    const untitledCbr = new File([loadFixtureFile('series-vol1.cbr')], 'aventura_rar.cbr');
    const untitledEpub = new File([loadFixtureFile('book.epub')], 'conto_antigo.epub');
    const untitledPdf = new File([loadFixtureFile('document.pdf')], 'manual_tecnico.pdf');

    const queue = createImportQueue({
      port,
      fileStore,
      readEpub: async () => ({
        title: null,
        authors: [],
        description: null,
        series: null,
        seriesIndex: null,
        pageCount: null,
        cover: null,
      }),
      readPdf: async () => ({
        title: null,
        authors: [],
        description: null,
        series: null,
        seriesIndex: null,
        pageCount: 3,
        cover: null,
      }),
    });

    queue.add(
      [
        untitledCbz,
        untitledCbr,
        untitledEpub,
        untitledPdf,
        loadFixtureFile('series-vol1.cbz'),
        loadFixtureFile('no-comicinfo.cbz'),
      ],
      'comic',
    );

    const items = await waitForQueueIdle(queue, 6);
    expect(items.map((item) => item.state)).toEqual([
      'done',
      'done',
      'done',
      'done',
      'done',
      'done',
    ]);

    const extensionPattern = /\.(cbz|cbr|epub|pdf)$/i;
    const works = await workRepo.list();
    const files = await workFileRepo.list();

    expect(works.length).toBeGreaterThanOrEqual(5);
    for (const work of works) {
      expect(work.title).not.toMatch(extensionPattern);
    }
    for (const file of files) {
      expect(file.label).not.toMatch(extensionPattern);
      if (file.title !== null) {
        expect(file.title).not.toMatch(extensionPattern);
      }
    }

    expect(works.map((work) => work.title)).toEqual(
      expect.arrayContaining([
        'aventura espacial',
        'aventura rar',
        'conto antigo',
        'manual tecnico',
      ]),
    );
  });
});

describe('createLazyBrowserWorkerPort', () => {
  type Listener = (event: unknown) => void;

  class FakeWorker {
    static instances: FakeWorker[] = [];
    readonly posted: unknown[] = [];
    terminated = false;
    private readonly listeners = new Map<string, Listener[]>();

    constructor() {
      FakeWorker.instances.push(this);
    }

    addEventListener(type: string, listener: Listener): void {
      this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    postMessage(message: unknown): void {
      this.posted.push(message);
    }

    terminate(): void {
      this.terminated = true;
    }

    emit(type: string, event: unknown = {}): void {
      for (const listener of this.listeners.get(type) ?? []) {
        listener(event);
      }
    }
  }

  beforeEach(() => {
    FakeWorker.instances = [];
    vi.stubGlobal('Worker', FakeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const request = {
    type: 'inspect' as const,
    fileId: 'file-1',
    file: new File(['x'], 'a.cbz'),
  };

  it('spawns the worker lazily and reuses it while healthy', () => {
    const port = createLazyBrowserWorkerPort();
    expect(FakeWorker.instances).toHaveLength(0);

    port.postMessage(request);
    port.postMessage(request);

    expect(FakeWorker.instances).toHaveLength(1);
    expect(FakeWorker.instances[0]?.posted).toHaveLength(2);
  });

  it('terminates a crashed worker, notifies error listeners and spawns a fresh one next', () => {
    const port = createLazyBrowserWorkerPort();
    const onError = vi.fn();
    port.onError?.(onError);

    port.postMessage(request);
    const dead = FakeWorker.instances[0];
    dead?.emit('error');

    expect(dead?.terminated).toBe(true);
    expect(onError).toHaveBeenCalledTimes(1);

    port.postMessage(request);

    expect(FakeWorker.instances).toHaveLength(2);
    expect(FakeWorker.instances[1]?.posted).toEqual([request]);
    expect(dead?.posted).toHaveLength(1);
  });

  it('forwards worker messages to listeners', () => {
    const port = createLazyBrowserWorkerPort();
    const onMessage = vi.fn();
    port.onMessage(onMessage);

    port.postMessage(request);
    const response = { type: 'progress', fileId: 'file-1', state: 'hashing', percent: 10 };
    FakeWorker.instances[0]?.emit('message', { data: response });

    expect(onMessage).toHaveBeenCalledWith(response);
  });
});
