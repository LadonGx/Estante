import { render, waitFor } from '@testing-library/react';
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
    destination: file,
    destinationNote: null,
  };
}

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
