import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { progressRepo } from '../../../data/repos';
import { ToastProvider } from '../../../ui';
import { PROGRESS_DEBOUNCE_MS, useReadingProgress } from './use-reading-progress';

const FILE_A = '0190a000-0000-7000-8000-00000000000a';
const FILE_B = '0190a000-0000-7000-8000-00000000000b';

let record: MockInstance<typeof progressRepo.recordReadingSession>;

beforeEach(() => {
  vi.useFakeTimers();
  record = vi.spyOn(progressRepo, 'recordReadingSession').mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderProgress(workFileId: string, total: number) {
  return renderHook((props: { workFileId: string; total: number }) => useReadingProgress(props), {
    initialProps: { workFileId, total },
    wrapper: ToastProvider,
  });
}

function save(workFileId: string, pageIndex: number, total: number, reachedEnd = false) {
  return {
    workFileId,
    locator: { type: 'cbz', pageIndex, total },
    fraction: (pageIndex + 1) / total,
    reachedEnd,
  };
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useReadingProgress', () => {
  it('saves the first reported page immediately: opening counts as reading', () => {
    const { result } = renderProgress(FILE_A, 20);

    act(() => result.current.report(0));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 0, 20));
  });

  it('saves a restored page on open too, at its own position', () => {
    const { result } = renderProgress(FILE_A, 20);

    act(() => result.current.report(7));

    expect(record).toHaveBeenCalledWith(save(FILE_A, 7, 20));
  });

  it('debounces page changes by ~1 s and saves only the latest page', () => {
    const { result } = renderProgress(FILE_A, 20);
    act(() => result.current.report(0));
    record.mockClear();

    act(() => result.current.report(1));
    advance(PROGRESS_DEBOUNCE_MS - 1);
    expect(record).not.toHaveBeenCalled();

    // Less than a second after the first change (999 ms already passed), the second one arrives.
    act(() => result.current.report(2));
    advance(PROGRESS_DEBOUNCE_MS - 1);
    // The second change restarted the timer: still nothing.
    expect(record).not.toHaveBeenCalled();

    advance(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 2, 20));

    advance(10 * PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the same page is reported again with nothing pending', () => {
    const { result } = renderProgress(FILE_A, 20);
    act(() => result.current.report(3));
    record.mockClear();

    act(() => result.current.report(3));
    advance(5 * PROGRESS_DEBOUNCE_MS);

    expect(record).not.toHaveBeenCalled();
  });

  it('does nothing when the same page is reported again after its debounced save', () => {
    const { result } = renderProgress(FILE_A, 20);
    act(() => result.current.report(0));
    act(() => result.current.report(4));
    advance(PROGRESS_DEBOUNCE_MS);
    record.mockClear();

    act(() => result.current.report(4));
    advance(5 * PROGRESS_DEBOUNCE_MS);

    expect(record).not.toHaveBeenCalled();
  });

  it('drops a pending save when the reader comes back to the page already saved', () => {
    const { result, unmount } = renderProgress(FILE_A, 20);
    act(() => result.current.report(0));
    record.mockClear();

    act(() => result.current.report(1));
    act(() => result.current.report(0));
    advance(5 * PROGRESS_DEBOUNCE_MS);
    unmount();

    expect(record).not.toHaveBeenCalled();
  });

  describe('reachedEnd', () => {
    it('is true on a debounced save made while the last page is current', () => {
      const { result } = renderProgress(FILE_A, 10);
      act(() => result.current.report(0));
      record.mockClear();

      act(() => result.current.report(9));
      advance(PROGRESS_DEBOUNCE_MS);

      expect(record).toHaveBeenCalledWith(save(FILE_A, 9, 10, true));
    });

    it('is false on every other page, including the one before the last', () => {
      const { result } = renderProgress(FILE_A, 10);
      act(() => result.current.report(8));

      expect(record).toHaveBeenCalledWith(save(FILE_A, 8, 10, false));
    });

    it('is true on the first save when the file opens on its last page', () => {
      const { result } = renderProgress(FILE_A, 10);

      act(() => result.current.report(9));

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(save(FILE_A, 9, 10, true));
    });

    it('completes a one-page file on its first save', () => {
      const { result } = renderProgress(FILE_A, 1);

      act(() => result.current.report(0));

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(save(FILE_A, 0, 1, true));
    });
  });

  describe('flushing', () => {
    it('writes the pending page at once on unmount', () => {
      const { result, unmount } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      act(() => result.current.report(5));
      record.mockClear();

      unmount();

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(save(FILE_A, 5, 20));
      // The cleared timer must not write it a second time.
      advance(5 * PROGRESS_DEBOUNCE_MS);
      expect(record).toHaveBeenCalledTimes(1);
    });

    it('writes nothing on unmount when nothing is pending', () => {
      const { result, unmount } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      record.mockClear();

      unmount();

      expect(record).not.toHaveBeenCalled();
    });

    it('writes the pending page on pagehide', () => {
      const { result } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      act(() => result.current.report(6));
      record.mockClear();

      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(save(FILE_A, 6, 20));
      advance(5 * PROGRESS_DEBOUNCE_MS);
      expect(record).toHaveBeenCalledTimes(1);
    });

    it('writes the pending page when the document becomes hidden, not when it becomes visible', () => {
      const visibility = vi.spyOn(document, 'visibilityState', 'get');
      const { result } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      act(() => result.current.report(6));
      record.mockClear();

      visibility.mockReturnValue('visible');
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(record).not.toHaveBeenCalled();

      visibility.mockReturnValue('hidden');
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(save(FILE_A, 6, 20));
    });

    it('stops listening after unmount', () => {
      const { result, unmount } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      unmount();
      record.mockClear();

      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });

      expect(record).not.toHaveBeenCalled();
    });
  });

  describe('moving to another file', () => {
    it('never writes the pending position of file A into file B (remount)', () => {
      const first = renderProgress(FILE_A, 20);
      act(() => first.result.current.report(0));
      act(() => first.result.current.report(12));
      first.unmount();

      const second = renderProgress(FILE_B, 8);
      act(() => second.result.current.report(0));
      advance(5 * PROGRESS_DEBOUNCE_MS);

      expect(record.mock.calls.map(([input]) => [input.workFileId, input.locator])).toEqual([
        [FILE_A, { type: 'cbz', pageIndex: 0, total: 20 }],
        [FILE_A, { type: 'cbz', pageIndex: 12, total: 20 }],
        [FILE_B, { type: 'cbz', pageIndex: 0, total: 8 }],
      ]);
    });

    it('flushes the old file with the old id first when workFileId changes on a live instance', () => {
      const { result, rerender } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      act(() => result.current.report(12));
      record.mockClear();

      rerender({ workFileId: FILE_B, total: 8 });

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(save(FILE_A, 12, 20));

      // The new file starts clean: its first report saves at once, for B.
      act(() => result.current.report(0));
      advance(5 * PROGRESS_DEBOUNCE_MS);
      expect(record).toHaveBeenCalledTimes(2);
      expect(record).toHaveBeenLastCalledWith(save(FILE_B, 0, 8));
    });

    it('keeps the id captured when the save was scheduled even if the timer fires later', () => {
      const { result, rerender } = renderProgress(FILE_A, 20);
      act(() => result.current.report(0));
      act(() => result.current.report(3));
      record.mockClear();

      rerender({ workFileId: FILE_B, total: 8 });
      advance(5 * PROGRESS_DEBOUNCE_MS);

      expect(record.mock.calls.every(([input]) => input.workFileId === FILE_A)).toBe(true);
      expect(record).toHaveBeenCalledTimes(1);
    });
  });

  describe('failures', () => {
    it('logs a rejected save and never throws', async () => {
      const failure = new Error('db is gone');
      record.mockRejectedValue(failure);
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { result, unmount } = renderProgress(FILE_A, 20);

      expect(() => act(() => result.current.report(0))).not.toThrow();
      await act(async () => Promise.resolve());
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]).toContain(failure);

      act(() => result.current.report(2));
      expect(() => unmount()).not.toThrow();
      await act(async () => Promise.resolve());
      expect(logged).toHaveBeenCalledTimes(2);
    });

    it('ignores reports while the page count is unknown', () => {
      const { result } = renderProgress(FILE_A, 0);

      act(() => result.current.report(0));
      advance(5 * PROGRESS_DEBOUNCE_MS);

      expect(record).not.toHaveBeenCalled();
    });
  });
});
