// @vitest-environment node
import { BlobReader, BlobWriter, ZipWriter } from '@zip.js/zip.js';
import { describe, expect, it } from 'vitest';

import { readCbz } from './cbz';
import { fakeImage, loadFixture, makeZip, readZipEntries } from './test-helpers';

/** A zip where the entries named in `encrypted` are password protected (AES). */
async function makeZipWithPassword(
  entries: readonly { name: string; data: Uint8Array | string }[],
  encrypted: readonly string[],
): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false });
  for (const { name, data } of entries) {
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    await writer.add(name, new BlobReader(new Blob([new Uint8Array(bytes)])), {
      useWebWorkers: false,
      ...(encrypted.includes(name) ? { password: 'segredo' } : {}),
    });
  }
  return new File([await writer.close()], 'protected.cbz');
}

async function bytesOf(blob: Blob | null): Promise<number[]> {
  return blob ? [...new Uint8Array(await blob.arrayBuffer())] : [];
}

describe('readCbz (generated zips)', () => {
  it('counts pages with the filter, ignoring junk, and returns the first page in natural order', async () => {
    const zip = await makeZip([
      { name: 'page10.png', data: fakeImage(10) },
      { name: 'page2.png', data: fakeImage(2) },
      { name: 'page1.png', data: fakeImage(1) },
      { name: '__MACOSX/._page1.png', data: fakeImage(99) },
      { name: '.DS_Store', data: fakeImage(98) },
      { name: 'notes.txt', data: 'hi' },
    ]);
    const content = await readCbz(zip);
    expect(content.pageCount).toBe(3);
    expect(content.comicInfo).toBeNull();
    expect(await bytesOf(content.firstPage)).toEqual([...fakeImage(1)]);
  });

  it('finds ComicInfo.xml in a subfolder, preferring the root one', async () => {
    const nested = await makeZip([
      { name: 'vol/01.jpg', data: fakeImage(1) },
      { name: 'vol/ComicInfo.xml', data: '<ComicInfo><Series>Nested</Series></ComicInfo>' },
    ]);
    expect((await readCbz(nested)).comicInfo?.series).toBe('Nested');

    const both = await makeZip([
      { name: 'vol/ComicInfo.xml', data: '<ComicInfo><Series>Nested</Series></ComicInfo>' },
      { name: 'comicinfo.xml', data: '<ComicInfo><Series>Root</Series></ComicInfo>' },
      { name: '01.jpg', data: fakeImage(1) },
    ]);
    expect((await readCbz(both)).comicInfo?.series).toBe('Root');
  });

  it('never fails because of a broken ComicInfo.xml', async () => {
    const zip = await makeZip([
      { name: '01.jpg', data: fakeImage(1) },
      { name: 'ComicInfo.xml', data: '<ComicInfo><Series>unclosed' },
    ]);
    const content = await readCbz(zip);
    expect(content.pageCount).toBe(1);
    expect(await bytesOf(content.firstPage)).toEqual([...fakeImage(1)]);
  });

  it('reports no pages and no cover for a zip without images', async () => {
    const content = await readCbz(await makeZip([{ name: 'a.txt', data: 'x' }]));
    expect(content).toEqual({ pageCount: 0, comicInfo: null, firstPage: null });
  });

  it('tags the first page with its image mime type', async () => {
    const content = await readCbz(await makeZip([{ name: 'a.JPG', data: fakeImage(1) }]));
    expect(content.firstPage?.type).toBe('image/jpeg');
  });

  it('throws an encrypted error when a page is password protected', async () => {
    const zip = await makeZipWithPassword(
      [
        { name: '01.jpg', data: fakeImage(1) },
        { name: '02.jpg', data: fakeImage(2) },
      ],
      ['01.jpg', '02.jpg'],
    );
    await expect(readCbz(zip)).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'encrypted',
    });
  });

  it('throws an encrypted error when only ComicInfo.xml is password protected', async () => {
    const zip = await makeZipWithPassword(
      [
        { name: '01.jpg', data: fakeImage(1) },
        { name: 'ComicInfo.xml', data: '<ComicInfo><Series>S</Series></ComicInfo>' },
      ],
      ['ComicInfo.xml'],
    );
    await expect(readCbz(zip)).rejects.toMatchObject({ reason: 'encrypted' });
  });

  it('ignores encrypted junk entries that are not pages', async () => {
    const zip = await makeZipWithPassword(
      [
        { name: '01.jpg', data: fakeImage(1) },
        { name: 'notes.txt', data: 'secret' },
      ],
      ['notes.txt'],
    );
    expect((await readCbz(zip)).pageCount).toBe(1);
  });

  it('throws a corrupt error for a non-zip', async () => {
    await expect(readCbz(new Blob(['not a zip at all']))).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'corrupt',
    });
  });
});

describe('readCbz (fixtures)', () => {
  it('reads series-vol1.cbz: natural order, junk ignored, metadata', async () => {
    const content = await readCbz(loadFixture('series-vol1.cbz'));
    expect(content.pageCount).toBe(3);
    expect(content.comicInfo).toEqual({
      series: 'Coleção Teste',
      number: 1,
      volume: 1,
      title: 'O Começo',
      writers: ['Ana Lima', 'Bruno Reis'],
      summary: 'Uma história de teste.',
      genres: ['Aventura', 'Humor'],
      year: 2020,
      kind: 'comic',
    });
    // The archive stores page10 first; the cover must still be page1.png.
    const entries = await readZipEntries(loadFixture('series-vol1.cbz'));
    expect(entries[0]?.name).toBe('page10.png');
    const page1 = entries.find((entry) => entry.name === 'page1.png');
    expect(await bytesOf(content.firstPage)).toEqual([...(page1?.bytes ?? [])]);
    expect(content.firstPage?.type).toBe('image/png');
  });

  it('reads no-comicinfo.cbz and manga-rtl.cbz', async () => {
    const plain = await readCbz(loadFixture('no-comicinfo.cbz'));
    expect(plain.pageCount).toBe(2);
    expect(plain.comicInfo).toBeNull();

    const manga = await readCbz(loadFixture('manga-rtl.cbz'));
    expect(manga.pageCount).toBe(2);
    expect(manga.comicInfo).toMatchObject({ title: 'Mangá Avulso', series: null, kind: 'manga' });
  });

  it('reads series-vol3.cbz with an unnormalized series name', async () => {
    const content = await readCbz(loadFixture('series-vol3.cbz'));
    expect(content.pageCount).toBe(2);
    expect(content.comicInfo?.series).toBe('colecao   TESTE');
    expect(content.comicInfo?.title).toBeNull();
  });
});
