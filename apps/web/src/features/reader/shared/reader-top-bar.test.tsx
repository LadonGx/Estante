import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { newId, type WorkFile } from '@estante/shared';
import { readerPath, workPath } from '../../../app/routes';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { chapterLabels, type ChapterLabels } from './chapter-label';
import {
  ReaderChaptersStepper,
  ReaderTopBar,
  ReaderTopButton,
  ReaderTopStepper,
  ReaderTopText,
  type ReaderTopBarProps,
} from './reader-top-bar';

const NOW = '2026-01-01T12:00:00.000Z';
const HASH = '0'.repeat(64);

function makeFile(workId: string, index: number, overrides: Partial<WorkFile> = {}): WorkFile {
  return {
    id: newId(),
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ownerId: null,
    workId,
    fileName: `cronicas-cap-0${index}.cbz`,
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: HASH,
    sha256: HASH,
    storageKey: `blob-${index}`,
    coverKey: null,
    label: `Cap. ${index}`,
    title: null,
    number: index,
    volume: null,
    sortIndex: index,
    pageCount: 24,
    importedAt: NOW,
    ...overrides,
  };
}

type ChaptersBarProps = Omit<ReaderTopBarProps, 'trailing'> & {
  chapters: ChapterLabels | null;
  previousFileHref: string | null;
  nextFileHref: string | null;
  chaptersOpen: boolean;
  onOpenChapters: () => void;
};

/** The top bar as the visual reader puts it together. */
function ChaptersBar({
  chapters,
  previousFileHref,
  nextFileHref,
  chaptersOpen,
  onOpenChapters,
  ...bar
}: ChaptersBarProps) {
  return (
    <ReaderTopBar
      {...bar}
      trailing={
        chapters !== null ? (
          <ReaderChaptersStepper
            layout={bar.layout}
            chapters={chapters}
            previousFileHref={previousFileHref}
            nextFileHref={nextFileHref}
            open={chaptersOpen}
            onOpen={onOpenChapters}
          />
        ) : null
      }
    />
  );
}

function renderTopBar(overrides: Partial<ChaptersBarProps> = {}) {
  const workId = newId();
  const files = [makeFile(workId, 1), makeFile(workId, 2), makeFile(workId, 3)];
  const props: ChaptersBarProps = {
    workHref: workPath(workId),
    workTitle: 'Crônicas da Neblina',
    chapters: chapterLabels(files, files[1]!.id),
    previousFileHref: readerPath(files[0]!.id),
    nextFileHref: readerPath(files[2]!.id),
    layout: 'desktop',
    barPosition: 'bottom',
    chaptersOpen: false,
    onOpenChapters: vi.fn(),
    ...overrides,
  };

  return {
    ...render(
      <MemoryRouter>
        <ChaptersBar {...props} />
      </MemoryRouter>,
    ),
    props,
    files,
    workId,
  };
}

describe('ReaderTopBar', () => {
  it('renders work back link, chapter label without file extension, and disabled arrows at ends', () => {
    const workId = newId();
    const files = [makeFile(workId, 1), makeFile(workId, 2), makeFile(workId, 3)];
    const onOpenChapters = vi.fn();

    const { rerender } = render(
      <MemoryRouter>
        <ChaptersBar
          workHref={workPath(workId)}
          workTitle="Crônicas da Neblina"
          chapters={chapterLabels(files, files[0]!.id)}
          previousFileHref={null}
          nextFileHref={readerPath(files[1]!.id)}
          layout="desktop"
          barPosition="bottom"
          chaptersOpen={false}
          onOpenChapters={onOpenChapters}
        />
      </MemoryRouter>,
    );

    const backLink = screen.getByRole('link', { name: /Voltar para a obra/ });
    expect(backLink).toHaveAttribute('href', workPath(workId));
    expect(backLink).toHaveTextContent('Crônicas da Neblina');
    expect(screen.queryByText(/\.cbz/i)).toBeNull();

    expect(
      screen.getByRole('button', { name: READER_CONTROLS_LABELS.previousChapter }),
    ).toBeDisabled();
    expect(screen.getByRole('link', { name: READER_CONTROLS_LABELS.nextChapter })).toHaveAttribute(
      'href',
      readerPath(files[1]!.id),
    );

    const chapterBtn = screen.getByRole('button', {
      name: READER_CONTROLS_LABELS.openChapters('Cap. 1 / 3'),
    });
    expect(chapterBtn).toHaveTextContent('Cap. 1 / 3');
    fireEvent.click(chapterBtn);
    expect(onOpenChapters).toHaveBeenCalledTimes(1);

    // Last file: previous is link, next is disabled.
    rerender(
      <MemoryRouter>
        <ChaptersBar
          workHref={workPath(workId)}
          workTitle="Crônicas da Neblina"
          chapters={chapterLabels(files, files[2]!.id)}
          previousFileHref={readerPath(files[1]!.id)}
          nextFileHref={null}
          layout="desktop"
          barPosition="bottom"
          chaptersOpen={false}
          onOpenChapters={onOpenChapters}
        />
      </MemoryRouter>,
    );
    expect(
      screen.getByRole('link', { name: READER_CONTROLS_LABELS.previousChapter }),
    ).toHaveAttribute('href', readerPath(files[1]!.id));
    expect(screen.getByRole('button', { name: READER_CONTROLS_LABELS.nextChapter })).toBeDisabled();
  });

  it('omits the chapters pill for a single-file work', () => {
    renderTopBar({ chapters: null, previousFileHref: null, nextFileHref: null });

    expect(screen.getByRole('link', { name: /Voltar para a obra/ })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('hides arrows on standing phone and hides work title (keeping arrows) on phone landscape', () => {
    const { rerender, props } = renderTopBar({ layout: 'phone' });
    expect(screen.getByText('Crônicas da Neblina')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: READER_CONTROLS_LABELS.previousChapter })).toBeNull();
    expect(screen.queryByRole('link', { name: READER_CONTROLS_LABELS.nextChapter })).toBeNull();
    expect(
      screen.getByRole('button', { name: READER_CONTROLS_LABELS.openChapters('Cap. 2 / 3') }),
    ).toBeInTheDocument();

    rerender(
      <MemoryRouter>
        <ChaptersBar {...props} layout="phone-landscape" />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Crônicas da Neblina')).toBeNull();
    expect(
      screen.getByRole('link', { name: READER_CONTROLS_LABELS.backToWork }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: READER_CONTROLS_LABELS.previousChapter }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: READER_CONTROLS_LABELS.nextChapter }),
    ).toBeInTheDocument();
  });

  it('uses volume labels when every file is a loose volume and sets bar data attribute', () => {
    const workId = newId();
    const volumes = [
      makeFile(workId, 1, { label: 'Vol. 1', number: null, volume: 1 }),
      makeFile(workId, 2, { label: 'Vol. 2', number: null, volume: 2 }),
    ];

    const { container } = renderTopBar({
      chapters: chapterLabels(volumes, volumes[1]!.id),
      previousFileHref: readerPath(volumes[0]!.id),
      nextFileHref: null,
      barPosition: 'top',
    });

    expect(
      screen.getByRole('link', { name: READER_CONTROLS_LABELS.previousVolume }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: READER_CONTROLS_LABELS.nextVolume })).toBeDisabled();
    expect(container.firstElementChild).toHaveAttribute('data-bar', 'top');
  });
});

function renderWith(trailing: ReaderTopBarProps['trailing']) {
  return render(
    <MemoryRouter>
      <ReaderTopBar
        workHref={workPath('obra')}
        workTitle="Crônicas da Neblina"
        layout="desktop"
        barPosition="bottom"
        trailing={trailing}
      />
    </MemoryRouter>,
  );
}

describe('ReaderTopStepper', () => {
  it('has links, buttons and disabled arrows around its content', () => {
    const onPress = vi.fn();
    const { container } = renderWith(
      <ReaderTopStepper
        layout="desktop"
        previous={{ label: 'Anterior', onPress }}
        next={{ label: 'Próxima', href: null }}
      >
        <span>meio</span>
      </ReaderTopStepper>,
    );

    expect(container.firstElementChild).toHaveAttribute('data-has-chapters', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
    expect(screen.getByText('meio')).toBeInTheDocument();
  });

  it('disables a button or a link when asked to', () => {
    renderWith(
      <ReaderTopStepper
        layout="desktop"
        previous={{ label: 'Anterior', onPress: vi.fn(), disabled: true }}
        next={{ label: 'Próxima', href: '/ler/2', disabled: true }}
      >
        meio
      </ReaderTopStepper>,
    );

    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
  });

  it('has no arrows on a standing phone', () => {
    renderWith(
      <ReaderTopStepper
        layout="phone"
        previous={{ label: 'Anterior', onPress: vi.fn() }}
        next={{ label: 'Próxima', onPress: vi.fn() }}
      >
        meio
      </ReaderTopStepper>,
    );

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens a list with the button in the middle, with or without its main text', () => {
    const onPress = vi.fn();
    const button = (main?: string) => (
      <ReaderTopStepper layout="desktop" previous={null} next={null}>
        <ReaderTopButton
          name="Abrir o sumário"
          expanded={false}
          onPress={onPress}
          main={main}
          suffix="/ 6"
        />
      </ReaderTopStepper>
    );
    const { unmount } = renderWith(button('Cap. 3'));

    const opener = screen.getByRole('button', { name: 'Abrir o sumário' });
    expect(opener).toHaveAttribute('aria-expanded', 'false');
    expect(opener).toHaveTextContent('Cap. 3 / 6');
    fireEvent.click(opener);
    expect(onPress).toHaveBeenCalledTimes(1);
    unmount();

    renderWith(button());
    expect(screen.getByRole('button', { name: 'Abrir o sumário' }).textContent).toBe('/ 6');
  });

  it('shows a plain pill with nothing to press', () => {
    renderWith(<ReaderTopText>42%</ReaderTopText>);

    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
