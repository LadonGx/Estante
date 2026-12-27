import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields, type Work, type WorkFile } from '@estante/shared';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { resetCoverUrlCacheForTests } from '../covers/use-cover-url';
import type { LibraryEntry } from './queries';
import { WorkCard } from './work-card';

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
    lastReadAt: null,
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
    current: { mode: 'start', file },
    currentFraction: 0,
    currentProgress: null,
    categoryIds: [],
  };
}

describe('WorkCard cover', () => {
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
        <WorkCard
          entry={makeEntry({ customCoverKey: 'covers/work-custom' })}
          density="comfortable"
          onOpenCategories={vi.fn()}
          onToggleRead={vi.fn()}
          onShowDetails={vi.fn()}
          onRequestDelete={vi.fn()}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(customView.container.querySelector('img')).toHaveAttribute('src', 'blob:work-custom');
    });
    customView.unmount();

    const fileView = render(
      <MemoryRouter>
        <WorkCard
          entry={makeEntry({ customCoverKey: null })}
          density="comfortable"
          onOpenCategories={vi.fn()}
          onToggleRead={vi.fn()}
          onShowDetails={vi.fn()}
          onRequestDelete={vi.fn()}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(fileView.container.querySelector('img')).toHaveAttribute('src', 'blob:file-cover');
    });
  });
});
