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
      rowHeight: 92,
    });
    expect(computeGridLayout(328, 'list')).toEqual({
      columns: 1,
      gap: 0,
      rowHeight: 92,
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

describe('getReadToggleLabel', () => {
  it('picks single-file labels when fileCount is 1', () => {
    expect(getReadToggleLabel({ fileCount: 1, unreadCount: 1 })).toBe('Marcar como lido');
    expect(getReadToggleLabel({ fileCount: 1, unreadCount: 0 })).toBe('Marcar como não lido');
  });

  it('picks multi-file labels when fileCount is 2 or more', () => {
    expect(getReadToggleLabel({ fileCount: 3, unreadCount: 2 })).toBe('Marcar tudo como lido');
    expect(getReadToggleLabel({ fileCount: 3, unreadCount: 0 })).toBe('Marcar tudo como não lido');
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
