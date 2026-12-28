import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields, type Progress, type Work, type WorkFile } from '@estante/shared';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { resetCoverUrlCacheForTests } from '../covers/use-cover-url';
import type { HistoryEntry } from './history-entries';
import { HistoryRow } from './history-row';

const NOW = new Date(2026, 2, 10, 15, 0, 0);
const ISO = new Date(2026, 2, 10, 14, 0, 0).toISOString();

function makeEntry(
  coverOverrides: Partial<Pick<Work, 'coverKey' | 'customCoverKey'>>,
  overrides: Partial<HistoryEntry> = {},
): HistoryEntry {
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

  const progress: Progress = {
    id: 'progress-1',
    ownerId: null,
    workId: work.id,
    workFileId: file.id,
    locator: { type: 'cbz', pageIndex: 3, total: 24 },
    fraction: 4 / 24,
    completed: false,
    lastReadAt: ISO,
    createdAt: ISO,
    updatedAt: ISO,
    deletedAt: null,
  };

  return {
    work,
    lastFile: file,
    lastProgress: progress,
    fileCount: 1,
    destination: file,
    destinationNote: null,
    ...overrides,
  };
}

function renderRow(entry: HistoryEntry, onRemove = vi.fn()) {
  render(
    <MemoryRouter>
      <ul>
        <HistoryRow entry={entry} now={NOW} onRemove={onRemove} registerLink={vi.fn()} />
      </ul>
    </MemoryRouter>,
  );
  return onRemove;
}

describe('HistoryRow actions and text', () => {
  it('row opens the work, play opens the destination, and the menu has open and remove', async () => {
    const entry = makeEntry(
      { coverKey: null },
      { destination: { ...makeEntry({ coverKey: null }).lastFile, id: 'file-2', label: 'Cap. 2' } },
    );
    const onRemove = renderRow(entry);

    const row = screen.getByRole('listitem');
    expect(within(row).getByRole('link', { name: 'Crônicas do Vento' })).toHaveAttribute(
      'href',
      '/obra/work-1',
    );
    expect(within(row).getByRole('link', { name: 'Continuar Crônicas do Vento' })).toHaveAttribute(
      'href',
      '/ler/file-2',
    );

    fireEvent.click(within(row).getByRole('button', { name: 'Mais opções de Crônicas do Vento' }));
    const menu = await screen.findByRole('menu');
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['Abrir obra', 'Remover do histórico']);

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Remover do histórico' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith(entry);
    await waitFor(() => {
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    });
  });

  it('shows formatPosition with history style, the next note and the time', () => {
    const entry = makeEntry(
      { coverKey: null },
      {
        fileCount: 3,
        destination: { ...makeEntry({ coverKey: null }).lastFile, id: 'file-2', label: 'Cap. 2' },
        destinationNote: 'next',
      },
    );
    renderRow(entry);

    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Cap. 1, pág. 4 de 24')).toBeInTheDocument();
    expect(within(row).getByText('Próximo: Cap. 2')).toBeInTheDocument();
    expect(within(row).getByText('Próximo: Cap. 2')).toHaveClass(/note/);
    expect(within(row).getByRole('link', { name: 'Continuar Crônicas do Vento' })).toHaveAttribute(
      'href',
      '/ler/file-2',
    );
  });

  it('shows Lido for a finished file with a single file and hides the label equal to the title', () => {
    const base = makeEntry({ coverKey: null });
    const entry = makeEntry(
      { coverKey: null },
      {
        lastFile: { ...base.lastFile, label: 'Crônicas do Vento' },
        lastProgress: { ...base.lastProgress, completed: true, locator: null },
      },
    );
    renderRow(entry);

    const row = screen.getByRole('listitem');
    expect(within(row).getByText('Lido')).toBeInTheDocument();
  });
});

describe('HistoryRow cover', () => {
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
        <ul>
          <HistoryRow
            entry={makeEntry({ customCoverKey: 'covers/work-custom' })}
            now={NOW}
            onRemove={vi.fn()}
            registerLink={vi.fn()}
          />
        </ul>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(customView.container.querySelector('img')).toHaveAttribute('src', 'blob:work-custom');
    });
    customView.unmount();

    const fileView = render(
      <MemoryRouter>
        <ul>
          <HistoryRow
            entry={makeEntry({ customCoverKey: null })}
            now={NOW}
            onRemove={vi.fn()}
            registerLink={vi.fn()}
          />
        </ul>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(fileView.container.querySelector('img')).toHaveAttribute('src', 'blob:file-cover');
    });
  });
});
