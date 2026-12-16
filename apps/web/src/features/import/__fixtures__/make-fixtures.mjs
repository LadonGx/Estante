// Generates the self-made import fixtures next to this file.
// Run with: node apps/web/src/features/import/__fixtures__/make-fixtures.mjs
// Built-ins only. The .cbr fixtures need WinRAR's Rar.exe (C:/Program Files/WinRAR/Rar.exe).

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RAR_PATH = 'C:/Program Files/WinRAR/Rar.exe';

const PAGE_WIDTH = 60;
const PAGE_HEIGHT = 90;

const DOS_TIME = 0;
const DOS_DATE = ((2024 - 1980) << 9) | (1 << 5) | 1;
const ZIP_FLAG_UTF8 = 0x0800;

// --- PNG (solid-color RGB) ---

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([typeBytes, data])) >>> 0, 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function solidPng([r, g, b]) {
  const width = PAGE_WIDTH;
  const height = PAGE_HEIGHT;
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const row = Buffer.alloc(1 + width * 3);
  row[0] = 0; // filter: None
  for (let x = 0; x < width; x++) {
    row[1 + x * 3] = r;
    row[2 + x * 3] = g;
    row[3 + x * 3] = b;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// --- ZIP (STORE, UTF-8 names) ---

function createZip(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8');
    const dataBytes = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf8');
    const crc = zlib.crc32(dataBytes) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed to extract
    local.writeUInt16LE(ZIP_FLAG_UTF8, 6); // general purpose flag (bit 11)
    local.writeUInt16LE(0, 8); // method: STORE
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBytes.length, 18); // compressed size
    local.writeUInt32LE(dataBytes.length, 22); // uncompressed size
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra field length
    localParts.push(local, nameBytes, dataBytes);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // central directory signature
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(ZIP_FLAG_UTF8, 8); // general purpose flag
    central.writeUInt16LE(0, 10); // method: STORE
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBytes.length, 20); // compressed size
    central.writeUInt32LE(dataBytes.length, 24); // uncompressed size
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(0, 30); // extra field length
    central.writeUInt16LE(0, 32); // file comment length
    central.writeUInt16LE(0, 34); // disk number start
    central.writeUInt16LE(0, 36); // internal file attributes
    central.writeUInt32LE(0, 38); // external file attributes
    central.writeUInt32LE(offset, 42); // relative offset of local header
    centralParts.push(central, nameBytes);

    offset += local.length + nameBytes.length + dataBytes.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  eocd.writeUInt16LE(0, 4); // number of this disk
  eocd.writeUInt16LE(0, 6); // disk where central directory starts
  eocd.writeUInt16LE(entries.length, 8); // records on this disk
  eocd.writeUInt16LE(entries.length, 10); // total records
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16); // offset of central directory
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

// --- RAR (WinRAR CLI) ---

function makeRar(outName, fileNames, files, extraArgs = []) {
  const outPath = path.join(HERE, outName);
  for (const candidate of [outPath, `${outPath}.rar`]) fs.rmSync(candidate, { force: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'estante-fixtures-'));
  try {
    for (const [name, data] of Object.entries(files)) {
      fs.writeFileSync(path.join(tmpDir, name), data);
    }
    execFileSync(RAR_PATH, ['a', '-ep1', '-idq', ...extraArgs, outPath, ...fileNames], {
      cwd: tmpDir,
      stdio: 'pipe',
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  if (!fs.existsSync(outPath) && fs.existsSync(`${outPath}.rar`)) {
    fs.renameSync(`${outPath}.rar`, outPath);
  }
  if (!fs.existsSync(outPath)) throw new Error(`Rar.exe did not create ${outName}`);
  return fs.readFileSync(outPath);
}

// --- Pages (distinct color per page) ---

const png = {
  // series-vol1.cbz / series-vol1.cbr / encrypted.cbr
  red: solidPng([220, 40, 40]),
  green: solidPng([40, 160, 60]),
  blue: solidPng([40, 80, 220]),
  // series-vol3.cbz
  orange: solidPng([224, 128, 32]),
  purple: solidPng([128, 32, 192]),
  // no-comicinfo.cbz
  teal: solidPng([32, 144, 144]),
  yellow: solidPng([216, 192, 32]),
  // manga-rtl.cbz
  pink: solidPng([208, 64, 160]),
  brown: solidPng([128, 80, 32]),
  // book covers
  slate: solidPng([70, 110, 150]),
  plum: solidPng([150, 70, 110]),
};

// --- ComicInfo.xml files ---

const comicInfoVol1 = `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Series>Coleção Teste</Series>
  <Number>1</Number>
  <Volume>1</Volume>
  <Title>O Começo</Title>
  <Writer>Ana Lima, Bruno Reis</Writer>
  <Summary>Uma história de teste.</Summary>
  <Genre>Aventura, Humor</Genre>
  <Year>2020</Year>
  <Manga>No</Manga>
</ComicInfo>
`;

const comicInfoVol3 = `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Series>  colecao   TESTE </Series>
  <Number>3</Number>
  <Volume>3</Volume>
  <Writer>Outra Pessoa</Writer>
  <Summary>Resumo do volume 3.</Summary>
  <Year>2023</Year>
  <Manga>No</Manga>
</ComicInfo>
`;

const comicInfoManga = `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Title>Mangá Avulso</Title>
  <Manga>YesAndRightToLeft</Manga>
</ComicInfo>
`;

// --- EPUB ---

function containerXml() {
  return `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>
`;
}

const chapterXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="pt-BR" lang="pt-BR">
<head>
  <meta charset="utf-8"/>
  <title>Capítulo 1</title>
</head>
<body>
  <h1>Capítulo 1</h1>
  <p>Era uma manhã de outono quando Helena abriu a janela e viu o quintal coberto de folhas douradas.</p>
  <p>Ela sorriu, pegou o caderno azul e começou a escrever a primeira página de uma nova história.</p>
  <p>Do lado de fora, o vento levava embora as últimas flores do jardim, e a casa parecia acordar devagar.</p>
</body>
</html>
`;

const navXhtml = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="pt-BR" lang="pt-BR">
<head>
  <meta charset="utf-8"/>
  <title>Sumário</title>
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>Sumário</h1>
    <ol>
      <li><a href="chapter1.xhtml">Capítulo 1</a></li>
    </ol>
  </nav>
</body>
</html>
`;

const opfEpub3 = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="pt-BR">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">urn:uuid:0b8f5a3c-2d4e-4c1a-9a7b-6e2f1d3c4b5a</dc:identifier>
    <dc:title>Um Livro de Teste</dc:title>
    <dc:creator>Carla Souza</dc:creator>
    <dc:creator>Diego Alves</dc:creator>
    <dc:description>Descrição do livro de teste.</dc:description>
    <dc:language>pt-BR</dc:language>
    <meta property="belongs-to-collection" id="c01">Saga Teste</meta>
    <meta refines="#c01" property="collection-type">series</meta>
    <meta refines="#c01" property="group-position">2</meta>
    <meta property="dcterms:modified">2024-01-01T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="chapter1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="cover-img" href="cover.png" media-type="image/png" properties="cover-image"/>
  </manifest>
  <spine>
    <itemref idref="chapter1"/>
  </spine>
</package>
`;

const opfEpub2 = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="book-id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="book-id">urn:uuid:7c9a1e2b-3f4d-4a5e-8b6c-1d2e3f4a5b6c</dc:identifier>
    <dc:title>Outro Livro</dc:title>
    <dc:creator>Eva Martins</dc:creator>
    <dc:language>pt-BR</dc:language>
    <meta name="calibre:series" content="Saga Teste"/>
    <meta name="calibre:series_index" content="1"/>
    <meta name="cover" content="cover-img"/>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="chapter1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="cover-img" href="cover.png" media-type="image/png"/>
  </manifest>
  <spine toc="ncx">
    <itemref idref="chapter1"/>
  </spine>
</package>
`;

const tocNcx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="urn:uuid:7c9a1e2b-3f4d-4a5e-8b6c-1d2e3f4a5b6c"/>
    <meta name="dtb:depth" content="1"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle><text>Outro Livro</text></docTitle>
  <navMap>
    <navPoint id="navpoint-1" playOrder="1">
      <navLabel><text>Capítulo 1</text></navLabel>
      <content src="chapter1.xhtml"/>
    </navPoint>
  </navMap>
</ncx>
`;

function createEpub3() {
  return createZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: containerXml() },
    { name: 'OEBPS/content.opf', data: opfEpub3 },
    { name: 'OEBPS/nav.xhtml', data: navXhtml },
    { name: 'OEBPS/chapter1.xhtml', data: chapterXhtml },
    { name: 'OEBPS/cover.png', data: png.slate },
  ]);
}

function createEpub2() {
  return createZip([
    { name: 'mimetype', data: 'application/epub+zip' },
    { name: 'META-INF/container.xml', data: containerXml() },
    { name: 'OEBPS/content.opf', data: opfEpub2 },
    { name: 'OEBPS/toc.ncx', data: tocNcx },
    { name: 'OEBPS/chapter1.xhtml', data: chapterXhtml },
    { name: 'OEBPS/cover.png', data: png.plum },
  ]);
}

// --- PDF (hand-written, correct xref offsets) ---

function createPdf() {
  const chunks = [];
  let length = 0;

  function push(value) {
    const buf = typeof value === 'string' ? Buffer.from(value, 'latin1') : value;
    chunks.push(buf);
    length += buf.length;
  }

  const offsets = [];
  function startObject(id) {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
  }
  function endObject() {
    push('endobj\n');
  }

  const pageContent = '0.2 0.4 0.8 rg 72 72 200 300 re f';

  push('%PDF-1.4\n');
  // Binary comment line so tools treat the file as binary.
  push(Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  startObject(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\n');
  endObject();

  startObject(2);
  push('<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>\n');
  endObject();

  startObject(3);
  push(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /ProcSet [/PDF] >> /Contents 4 0 R >>\n',
  );
  endObject();

  startObject(4);
  push(`<< /Length ${Buffer.byteLength(pageContent, 'latin1')} >>\nstream\n${pageContent}\nendstream\n`);
  endObject();

  startObject(5);
  push(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ' +
      '/Resources << /ProcSet [/PDF] >> /Contents 6 0 R >>\n',
  );
  endObject();

  startObject(6);
  push('<< /Length 0 >>\nstream\n\nendstream\n');
  endObject();

  startObject(7);
  push('<< /Title (Documento de Teste) /Author (Autora Exemplo) >>\n');
  endObject();

  const xrefOffset = length;
  push('xref\n');
  push('0 8\n');
  push('0000000000 65535 f \n');
  for (let id = 1; id <= 7; id++) {
    push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  push(`trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  return Buffer.concat(chunks);
}

// --- Write everything ---

function write(name, data) {
  const target = path.join(HERE, name);
  fs.writeFileSync(target, data);
  console.log(`${name.padEnd(20)} ${fs.statSync(target).size} bytes`);
}

// 1. series-vol1.cbz — entries deliberately not sorted; junk entries ignored by the importer.
write(
  'series-vol1.cbz',
  createZip([
    { name: 'page10.png', data: png.blue },
    { name: 'page1.png', data: png.red },
    { name: 'page2.png', data: png.green },
    { name: '__MACOSX/._page1.png', data: Buffer.from('macosx-resource-fork-placeholder') },
    { name: '.DS_Store', data: Buffer.from('ds-store-placeholder') },
    { name: 'ComicInfo.xml', data: comicInfoVol1 },
  ]),
);

// 2. series-vol3.cbz — same series after normalization (accents, case, whitespace).
write(
  'series-vol3.cbz',
  createZip([
    { name: 'p1.png', data: png.orange },
    { name: 'p2.png', data: png.purple },
    { name: 'ComicInfo.xml', data: comicInfoVol3 },
  ]),
);

// 3. no-comicinfo.cbz — no ComicInfo.xml at all.
write(
  'no-comicinfo.cbz',
  createZip([
    { name: '01.png', data: png.teal },
    { name: '02.png', data: png.yellow },
  ]),
);

// 4. manga-rtl.cbz — right-to-left manga, no Series.
write(
  'manga-rtl.cbz',
  createZip([
    { name: '001.png', data: png.pink },
    { name: '002.png', data: png.brown },
    { name: 'ComicInfo.xml', data: comicInfoManga },
  ]),
);

// 5. series-vol1.cbr — same pages and ComicInfo.xml as series-vol1.cbz.
makeRar(
  'series-vol1.cbr',
  ['page1.png', 'page2.png', 'page10.png', 'ComicInfo.xml'],
  {
    'page1.png': png.red,
    'page2.png': png.green,
    'page10.png': png.blue,
    'ComicInfo.xml': comicInfoVol1,
  },
);
write('series-vol1.cbr', fs.readFileSync(path.join(HERE, 'series-vol1.cbr')));

// 6. encrypted.cbr — password: teste
write(
  'encrypted.cbr',
  makeRar('encrypted.cbr', ['page1.png'], { 'page1.png': png.red }, ['-pteste']),
);

// 7. corrupt.cbr — RAR magic followed by garbage.
write(
  'corrupt.cbr',
  Buffer.concat([
    Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]),
    Buffer.alloc(200, 0xab),
  ]),
);

// 8. book.epub — EPUB 3 with nav document, series via belongs-to-collection.
write('book.epub', createEpub3());

// 9. book-epub2.epub — EPUB 2 with NCX and calibre:series metadata.
write('book-epub2.epub', createEpub2());

// 10. document.pdf — two Letter pages, Info dictionary.
const pdf = createPdf();
write('document.pdf', pdf);

// 11. pdf-renamed.cbz — byte-identical copy of document.pdf (detected by magic bytes).
write('pdf-renamed.cbz', pdf);

// 12. unsupported.cbz — plain text, no known magic bytes.
write('unsupported.cbz', Buffer.from('isto não é um arquivo suportado', 'utf8'));
