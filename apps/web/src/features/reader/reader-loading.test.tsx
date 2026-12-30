import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_READER_SETTINGS, type ReaderSettings } from '@estante/shared';
import { LANDSCAPE_QUERY } from '../../app/use-media-query';
import type { ReaderSession } from '../../data/repos';
import { ReaderLoading } from './reader-loading';
import styles from './reader-loading.module.css';

type Visual = ReaderSettings['visual'];

afterEach(() => {
  vi.unstubAllGlobals();
});

function shapes(visual: Partial<Visual>, landscape: boolean): HTMLElement[] {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: landscape && query === LANDSCAPE_QUERY,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  // Only what the skeleton reads of a session.
  const session = {
    file: { format: 'cbz', label: 'Cap. 1' },
    files: [],
    work: { id: 'work-1', title: 'Obra de teste' },
    readerSettings: {
      visual: { ...DEFAULT_READER_SETTINGS.visual, ...visual },
      text: DEFAULT_READER_SETTINGS.text,
    },
  } as unknown as ReaderSession;
  const view = render(
    <MemoryRouter>
      <ReaderLoading session={session} show />
    </MemoryRouter>,
  );
  const found = screen.getAllByTestId('page-shape');
  view.unmount();
  return found;
}

describe('reader loading shape', () => {
  it.each([
    ['screen', styles.pageDoubleScreen],
    ['original', styles.pageDoubleScreen],
    ['width', styles.pageDoubleWidth],
  ] as const)('draws two pages for double page with %s', (fit, className) => {
    const found = shapes({ mode: 'double', fit }, true);

    expect(found).toHaveLength(2);
    for (const shape of found) expect(shape).toHaveClass(className!);
  });

  it('draws one page for double page in a window that is not wider than tall', () => {
    const found = shapes({ mode: 'double' }, false);

    expect(found).toHaveLength(1);
    expect(found[0]).toHaveClass(styles.pageScreen!);
  });

  it.each([
    ['screen', styles.pageScreen],
    ['original', styles.pageScreen],
    ['width', styles.pageWidth],
  ] as const)('draws the single page with %s', (fit, className) => {
    expect(shapes({ fit }, true)[0]).toHaveClass(className!);
  });

  it('gives the column of the strip the chosen width', () => {
    const [shape] = shapes({ mode: 'longStrip', stripWidth: 40 }, true);

    expect(shape).toHaveClass(styles.pageStripScreen!);
    expect(shape!.style.width).toBe('40%');
    expect(shape!.style.maxWidth).toBe('none');
  });

  it.each([
    [{ fit: 'screen', stripWidth: null }],
    // `original` hides the chosen width.
    [{ fit: 'original', stripWidth: 40 }],
  ] as const)('leaves the strip to its automatic width with %j', (visual) => {
    const [shape] = shapes({ mode: 'longStrip', ...visual }, true);

    expect(shape).toHaveClass(styles.pageStripScreen!);
    expect(shape!.style.width).toBe('');
  });
});
