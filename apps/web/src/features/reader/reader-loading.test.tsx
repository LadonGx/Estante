import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_READER_SETTINGS,
  type ReaderSettings,
} from '@estante/shared';
import {
  DESKTOP_QUERY,
  LANDSCAPE_QUERY,
  PHONE_LANDSCAPE_QUERY,
  READER_DESKTOP_QUERY,
} from '../../app/use-media-query';
import { appSettingsRepo, type ReaderSession } from '../../data/repos';
import { ReaderLoading } from './reader-loading';
import styles from './reader-loading.module.css';
import topBarStyles from './shared/reader-top-bar.module.css';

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

describe('reader loading back link', () => {
  const LAYOUTS = {
    desktop: [READER_DESKTOP_QUERY, DESKTOP_QUERY],
    tablet: [DESKTOP_QUERY],
    'phone-landscape': [PHONE_LANDSCAPE_QUERY],
    phone: [],
  } as const;
  const FORMATS = ['cbz', 'epub', 'pdf'] as const;

  function renderLoading(
    format: (typeof FORMATS)[number],
    layout: keyof typeof LAYOUTS,
    { bar = null as 'top' | 'left' | null, files = 1 } = {},
  ) {
    const queries: readonly string[] = LAYOUTS[layout];
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: queries.includes(query),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const session = {
      file: { format, label: 'Cap. 1' },
      files: Array.from({ length: files }),
      work: { id: 'work-1', title: 'Obra de teste' },
      readerSettings: {
        visual: { ...DEFAULT_READER_SETTINGS.visual, progressBar: format === 'cbz' ? bar : null },
        text: { ...DEFAULT_READER_SETTINGS.text, progressBar: format === 'epub' ? bar : null },
      },
    } as unknown as ReaderSession;
    return render(
      <MemoryRouter>
        <ReaderLoading session={session} show={false} />
      </MemoryRouter>,
    );
  }

  const row = () => screen.getByRole('link', { name: /Voltar para a obra/ }).parentElement!;

  it.each(
    FORMATS.flatMap((format) =>
      (Object.keys(LAYOUTS) as (keyof typeof LAYOUTS)[]).map((layout) => [format, layout] as const),
    ),
  )('is that of the top bar of the reader (%s, %s)', (format, layout) => {
    renderLoading(format, layout);

    const link = screen.getByRole('link', { name: /Voltar para a obra/ });
    expect(link).toHaveAttribute('href', '/obra/work-1');
    expect(link).toHaveClass(topBarStyles.backPill!);
    expect(row()).toHaveClass(topBarStyles.row!);
    expect(row()).toHaveAttribute('data-layout', layout);
    // The EPUB and the PDF always have something on the right; a single .cbz does not.
    if (format === 'cbz') expect(row()).not.toHaveAttribute('data-has-chapters');
    else expect(row()).toHaveAttribute('data-has-chapters', 'true');
  });

  it('leaves room for the other files of a .cbz', () => {
    renderLoading('cbz', 'phone', { files: 2 });

    expect(row()).toHaveAttribute('data-has-chapters', 'true');
  });

  it.each(['cbz', 'epub'] as const)('follows the bar chosen for the %s', (format) => {
    renderLoading(format, 'desktop', { bar: 'top' });

    expect(row()).toHaveAttribute('data-bar', 'top');
  });

  it('follows the bar of the app for the PDF', async () => {
    await appSettingsRepo.createIfMissing({ ...DEFAULT_APP_SETTINGS, progressBar: 'left' });
    renderLoading('pdf', 'desktop', { bar: 'top' });

    await waitFor(() => expect(row()).toHaveAttribute('data-bar', 'left'));
  });
});
