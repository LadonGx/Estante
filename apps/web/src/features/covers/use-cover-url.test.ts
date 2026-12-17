import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setFileStore } from '../../data/file-store';
import { MemoryFileStore } from '../../data/file-store/memory-file-store';
import { resetCoverUrlCacheForTests, useCoverUrl } from './use-cover-url';

describe('useCoverUrl', () => {
  let store: MemoryFileStore;
  let createObjectURLMock: ReturnType<typeof vi.fn<(obj: Blob | MediaSource) => string>>;
  let revokeObjectURLMock: ReturnType<typeof vi.fn<(url: string) => void>>;
  let urlCounter: number;

  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    store = new MemoryFileStore();
    setFileStore(store);
    urlCounter = 0;
    createObjectURLMock = vi.fn(() => {
      urlCounter += 1;
      return `blob:cover-${urlCounter}`;
    });
    revokeObjectURLMock = vi.fn();
    URL.createObjectURL = createObjectURLMock;
    URL.revokeObjectURL = revokeObjectURLMock;
  });

  afterEach(() => {
    resetCoverUrlCacheForTests();
    setFileStore(null);
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('does not read when coverKey is null or disabled', () => {
    const nullHook = renderHook(() => useCoverUrl(null));
    const disabledHook = renderHook(() => useCoverUrl('covers/1', false));

    expect(nullHook.result.current).toBeNull();
    expect(disabledHook.result.current).toBeNull();
    expect(store.calls).toEqual([]);
    expect(createObjectURLMock).not.toHaveBeenCalled();
  });

  it('shares one read and one object URL across concurrent mounts and revokes once all unmount', async () => {
    await store.put('covers/a', new Blob(['img'], { type: 'image/webp' }));

    const first = renderHook(() => useCoverUrl('covers/a'));
    const second = renderHook(() => useCoverUrl('covers/a'));

    await waitFor(() => {
      expect(first.result.current).toBe('blob:cover-1');
      expect(second.result.current).toBe('blob:cover-1');
    });

    expect(store.calls.filter((call) => call.method === 'get')).toHaveLength(1);
    expect(createObjectURLMock).toHaveBeenCalledTimes(1);

    first.unmount();
    expect(revokeObjectURLMock).not.toHaveBeenCalled();

    second.unmount();
    expect(revokeObjectURLMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:cover-1');
  });

  it('reuses an already-resolved URL for a later mount without re-reading', async () => {
    await store.put('covers/b', new Blob(['img'], { type: 'image/webp' }));

    const first = renderHook(() => useCoverUrl('covers/b'));
    await waitFor(() => {
      expect(first.result.current).toBe('blob:cover-1');
    });

    const second = renderHook(() => useCoverUrl('covers/b'));
    await waitFor(() => {
      expect(second.result.current).toBe('blob:cover-1');
    });

    expect(store.calls.filter((call) => call.method === 'get')).toHaveLength(1);
    expect(createObjectURLMock).toHaveBeenCalledTimes(1);

    first.unmount();
    expect(revokeObjectURLMock).not.toHaveBeenCalled();

    second.unmount();
    expect(revokeObjectURLMock).toHaveBeenCalledTimes(1);
  });

  it('returns null when the read fails and never creates or revokes a URL', async () => {
    const hook = renderHook(() => useCoverUrl('covers/missing'));

    await waitFor(() => {
      expect(store.calls.filter((call) => call.method === 'get')).toHaveLength(1);
    });

    expect(hook.result.current).toBeNull();
    expect(createObjectURLMock).not.toHaveBeenCalled();

    hook.unmount();
    expect(revokeObjectURLMock).not.toHaveBeenCalled();
  });

  it('does not leak an object URL when unmounted before the read resolves', async () => {
    let resolveGet!: (file: File) => void;
    const pendingGet = new Promise<File>((resolve) => {
      resolveGet = resolve;
    });
    vi.spyOn(store, 'get').mockReturnValueOnce(pendingGet);

    const hook = renderHook(() => useCoverUrl('covers/slow'));
    hook.unmount();

    resolveGet(new File(['img'], 'slow.webp', { type: 'image/webp' }));
    await pendingGet;
    await Promise.resolve();

    expect(createObjectURLMock).not.toHaveBeenCalled();
    expect(revokeObjectURLMock).not.toHaveBeenCalled();
  });

  it('revokes the previous key URL when coverKey changes', async () => {
    await store.put('covers/1', new Blob(['one'], { type: 'image/webp' }));
    await store.put('covers/2', new Blob(['two'], { type: 'image/webp' }));

    const hook = renderHook(({ key }) => useCoverUrl(key), {
      initialProps: { key: 'covers/1' as string | null },
    });

    await waitFor(() => {
      expect(hook.result.current).toBe('blob:cover-1');
    });

    hook.rerender({ key: 'covers/2' });

    expect(revokeObjectURLMock).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLMock).toHaveBeenCalledWith('blob:cover-1');

    await waitFor(() => {
      expect(hook.result.current).toBe('blob:cover-2');
    });

    hook.unmount();
    expect(revokeObjectURLMock).toHaveBeenCalledTimes(2);
    expect(revokeObjectURLMock).toHaveBeenLastCalledWith('blob:cover-2');
  });
});
