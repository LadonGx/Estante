// @vitest-environment node
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import type { RarArchive, RarEntry, RarExtractor } from './cbr';
import { IMPORT_ERROR_MESSAGES } from './messages';
import type { ErrorMessage, ImportWorkerResponse, InspectedMessage } from './messages';
import { loadFixture, readZipEntries } from './test-helpers';
import { createImportWorkerHandler } from './worker-handler';

/** Fails `put` for the keys matched by `shouldFail`, with the given error. */
class FailingStore extends MemoryFileStore {
  constructor(
    private readonly shouldFail: (key: string) => boolean,
    private readonly error: Error,
    options?: ConstructorParameters<typeof MemoryFileStore>[0],
  ) {
    super(options);
  }

  override async put(key: string, data: Blob): Promise<void> {
    if (this.shouldFail(key)) {
      this.calls.push({ method: 'put', key });
      throw this.error;
    }
    await super.put(key, data);
  }
}

const COVER = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });

function setup(
  overrides: {
    fileStore?: MemoryFileStore;
    extractor?: RarExtractor;
    makeThumbnail?: (source: Blob) => Promise<Blob | null>;
  } = {},
) {
  const messages: ImportWorkerResponse[] = [];
  const fileStore = overrides.fileStore ?? new MemoryFileStore();
  const makeThumbnail = overrides.makeThumbnail ?? vi.fn(async () => COVER);
  const handle = createImportWorkerHandler({
    fileStore,
    post: (message) => messages.push(message),
    extractor: overrides.extractor,
    makeThumbnail,
  });
  const ofType = <T extends ImportWorkerResponse['type']>(type: T) =>
    messages.filter(
      (message): message is Extract<ImportWorkerResponse, { type: T }> => message.type === type,
    );
  return { messages, fileStore, handle, makeThumbnail, ofType };
}

const sha256 = async (blob: Blob) =>
  createHash('sha256')
    .update(new Uint8Array(await blob.arrayBuffer()))
    .digest('hex');

async function inspected(
  harness: ReturnType<typeof setup>,
  file: File,
  fileId = 'f1',
): Promise<InspectedMessage> {
  await harness.handle({ type: 'inspect', fileId, file });
  const [message] = harness.ofType('inspected');
  if (!message) throw new Error(`not inspected: ${JSON.stringify(harness.messages)}`);
  return message;
}

/** A fake RAR extractor serving the entries of a fixture zip, so conversion can be compared. */
async function extractorFromZip(name: string): Promise<{
  extractor: RarExtractor;
  open: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
}> {
  const entries: RarEntry[] = (await readZipEntries(loadFixture(name))).map((entry) => ({
    name: entry.name,
    data: new Blob([new Uint8Array(entry.bytes)]),
  }));
  const close = vi.fn(async () => undefined);
  const archive: RarArchive = {
    hasEncryptedData: async () => false,
    extractAll: async () => entries,
    close,
  };
  const open = vi.fn(async () => archive);
  return { extractor: { open }, open, close };
}

describe('inspect', () => {
  it.each([
    ['series-vol1.cbz', 'cbz'],
    ['series-vol1.cbr', 'cbr'],
    ['book.epub', 'epub'],
    ['document.pdf', 'pdf'],
    ['pdf-renamed.cbz', 'pdf'],
  ] as const)('detects %s as %s and hashes the source bytes', async (name, format) => {
    const harness = setup();
    const file = loadFixture(name);
    const message = await inspected(harness, file);
    expect(message.format).toBe(format);
    expect(message.sourceSha256).toBe(await sha256(file));
    expect(harness.ofType('error')).toEqual([]);
    expect(harness.fileStore.calls).toEqual([]);
  });

  it('reports reading progress with integer percents from 0 to 100', async () => {
    const harness = setup();
    await inspected(harness, loadFixture('series-vol1.cbz'));
    const progress = harness.ofType('progress');
    expect(progress.every((message) => message.state === 'reading')).toBe(true);
    const percents = progress.map((message) => message.percent);
    expect(percents[0]).toBe(0);
    expect(percents[percents.length - 1]).toBe(100);
    expect(percents.every((value) => Number.isInteger(value))).toBe(true);
  });

  it('posts a single unsupported error for unknown content', async () => {
    const harness = setup();
    await harness.handle({ type: 'inspect', fileId: 'f1', file: loadFixture('unsupported.cbz') });
    expect(harness.ofType('error')).toEqual([
      {
        type: 'error',
        fileId: 'f1',
        reason: 'unsupported',
        message: IMPORT_ERROR_MESSAGES.unsupported,
      },
    ]);
    expect(harness.ofType('inspected')).toEqual([]);
  });

  it('posts a single corrupt error for a broken ZIP', async () => {
    const harness = setup();
    const broken = new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 9, 9, 9, 9])], 'x.cbz');
    await harness.handle({ type: 'inspect', fileId: 'f1', file: broken });
    expect(harness.ofType('error')).toHaveLength(1);
    expect(harness.ofType('error')[0]).toMatchObject({ reason: 'corrupt' });
  });
});

describe('store: cbz', () => {
  it('writes the file, then the cover, and reports metadata', async () => {
    const harness = setup();
    const file = loadFixture('series-vol1.cbz');
    const { sourceSha256 } = await inspected(harness, file);
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file,
      format: 'cbz',
      cover: null,
    });

    expect(harness.ofType('error')).toEqual([]);
    expect(harness.fileStore.calls.filter((call) => call.method !== 'usage')).toEqual([
      { method: 'get', key: 'covers/wf1' },
      { method: 'put', key: 'files/wf1.cbz' },
      { method: 'put', key: 'covers/wf1' },
    ]);
    const [stored] = harness.ofType('stored');
    expect(stored).toMatchObject({
      storageKey: 'files/wf1.cbz',
      coverKey: 'covers/wf1',
      sha256: sourceSha256,
      sizeBytes: file.size,
      pageCount: 3,
    });
    expect(stored?.comicInfo?.series).toBe('Coleção Teste');
    expect(harness.makeThumbnail).toHaveBeenCalledTimes(1);

    const states = harness.ofType('progress').map((message) => message.state);
    expect(states.slice(-2)).toEqual(['extracting', 'saving']);
    expect(states).not.toContain('converting');
    const stored0 = await harness.fileStore.get('files/wf1.cbz');
    expect(stored0.size).toBe(file.size);
  });

  it('stores without a cover when no thumbnail can be made', async () => {
    const harness = setup({ makeThumbnail: async () => null });
    const file = loadFixture('no-comicinfo.cbz');
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file,
      format: 'cbz',
      cover: null,
    });
    const [stored] = harness.ofType('stored');
    expect(stored).toMatchObject({ coverKey: null, pageCount: 2, comicInfo: null });
    expect(harness.fileStore.keys()).toEqual(['files/wf1.cbz']);
  });

  it('recomputes the source hash when the file was not inspected first', async () => {
    const harness = setup();
    const file = loadFixture('manga-rtl.cbz');
    await harness.handle({
      type: 'store',
      fileId: 'unknown',
      workFileId: 'wf1',
      file,
      format: 'cbz',
      cover: null,
    });
    expect(harness.ofType('stored')[0]?.sha256).toBe(await sha256(file));
  });

  it('keeps only the latest inspected hash: an older fileId is recomputed at store', async () => {
    const harness = setup();
    await inspected(harness, loadFixture('series-vol1.cbz'), 'old');
    await inspected(harness, loadFixture('series-vol3.cbz'), 'latest');

    const other = loadFixture('manga-rtl.cbz');
    await harness.handle({
      type: 'store',
      fileId: 'old',
      workFileId: 'wf1',
      file: other,
      format: 'cbz',
      cover: null,
    });
    // A stale remembered hash would be the hash of series-vol1.cbz, not of the stored file.
    expect(harness.ofType('stored')[0]?.sha256).toBe(await sha256(other));
  });

  it('drops the remembered hash of a file whose inspect failed after an earlier one', async () => {
    const harness = setup();
    await inspected(harness, loadFixture('series-vol1.cbz'), 'old');
    await harness.handle({ type: 'inspect', fileId: 'bad', file: loadFixture('unsupported.cbz') });

    const other = loadFixture('manga-rtl.cbz');
    await harness.handle({
      type: 'store',
      fileId: 'old',
      workFileId: 'wf1',
      file: other,
      format: 'cbz',
      cover: null,
    });
    expect(harness.ofType('stored')[0]?.sha256).toBe(await sha256(other));
  });

  it('reports a password-protected cbz as encrypted and writes nothing', async () => {
    const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
    await writer.add('01.jpg', new BlobReader(new Blob([new Uint8Array([1, 2, 3, 4])])), {
      useWebWorkers: false,
      password: 'segredo',
    });
    const file = new File([await writer.close()], 'protected.cbz');

    const harness = setup();
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file,
      format: 'cbz',
      cover: null,
    });
    expect(harness.ofType('error')).toEqual([
      {
        type: 'error',
        fileId: 'f1',
        reason: 'encrypted',
        message: IMPORT_ERROR_MESSAGES.encrypted,
      },
    ]);
    expect(harness.ofType('stored')).toEqual([]);
    expect(harness.fileStore.calls).toEqual([]);
  });
});

describe('store: cbr', () => {
  it('converts to a cbz with the same pages in the same order and stores it as cbz', async () => {
    const { extractor, open, close } = await extractorFromZip('series-vol1.cbz');
    const harness = setup({ extractor });
    const file = loadFixture('series-vol1.cbr');
    const { sourceSha256 } = await inspected(harness, file);

    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file,
      format: 'cbr',
      cover: null,
    });

    expect(harness.ofType('error')).toEqual([]);
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(harness.ofType('progress').map((message) => message.state)).toEqual(
      expect.arrayContaining(['converting', 'extracting', 'saving']),
    );

    const [stored] = harness.ofType('stored');
    expect(stored?.storageKey).toBe('files/wf1.cbz');
    expect(harness.fileStore.keys()).toEqual(['files/wf1.cbz', 'covers/wf1']);

    const packed = await harness.fileStore.get('files/wf1.cbz');
    expect(stored?.sizeBytes).toBe(packed.size);
    expect(stored?.sha256).toBe(await sha256(packed));
    expect(stored?.sha256).not.toBe(sourceSha256);
    expect(stored).toMatchObject({ pageCount: 3 });
    expect(stored?.comicInfo?.series).toBe('Coleção Teste');

    const original = await readZipEntries(loadFixture('series-vol1.cbz'));
    const converted = await readZipEntries(packed);
    const pages = (entries: typeof original) =>
      entries
        .filter((entry) => /^page\d+\.png$/.test(entry.name))
        .map((entry) => [entry.name, [...entry.bytes]]);
    expect(pages(converted).map(([name]) => name)).toEqual([
      'page1.png',
      'page2.png',
      'page10.png',
    ]);
    expect(pages(converted)).toEqual(
      ['page1.png', 'page2.png', 'page10.png'].map((name) => [
        name,
        [...(original.find((entry) => entry.name === name)?.bytes ?? [])],
      ]),
    );
    expect(converted.every((entry) => entry.method === 0)).toBe(true);
  });

  it('reports an encrypted archive and writes nothing', async () => {
    const harness = setup({
      extractor: {
        open: async () => ({
          hasEncryptedData: async () => true,
          extractAll: async () => [],
          close: async () => undefined,
        }),
      },
    });
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file: loadFixture('series-vol1.cbr'),
      format: 'cbr',
      cover: null,
    });
    expect(harness.ofType('error')).toEqual([
      {
        type: 'error',
        fileId: 'f1',
        reason: 'encrypted',
        message: IMPORT_ERROR_MESSAGES.encrypted,
      },
    ]);
    expect(harness.ofType('stored')).toEqual([]);
    expect(harness.fileStore.calls).toEqual([]);
  });

  it('reports encrypted.cbr as encrypted without calling the extractor', async () => {
    const open = vi.fn();
    const harness = setup({ extractor: { open } });
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file: loadFixture('encrypted.cbr'),
      format: 'cbr',
      cover: null,
    });
    expect(harness.ofType('error')[0]).toMatchObject({ reason: 'encrypted' });
    expect(open).not.toHaveBeenCalled();
  });

  it('reports a corrupt archive when the extractor fails', async () => {
    const harness = setup({
      extractor: {
        open: async () => {
          throw new Error('bad archive');
        },
      },
    });
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file: loadFixture('corrupt.cbr'),
      format: 'cbr',
      cover: null,
    });
    expect(harness.ofType('error')).toHaveLength(1);
    expect(harness.ofType('error')[0]).toMatchObject({
      reason: 'corrupt',
      message: IMPORT_ERROR_MESSAGES.corrupt,
    });
    expect(harness.fileStore.calls).toEqual([]);
  });
});

describe('store: epub and pdf', () => {
  it.each([
    ['book.epub', 'epub'],
    ['document.pdf', 'pdf'],
  ] as const)('stores %s with the given cover and the source hash', async (name, format) => {
    const harness = setup();
    const file = loadFixture(name);
    const { sourceSha256 } = await inspected(harness, file);
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf9',
      file,
      format,
      cover: COVER,
    });
    expect(harness.ofType('error')).toEqual([]);
    expect(harness.ofType('stored')[0]).toEqual({
      type: 'stored',
      fileId: 'f1',
      storageKey: `files/wf9.${format}`,
      coverKey: 'covers/wf9',
      sha256: sourceSha256,
      sizeBytes: file.size,
      pageCount: null,
      comicInfo: null,
    });
    expect(harness.makeThumbnail).not.toHaveBeenCalled();
    expect(harness.fileStore.keys()).toEqual([`files/wf9.${format}`, 'covers/wf9']);
  });

  it('stores without a cover when none is given', async () => {
    const harness = setup();
    await harness.handle({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf9',
      file: loadFixture('document.pdf'),
      format: 'pdf',
      cover: null,
    });
    expect(harness.ofType('stored')[0]?.coverKey).toBeNull();
    expect(harness.fileStore.keys()).toEqual(['files/wf9.pdf']);
  });
});

describe('write failures', () => {
  const request = (file: File) =>
    ({
      type: 'store',
      fileId: 'f1',
      workFileId: 'wf1',
      file,
      format: 'cbz',
      cover: null,
    }) as const;

  it('deletes the file when the cover write fails, and posts one error', async () => {
    const fileStore = new FailingStore((key) => key.startsWith('covers/'), new Error('disk'));
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toEqual([
      {
        type: 'error',
        fileId: 'f1',
        reason: 'unknown',
        message: IMPORT_ERROR_MESSAGES.unknown,
      },
    ]);
    expect(harness.ofType('stored')).toEqual([]);
    expect(fileStore.keys()).toEqual([]);
    expect(fileStore.deletedKeys()).toEqual(['files/wf1.cbz', 'covers/wf1']);
  });

  it('cleans up when the file write itself fails, never writing the cover', async () => {
    const fileStore = new FailingStore((key) => key.startsWith('files/'), new Error('disk'));
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toHaveLength(1);
    expect(fileStore.keys()).toEqual([]);
    expect(fileStore.calls.filter((call) => call.method === 'put')).toEqual([
      { method: 'put', key: 'files/wf1.cbz' },
    ]);
    expect(fileStore.deletedKeys()).toContain('files/wf1.cbz');
  });

  it('keeps a cover that already existed when the file write fails', async () => {
    const fileStore = new FailingStore((key) => key.startsWith('files/'), new Error('disk'));
    await fileStore.put('covers/wf1', COVER);
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toHaveLength(1);
    expect(fileStore.keys()).toEqual(['covers/wf1']);
    expect(fileStore.deletedKeys()).toEqual(['files/wf1.cbz']);
  });

  it('never writes over a cover that already existed, so it cannot be lost', async () => {
    let coverWritesFail = false;
    const fileStore = new FailingStore(
      (key) => coverWritesFail && key.startsWith('covers/'),
      new Error('disk'),
    );
    await fileStore.put('covers/wf1', COVER);
    coverWritesFail = true;
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toEqual([]);
    expect(harness.ofType('stored')[0]?.coverKey).toBe('covers/wf1');
    expect(fileStore.keys()).toEqual(['covers/wf1', 'files/wf1.cbz']);
    expect(fileStore.deletedKeys()).toEqual([]);
  });

  it('writes nothing when the cover lookup fails for a reason other than absence', async () => {
    class UnreadableCoverStore extends MemoryFileStore {
      override async get(key: string): Promise<File> {
        if (key.startsWith('covers/')) throw new DOMException('locked', 'NotReadableError');
        return super.get(key);
      }
    }
    const fileStore = new UnreadableCoverStore();
    await fileStore.put('covers/wf1', COVER);
    fileStore.calls.length = 0;
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toHaveLength(1);
    expect(harness.ofType('stored')).toEqual([]);
    expect(fileStore.calls).toEqual([]);
    expect(fileStore.keys()).toEqual(['covers/wf1']);
  });

  it('writes the cover again when the stored one is empty', async () => {
    const fileStore = new MemoryFileStore();
    await fileStore.put('covers/wf1', new Blob([]));
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toEqual([]);
    expect((await fileStore.get('covers/wf1')).size).toBe(COVER.size);
  });

  it('ignores delete errors during rollback and still posts the original error', async () => {
    const fileStore = new FailingStore(
      (key) => key.startsWith('covers/'),
      new DOMException('full', 'QuotaExceededError'),
      {
        onDelete: () => {
          throw new Error('cannot delete');
        },
      },
    );
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('series-vol1.cbz')));

    expect(harness.ofType('error')).toEqual([
      {
        type: 'error',
        fileId: 'f1',
        reason: 'quota',
        message: IMPORT_ERROR_MESSAGES.quota,
      },
    ]);
    expect(fileStore.deletedKeys()).toEqual(['files/wf1.cbz', 'covers/wf1']);
  });

  it('maps QuotaExceededError on the file write to quota', async () => {
    const fileStore = new FailingStore(() => true, new DOMException('full', 'QuotaExceededError'));
    const harness = setup({ fileStore });
    await harness.handle(request(loadFixture('no-comicinfo.cbz')));
    const errors: ErrorMessage[] = harness.ofType('error');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      reason: 'quota',
      message: 'Falta espaço neste aparelho. Libere espaço e continue a fila.',
    });
  });

  it('maps any error named QuotaExceededError (not only DOMException) to quota', async () => {
    const named = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const harness = setup({ fileStore: new FailingStore(() => true, named) });
    await harness.handle(request(loadFixture('no-comicinfo.cbz')));
    expect(harness.ofType('error')[0]).toMatchObject({ reason: 'quota' });
  });

  it('never throws out of the handler and posts no stored message after a failure', async () => {
    const harness = setup({
      fileStore: new FailingStore(() => true, new Error('boom')),
    });
    await expect(harness.handle(request(loadFixture('series-vol1.cbz')))).resolves.toBeUndefined();
    const types = harness.messages.map((message) => message.type);
    expect(types.filter((type) => type === 'error')).toHaveLength(1);
    expect(types).not.toContain('stored');
  });
});
