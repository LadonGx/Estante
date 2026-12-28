import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(HERE, '../apps/web/src/features/import/__fixtures__');

export type SmokeFormat = 'cbz' | 'epub' | 'pdf';

export interface SmokeFixture {
  readonly format: SmokeFormat;
  readonly fileName: string;
  readonly filePath: string;
  readonly workTitle: string;
}

export const SMOKE_FIXTURES: readonly SmokeFixture[] = [
  {
    format: 'cbz',
    fileName: 'series-vol1.cbz',
    filePath: path.join(FIXTURES_DIR, 'series-vol1.cbz'),
    workTitle: 'Coleção Teste',
  },
  {
    format: 'epub',
    fileName: 'book.epub',
    filePath: path.join(FIXTURES_DIR, 'book.epub'),
    workTitle: 'Saga Teste',
  },
  {
    format: 'pdf',
    fileName: 'document.pdf',
    filePath: path.join(FIXTURES_DIR, 'document.pdf'),
    workTitle: 'Documento de Teste',
  },
] as const;

const CBZ_FIRST_PAGE_ALT = 'Página 1 de 3';
const EPUB_SAMPLE_TEXT = 'Era uma manhã de outono quando Helena abriu a janela';
const PDF_FIRST_PAGE_LABEL = 'Página 1 de 2';
const OPEN_READER_CTA = /^(Começar a ler|Continuar · |Ler novamente)/;

/** Imports the given fixture files through `/importar` and waits until every item finishes. */
export async function importFixtures(
  page: Page,
  fixtures: readonly SmokeFixture[] = SMOKE_FIXTURES,
): Promise<void> {
  await page.goto('/importar');
  await expect(page.getByRole('heading', { name: 'Importar', level: 1 })).toBeVisible();

  await page
    .getByLabel('Escolher arquivos para importar')
    .setInputFiles(fixtures.map((fixture) => fixture.filePath));

  const readyText = `${fixtures.length} de ${fixtures.length} ${
    fixtures.length === 1 ? 'pronto' : 'prontos'
  }`;
  await expect(page.getByText(readyText)).toBeVisible();

  for (const fixture of fixtures) {
    const item = page.getByRole('listitem').filter({ hasText: fixture.workTitle });
    await expect(item.getByRole('link', { name: /^Ver obra/ })).toBeVisible();
  }
}

/** Navigates to the library and verifies all imported works are listed. */
export async function expectWorksInLibrary(
  page: Page,
  fixtures: readonly SmokeFixture[] = SMOKE_FIXTURES,
): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Principal' })
    .getByRole('link', { name: 'Biblioteca' })
    .click();
  await expect(page).toHaveURL(/\/$/);

  const grid = page.getByRole('tabpanel');
  for (const fixture of fixtures) {
    await expect(grid.getByRole('link', { name: fixture.workTitle, exact: true })).toBeVisible();
  }
}

/** Opens a work from the library grid and waits for its work page heading. */
export async function openWorkFromLibrary(page: Page, workTitle: string): Promise<void> {
  await page.getByRole('tabpanel').getByRole('link', { name: workTitle, exact: true }).click();
  await expect(page).toHaveURL(/\/obra\/.+/);
  await expect(page.getByRole('heading', { name: workTitle, level: 1 })).toBeVisible();
}

/** Opens the reader from the current work page via its primary CTA link. */
export async function openReaderFromWork(page: Page): Promise<void> {
  await page.getByRole('link', { name: OPEN_READER_CTA }).click();
  await expect(page).toHaveURL(/\/ler\/.+/);
}

/** Reads the reader link href (`/ler/<id>`) from the current work page. */
export async function readReaderHrefFromWork(page: Page): Promise<string> {
  const cta = page.getByRole('link', { name: OPEN_READER_CTA });
  await expect(cta).toBeVisible();
  const href = await cta.getAttribute('href');
  expect(href).toMatch(/^\/ler\/.+/);
  return href ?? '';
}

/** Waits for the CBZ reader to display a decoded page image with non-zero natural width. */
export async function expectCbzReaderContent(page: Page): Promise<void> {
  const pageImage = page.getByRole('img', { name: CBZ_FIRST_PAGE_ALT });
  await expect(pageImage).toBeVisible();
  await expect
    .poll(async () =>
      pageImage.evaluate(
        (el) => el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0,
      ),
    )
    .toBe(true);
}

/**
 * Waits for the EPUB reader to render the fixture text inside its book iframe.
 * Foliate mounts the iframe inside closed shadow roots (`foliate-view` → `foliate-paginator`),
 * so `page.frames()` is used to reach the child frame directly.
 */
export async function expectEpubReaderContent(page: Page): Promise<void> {
  await expect(page.getByRole('region', { name: 'Conteúdo do livro' })).toBeVisible();
  await expect
    .poll(async () => {
      for (const frame of page.frames()) {
        if (frame === page.mainFrame()) continue;
        try {
          if (await frame.getByText(EPUB_SAMPLE_TEXT).isVisible()) {
            return true;
          }
        } catch {
          // The book frame may still be loading or replaced while foliate lays out the section.
        }
      }
      return false;
    })
    .toBe(true);
}

/** Waits for the PDF reader to paint the first page's canvas. */
export async function expectPdfReaderContent(page: Page): Promise<void> {
  const firstPage = page.getByRole('group', { name: PDF_FIRST_PAGE_LABEL });
  await expect(firstPage).toBeVisible();

  const canvas = firstPage.locator('canvas');
  await expect(canvas).toBeVisible();
  await expect
    .poll(async () =>
      canvas.evaluate((el) => {
        if (!(el instanceof HTMLCanvasElement)) return false;
        const rect = el.getBoundingClientRect();
        if (el.width === 0 || el.height === 0 || rect.width === 0 || rect.height === 0) {
          return false;
        }
        // The canvas is sized before PDF.js paints: wait for real pixels (the fixture's first page
        // is a blue rectangle on white; an unpainted canvas is fully transparent).
        const context = el.getContext('2d');
        if (!context) return false;
        const { data } = context.getImageData(0, 0, el.width, el.height);
        for (let i = 3; i < data.length; i += 4 * 97) {
          if ((data[i] ?? 0) > 0) return true;
        }
        return false;
      }),
    )
    .toBe(true);
}

/** Asserts the format-specific reader content signal on the current `/ler/<id>` page. */
export async function expectReaderContent(page: Page, format: SmokeFormat): Promise<void> {
  switch (format) {
    case 'cbz':
      await expectCbzReaderContent(page);
      return;
    case 'epub':
      await expectEpubReaderContent(page);
      return;
    case 'pdf':
      await expectPdfReaderContent(page);
      return;
  }
}

/**
 * Waits until the PWA service worker is ready and controlling the current page.
 * With `registerType: 'prompt'` (no `clientsClaim`), the first visit registers the worker
 * without controlling the document, so one online reload is performed if needed.
 */
export async function waitForControllingServiceWorker(page: Page): Promise<void> {
  const isControlled = async (): Promise<boolean> =>
    page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) {
        throw new Error('navigator.serviceWorker is not available');
      }
      await navigator.serviceWorker.ready;
      return navigator.serviceWorker.controller !== null;
    });

  if (await isControlled()) return;

  await page.reload();
  await expect.poll(isControlled).toBe(true);
}
