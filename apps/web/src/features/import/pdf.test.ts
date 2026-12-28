import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readPdf } from './pdf';
import { ImportAdapterError } from './types';

function loadFixture(name: string, mime = 'application/pdf'): File {
  const bytes = readFileSync(path.resolve(__dirname, '__fixtures__', name));
  return new File([bytes], name, { type: mime });
}

/**
 * Builds a minimal valid PDF 1.4 with a Standard `/Encrypt` dictionary so pdf.js raises a real
 * `PasswordException` without needing external tools or copyrighted files.
 */
function buildEncryptedPdf(): File {
  const chunks: Buffer[] = [];
  let length = 0;
  const push = (value: string) => {
    const buf = Buffer.from(value, 'latin1');
    chunks.push(buf);
    length += buf.length;
  };
  const offsets: number[] = [];
  const startObj = (id: number) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
  };

  push('%PDF-1.4\n');
  startObj(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  startObj(2);
  push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  startObj(3);
  push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>\nendobj\n');
  startObj(4);
  push(
    '<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 ' +
      `/O <${'00'.repeat(32)}> /U <${'00'.repeat(32)}> >>\nendobj\n`,
  );

  const xrefOffset = length;
  push('xref\n0 5\n0000000000 65535 f \n');
  for (let id = 1; id <= 4; id += 1) {
    push(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  }
  push(
    'trailer\n' +
      '<< /Size 5 /Root 1 0 R /Encrypt 4 0 R /ID [<0123456789ABCDEF> <0123456789ABCDEF>] >>\n' +
      `startxref\n${xrefOffset}\n%%EOF\n`,
  );

  return new File([Buffer.concat(chunks)], 'encrypted.pdf', { type: 'application/pdf' });
}

beforeAll(async () => {
  // Load pdf.js legacy worker on globalThis.pdfjsWorker so PDFWorker uses its in-process fake
  // worker under Vitest/jsdom (legacy build also polyfills Map.prototype.getOrInsertComputed
  // required by pdfjs-dist 6 on Node < 25).
  // @ts-expect-error -- pdfjs-dist does not ship type declarations for the legacy worker entry
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readPdf', () => {
  it('reads pageCount, title and author from document.pdf (cover is null without 2D canvas in jsdom)', async () => {
    const result = await readPdf(loadFixture('document.pdf'));

    expect(result).toEqual({
      title: 'Documento de Teste',
      authors: ['Autora Exemplo'],
      description: null,
      series: null,
      seriesIndex: null,
      pageCount: 2,
      cover: null,
    });
  });

  it('treats page-1 rendering errors as non-fatal and returns cover: null', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('canvas 2d failure');
    });

    const result = await readPdf(loadFixture('document.pdf'));

    expect(result.pageCount).toBe(2);
    expect(result.title).toBe('Documento de Teste');
    expect(result.authors).toEqual(['Autora Exemplo']);
    expect(result.cover).toBeNull();
  });

  it('throws ImportAdapterError(encrypted) for password-protected PDFs', async () => {
    const encrypted = buildEncryptedPdf();

    const error = await readPdf(encrypted).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ImportAdapterError);
    expect(error).toMatchObject({
      reason: 'encrypted',
      message: 'O arquivo tem senha. Salve uma cópia sem senha e importe.',
    });
  });

  it('throws ImportAdapterError(corrupt) for invalid or empty files', async () => {
    const corrupt = loadFixture('unsupported.cbz', 'application/octet-stream');
    await expect(readPdf(corrupt)).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'corrupt',
      message: 'O arquivo está corrompido. Tente exportar de novo.',
    });

    const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
    await expect(readPdf(empty)).rejects.toMatchObject({
      name: 'ImportAdapterError',
      reason: 'corrupt',
      message: 'O arquivo está corrompido. Tente exportar de novo.',
    });
  });
});
