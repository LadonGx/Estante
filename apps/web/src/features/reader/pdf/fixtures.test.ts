import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

// These tests open the generated fixtures with the real PDF.js (legacy build, in-process fake
// worker) so a broken xref, outline or page tree fails here and not in the browser.

function readFixture(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.resolve(import.meta.dirname, '__fixtures__', name)));
}

const STANDARD_FONTS = `${path.resolve(import.meta.dirname, '../../../../node_modules/pdfjs-dist/standard_fonts')}/`;

const opened: PDFDocumentLoadingTask[] = [];

async function open(name: string): Promise<PDFDocumentProxy> {
  const task = getDocument({
    data: readFixture(name),
    standardFontDataUrl: STANDARD_FONTS,
  });
  opened.push(task);
  return task.promise;
}

beforeAll(async () => {
  // Registers the legacy worker on globalThis.pdfjsWorker so PDFWorker uses its in-process
  // fake worker under Vitest/jsdom.
  // @ts-expect-error -- pdfjs-dist does not ship type declarations for the legacy worker entry
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
});

afterEach(async () => {
  await Promise.all(opened.splice(0).map((task) => task.destroy()));
});

describe('300-pages.pdf', () => {
  it('is a well-formed file with 300 pages (bytes)', () => {
    const text = Buffer.from(readFixture('300-pages.pdf')).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(text).toContain('/Count 300');
    expect(text).toContain('xref\n0 611\n');
    // Every xref offset points at its `N 0 obj` header.
    const xrefStart = text.indexOf('xref\n0 611\n');
    const entries = text
      .slice(xrefStart)
      .split('\n')
      .slice(2, 2 + 611);
    entries.slice(1).forEach((entry, index) => {
      const offset = Number(entry.slice(0, 10));
      expect(text.startsWith(`${index + 1} 0 obj`, offset)).toBe(true);
    });
  });

  it('opens with 300 Letter pages, each with selectable text', async () => {
    const pdf = await open('300-pages.pdf');
    expect(pdf.numPages).toBe(300);

    for (const n of [1, 150, 300]) {
      const page = await pdf.getPage(n);
      expect(page.getViewport({ scale: 1 })).toMatchObject({ width: 612, height: 792 });
      const content = await page.getTextContent();
      const text = content.items.map((item) => ('str' in item ? item.str : '')).join('');
      expect(text).toBe(`Pagina ${n} de 300`);
    }
  });

  it('has a nested outline to pages 1, 50, 150 (+151) and 300, plus a URL entry', async () => {
    const pdf = await open('300-pages.pdf');
    const outline = await pdf.getOutline();

    expect(outline).not.toBeNull();
    expect(outline!.map((item) => item.title)).toEqual([
      'Capitulo 1',
      'Capitulo 2',
      'Capitulo 3',
      'Capitulo 4',
      'Referencia externa',
    ]);
    expect(outline![2]!.items.map((item) => item.title)).toEqual(['Secao 3.1']);

    // Explicit array, named (string, /Names tree) and named (name object, /Dests) destinations.
    expect(Array.isArray(outline![0]!.dest)).toBe(true);
    expect(outline![1]!.dest).toBe('cap50');
    expect(outline![2]!.dest).toBe('cap150');

    async function pageOf(dest: unknown): Promise<number> {
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      if (!Array.isArray(explicit)) throw new Error('unresolved destination');
      return (await pdf.getPageIndex(explicit[0])) + 1;
    }
    expect(await pageOf(outline![0]!.dest)).toBe(1);
    expect(await pageOf(outline![1]!.dest)).toBe(50);
    expect(await pageOf(outline![2]!.dest)).toBe(150);
    expect(await pageOf(outline![2]!.items[0]!.dest)).toBe(151);
    expect(await pageOf(outline![3]!.dest)).toBe(300);

    const external = outline![4]!;
    expect(external.dest).toBeNull();
    expect(external.url).toBe('https://example.invalid/');
  });
});

describe('no-outline.pdf', () => {
  it('has 3 pages and no outline', async () => {
    const pdf = await open('no-outline.pdf');
    expect(pdf.numPages).toBe(3);
    expect(await pdf.getOutline()).toBeNull();
    expect(Buffer.from(readFixture('no-outline.pdf')).toString('latin1')).not.toContain(
      '/Outlines',
    );
  });
});

describe('mixed-orientation.pdf', () => {
  it('has a portrait, a landscape and a rotated page', async () => {
    const pdf = await open('mixed-orientation.pdf');
    expect(pdf.numPages).toBe(3);

    const [portrait, landscape, rotated] = await Promise.all([1, 2, 3].map((n) => pdf.getPage(n)));
    expect(portrait!.getViewport({ scale: 1 })).toMatchObject({ width: 612, height: 792 });
    expect(landscape!.getViewport({ scale: 1 })).toMatchObject({ width: 792, height: 612 });
    expect(rotated!.rotate).toBe(90);
    // /Rotate is applied by the viewport: a portrait page rotated 90° is wider than tall.
    expect(rotated!.getViewport({ scale: 1 })).toMatchObject({ width: 792, height: 612 });
  });
});
