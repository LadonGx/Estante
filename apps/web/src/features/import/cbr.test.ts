// @vitest-environment node
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

import {
  convertCbrToCbz,
  createLibarchiveExtractor,
  isEncryptedRar,
  type LibarchiveApi,
  type RarArchive,
  type RarEntry,
  type RarExtractor,
} from './cbr';
import { ImportAdapterError } from './types';
import { fakeImage, loadFixture, readZipEntries } from './test-helpers';

function fakeExtractor(
  entries: RarEntry[],
  options: { encrypted?: boolean | null; failExtract?: boolean } = {},
): { extractor: RarExtractor; close: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn> } {
  const close = vi.fn(async () => undefined);
  const archive: RarArchive = {
    hasEncryptedData: async () => options.encrypted ?? false,
    extractAll: async () => {
      if (options.failExtract) throw new Error('boom');
      return entries;
    },
    close,
  };
  const open = vi.fn(async () => archive);
  return { extractor: { open }, close, open };
}

const entry = (name: string, seed: number): RarEntry => ({
  name,
  data: new Blob([new Uint8Array(fakeImage(seed))]),
});

describe('convertCbrToCbz (fake extractor)', () => {
  it('packs images in natural order with STORE, other entries after them', async () => {
    const { extractor, close } = fakeExtractor([
      entry('page10.png', 3),
      entry('ComicInfo.xml', 9),
      entry('page2.png', 2),
      entry('sub/page1.png', 1),
      entry('__MACOSX/._page1.png', 8),
    ]);

    const packed = await convertCbrToCbz(new File([new Uint8Array([1])], 'a.cbr'), { extractor });
    const entries = await readZipEntries(packed);

    expect(entries.map((item) => item.name)).toEqual([
      'page2.png',
      'page10.png',
      'sub/page1.png',
      'ComicInfo.xml',
      '__MACOSX/._page1.png',
    ]);
    expect(entries.every((item) => item.method === 0)).toBe(true);
    expect([...(entries[0]?.bytes ?? [])]).toEqual([...fakeImage(2)]);
    expect([...(entries[1]?.bytes ?? [])]).toEqual([...fakeImage(3)]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('wraps a plain Blob in a File before handing it to the extractor', async () => {
    const { extractor, open } = fakeExtractor([entry('a.png', 1)]);
    await convertCbrToCbz(new Blob([new Uint8Array([1])]), { extractor });
    expect(open.mock.calls[0]?.[0]).toBeInstanceOf(File);
  });

  it('throws an encrypted error and still closes the archive', async () => {
    const { extractor, close } = fakeExtractor([], { encrypted: true });
    await expect(convertCbrToCbz(new Blob(['x']), { extractor })).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'encrypted',
    });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('maps extractor failures to a corrupt error', async () => {
    const failing = fakeExtractor([], { failExtract: true });
    await expect(
      convertCbrToCbz(new Blob(['x']), { extractor: failing.extractor }),
    ).rejects.toBeInstanceOf(ImportAdapterError);
    await expect(
      convertCbrToCbz(new Blob(['x']), { extractor: failing.extractor }),
    ).rejects.toMatchObject({ reason: 'corrupt' });

    const opening: RarExtractor = {
      open: async () => {
        throw new Error('cannot open');
      },
    };
    await expect(convertCbrToCbz(new Blob(['x']), { extractor: opening })).rejects.toMatchObject({
      reason: 'corrupt',
    });
  });
});

describe('isEncryptedRar', () => {
  const RAR5_SIGNATURE = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
  const CRC = [0, 0, 0, 0];

  it('does not hang on a file header whose extra-area size exceeds the header', () => {
    // header size 10, type 2 (file), flags 1 (extra area), extra size ~34 billion (5-byte vint)
    const bytes = new Uint8Array([
      ...RAR5_SIGNATURE,
      ...CRC,
      10,
      2,
      1,
      0xff,
      0xff,
      0xff,
      0xff,
      0x7f,
      ...new Array<number>(16).fill(0),
    ]);
    const started = performance.now();
    expect(isEncryptedRar(bytes)).toBe(false);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it('returns false when an extra-area record does not stay inside the header', () => {
    // header size 8: type 2, flags 1, extra size 3; the record claims 100 bytes
    const bytes = new Uint8Array([
      ...RAR5_SIGNATURE,
      ...CRC,
      8,
      2,
      1,
      3,
      0,
      0,
      100,
      2,
      ...new Array<number>(16).fill(0),
    ]);
    expect(isEncryptedRar(bytes)).toBe(false);
  });

  it('still recognises a file-encryption record and an encryption header', () => {
    // header size 7: type 2, flags 1, extra size 3, filler 0, record (size 2, type 1, data 0)
    const fileEncryption = new Uint8Array([
      ...RAR5_SIGNATURE,
      ...CRC,
      7,
      2,
      1,
      3,
      0,
      2,
      1,
      0,
      ...new Array<number>(8).fill(0),
    ]);
    // header size 3 is enough for type 4, flags 0
    const headerEncryption = new Uint8Array([...RAR5_SIGNATURE, ...CRC, 3, 4, 0, 0, 0]);
    expect(isEncryptedRar(fileEncryption)).toBe(true);
    expect(isEncryptedRar(headerEncryption)).toBe(true);
  });
});

describe('createLibarchiveExtractor', () => {
  it('flattens the nested tree libarchive returns into full paths', async () => {
    const file = (name: string) => new File([name], name);
    const api: LibarchiveApi = {
      open: async () => ({
        hasEncryptedData: async () => false,
        extractFiles: async () => ({
          'a.png': file('a.png'),
          dir: { sub: { 'b.png': file('b') } },
        }),
        close: async () => undefined,
      }),
    };
    const archive = await createLibarchiveExtractor(api).open(file('x.cbr'));
    expect((await archive.extractAll()).map((item) => item.name)).toEqual([
      'a.png',
      'dir/sub/b.png',
    ]);
  });
});

describe('convertCbrToCbz (real libarchive.js in Node)', () => {
  let tempDir: string | null = null;

  afterAll(() => {
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  /**
   * libarchive.js's Node entry builds the worker path from `URL.pathname`, which is `/C:/...` on
   * Windows and cannot be opened. Run it from a temp copy with that one expression fixed.
   */
  let extractorPromise: Promise<RarExtractor> | null = null;
  function nodeExtractor(): Promise<RarExtractor> {
    extractorPromise ??= createNodeExtractor();
    return extractorPromise;
  }

  async function createNodeExtractor(): Promise<RarExtractor> {
    const require = createRequire(import.meta.url);
    const dist = path.dirname(require.resolve('libarchive.js'));
    tempDir = mkdtempSync(path.join(tmpdir(), 'estante-libarchive-'));
    for (const name of ['worker-bundle-node.mjs', 'libarchive.wasm']) {
      copyFileSync(path.join(dist, name), path.join(tempDir, name));
    }
    const entry = readFileSync(path.join(dist, 'libarchive-node.mjs'), 'utf8').replace(
      'new t(".",import.meta.url).pathname',
      '(await import("url")).fileURLToPath(new t(".",import.meta.url))',
    );
    const entryPath = path.join(tempDir, 'libarchive-node.mjs');
    writeFileSync(entryPath, entry);
    const specifier = pathToFileURL(entryPath).href;
    const module = (await import(/* @vite-ignore */ specifier)) as { Archive: LibarchiveApi };
    return createLibarchiveExtractor(module.Archive);
  }

  it('converts series-vol1.cbr to the same pages, in order, as series-vol1.cbz', async () => {
    const extractor = await nodeExtractor();
    const packed = await convertCbrToCbz(loadFixture('series-vol1.cbr'), { extractor });
    const converted = await readZipEntries(packed);
    const original = await readZipEntries(loadFixture('series-vol1.cbz'));

    const pages = (items: typeof converted) =>
      items.filter((item) => /\.png$/i.test(item.name) && !item.name.startsWith('__MACOSX'));
    expect(pages(converted).map((item) => item.name)).toEqual([
      'page1.png',
      'page2.png',
      'page10.png',
    ]);
    expect(pages(converted).map((item) => [...item.bytes])).toEqual(
      ['page1.png', 'page2.png', 'page10.png'].map((name) => [
        ...(original.find((item) => item.name === name)?.bytes ?? []),
      ]),
    );
    expect(converted.some((item) => item.name === 'ComicInfo.xml')).toBe(true);
  }, 30_000);

  it('reports encrypted.cbr as encrypted', async () => {
    const extractor = await nodeExtractor();
    await expect(
      convertCbrToCbz(loadFixture('encrypted.cbr'), { extractor }),
    ).rejects.toMatchObject({ reason: 'encrypted' });
  }, 30_000);

  it('reports corrupt.cbr as corrupt', async () => {
    const extractor = await nodeExtractor();
    await expect(convertCbrToCbz(loadFixture('corrupt.cbr'), { extractor })).rejects.toMatchObject({
      reason: 'corrupt',
    });
  }, 30_000);
});
