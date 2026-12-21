// Generates the self-made PDF reader fixtures next to this file (feature 09).
// Run with: node apps/web/src/features/reader/pdf/__fixtures__/make-fixtures.mjs
// Built-ins only; every file is hand-written PDF objects with correct xref offsets and
// self-made text (no copyrighted works).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const LETTER = [0, 0, 612, 792];
const LANDSCAPE = [0, 0, 792, 612];

/**
 * Serializes `objects` (index 0 is object 1; a value is the object body without the
 * `N 0 obj` / `endobj` wrapper) into a PDF with a classic xref table.
 */
function buildPdf(objects, trailerEntries) {
  const chunks = [];
  let length = 0;
  function push(value) {
    const buf = typeof value === 'string' ? Buffer.from(value, 'latin1') : value;
    chunks.push(buf);
    length += buf.length;
  }

  push('%PDF-1.4\n');
  // Binary comment line so tools treat the file as binary.
  push(Buffer.from([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const offsets = [];
  objects.forEach((body, index) => {
    offsets[index + 1] = length;
    push(`${index + 1} 0 obj\n${body}\nendobj\n`);
  });

  const xrefOffset = length;
  push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let id = 1; id <= objects.length; id++) {
    push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  push(
    `trailer\n<< /Size ${objects.length + 1} ${trailerEntries} >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );
  return Buffer.concat(chunks);
}

function stream(content) {
  return `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
}

function textContent(text, x = 72, y = 700) {
  return `BT /F1 24 Tf ${x} ${y} Td (${text}) Tj ET`;
}

function box(mediaBox) {
  return `[${mediaBox.join(' ')}]`;
}

const FONT = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
const RESOURCES = '/Resources << /Font << /F1 3 0 R >> >>';

// --- 300-pages.pdf --------------------------------------------------------------------------
//
// Object ids: 1 catalog, 2 pages, 3 font, 4 outline root, 5..10 outline items, then page N is
// 11 + 2 (N - 1) and its content stream the next id.

const PAGE_COUNT = 300;
const FIRST_PAGE_ID = 11;
const pageId = (n) => FIRST_PAGE_ID + 2 * (n - 1);
const xyz = (n) => `[${pageId(n)} 0 R /XYZ 0 792 null]`;

function createLongPdf() {
  const objects = [];

  // Named destinations: `cap50` through the /Names tree (string), `cap150` through the legacy
  // /Dests dictionary (name object). Names tree keys are sorted.
  objects[0] =
    '<< /Type /Catalog /Pages 2 0 R /Outlines 4 0 R /PageMode /UseOutlines ' +
    `/Names << /Dests << /Names [(cap50) ${xyz(50)}] >> >> ` +
    `/Dests << /cap150 ${xyz(150)} >> >>`;
  const kids = Array.from({ length: PAGE_COUNT }, (_, i) => `${pageId(i + 1)} 0 R`).join(' ');
  objects[1] = `<< /Type /Pages /Kids [${kids}] /Count ${PAGE_COUNT} >>`;
  objects[2] = FONT;

  // Outline: 1 (explicit), 50 (string, /Names), 150 (name, /Dests) > 151 (explicit), 300
  // (explicit), then an external link (URI action) to exercise the URL path.
  objects[3] = '<< /Type /Outlines /First 5 0 R /Last 10 0 R /Count 6 >>';
  objects[4] = `<< /Title (Capitulo 1) /Parent 4 0 R /Next 6 0 R /Dest ${xyz(1)} >>`;
  objects[5] = '<< /Title (Capitulo 2) /Parent 4 0 R /Prev 5 0 R /Next 7 0 R /Dest (cap50) >>';
  objects[6] =
    '<< /Title (Capitulo 3) /Parent 4 0 R /Prev 6 0 R /Next 9 0 R /Dest /cap150 ' +
    '/First 8 0 R /Last 8 0 R /Count 1 >>';
  objects[7] = `<< /Title (Secao 3.1) /Parent 7 0 R /Dest ${xyz(151)} >>`;
  objects[8] = `<< /Title (Capitulo 4) /Parent 4 0 R /Prev 7 0 R /Next 10 0 R /Dest ${xyz(300)} >>`;
  objects[9] =
    '<< /Title (Referencia externa) /Parent 4 0 R /Prev 9 0 R ' +
    '/A << /S /URI /URI (https://example.invalid/) >> >>';

  for (let n = 1; n <= PAGE_COUNT; n++) {
    const id = pageId(n);
    objects[id - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox ${box(LETTER)} ${RESOURCES} /Contents ${id + 1} 0 R >>`;
    objects[id] = stream(textContent(`Pagina ${n} de ${PAGE_COUNT}`));
  }

  return buildPdf(objects, '/Root 1 0 R');
}

// --- no-outline.pdf -------------------------------------------------------------------------

function createNoOutlinePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>',
    FONT,
  ];
  for (let n = 1; n <= 3; n++) {
    const id = 2 + 2 * n;
    objects[id - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox ${box(LETTER)} ${RESOURCES} /Contents ${id + 1} 0 R >>`;
    objects[id] = stream(textContent(`Sem sumario, pagina ${n} de 3`));
  }
  return buildPdf(objects, '/Root 1 0 R');
}

// --- mixed-orientation.pdf ------------------------------------------------------------------

function createMixedOrientationPdf() {
  const pages = [
    { mediaBox: LETTER, rotate: 0, label: 'Retrato' },
    { mediaBox: LANDSCAPE, rotate: 0, label: 'Paisagem' },
    { mediaBox: LETTER, rotate: 90, label: 'Retrato girado 90 graus' },
  ];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R 8 0 R] /Count 3 >>',
    FONT,
  ];
  pages.forEach(({ mediaBox, rotate, label }, index) => {
    const id = 4 + 2 * index;
    const rotation = rotate === 0 ? '' : ` /Rotate ${rotate}`;
    objects[id - 1] =
      `<< /Type /Page /Parent 2 0 R /MediaBox ${box(mediaBox)}${rotation} ${RESOURCES} ` +
      `/Contents ${id + 1} 0 R >>`;
    objects[id] = stream(textContent(label, 72, mediaBox[3] - 92));
  });
  return buildPdf(objects, '/Root 1 0 R');
}

// --- Write everything -----------------------------------------------------------------------

function write(name, data) {
  const target = path.join(HERE, name);
  fs.writeFileSync(target, data);
  console.log(`${name.padEnd(24)} ${fs.statSync(target).size} bytes`);
}

write('300-pages.pdf', createLongPdf());
write('no-outline.pdf', createNoOutlinePdf());
write('mixed-orientation.pdf', createMixedOrientationPdf());
