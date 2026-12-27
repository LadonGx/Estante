import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields, type Work, type WorkFile } from '@estante/shared';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { resetCoverUrlCacheForTests } from '../covers/use-cover-url';
import { ContinueReadingStrip } from './continue-reading-strip';
import type { LibraryEntry } from './queries';

const ISO = '2026-03-10T14:00:00.000Z';

function makeEntry(
  coverOverrides: Partial<Pick<Work, 'coverKey' | 'customCoverKey'>>,
): LibraryEntry {
  const work: Work = {
    id: 'work-1',
    ownerId: null,
    title: 'Crônicas do Vento',
    sortTitle: 'cronicas do vento',
    seriesKey: null,
    kind: 'manga',
    authors: [],
    description: null,
    genres: [],
    year: null,
    coverKey: 'covers/file-cover',
    lastReadAt: ISO,
    hiddenFromHistoryAt: null,
    source: { type: 'local' },
    ...defaultWorkFields(),
    ...coverOverrides,
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  };

  const file: WorkFile = {
    id: 'file-1',
    ownerId: null,
    workId: work.id,
    fileName: 'cap-1.cbz',
    format: 'cbz',
    originalFormat: 'cbz',
    sizeBytes: 1024,
    sourceSha256: 'a'.repeat(64),
    sha256: 'a'.repeat(64),
    storageKey: 'files/1.cbz',
    coverKey: 'covers/file-cover',
    label: 'Cap. 1',
    title: null,
    number: 1,
    volume: null,
    sortIndex: 1,
    pageCount: 24,
    importedAt: ISO,
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  };

  return {
    work,
    fileCount: 1,
    unreadCount: 1,
    current: { mode: 'continue', file },
    currentFraction: 0.4,
    currentProgress: null,
    categoryIds: [],
  };
}

describe('ContinueReadingStrip cover', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  let store: MemoryFileStore;

  beforeEach(async () => {
    store = new MemoryFileStore();
    await store.put('covers/file-cover', new Blob(['file'], { type: 'image/webp' }));
    await store.put('covers/work-custom', new Blob(['custom'], { type: 'image/webp' }));
    setFileStore(store);
    URL.createObjectURL = vi.fn((blob: Blob) =>
      blob instanceof File ? `blob:${blob.name}` : 'blob:unknown',
    );
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    resetCoverUrlCacheForTests();
    setFileStore(null);
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('shows the custom cover when set, and the file cover when not', async () => {
    const customView = render(
      <MemoryRouter>
        <ContinueReadingStrip entries={[makeEntry({ customCoverKey: 'covers/work-custom' })]} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(customView.container.querySelector('img')).toHaveAttribute('src', 'blob:work-custom');
    });
    customView.unmount();

    const fileView = render(
      <MemoryRouter>
        <ContinueReadingStrip entries={[makeEntry({ customCoverKey: null })]} />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(fileView.container.querySelector('img')).toHaveAttribute('src', 'blob:file-cover');
    });
  });
});

describe('ContinueReadingStrip', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function renderStrip(entries: LibraryEntry[]) {
    return render(
      <MemoryRouter>
        <ContinueReadingStrip entries={entries} />
      </MemoryRouter>,
    );
  }

  it('shows the file and the page where the reading stopped', () => {
    const entry = makeEntry({});
    const file = { ...entry.current.file, label: 'Cap. 4' };
    renderStrip([
      {
        ...entry,
        fileCount: 3,
        current: { mode: 'continue', file },
        currentProgress: {
          id: 'progress-1',
          ownerId: null,
          createdAt: ISO,
          updatedAt: ISO,
          deletedAt: null,
          workId: entry.work.id,
          workFileId: file.id,
          locator: { type: 'cbz', pageIndex: 13, total: 24 },
          fraction: 0.6,
          completed: false,
          lastReadAt: ISO,
        },
      },
    ]);

    expect(screen.getByText('Cap. 4 · Pág. 14 de 24')).toBeInTheDocument();
  });

  it('has no arrows while every card fits', () => {
    renderStrip([makeEntry({})]);
    expect(screen.queryByRole('button', { name: 'Próximas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anteriores' })).not.toBeInTheDocument();
  });

  it('shows the arrows when there are more cards than fit, off at each end', () => {
    // Reduced motion: the pages jump.
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: false })),
    );
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(1200);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(500);
    const view = renderStrip([makeEntry({})]);
    const track = view.container.querySelector('article')!.parentElement!;
    const scrollBy = vi.fn();
    track.scrollBy = scrollBy;
    const previous = screen.getByRole('button', { name: 'Anteriores' });
    const next = screen.getByRole('button', { name: 'Próximas' });

    expect(previous).toHaveAttribute('aria-disabled', 'true');
    expect(next).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(previous);
    expect(scrollBy).not.toHaveBeenCalled();
    fireEvent.click(next);
    expect(scrollBy).toHaveBeenCalledWith({ left: 500, behavior: 'auto' });

    track.scrollLeft = 700;
    fireEvent.scroll(track);
    expect(previous).toHaveAttribute('aria-disabled', 'false');
    expect(next).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(previous);
    expect(scrollBy).toHaveBeenLastCalledWith({ left: -500, behavior: 'auto' });
  });
});
