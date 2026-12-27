import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultWorkFields, type Work, type WorkFile } from '@estante/shared';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { resetCoverUrlCacheForTests } from '../covers/use-cover-url';
import { WorkHero } from './work-hero';

const ISO = '2026-03-10T14:00:00.000Z';

function makeWork(coverOverrides: Partial<Pick<Work, 'coverKey' | 'customCoverKey'>>): Work {
  return {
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
}

const FILE: WorkFile = {
  id: 'file-1',
  ownerId: null,
  workId: 'work-1',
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

describe('WorkHero cover', () => {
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

  it('uses the custom cover for both banner and cover when set, and the file cover when not', async () => {
    const customView = render(
      <MemoryRouter>
        <WorkHero
          work={makeWork({ customCoverKey: 'covers/work-custom' })}
          files={[FILE]}
          progress={[]}
          hasReaderSettings={true}
          busy={false}
          onOpenSettings={vi.fn()}
          onOpenCategories={vi.fn()}
          onOpenEdit={vi.fn()}
          onRequestDelete={vi.fn()}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const images = [...customView.container.querySelectorAll('img')];
      expect(images).toHaveLength(2);
      expect(images.map((img) => img.getAttribute('src'))).toEqual([
        'blob:work-custom',
        'blob:work-custom',
      ]);
    });
    customView.unmount();

    const fileView = render(
      <MemoryRouter>
        <WorkHero
          work={makeWork({ customCoverKey: null })}
          files={[FILE]}
          progress={[]}
          hasReaderSettings={true}
          busy={false}
          onOpenSettings={vi.fn()}
          onOpenCategories={vi.fn()}
          onOpenEdit={vi.fn()}
          onRequestDelete={vi.fn()}
        />
      </MemoryRouter>,
    );

    await waitFor(() => {
      const images = [...fileView.container.querySelectorAll('img')];
      expect(images).toHaveLength(2);
      expect(images.map((img) => img.getAttribute('src'))).toEqual([
        'blob:file-cover',
        'blob:file-cover',
      ]);
    });
  });
});
