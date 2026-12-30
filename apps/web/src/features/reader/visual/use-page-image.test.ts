import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PageSource } from './types';
import { createAbortError } from './use-cbz-document';
import { usePageImage } from './use-page-image';

interface Call {
  pageIndex: number;
  signal: AbortSignal;
  resolve(blob: Blob): void;
  reject(error: unknown): void;
}

/** A page source whose extractions are settled by hand; an abort rejects like the real one. */
function makeSource(options: { rejectOnAbort?: boolean } = {}) {
  const { rejectOnAbort = true } = options;
  const calls: Call[] = [];
  const source: PageSource = {
    total: 10,
    load(pageIndex, signal) {
      return new Promise<Blob>((resolve, reject) => {
        calls.push({ pageIndex, signal, resolve, reject });
        if (rejectOnAbort) {
          signal.addEventListener('abort', () => reject(createAbortError()), { once: true });
        }
      });
    },
  };
  return { source, calls };
}

let createObjectURL: ReturnType<typeof vi.fn<(blob: Blob) => string>>;
let revokeObjectURL: ReturnType<typeof vi.fn<(url: string) => void>>;
let urlCounter: number;

beforeEach(() => {
  urlCounter = 0;
  createObjectURL = vi.fn(() => `blob:page-${(urlCounter += 1)}`);
  revokeObjectURL = vi.fn();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Props = { source: PageSource | null; pageIndex: number; enabled: boolean };

function renderImage(initial: Props) {
  return renderHook((props: Props) => usePageImage(props.source, props.pageIndex, props.enabled), {
    initialProps: initial,
  });
}

describe('usePageImage', () => {
  it('creates the object URL only after the page has loaded', async () => {
    const { source, calls } = makeSource();
    const { result } = renderImage({ source, pageIndex: 3, enabled: true });

    expect(result.current).toEqual({ url: null, failed: false, crop: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.pageIndex).toBe(3);
    expect(createObjectURL).not.toHaveBeenCalled();

    const blob = new Blob(['page']);
    await act(async () => calls[0]!.resolve(blob));

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(result.current).toEqual({ url: 'blob:page-1', failed: false, crop: null });
  });

  it('does nothing while disabled or without a source', () => {
    const { source, calls } = makeSource();
    const disabled = renderImage({ source, pageIndex: 0, enabled: false });
    const noSource = renderImage({ source: null, pageIndex: 0, enabled: true });

    expect(calls).toHaveLength(0);
    expect(disabled.result.current).toEqual({ url: null, failed: false, crop: null });
    expect(noSource.result.current).toEqual({ url: null, failed: false, crop: null });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('revokes the URL when it is disabled and loads again, with a new URL, when re-enabled', async () => {
    const { source, calls } = makeSource();
    const { result, rerender } = renderImage({ source, pageIndex: 2, enabled: true });
    await act(async () => calls[0]!.resolve(new Blob(['a'])));
    expect(result.current.url).toBe('blob:page-1');

    rerender({ source, pageIndex: 2, enabled: false });

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:page-1');
    expect(result.current).toEqual({ url: null, failed: false, crop: null });

    rerender({ source, pageIndex: 2, enabled: true });
    // The revoked URL is never handed out again while the new extraction runs.
    expect(result.current).toEqual({ url: null, failed: false, crop: null });
    expect(calls).toHaveLength(2);
    await act(async () => calls[1]!.resolve(new Blob(['a'])));
    expect(result.current.url).toBe('blob:page-2');
  });

  it('aborts a running extraction when disabled and never creates a URL for it', async () => {
    const { source, calls } = makeSource({ rejectOnAbort: false });
    const { result, rerender } = renderImage({ source, pageIndex: 5, enabled: true });
    expect(calls[0]!.signal.aborted).toBe(false);

    rerender({ source, pageIndex: 5, enabled: false });
    expect(calls[0]!.signal.aborted).toBe(true);

    // Even a source that still delivers the bytes afterwards must not produce a URL.
    await act(async () => calls[0]!.resolve(new Blob(['late'])));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(result.current).toEqual({ url: null, failed: false, crop: null });
  });

  it('treats an abort as neither a failure nor a URL', async () => {
    const { source, calls } = makeSource();
    const { result, rerender } = renderImage({ source, pageIndex: 1, enabled: true });

    rerender({ source, pageIndex: 1, enabled: false });
    await act(async () => Promise.resolve());

    expect(calls[0]!.signal.aborted).toBe(true);
    expect(result.current).toEqual({ url: null, failed: false, crop: null });
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('revokes the old URL and never shows it for the new page when the page index changes', async () => {
    const { source, calls } = makeSource();
    const { result, rerender } = renderImage({ source, pageIndex: 1, enabled: true });
    await act(async () => calls[0]!.resolve(new Blob(['one'])));
    expect(result.current.url).toBe('blob:page-1');

    rerender({ source, pageIndex: 2, enabled: true });

    expect(result.current).toEqual({ url: null, failed: false, crop: null });
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:page-1');
    expect(calls[1]!.pageIndex).toBe(2);
    await act(async () => calls[1]!.resolve(new Blob(['two'])));
    expect(result.current.url).toBe('blob:page-2');
  });

  it('aborts the previous page and ignores its late result when the page index changes', async () => {
    const { source, calls } = makeSource({ rejectOnAbort: false });
    const { result, rerender } = renderImage({ source, pageIndex: 1, enabled: true });

    rerender({ source, pageIndex: 2, enabled: true });
    expect(calls[0]!.signal.aborted).toBe(true);

    await act(async () => calls[0]!.resolve(new Blob(['stale'])));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(result.current).toEqual({ url: null, failed: false, crop: null });
  });

  it('revokes the URL when the source changes', async () => {
    const first = makeSource();
    const second = makeSource();
    const { result, rerender } = renderImage({ source: first.source, pageIndex: 0, enabled: true });
    await act(async () => first.calls[0]!.resolve(new Blob(['a'])));
    expect(result.current.url).toBe('blob:page-1');

    rerender({ source: second.source, pageIndex: 0, enabled: true });

    expect(revokeObjectURL).toHaveBeenCalledWith('blob:page-1');
    expect(result.current).toEqual({ url: null, failed: false, crop: null });
    expect(second.calls).toHaveLength(1);
  });

  it('revokes the URL on unmount', async () => {
    const { source, calls } = makeSource();
    const { unmount } = renderImage({ source, pageIndex: 0, enabled: true });
    await act(async () => calls[0]!.resolve(new Blob(['a'])));
    expect(revokeObjectURL).not.toHaveBeenCalled();

    unmount();

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:page-1');
  });

  it('never creates a URL for an extraction that finishes after unmount', async () => {
    const { source, calls } = makeSource({ rejectOnAbort: false });
    const { unmount } = renderImage({ source, pageIndex: 0, enabled: true });

    unmount();
    expect(calls[0]!.signal.aborted).toBe(true);
    await act(async () => calls[0]!.resolve(new Blob(['late'])));

    expect(createObjectURL).not.toHaveBeenCalled();
    expect(revokeObjectURL).not.toHaveBeenCalled();
  });

  it('reports a failed load as { url: null, failed: true }', async () => {
    const { source, calls } = makeSource();
    const { result } = renderImage({ source, pageIndex: 4, enabled: true });

    await act(async () => calls[0]!.reject(new Error('corrupt entry')));

    await waitFor(() => expect(result.current).toEqual({ url: null, failed: true, crop: null }));
    expect(createObjectURL).not.toHaveBeenCalled();
  });

  it('reports a page whose object URL cannot be created as failed', async () => {
    createObjectURL.mockImplementation(() => {
      throw new Error('quota');
    });
    const { source, calls } = makeSource();
    const { result } = renderImage({ source, pageIndex: 0, enabled: true });

    await act(async () => calls[0]!.resolve(new Blob(['a'])));

    expect(result.current).toEqual({ url: null, failed: true, crop: null });
  });

  it('forgets a failure when the page index changes', async () => {
    const { source, calls } = makeSource();
    const { result, rerender } = renderImage({ source, pageIndex: 4, enabled: true });
    await act(async () => calls[0]!.reject(new Error('x')));
    expect(result.current.failed).toBe(true);

    rerender({ source, pageIndex: 5, enabled: true });

    expect(result.current).toEqual({ url: null, failed: false, crop: null });
  });
});
