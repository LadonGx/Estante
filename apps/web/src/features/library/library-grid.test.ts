import { beforeEach, describe, expect, it } from 'vitest';
import { resetDbForTests } from '../../data/db';
import { workFileRepo, workRepo } from '../../data/repos';
import { seedSyntheticWorks } from './dev-seed';
import { computeGridLayout, measureDocumentTop } from './library-grid';
import { getReadToggleLabel } from './work-card-menu';

beforeEach(async () => {
  await resetDbForTests();
});

describe('computeGridLayout', () => {
  it('always uses 1 column and fixed row height in list density', () => {
    expect(computeGridLayout(1280, 'list')).toEqual({
      columns: 1,
      gap: 0,
      rowHeight: 104,
    });
    expect(computeGridLayout(328, 'list')).toEqual({
      columns: 1,
      gap: 0,
      rowHeight: 104,
    });
  });

  it('computes more columns in compact than comfortable at desktop widths', () => {
    const comfortable = computeGridLayout(1200, 'comfortable');
    const compact = computeGridLayout(1200, 'compact');

    expect(comfortable.columns).toBeGreaterThanOrEqual(5);
    expect(compact.columns).toBeGreaterThan(comfortable.columns);
    expect(comfortable.rowHeight).toBeGreaterThan(compact.rowHeight);
  });

  it('keeps at least 2 columns on narrow mobile viewports and falls back when width is 0', () => {
    expect(computeGridLayout(328, 'comfortable').columns).toBe(2);
    expect(computeGridLayout(0, 'comfortable')).toEqual(computeGridLayout(1024, 'comfortable'));
  });
});

describe('measureDocumentTop', () => {
  it('computes document-relative offset from bounding rect and window.scrollY', () => {
    const originalScrollY = window.scrollY;
    Object.defineProperty(window, 'scrollY', { value: 240, configurable: true });
    try {
      const node = {
        getBoundingClientRect: () => ({ top: 120.4 }) as DOMRect,
      };
      expect(measureDocumentTop(node)).toBe(360);

      const aboveViewport = {
        getBoundingClientRect: () => ({ top: -300 }) as DOMRect,
      };
      expect(measureDocumentTop(aboveViewport)).toBe(0);
    } finally {
      Object.defineProperty(window, 'scrollY', { value: originalScrollY, configurable: true });
    }
  });
});

describe('computeGridLayout rows', () => {
  // The cover plus what `work-card.module.css` puts under it, plus the space between rows.
  it.each([
    ['comfortable', 72, 24],
    ['compact', 58, 16],
  ] as const)('adds the text block of the %s card to the 2:3 cover', (density, footer, rowGap) => {
    for (const width of [288, 358, 720, 976, 1264]) {
      const { columns, gap, rowHeight } = computeGridLayout(width, density);
      const cover = ((width - gap * (columns - 1)) / columns) * 1.5;
      expect(rowHeight).toBe(Math.ceil(cover + footer + rowGap));
    }
  });

  it('draws the six columns of the image at 1264px and two on a phone', () => {
    expect(computeGridLayout(1264, 'comfortable')).toMatchObject({ columns: 6, gap: 20 });
    expect(computeGridLayout(358, 'comfortable')).toMatchObject({ columns: 2, gap: 14 });
  });
});

describe('getReadToggleLabel', () => {
  it('says "lida" for the work, whatever its number of files', () => {
    expect(getReadToggleLabel({ unreadCount: 2 })).toBe('Marcar como lida');
    expect(getReadToggleLabel({ unreadCount: 0 })).toBe('Marcar como não lida');
  });
});

describe('seedSyntheticWorks', () => {
  it('creates synthetic works and files with no coverKey through the repos', async () => {
    await seedSyntheticWorks(6);

    const works = await workRepo.list();
    const files = await workFileRepo.list();

    expect(works).toHaveLength(6);
    expect(works.every((work) => work.coverKey === null)).toBe(true);
    expect(files.length).toBeGreaterThan(6);
  });
});
