import { expect, test } from '@playwright/test';
import {
  SMOKE_FIXTURES,
  expectReaderContent,
  expectWorksInLibrary,
  importFixtures,
  openReaderFromWork,
  openWorkFromLibrary,
  readReaderHrefFromWork,
  waitForControllingServiceWorker,
} from './helpers';

test.describe('Estante smoke', () => {
  test('imports CBZ, EPUB and PDF fixtures into the library', async ({ page }) => {
    await importFixtures(page);
    await expectWorksInLibrary(page);
  });

  test('opens each imported format in its reader and renders content', async ({ page }) => {
    await importFixtures(page);
    await expectWorksInLibrary(page);

    for (const fixture of SMOKE_FIXTURES) {
      await openWorkFromLibrary(page, fixture.workTitle);
      await openReaderFromWork(page);
      await expectReaderContent(page, fixture.format);

      await page.goto('/');
      await expect(
        page.getByRole('tabpanel').getByRole('link', { name: fixture.workTitle, exact: true }),
      ).toBeVisible();
    }
  });

  test('reloads library, work and reader URLs offline for every format', async ({
    context,
    page,
  }) => {
    await importFixtures(page);
    await expectWorksInLibrary(page);

    await waitForControllingServiceWorker(page);

    await context.setOffline(true);
    await page.reload();

    const grid = page.getByRole('tabpanel');
    const workHrefs = new Map<string, string>();
    for (const fixture of SMOKE_FIXTURES) {
      const link = grid.getByRole('link', { name: fixture.workTitle, exact: true });
      await expect(link).toBeVisible();
      const href = await link.getAttribute('href');
      expect(href).toMatch(/^\/obra\/.+/);
      workHrefs.set(fixture.format, href ?? '');
    }

    for (const fixture of SMOKE_FIXTURES) {
      const workHref = workHrefs.get(fixture.format);
      expect(workHref).toBeTruthy();

      await page.goto(workHref ?? '/');
      await expect(page.getByRole('heading', { name: fixture.workTitle, level: 1 })).toBeVisible();

      const readerHref = await readReaderHrefFromWork(page);
      await page.goto(readerHref);
      await expectReaderContent(page, fixture.format);
    }
  });
});
