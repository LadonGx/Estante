import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDbForTests } from '../../data/db';
import { setFileStore, type FileStoreUsage } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { appSettingsRepo, progressRepo, workFileRepo, workRepo } from '../../data/repos';
import { workFileInput, workInput } from '../../data/repos/test-fixtures';
import { initAppSettings } from '../../data/app-settings-init';
import {
  createImportQueue,
  type ImportQueue,
  type ImportQueueDeps,
  type ImportQueueItem,
} from './import-queue';
import { IMPORT_ERROR_MESSAGES, IMPORT_QUEUE_ERROR_MESSAGES } from './messages';
import { setReimportDepsForTests, startReimport } from './reimport-file';
import { fakeImage, makeZip } from './test-helpers';
import { createInProcessWorkerPort, createManualWorkerPort } from './test-port';

const COVER = new Blob(['thumb'], { type: 'image/webp' });

/** A memory store that can be told to fail, and to report a quota. */
class TestStore extends MemoryFileStore {
  failPut: (key: string) => Error | null = () => null;
  failGet: (key: string) => Error | null = () => null;
  quotaBytes: number | null = null;
  usedBytes = 0;

  override async put(key: string, data: Blob): Promise<void> {
    const error = this.failPut(key);
    if (error) throw error;
    await super.put(key, data);
  }

  override async get(key: string): Promise<File> {
    const error = this.failGet(key);
    if (error) throw error;
    return super.get(key);
  }

  override async usage(): Promise<FileStoreUsage> {
    return { usedBytes: this.usedBytes, quotaBytes: this.quotaBytes };
  }
}

function loadFixture(name: string): File {
  const bytes = readFileSync(path.resolve(__dirname, '__fixtures__', name));
  return new File([new Uint8Array(bytes)], name);
}

const full = (): Error => new DOMException('full', 'QuotaExceededError');

/** Fails the `files/` writes whose turn number (from 1) is listed. */
function failFileWrites(store: TestStore, ...turns: number[]): void {
  let turn = 0;
  store.failPut = (key) => {
    if (!key.startsWith('files/')) return null;
    turn += 1;
    return turns.includes(turn) ? full() : null;
  };
}

let store: TestStore;
let seed = 0;

async function cbz(name: string, comicInfo?: Record<string, string>): Promise<File> {
  seed += 1;
  const entries = [{ name: '01.png', data: fakeImage(seed, 32) }];
  if (comicInfo) {
    const tags = Object.entries(comicInfo)
      .map(([tag, value]) => `<${tag}>${value}</${tag}>`)
      .join('');
    entries.push({
      name: 'ComicInfo.xml',
      data: new TextEncoder().encode(`<?xml version="1.0"?><ComicInfo>${tags}</ComicInfo>`),
    });
  }
  return new File([await makeZip(entries)], name);
}

function createQueue(overrides: Partial<ImportQueueDeps> = {}): ImportQueue {
  return createImportQueue({
    port: createInProcessWorkerPort({ fileStore: store, makeThumbnail: async () => COVER }),
    fileStore: store,
    ensurePersistentStorage: async () => true,
    ...overrides,
  });
}

const OPEN = new Set(['queued', 'reading', 'converting', 'extracting', 'saving']);

/** Waits until the loop stops: everything ended, or the queue paused. */
async function settle(queue: ImportQueue): Promise<readonly ImportQueueItem[]> {
  await vi.waitFor(
    () => {
      const { state } = queue.getStatus();
      expect(state).not.toBe('running');
      if (state === 'idle') {
        expect(queue.getSnapshot().filter((item) => OPEN.has(item.state))).toEqual([]);
      }
    },
    { timeout: 4000, interval: 5 },
  );
  return queue.getSnapshot();
}

async function run(queue: ImportQueue, files: File[]): Promise<readonly ImportQueueItem[]> {
  queue.add(files, 'comic');
  return settle(queue);
}

const states = (queue: ImportQueue) => queue.getSnapshot().map((item) => item.state);
const titles = async () => (await workRepo.list()).map((work) => work.title).sort();

beforeEach(async () => {
  await resetDbForTests();
  await initAppSettings();
  store = new TestStore();
  setFileStore(store);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  setReimportDepsForTests();
  setFileStore(null);
});

describe('batch', () => {
  it('turns 5 chapters in any order into one work with 5 ordered chapters', async () => {
    const files = await Promise.all(
      [3, 1, 5, 2, 4].map((n) => cbz(`Cronicas da Neblina ${n}.cbz`)),
    );
    const queue = createQueue();
    const items = await run(queue, files);

    const [work, ...others] = await workRepo.list();
    expect(others).toEqual([]);
    expect(work?.title).toBe('Cronicas da Neblina');
    expect((await workFileRepo.listByWork(work!.id)).map((file) => file.label)).toEqual(
      [1, 2, 3, 4, 5].map((n) => `Cap. ${n}`),
    );
    expect(items.map((item) => item.displayName)).toEqual(
      [3, 1, 5, 2, 4].map((n) => `Cronicas da Neblina, Cap. ${n}`),
    );
    expect(items.map((item) => item.outcome)).toEqual([
      'new',
      'joined',
      'joined',
      'joined',
      'joined',
    ]);
  });

  it('lets only names of the same batch vouch for a bare number', async () => {
    const queue = createQueue();
    await run(queue, [await cbz('Neblina 3.cbz')]);
    await run(queue, [await cbz('Neblina 4.cbz')]);

    expect(await titles()).toEqual(['Neblina 3', 'Neblina 4']);
  });

  it('does not let a file removed during the storage request vouch for a number', async () => {
    let allow: (granted: boolean) => void = () => undefined;
    const queue = createQueue({
      ensurePersistentStorage: () => new Promise<boolean>((resolve) => (allow = resolve)),
    });
    queue.add([await cbz('Neblina 3.cbz'), await cbz('Neblina 4.cbz')], 'comic');
    queue.remove(queue.getSnapshot()[1]!.id);
    allow(true);
    await settle(queue);

    expect(await titles()).toEqual(['Neblina 3']);
  });

  it('does not let a file removed while the series are read vouch for a number', async () => {
    const queue = createQueue();
    vi.spyOn(workRepo, 'listComicSeriesKeys').mockImplementation(async () => {
      queue.remove(queue.getSnapshot()[1]!.id);
      return new Set<string>();
    });
    await run(queue, [await cbz('Neblina 3.cbz'), await cbz('Neblina 4.cbz')]);

    expect(await titles()).toEqual(['Neblina 3']);
  });

  it('lets a later batch see the series the earlier ones created', async () => {
    const queue = createQueue();
    await run(queue, [await cbz('Neblina Cap 1.cbz')]);
    const items = await run(queue, [await cbz('Neblina 3.cbz')]);

    expect(await titles()).toEqual(['Neblina']);
    expect(items[1]).toMatchObject({ outcome: 'joined', displayName: 'Neblina, Cap. 3' });
  });

  it('reads the setting and the series once per add(), also across a pause and a removal', async () => {
    const settings = vi.spyOn(appSettingsRepo, 'get');
    const keys = vi.spyOn(workRepo, 'listComicSeriesKeys');
    failFileWrites(store, 2);
    const queue = createQueue();
    await run(queue, [
      await cbz('Neblina 1.cbz'),
      await cbz('Neblina 2.cbz'),
      await cbz('Neblina 3.cbz'),
      await cbz('Neblina 4.cbz'),
    ]);
    queue.remove(queue.getSnapshot()[2]!.id);
    queue.resume();
    await settle(queue);

    expect(settings).toHaveBeenCalledTimes(1);
    expect(keys).toHaveBeenCalledTimes(1);
    expect((await workFileRepo.list()).map((file) => file.number).sort()).toEqual([1, 2, 4]);
  });

  it('shows the clean name until the batch starts, then the interpreted one', async () => {
    const manual = createManualWorkerPort();
    const queue = createQueue({ port: manual.port });
    queue.add([await cbz('[Grupo] Neblina Cap 1 (Digital).cbz')], 'comic');
    queue.add([await cbz('[Grupo] Horizonte_de_Cobre #3.cbz')], 'comic');

    const waiting = queue.getSnapshot()[1]!.displayName;
    expect(waiting).toBe('Horizonte de Cobre #3');
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));
    expect(queue.getSnapshot().map((item) => item.displayName)).toEqual([
      'Neblina, Cap. 1',
      waiting,
    ]);
  });

  it.each([
    ['the setting', () => vi.spyOn(appSettingsRepo, 'get')],
    ['the series', () => vi.spyOn(workRepo, 'listComicSeriesKeys')],
  ])('shows an error, importing nothing, when %s cannot be read', async (_, spy) => {
    spy().mockRejectedValueOnce(new Error('read failed'));
    const queue = createQueue();
    const items = await run(queue, [await cbz('Neblina 1.cbz'), await cbz('Neblina 2.cbz')]);

    expect(items[0]).toMatchObject({
      state: 'error',
      message: IMPORT_QUEUE_ERROR_MESSAGES.libraryRead,
    });
    // The next file reads again, with the names of the whole batch.
    expect(items[1]).toMatchObject({ state: 'done', displayName: 'Neblina, Cap. 2' });
    expect(await workFileRepo.list()).toHaveLength(1);
  });
});

describe('names, ComicInfo and grouping', () => {
  it('ignores the name of a .cbz that is really a PDF or an EPUB', async () => {
    const pdf = new File([loadFixture('document.pdf')], 'Neblina Cap 05.cbz');
    const epub = new File([loadFixture('book.epub')], 'Neblina Cap 06.cbz');
    const queue = createQueue({
      readPdf: async () => ({
        title: null,
        authors: [],
        description: null,
        series: null,
        seriesIndex: null,
        pageCount: 1,
        cover: null,
      }),
    });
    const items = await run(queue, [pdf, epub]);

    expect(items.map((item) => item.state)).toEqual(['done', 'done']);
    expect(items[0]?.displayName).toBe('Neblina Cap 05');
    const files = await workFileRepo.list();
    const stored = files.find((file) => file.format === 'pdf')!;
    expect(stored).toMatchObject({ number: null, volume: null, title: null });
    expect(await workRepo.get(stored.workId)).toMatchObject({
      title: 'Neblina Cap 05',
      seriesKey: null,
    });
    expect(files.find((file) => file.format === 'epub')!.number).toBeNull();
  });

  it.each([
    [{ Series: 'Valkíria de Ferro' }, 'Valkíria de Ferro', 2, 10],
    [{ Number: '7' }, 'Neblina', 2, 7],
    [{ Volume: '9' }, 'Neblina', 9, 10],
    [{ Series: '   ' }, 'Neblina', 2, 10],
  ])('takes %o from ComicInfo and the rest from the name', async (info, series, volume, number) => {
    await run(createQueue(), [await cbz('Neblina v02 c010.cbz', info)]);

    const [work] = await workRepo.list();
    const [file] = await workFileRepo.list();
    expect(work?.title).toBe(series);
    expect(file).toMatchObject({ volume, number });
  });

  it('takes the chapter title from ComicInfo first, then from the name', async () => {
    const queue = createQueue();
    await run(queue, [
      await cbz('Neblina Cap 1 - O Observatorio.cbz'),
      await cbz('Neblina Cap 2 - O Farol.cbz', { Title: 'A Torre' }),
      await cbz('Cartas do Mar Interior.cbz'),
    ]);

    const files = await workFileRepo.list();
    expect(files.map((file) => file.title).sort()).toEqual(['A Torre', 'O Observatorio', null]);
  });

  it('keeps the ComicInfo title for a work without a series, else the clean name', async () => {
    const queue = createQueue();
    const items = await run(queue, [
      await cbz('[Grupo] arquivo_1.cbz', { Title: 'Cartas do Mar Interior' }),
      await cbz('[Grupo] Cidade_2049 (Digital).cbz'),
      await cbz('Cap 05 - O Observatorio.cbz'),
    ]);

    expect(await titles()).toEqual([
      'Cap 05 - O Observatorio',
      'Cartas do Mar Interior',
      'Cidade 2049',
    ]);
    expect(items.map((item) => item.displayName)).toEqual([
      'Cartas do Mar Interior',
      'Cidade 2049',
      'Cap 05 - O Observatorio',
    ]);
    const marked = (await workFileRepo.list()).find((file) => file.number === 5);
    expect(marked).toMatchObject({ title: 'O Observatorio', label: 'Cap. 5' });
  });

  it('reports a new work with a synopsis apart from one without', async () => {
    const queue = createQueue();
    const withSynopsis = await run(queue, [
      await cbz('Crônicas da Neblina v01.cbz', { Summary: 'Uma viagem pela neblina.' }),
    ]);
    expect(withSynopsis.at(-1)).toMatchObject({ state: 'done', outcome: 'new-with-synopsis' });

    const withoutSynopsis = await run(queue, [await cbz('Valkíria de Ferro v01.cbz')]);
    expect(withoutSynopsis.at(-1)).toMatchObject({ state: 'done', outcome: 'new' });

    const blankSynopsis = await run(queue, [
      await cbz('Cartas do Mar Interior v01.cbz', { Summary: '   ' }),
    ]);
    expect(blankSynopsis.at(-1)).toMatchObject({ state: 'done', outcome: 'new' });
  });

  it('does what it did before with the option off', async () => {
    await appSettingsRepo.update({ organizeByFileName: false });
    const keys = vi.spyOn(workRepo, 'listComicSeriesKeys');
    const items = await run(createQueue(), [
      await cbz('[Grupo] Neblina_Cap_05.cbz'),
      await cbz('[Grupo] Neblina_Cap_06.cbz'),
    ]);

    expect(await titles()).toEqual(['[Grupo] Neblina Cap 05', '[Grupo] Neblina Cap 06']);
    for (const file of await workFileRepo.list()) {
      expect(file).toMatchObject({ number: null, volume: null, title: null });
      expect(file.label).toContain('[Grupo]');
    }
    expect(items[0]?.displayName).toBe('[Grupo] Neblina Cap 05');
    expect(keys).not.toHaveBeenCalled();
  });

  it.each([true, false])('keeps comics and books apart (organize: %s)', async (organize) => {
    await appSettingsRepo.update({ organizeByFileName: organize });
    const queue = createQueue();
    // `book.epub` belongs to the series "Saga Teste".
    await run(queue, [
      loadFixture('book.epub'),
      await cbz('um.cbz', { Series: 'Saga Teste' }),
      await cbz('dois.cbz', { Series: 'Saga Teste' }),
      loadFixture('book-epub2.epub'),
    ]);

    const works = await workRepo.list();
    expect(works).toHaveLength(2);
    expect(works.map((work) => work.seriesKey)).toEqual(['saga teste', 'saga teste']);
    for (const work of works) {
      const formats = (await workFileRepo.listByWork(work.id)).map((file) => file.format);
      expect(formats).toHaveLength(2);
      expect(new Set(formats).size).toBe(1);
    }
  });

  it('keeps giving both families to a work that already mixes them, renaming nothing', async () => {
    const mixed = await workRepo.create(
      workInput({ title: 'Saga (minha)', seriesKey: 'saga teste', authors: ['Eu'] }),
    );
    await workFileRepo.create(workFileInput(mixed.id, { format: 'cbz' }));
    await workFileRepo.create(workFileInput(mixed.id, { format: 'epub' }));

    const items = await run(createQueue(), [
      loadFixture('book.epub'),
      await cbz('Saga Teste Cap 9.cbz'),
    ]);

    expect(await workRepo.list()).toHaveLength(1);
    expect(await workFileRepo.listByWork(mixed.id)).toHaveLength(4);
    expect(await workRepo.get(mixed.id)).toMatchObject({
      title: 'Saga (minha)',
      sortTitle: mixed.sortTitle,
      authors: ['Eu'],
    });
    expect(items[1]?.displayName).toBe('Saga (minha), Cap. 9');
  });

  it('looks only at the active files to tell the family', async () => {
    const work = await workRepo.create(workInput({ seriesKey: 'neblina' }));
    const comic = await workFileRepo.create(workFileInput(work.id, { format: 'cbz' }));
    await workFileRepo.create(workFileInput(work.id, { format: 'epub' }));
    await workRepo.softDeleteFiles([comic.id]);

    await run(createQueue(), [await cbz('Neblina Cap 2.cbz')]);

    expect(await workRepo.list()).toHaveLength(2);
    expect(await workFileRepo.listByWork(work.id)).toHaveLength(1);
  });
});

describe('pause', () => {
  const three = async () => [
    await cbz('Neblina 1.cbz'),
    await cbz('Neblina 2.cbz'),
    await cbz('Neblina 3.cbz'),
  ];

  async function expectEachOnce(numbers: number[]): Promise<void> {
    const files = await workFileRepo.list();
    expect(files.map((file) => file.number).sort()).toEqual(numbers);
    expect(store.keys().filter((key) => key.startsWith('files/'))).toHaveLength(numbers.length);
  }

  it('stops at the file that does not fit and continues from it, in order', async () => {
    failFileWrites(store, 2);
    const queue = createQueue();
    await run(queue, await three());

    expect(states(queue)).toEqual(['done', 'paused', 'queued']);
    expect(queue.getStatus()).toEqual({ state: 'paused', missingBytes: null });
    expect(await workFileRepo.list()).toHaveLength(1);

    const order: string[] = [];
    queue.subscribe(() => {
      const reading = queue.getSnapshot().find((item) => item.state === 'reading');
      if (reading && order.at(-1) !== reading.fileName) order.push(reading.fileName);
    });
    queue.resume();
    await settle(queue);

    expect(order).toEqual(['Neblina 2.cbz', 'Neblina 3.cbz']);
    expect(states(queue)).toEqual(['done', 'done', 'done']);
    await expectEachOnce([1, 2, 3]);
  });

  it('pauses again when the file still does not fit', async () => {
    failFileWrites(store, 1, 2);
    const queue = createQueue();
    await run(queue, await three());
    queue.resume();
    await settle(queue);

    expect(states(queue)).toEqual(['paused', 'queued', 'queued']);
    queue.resume();
    await settle(queue);
    await expectEachOnce([1, 2, 3]);
  });

  it('takes resume() from inside a listener, twice, without losing or repeating a file', async () => {
    failFileWrites(store, 2);
    const queue = createQueue();
    let resumed = false;
    queue.subscribe(() => {
      if (resumed || queue.getStatus().state !== 'paused') return;
      resumed = true;
      queue.resume();
      queue.resume();
    });
    await run(queue, await three());

    expect(resumed).toBe(true);
    expect(states(queue)).toEqual(['done', 'done', 'done']);
    await expectEachOnce([1, 2, 3]);
  });

  it('takes add() and remove() from inside a listener while it stops', async () => {
    failFileWrites(store, 2);
    const later = await cbz('Neblina 4.cbz');
    const queue = createQueue();
    let done = false;
    queue.subscribe(() => {
      if (done || queue.getStatus().state !== 'paused') return;
      done = true;
      queue.remove(queue.getSnapshot()[2]!.id);
      queue.add([later], 'comic');
    });
    await run(queue, await three());

    expect(states(queue)).toEqual(['done', 'paused', 'queued']);
    queue.resume();
    await settle(queue);
    await expectEachOnce([1, 2, 4]);
  });

  it('keeps files added while paused waiting', async () => {
    failFileWrites(store, 1);
    const queue = createQueue();
    await run(queue, [await cbz('Neblina 1.cbz')]);
    queue.add([await cbz('Neblina 2.cbz')], 'comic');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(states(queue)).toEqual(['paused', 'queued']);
    expect(queue.getStatus().state).toBe('paused');
    queue.resume();
    await settle(queue);
    expect(states(queue)).toEqual(['done', 'done']);
  });

  it('stays paused when the paused item is removed, and idles with nothing waiting', async () => {
    failFileWrites(store, 1);
    const queue = createQueue();
    await run(queue, [await cbz('Neblina 1.cbz'), await cbz('Neblina 2.cbz')]);

    queue.remove(queue.getSnapshot()[0]!.id);
    expect(queue.getStatus().state).toBe('paused');
    expect(states(queue)).toEqual(['queued']);

    queue.remove(queue.getSnapshot()[0]!.id);
    expect(queue.getStatus()).toEqual({ state: 'idle', missingBytes: null });
    expect(queue.getSnapshot()).toEqual([]);
    queue.resume();
    expect(await workFileRepo.list()).toEqual([]);
  });

  it('removes only failed, paused or waiting items', async () => {
    const queue = createQueue();
    queue.add(
      [await cbz('Neblina 1.cbz'), loadFixture('unsupported.cbz'), await cbz('Neblina 2.cbz')],
      'comic',
    );
    queue.remove(queue.getSnapshot()[2]!.id);
    await settle(queue);
    expect(states(queue)).toEqual(['done', 'error']);

    queue.remove(queue.getSnapshot()[0]!.id);
    queue.remove(queue.getSnapshot()[1]!.id);
    expect(states(queue)).toEqual(['done']);
    expect(await workFileRepo.list()).toHaveLength(1);
  });

  it('does not remove the file in progress, even while it still reads "queued"', async () => {
    const manual = createManualWorkerPort();
    const queue = createQueue({ port: manual.port });
    queue.add([await cbz('Neblina 1.cbz')], 'comic');
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));
    expect(states(queue)).toEqual(['queued']);

    queue.remove(queue.getSnapshot()[0]!.id);

    expect(queue.getSnapshot()).toHaveLength(1);
  });

  it('removes the paused file even after resume() from the same listener', async () => {
    failFileWrites(store, 1);
    const queue = createQueue();
    let done = false;
    queue.subscribe(() => {
      if (done || queue.getStatus().state !== 'paused') return;
      done = true;
      queue.resume();
      queue.remove(queue.getSnapshot()[0]!.id);
    });
    await run(queue, await three());

    expect(states(queue)).toEqual(['done', 'done']);
    await expectEachOnce([2, 3]);
  });

  it('pauses on a quota reported while reading the file', async () => {
    const manual = createManualWorkerPort();
    const queue = createQueue({ port: manual.port });
    queue.add([await cbz('Neblina 1.cbz'), await cbz('Neblina 2.cbz')], 'comic');
    await vi.waitFor(() => expect(manual.requests).toHaveLength(1));
    manual.emit({
      type: 'error',
      fileId: manual.requests[0]!.fileId,
      reason: 'quota',
      message: IMPORT_ERROR_MESSAGES.quota,
    });
    await settle(queue);

    expect(states(queue)).toEqual(['paused', 'queued']);
  });

  it('pauses on a full database, after removing the new blobs', async () => {
    // How Dexie hands over the browser's error.
    vi.spyOn(workFileRepo, 'create').mockRejectedValueOnce(
      Object.assign(new Error('aborted'), { name: 'AbortError', inner: full() }),
    );
    const queue = createQueue();
    await run(queue, [await cbz('Neblina 1.cbz'), await cbz('Neblina 2.cbz')]);

    expect(states(queue)).toEqual(['paused', 'queued']);
    expect(store.keys()).toEqual([]);
    expect(await workRepo.list()).toEqual([]);

    queue.resume();
    await settle(queue);
    await expectEachOnce([1, 2]);
  });

  it.each([
    ['without a quota', null, 0, () => null],
    ['with room left by the estimate', 10_000, 0, () => null],
    ['with too little room', 10_000, 9_900, (size: number) => size - 100],
  ])('estimates the missing bytes %s', async (_, quota, used, expected) => {
    store.quotaBytes = quota;
    store.usedBytes = used;
    failFileWrites(store, 1);
    const file = await cbz('Neblina 1.cbz');
    const queue = createQueue();
    await run(queue, [file]);

    expect(queue.getStatus()).toEqual({ state: 'paused', missingBytes: expected(file.size) });
  });

  it('keeps the same status object until something changes', async () => {
    failFileWrites(store, 1);
    const queue = createQueue();
    const idle = queue.getStatus();
    expect(queue.getStatus()).toBe(idle);
    await run(queue, [await cbz('Neblina 1.cbz')]);
    const paused = queue.getStatus();
    queue.add([await cbz('Neblina 2.cbz')], 'comic');

    expect(queue.getStatus()).toBe(paused);
  });
});

describe('a listener that throws', () => {
  it('costs no file: the item stays done, the next one runs and the others are still told', async () => {
    const queue = createQueue();
    queue.subscribe(() => {
      if (states(queue).includes('done')) throw new Error('listener failed');
    });
    const seen: string[] = [];
    queue.subscribe(() => seen.push(states(queue).join()));

    await run(queue, [await cbz('Neblina 1.cbz'), await cbz('Neblina 2.cbz')]);

    expect(states(queue)).toEqual(['done', 'done']);
    const files = await workFileRepo.list();
    expect(files).toHaveLength(2);
    for (const file of files) {
      expect(store.has(file.storageKey)).toBe(true);
      expect(store.has(file.coverKey!)).toBe(true);
    }
    expect(seen).toContain('done,queued');
    expect(seen.at(-1)).toBe('done,done');
    expect(console.error).toHaveBeenCalledWith(
      'A listener of the import queue failed',
      expect.any(Error),
    );
  });
});

describe('files the device lost', () => {
  /** Imports `file`, gives it progress, and lets the device lose its bytes. */
  async function lost(file: File, lose: 'missing' | 'empty' = 'missing') {
    await run(createQueue(), [file]);
    const record = (await workFileRepo.list())[0]!;
    await progressRepo.recordReadingSession({
      workFileId: record.id,
      locator: { type: 'cbz', pageIndex: 0, total: 1 },
      fraction: 0.5,
      reachedEnd: false,
    });
    if (lose === 'missing') await store.delete(record.storageKey);
    else await store.put(record.storageKey, new Blob([]));
    await store.put(record.coverKey!, new Blob(['old cover']));
    store.calls.length = 0;
    return {
      record,
      work: (await workRepo.get(record.workId))!,
      progress: await progressRepo.getByWorkFileId(record.id),
    };
  }

  const coverText = async (key: string) => (await store.get(key)).text();
  const puts = () => store.calls.filter((call) => call.method === 'put').map((call) => call.key);

  async function expectUntouched(before: Awaited<ReturnType<typeof lost>>): Promise<void> {
    expect(await workFileRepo.get(before.record.id)).toEqual(before.record);
    expect(await workRepo.get(before.work.id)).toEqual(before.work);
    expect(await progressRepo.getByWorkFileId(before.record.id)).toEqual(before.progress);
    expect(await coverText(before.record.coverKey!)).toBe('old cover');
  }

  it.each(['missing', 'empty'] as const)('restores a file whose bytes are %s', async (how) => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file, how);

    const items = await run(createQueue(), [file]);

    expect(items[0]).toMatchObject({
      state: 'done',
      outcome: 'restored',
      workId: before.work.id,
      coverKey: before.record.coverKey,
      displayName: 'Neblina, Cap. 1',
    });
    expect(puts()).toEqual([before.record.storageKey]);
    expect((await store.get(before.record.storageKey)).size).toBe(file.size);
    expect(await coverText(before.record.coverKey!)).toBe('old cover');
    expect(await progressRepo.getByWorkFileId(before.record.id)).toEqual(before.progress);
    expect(await workFileRepo.list()).toEqual([
      { ...before.record, updatedAt: expect.any(String) },
    ]);
  });

  it('says duplicate, writing nothing, while the bytes are there', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    await run(createQueue(), [file]);
    store.calls.length = 0;
    const [record] = await workFileRepo.list();

    const items = await run(createQueue(), [file]);

    expect(items[0]).toMatchObject({
      state: 'duplicate',
      outcome: 'duplicate',
      workId: record!.workId,
      coverKey: record!.coverKey,
      displayName: 'Neblina, Cap. 1',
    });
    expect(puts()).toEqual([]);
  });

  it('never restores on an error that is not a confirmed absence', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    await run(createQueue(), [file]);
    store.calls.length = 0;
    store.failGet = () => new DOMException('locked', 'NotReadableError');

    const items = await run(createQueue(), [file]);

    expect(items[0]).toMatchObject({ state: 'error', message: IMPORT_QUEUE_ERROR_MESSAGES.lookup });
    expect(puts()).toEqual([]);
  });

  it.each([
    ['the worker', new Error('broken')],
    ['the space', full()],
  ])('leaves cover, record and progress alone when %s fails halfway', async (_, error) => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    store.failPut = (key) => (key.startsWith('files/') ? error : null);

    const queue = createQueue();
    await run(queue, [file]);

    expect(states(queue)).toEqual([error.name === 'Error' ? 'error' : 'paused']);
    await expectUntouched(before);
    expect(store.deletedKeys()).not.toContain(before.record.coverKey);
  });

  it('keeps the bytes when only the record could not be changed', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    vi.spyOn(workFileRepo, 'update').mockRejectedValueOnce(new Error('write failed'));

    const items = await run(createQueue(), [file]);

    expect(items[0]).toMatchObject({
      state: 'error',
      message: IMPORT_QUEUE_ERROR_MESSAGES.restoreNotSaved,
    });
    expect(store.has(before.record.storageKey)).toBe(true);
    await expectUntouched(before);
  });

  it('finishes the record on Continuar when there was no room for it', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    store.quotaBytes = 1;
    const update = vi.spyOn(workFileRepo, 'update').mockRejectedValueOnce(full());
    const queue = createQueue();
    await run(queue, [file]);

    expect(queue.getStatus()).toEqual({ state: 'paused', missingBytes: null });
    expect(store.has(before.record.storageKey)).toBe(true);
    store.calls.length = 0;
    queue.resume();
    await settle(queue);

    expect(queue.getSnapshot()[0]).toMatchObject({ state: 'done', outcome: 'restored' });
    expect(update).toHaveBeenCalledTimes(2);
    expect(puts()).toEqual([]);
  });

  it('records the new size and hash of a .cbr converted again', async () => {
    const extractor = {
      open: async () => ({
        hasEncryptedData: async () => false,
        extractAll: async () => [
          { name: '01.png', data: new Blob([new Uint8Array(fakeImage(1))]) },
        ],
        close: async () => undefined,
      }),
    };
    const port = () =>
      createInProcessWorkerPort({ fileStore: store, extractor, makeThumbnail: async () => COVER });
    const source = loadFixture('series-vol1.cbr');
    await run(createQueue({ port: port() }), [source]);
    const [record] = await workFileRepo.list();
    await store.delete(record!.storageKey);
    await workFileRepo.update(record!.id, { sizeBytes: 1, sha256: '0'.repeat(64) });

    await run(createQueue({ port: port() }), [source]);

    const stored = await store.get(record!.storageKey);
    const hash = createHash('sha256')
      .update(new Uint8Array(await stored.arrayBuffer()))
      .digest('hex');
    expect(await workFileRepo.get(record!.id)).toMatchObject({
      sizeBytes: stored.size,
      sha256: hash,
      sourceSha256: record!.sourceSha256,
    });
  });

  it('makes an EPUB cover on the main thread only when the stored one is gone', async () => {
    const readEpub = vi.fn(async () => ({
      title: 'Cartas do Mar Interior',
      authors: [],
      description: null,
      series: null,
      seriesIndex: null,
      pageCount: null,
      cover: COVER,
    }));
    const book = loadFixture('book.epub');
    await run(createQueue({ readEpub }), [book]);
    const [record] = await workFileRepo.list();
    readEpub.mockClear();

    await store.delete(record!.storageKey);
    await run(createQueue({ readEpub }), [book]);
    expect(readEpub).not.toHaveBeenCalled();

    await store.delete(record!.storageKey);
    await store.delete(record!.coverKey!);
    await run(createQueue({ readEpub }), [book]);
    expect(readEpub).toHaveBeenCalledTimes(1);
    expect(store.has(record!.coverKey!)).toBe(true);
  });

  it('leaves nothing behind when the record is deleted while it is restored', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    const port = createInProcessWorkerPort({
      fileStore: store,
      makeThumbnail: async () => {
        await workRepo.softDeleteFiles([before.record.id]);
        return COVER;
      },
    });

    const items = await run(createQueue({ port }), [file]);

    expect(items[0]).toMatchObject({
      state: 'error',
      message: IMPORT_QUEUE_ERROR_MESSAGES.removedWhileRestoring,
    });
    expect(store.keys()).toEqual([]);
  });

  /** The reader's "Importar de novo", over its own worker. */
  function readerWorker(makeThumbnail: () => Promise<Blob | null> = async () => COVER) {
    const createPort = vi.fn(() => ({
      ...createInProcessWorkerPort({ fileStore: store, makeThumbnail }),
      terminate: () => undefined,
    }));
    setReimportDepsForTests({ createPort, fileStore: store });
    return createPort;
  }

  it('waits for the re-import running in the reader and shows its result', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    readerWorker(async () => {
      await gate;
      return COVER;
    });
    const reader = startReimport(before.record, file);
    const queue = createQueue();
    queue.add([file], 'comic');
    await vi.waitFor(() => expect(states(queue)).toEqual(['saving']));
    release();
    await reader;
    await settle(queue);

    expect(queue.getSnapshot()[0]).toMatchObject({ state: 'done', outcome: 'restored' });
    expect(puts()).toEqual([before.record.storageKey]);
  });

  it('is the job of the file while it restores: the reader starts no second worker', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    const createPort = readerWorker();
    let joined: ReturnType<typeof startReimport> | undefined;
    const port = createInProcessWorkerPort({
      fileStore: store,
      makeThumbnail: async () => {
        joined = startReimport(before.record, file);
        return COVER;
      },
    });

    await run(createQueue({ port }), [file]);

    expect(createPort).not.toHaveBeenCalled();
    expect(await joined).toMatchObject({ status: 'done' });
    expect(puts()).toEqual([before.record.storageKey]);
  });

  it('restores on its own when the reader was given a different file', async () => {
    const file = await cbz('Neblina Cap 1.cbz');
    const before = await lost(file);
    readerWorker();
    const reader = startReimport(before.record, await cbz('outro.cbz'));
    const items = await run(createQueue(), [file]);

    expect(await reader).toMatchObject({ reason: 'different' });
    expect(items[0]).toMatchObject({ state: 'done', outcome: 'restored' });
  });
});
