import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { newId, type WorkFile } from '@estante/shared';
import { readerPath, workPath } from '../../../app/routes';
import { READER_CONTROLS_LABELS } from '../../../constants/labels';
import { chapterLabels } from './chapter-label';
import { ReaderTopBar, type ReaderTopBarProps } from './reader-top-bar';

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

function renderTopBar(overrides: Partial<ReaderTopBarProps> = {}) {
  const workId = newId();
  const files = [makeFile(workId, 1), makeFile(workId, 2), makeFile(workId, 3)];
  const props: ReaderTopBarProps = {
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
        <ReaderTopBar {...props} />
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
        <ReaderTopBar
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
        <ReaderTopBar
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
        <ReaderTopBar {...props} layout="phone-landscape" />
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
