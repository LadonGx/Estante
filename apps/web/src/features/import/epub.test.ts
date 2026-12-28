import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as coverModule from './cover';
import { readEpub } from './epub';
import { ImportAdapterError } from './types';

function loadFixture(name: string, mime = 'application/epub+zip'): File {
  const bytes = readFileSync(path.resolve(__dirname, '__fixtures__', name));
  return new File([bytes], name, { type: mime });
}

async function buildMinimalEpub(opfXml: string): Promise<File> {
  const writer = new ZipWriter(new BlobWriter('application/epub+zip'), { useWebWorkers: false });
  await writer.add('mimetype', new TextReader('application/epub+zip'), { level: 0 });
  await writer.add(
    'META-INF/container.xml',
    new TextReader(`<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`),
  );
  await writer.add('OEBPS/content.opf', new TextReader(opfXml));
  await writer.add(
    'OEBPS/ch1.xhtml',
    new TextReader(
      `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>C1</title></head><body><p>Oi</p></body></html>`,
    ),
  );
  const blob = await writer.close();
  return new File([blob], 'synthetic.epub', { type: 'application/epub+zip' });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readEpub', () => {
  it('reads EPUB 3 metadata, series (via OPF workaround) and passes cover blob to makeThumbnail', async () => {
    const fakeThumb = new Blob(['thumb'], { type: 'image/webp' });
    const thumbSpy = vi.spyOn(coverModule, 'makeThumbnail').mockResolvedValue(fakeThumb);

    const result = await readEpub(loadFixture('book.epub'));

    expect(result).toEqual({
      title: 'Um Livro de Teste',
      authors: ['Carla Souza', 'Diego Alves'],
      description: 'Descrição do livro de teste.',
      series: 'Saga Teste',
      seriesIndex: 2,
      pageCount: null,
      cover: fakeThumb,
    });

    expect(thumbSpy).toHaveBeenCalledTimes(1);
    const coverArg = thumbSpy.mock.calls[0]?.[0];
    expect(coverArg).toBeInstanceOf(Blob);
    expect((coverArg as Blob).type).toBe('image/png');
    expect((coverArg as Blob).size).toBeGreaterThan(0);
  });

  it('reads EPUB 2 metadata and calibre:series / calibre:series_index', async () => {
    const thumbSpy = vi.spyOn(coverModule, 'makeThumbnail');

    const result = await readEpub(loadFixture('book-epub2.epub'));

    expect(result).toEqual({
      title: 'Outro Livro',
      authors: ['Eva Martins'],
      description: null,
      series: 'Saga Teste',
      seriesIndex: 1,
      pageCount: null,
      cover: null,
    });

    expect(thumbSpy).toHaveBeenCalledTimes(1);
    const coverArg = thumbSpy.mock.calls[0]?.[0];
    expect(coverArg).toBeInstanceOf(Blob);
    expect((coverArg as Blob).type).toBe('image/png');
    expect((coverArg as Blob).size).toBeGreaterThan(0);
  });

  it('strips HTML tags from description and falls back to untyped belongs-to-collection', async () => {
    const epub = await buildMinimalEpub(`<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:11111111-2222-3333-4444-555555555555</dc:identifier>
    <dc:title>Livro HTML</dc:title>
    <dc:creator>Autora</dc:creator>
    <dc:description>&lt;p&gt;Primeiro &lt;b&gt;parágrafo&lt;/b&gt;.&lt;/p&gt;&lt;p&gt;Segundo &amp;amp; final.&lt;/p&gt;</dc:description>
    <meta property="belongs-to-collection" id="col1">Coleção Sem Tipo</meta>
    <meta refines="#col1" property="group-position">3.5</meta>
  </metadata>
  <manifest>
    <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="ch1"/></spine>
</package>`);

    const thumbSpy = vi.spyOn(coverModule, 'makeThumbnail');
    const result = await readEpub(epub);

    expect(result).toEqual({
      title: 'Livro HTML',
      authors: ['Autora'],
      description: 'Primeiro parágrafo. Segundo & final.',
      series: 'Coleção Sem Tipo',
      seriesIndex: 3.5,
      pageCount: null,
      cover: null,
    });
    expect(thumbSpy).not.toHaveBeenCalled();
  });

  it('throws ImportAdapterError(corrupt) for invalid or empty files', async () => {
    const corrupt = loadFixture('unsupported.cbz', 'application/octet-stream');
    await expect(readEpub(corrupt)).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'corrupt',
      message: 'O arquivo está corrompido. Tente exportar de novo.',
    });

    const empty = new File([], 'empty.epub', { type: 'application/epub+zip' });
    const error = await readEpub(empty).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ImportAdapterError);
    expect((error as ImportAdapterError).reason).toBe('corrupt');
  });
});
