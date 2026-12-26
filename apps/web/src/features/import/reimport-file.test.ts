// @vitest-environment node
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FileFormat, WorkFile } from '@estante/shared';
import { resetDbForTests } from '../../data/db';
import { coverKey, fileKey, setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { progressRepo, workFileRepo, workRepo } from '../../data/repos';
import { workFileInput, workInput } from '../../data/repos/test-fixtures';
import type { RarExtractor } from './cbr';
import { createImportQueue } from './import-queue';
import {
  getReimportState,
  reimportFile,
  setReimportDepsForTests,
  startReimport,
  type ReimportDeps,
  type ReimportStep,
} from './reimport-file';
import { createInProcessWorkerPort, createManualWorkerPort } from './test-port';
import { loadFixture, readZipEntries } from './test-helpers';

const NEW_COVER = new Blob(['new cover'], { type: 'image/webp' });

let store: MemoryFileStore;

beforeEach(async () => {
  await resetDbForTests();
  store = new MemoryFileStore();
  setFileStore(store);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  setReimportDepsForTests();
  setFileStore(null);
});

const hashOf = async (blob: Blob): Promise<string> =>
  createHash('sha256')
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest('hex');

/** A record as the import left it, with its blobs gone from the device. */
async function lostFile(
  source: File,
  format: FileFormat,
  originalFormat: WorkFile['originalFormat'] = format,
): Promise<WorkFile> {
  const work = await workRepo.create(workInput());
  const hash = await hashOf(source);
  const created = await workFileRepo.create(
    workFileInput(work.id, {
      format,
      originalFormat,
      sourceSha256: hash,
      sha256: hash,
      sizeBytes: source.size,
    }),
  );
  return workFileRepo.update(created.id, {
    storageKey: fileKey(created.id, format),
    coverKey: coverKey(created.id),
  });
}

/** The in-process worker over `store`, counting how often it is terminated. */
function workerDeps(
  options: {
    extractor?: RarExtractor;
    fileStore?: MemoryFileStore;
    makeThumbnail?: () => Promise<Blob | null>;
  } = {},
) {
  const terminate = vi.fn();
  const fileStore = options.fileStore ?? store;
  const createPort = vi.fn(() => ({
    ...createInProcessWorkerPort({
      fileStore,
      extractor: options.extractor,
      makeThumbnail: options.makeThumbnail ?? (async () => NEW_COVER),
    }),
    terminate,
  }));
  const deps = { createPort, fileStore } satisfies ReimportDeps;
  return { deps, createPort, terminate };
}

const writes = (fileStore: MemoryFileStore) =>
  fileStore.calls.filter((call) => call.method !== 'get');

/** A RAR extractor that serves the pages of the matching `.cbz` fixture. */
async function rarExtractor(): Promise<RarExtractor> {
  const entries = (await readZipEntries(loadFixture('series-vol1.cbz'))).map((entry) => ({
    name: entry.name,
    data: new Blob([new Uint8Array(entry.bytes)]),
  }));
  return {
    open: async () => ({
      hasEncryptedData: async () => false,
      extractAll: async () => entries,
      close: async () => undefined,
    }),
  };
}

describe('reimportFile', () => {
  it('stores the same source again under the same keys, with its cover, and keeps progress', async () => {
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    await progressRepo.recordReadingSession({
      workFileId: file.id,
      locator: { type: 'cbz', pageIndex: 2, total: 3 },
      fraction: 1,
      reachedEnd: true,
    });
    const before = await progressRepo.getByWorkFileId(file.id);
    const { deps, terminate } = workerDeps();
    const steps: ReimportStep[] = [];

    const outcome = await reimportFile(file, source, (step) => steps.push(step), deps);

    expect(outcome).toEqual({ status: 'done', sha256: file.sha256, sizeBytes: source.size });
    expect(store.has(file.storageKey)).toBe(true);
    expect(store.has(file.coverKey!)).toBe(true);
    expect(await progressRepo.getByWorkFileId(file.id)).toEqual(before);
    expect(steps.map((step) => step.phase)).toContain('reading');
    expect(steps.at(-1)).toEqual({ phase: 'saving' });
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('refuses a different file and writes nothing', async () => {
    const file = await lostFile(loadFixture('series-vol1.cbz'), 'cbz');
    const update = vi.spyOn(workFileRepo, 'update');
    const { deps, terminate } = workerDeps();

    const outcome = await reimportFile(
      file,
      loadFixture('no-comicinfo.cbz'),
      () => undefined,
      deps,
    );

    expect(outcome).toEqual({ status: 'error', reason: 'different' });
    expect(writes(store)).toEqual([]);
    expect(update).not.toHaveBeenCalled();
    expect(await workFileRepo.get(file.id)).toEqual(file);
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('converts a .cbr again and records the size and hash of the new .cbz', async () => {
    const source = loadFixture('series-vol1.cbr');
    const file = await lostFile(source, 'cbz', 'cbr');
    const { deps } = workerDeps({ extractor: await rarExtractor() });
    const steps: ReimportStep[] = [];

    const outcome = await reimportFile(file, source, (step) => steps.push(step), deps);

    const stored = await store.get(file.storageKey);
    const record = await workFileRepo.get(file.id);
    expect(outcome.status).toBe('done');
    expect(steps.map((step) => step.phase)).toContain('converting');
    expect(record).toMatchObject({
      sourceSha256: file.sourceSha256,
      sha256: await hashOf(stored),
      sizeBytes: stored.size,
    });
  });

  it('makes an EPUB cover again only when the stored one is missing', async () => {
    const source = loadFixture('book.epub');
    const file = await lostFile(source, 'epub');
    const readCover = vi.fn(async () => NEW_COVER);
    const { deps } = workerDeps();

    await reimportFile(file, source, () => undefined, { ...deps, readCover });
    expect(readCover).toHaveBeenCalledTimes(1);
    expect(store.has(file.coverKey!)).toBe(true);

    readCover.mockClear();
    await reimportFile(file, source, () => undefined, { ...deps, readCover });
    expect(readCover).not.toHaveBeenCalled();
    expect(store.has(file.coverKey!)).toBe(true);
  });

  it('makes an EPUB cover again when the stored one is empty', async () => {
    const source = loadFixture('book.epub');
    const file = await lostFile(source, 'epub');
    await store.put(file.coverKey!, new Blob([]));
    const { deps } = workerDeps();

    await reimportFile(file, source, () => undefined, {
      ...deps,
      readCover: async () => NEW_COVER,
    });
    expect((await store.get(file.coverKey!)).size).toBe(NEW_COVER.size);
  });

  it('finishes without a cover when making it fails', async () => {
    const source = loadFixture('book.epub');
    const file = await lostFile(source, 'epub');
    const { deps } = workerDeps();

    const outcome = await reimportFile(file, source, () => undefined, {
      ...deps,
      readCover: async () => {
        throw new Error('no cover');
      },
    });

    expect(outcome.status).toBe('done');
    expect(store.has(file.storageKey)).toBe(true);
    expect(store.has(file.coverKey!)).toBe(false);
  });

  it('reports a full device and leaves a cover that was already there', async () => {
    class FullStore extends MemoryFileStore {
      override async put(key: string, data: Blob): Promise<void> {
        if (key.startsWith('files/')) {
          throw new DOMException('full', 'QuotaExceededError');
        }
        await super.put(key, data);
      }
    }
    const full = new FullStore();
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    await full.put(file.coverKey!, NEW_COVER);
    const { deps, terminate } = workerDeps({ fileStore: full });

    const outcome = await reimportFile(file, source, () => undefined, deps);

    expect(outcome).toEqual({ status: 'error', reason: 'quota' });
    expect(full.has(file.coverKey!)).toBe(true);
    expect(await workFileRepo.get(file.id)).toEqual(file);
    expect(terminate).toHaveBeenCalledTimes(1);
  });

  it('turns a crashed worker into an error and terminates it', async () => {
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    const manual = createManualWorkerPort();
    const terminate = vi.fn();

    const running = reimportFile(file, source, () => undefined, {
      createPort: () => ({ ...manual.port, terminate }),
      fileStore: store,
    });
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));
    manual.emitFatalError();

    expect(await running).toEqual({ status: 'error', reason: 'failed' });
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(writes(store)).toEqual([]);
  });

  it('runs beside a busy import queue: both finish', async () => {
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    const queue = createImportQueue({
      port: createInProcessWorkerPort({ fileStore: store, makeThumbnail: async () => NEW_COVER }),
      fileStore: store,
      ensurePersistentStorage: async () => true,
    });
    const { deps } = workerDeps();

    queue.add([loadFixture('no-comicinfo.cbz')], 'comic');
    const outcome = await reimportFile(file, source, () => undefined, deps);
    await vi.waitFor(() => expect(queue.getSnapshot()[0]?.state).toBe('done'));

    expect(outcome.status).toBe('done');
    expect(store.has(file.storageKey)).toBe(true);
    expect((await workFileRepo.list()).length).toBe(2);
  });

  it('leaves no blob behind when the file is deleted while it is stored', async () => {
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    const { deps } = workerDeps({
      makeThumbnail: async () => {
        await workRepo.softDeleteFiles([file.id]);
        return NEW_COVER;
      },
    });

    const outcome = await reimportFile(file, source, () => undefined, deps);

    expect(outcome).toEqual({ status: 'gone' });
    expect(store.keys()).toEqual([]);
  });

  it('writes nothing when the file was deleted before storing', async () => {
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    await workRepo.softDeleteFiles([file.id]);
    store.calls.length = 0;
    const { deps } = workerDeps();

    expect(await reimportFile(file, source, () => undefined, deps)).toEqual({ status: 'gone' });
    expect(store.keys()).toEqual([]);
    expect(store.calls.filter((call) => call.method === 'put')).toEqual([]);
  });
});

describe('startReimport', () => {
  it('runs one job per file, and tells when it finished', async () => {
    const source = loadFixture('series-vol1.cbz');
    const file = await lostFile(source, 'cbz');
    const { deps, createPort } = workerDeps();
    setReimportDepsForTests(deps);

    const first = startReimport(file, source);
    const second = startReimport(file, source);

    expect(second).toBe(first);
    expect(getReimportState(file.id)).toMatchObject({ running: true, version: 0 });
    await first;
    expect(createPort).toHaveBeenCalledTimes(1);
    expect(getReimportState(file.id)).toMatchObject({
      running: false,
      failure: null,
      version: 1,
      written: { sha256: file.sha256, sizeBytes: source.size },
    });
  });
});
