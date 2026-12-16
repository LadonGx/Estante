// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { detectFormat } from './detect';
import { fakeImage, loadFixture, makeZip } from './test-helpers';

describe('detectFormat (generated blobs)', () => {
  it('detects a ZIP without an epub mimetype as cbz', async () => {
    const zip = await makeZip([{ name: 'page1.png', data: fakeImage(1) }]);
    expect(await detectFormat(zip)).toBe('cbz');
  });

  it('detects a ZIP whose mimetype entry is application/epub+zip as epub (trimmed)', async () => {
    const zip = await makeZip([
      { name: 'mimetype', data: 'application/epub+zip\n' },
      { name: 'META-INF/container.xml', data: '<container/>' },
    ]);
    expect(await detectFormat(zip)).toBe('epub');
  });

  it('keeps a ZIP with another mimetype as cbz', async () => {
    const zip = await makeZip([{ name: 'mimetype', data: 'application/zip' }]);
    expect(await detectFormat(zip)).toBe('cbz');
  });

  it('detects Rar! as cbr and %PDF as pdf', async () => {
    expect(
      await detectFormat(new Blob([new Uint8Array([0x52, 0x61, 0x72, 0x21, 0x1a, 7, 0])])),
    ).toBe('cbr');
    expect(await detectFormat(new Blob(['%PDF-1.4\n']))).toBe('pdf');
  });

  it('returns null for unknown or too short content', async () => {
    expect(await detectFormat(new Blob(['hello world']))).toBeNull();
    expect(await detectFormat(new Blob([]))).toBeNull();
    expect(await detectFormat(new Blob(['PK']))).toBeNull();
  });

  it('throws a corrupt error for a ZIP whose central directory is unreadable', async () => {
    const truncated = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8])]);
    await expect(detectFormat(truncated)).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'corrupt',
    });
  });
});

describe('detectFormat (fixtures)', () => {
  it.each([
    ['series-vol1.cbz', 'cbz'],
    ['series-vol3.cbz', 'cbz'],
    ['no-comicinfo.cbz', 'cbz'],
    ['manga-rtl.cbz', 'cbz'],
    ['series-vol1.cbr', 'cbr'],
    ['encrypted.cbr', 'cbr'],
    ['corrupt.cbr', 'cbr'],
    ['book.epub', 'epub'],
    ['book-epub2.epub', 'epub'],
    ['document.pdf', 'pdf'],
  ] as const)('%s is %s', async (name, expected) => {
    expect(await detectFormat(loadFixture(name))).toBe(expected);
  });

  it('detects a PDF renamed to .cbz as pdf', async () => {
    expect(await detectFormat(loadFixture('pdf-renamed.cbz'))).toBe('pdf');
  });

  it('treats unsupported.cbz (plain text) as unsupported', async () => {
    expect(await detectFormat(loadFixture('unsupported.cbz'))).toBeNull();
  });
});
