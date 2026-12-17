import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { resetCoverUrlCacheForTests } from './use-cover-url';
import { getTitleInitials, WorkCover } from './work-cover';

describe('WorkCover', () => {
  let store: MemoryFileStore;
  let createObjectURLMock: ReturnType<typeof vi.fn<(obj: Blob | MediaSource) => string>>;
  let revokeObjectURLMock: ReturnType<typeof vi.fn<(url: string) => void>>;

  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    store = new MemoryFileStore();
    setFileStore(store);
    createObjectURLMock = vi.fn(() => 'blob:cover-url');
    revokeObjectURLMock = vi.fn();
    URL.createObjectURL = createObjectURLMock;
    URL.revokeObjectURL = revokeObjectURLMock;
  });

  afterEach(() => {
    resetCoverUrlCacheForTests();
    setFileStore(null);
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    vi.unstubAllGlobals();
  });

  it('extracts uppercase initials from up to two words', () => {
    expect(getTitleInitials('Crônicas do Norte')).toBe('CD');
    expect(getTitleInitials('Água Viva')).toBe('ÁV');
    expect(getTitleInitials('Odisseia')).toBe('O');
    expect(getTitleInitials('   ')).toBe('');
  });

  it('renders initials placeholder without reading FileStore when coverKey is null', () => {
    const { container } = render(<WorkCover coverKey={null} title="Crônicas do Norte" />);

    expect(screen.getByText('CD')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(store.calls).toEqual([]);
  });

  it('loads and renders the cover image immediately when IntersectionObserver is unavailable', async () => {
    await store.put('covers/1', new Blob(['img'], { type: 'image/webp' }));

    const { container, unmount } = render(
      <WorkCover coverKey="covers/1" title="Viagem Lunar" size="lg" />,
    );

    await waitFor(() => {
      const img = container.querySelector('img');
      expect(img).not.toBeNull();
      expect(img).toHaveAttribute('src', 'blob:cover-url');
      expect(img).toHaveAttribute('decoding', 'async');
      expect(img).toHaveAttribute('alt', '');
    });

    unmount();
    expect(revokeObjectURLMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:cover-url');
  });

  it('shows placeholder initials when reading the cover fails', async () => {
    const { container } = render(<WorkCover coverKey="covers/missing" title="Mapa Estelar" />);

    await waitFor(() => {
      expect(store.calls.filter((call) => call.method === 'get')).toHaveLength(1);
    });

    expect(screen.getByText('ME')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('falls back to placeholder initials when the image element fires an error', async () => {
    await store.put('covers/corrupt', new Blob(['bad'], { type: 'image/webp' }));

    const { container } = render(<WorkCover coverKey="covers/corrupt" title="Diário Antigo" />);

    await waitFor(() => {
      expect(container.querySelector('img')).not.toBeNull();
    });

    fireEvent.error(container.querySelector('img') as HTMLImageElement);

    expect(screen.getByText('DA')).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
  });

  it('waits until IntersectionObserver reports intersection before reading from FileStore', async () => {
    await store.put('covers/lazy', new Blob(['img'], { type: 'image/webp' }));

    let observerCallback: IntersectionObserverCallback | null = null;
    let observerOptions: IntersectionObserverInit | undefined;
    const disconnectMock = vi.fn();

    class MockIntersectionObserver implements IntersectionObserver {
      readonly root = null;
      readonly rootMargin: string;
      readonly scrollMargin = '0px';
      readonly thresholds = [0];

      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        observerCallback = callback;
        observerOptions = options;
        this.rootMargin = options?.rootMargin ?? '0px';
      }

      observe(): void {}
      unobserve(): void {}
      disconnect(): void {
        disconnectMock();
      }
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

    const { container } = render(<WorkCover coverKey="covers/lazy" title="Livro Longo" />);

    expect(observerOptions?.rootMargin).toBe('100% 0px');
    expect(store.calls.filter((call) => call.method === 'get')).toHaveLength(0);
    expect(screen.getByText('LL')).toBeInTheDocument();

    act(() => {
      observerCallback?.(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    await waitFor(() => {
      expect(container.querySelector('img')).toHaveAttribute('src', 'blob:cover-url');
    });

    expect(disconnectMock).toHaveBeenCalled();
  });
});
