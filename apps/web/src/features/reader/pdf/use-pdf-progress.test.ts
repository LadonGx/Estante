import { act, renderHook } from '@testing-library/react';
import { createElement, StrictMode, type ReactNode } from 'react';
import { ToastProvider } from '../../../ui';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type { Locator } from '@estante/shared';
import { progressRepo } from '../../../data/repos';
import {
  clampPageNumber,
  PDF_PROGRESS_DEBOUNCE_MS,
  savedPdfPage,
  usePdfProgress,
  type UsePdfProgressArgs,
} from './use-pdf-progress';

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

function args(overrides: Partial<UsePdfProgressArgs> = {}): UsePdfProgressArgs {
  return { workFileId: FILE_A, numPages: 10, pageNumber: 1, ready: true, ...overrides };
}

function renderProgress(initial: UsePdfProgressArgs) {
  return renderHook((props: UsePdfProgressArgs) => usePdfProgress(props), {
    initialProps: initial,
    wrapper: ToastProvider,
  });
}

function save(workFileId: string, pageNumber: number, numPages: number) {
  return {
    workFileId,
    locator: { type: 'pdf' as const, pageNumber, total: numPages },
    fraction: pageNumber / numPages,
    reachedEnd: pageNumber === numPages,
  };
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function calls(): Parameters<typeof progressRepo.recordReadingSession>[0][] {
  return record.mock.calls.map(([input]) => input);
}

describe('savedPdfPage', () => {
  it('returns the page number of a PDF locator', () => {
    expect(savedPdfPage({ type: 'pdf', pageNumber: 42, total: 300 })).toBe(42);
    expect(savedPdfPage({ type: 'pdf', pageNumber: 1, total: 1 })).toBe(1);
  });

  it('returns null for other locators, null and undefined', () => {
    expect(savedPdfPage({ type: 'cbz', pageIndex: 0, total: 5 })).toBeNull();
    expect(savedPdfPage({ type: 'epub', cfi: 'epubcfi(/6/2)', fraction: 0.5 })).toBeNull();
    expect(savedPdfPage(null)).toBeNull();
    expect(savedPdfPage(undefined)).toBeNull();
  });

  it('returns null for a PDF locator whose page number is not an integer ≥ 1', () => {
    for (const pageNumber of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const locator = { type: 'pdf', pageNumber, total: 10 } as unknown as Locator;
      expect(savedPdfPage(locator)).toBeNull();
    }
  });
});

describe('clampPageNumber', () => {
  it.each([
    [5, 10, 5],
    [1, 10, 1],
    [10, 10, 10],
    [0, 10, 1],
    [-3, 10, 1],
    [999, 300, 300],
    [301, 300, 300],
    [1, 1, 1],
    [7, 1, 1],
    [Number.NaN, 300, 1],
    [Number.POSITIVE_INFINITY, 300, 1],
    [Number.NEGATIVE_INFINITY, 300, 1],
    [2.9, 10, 2],
    [5, 0, 1],
    [5, -10, 1],
    [5, Number.NaN, 1],
    [5, 10.9, 5],
    [11, 10.9, 10],
  ])('clampPageNumber(%s, %s) → %s', (page, total, expected) => {
    expect(clampPageNumber(page, total)).toBe(expected);
  });
});

describe('usePdfProgress before ready', () => {
  it('saves nothing while ready is false', () => {
    const { rerender } = renderProgress(args({ numPages: 10, pageNumber: 3, ready: false }));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();

    rerender(args({ pageNumber: 6, ready: false }));
    rerender(args({ numPages: 10, pageNumber: 8, ready: false }));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();
  });

  it('ignores the initial jump and saves the restored page as soon as ready turns true', () => {
    const hook = renderProgress(args({ numPages: 10, pageNumber: 1, ready: false }));
    expect(record).not.toHaveBeenCalled();

    hook.rerender(args({ numPages: 10, pageNumber: 7, ready: false }));
    expect(record).not.toHaveBeenCalled();

    hook.rerender(args({ numPages: 10, pageNumber: 7, ready: true }));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 7, 10));
    advance(10 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('saves immediately when mounted ready (opening counts as reading)', () => {
    renderProgress(args({ numPages: 20, pageNumber: 4, ready: true }));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 4, 20));
  });

  it('never overwrites the saved page with page 1 of a not-yet-ready open', () => {
    const hook = renderProgress(args({ numPages: 10, pageNumber: 1, ready: false }));
    advance(3 * PDF_PROGRESS_DEBOUNCE_MS);
    hook.rerender(args({ numPages: 10, pageNumber: 10, ready: false }));
    advance(3 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();

    hook.rerender(args({ numPages: 10, pageNumber: 10, ready: true }));
    expect(calls()).toEqual([save(FILE_A, 10, 10)]);
  });
});

describe('usePdfProgress debounce', () => {
  it('debounces page changes by ~1 s and saves only the latest page', () => {
    const hook = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    expect(record).toHaveBeenCalledTimes(1);
    record.mockClear();

    hook.rerender(args({ numPages: 20, pageNumber: 2 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS - 1);
    expect(record).not.toHaveBeenCalled();

    hook.rerender(args({ numPages: 20, pageNumber: 3 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS - 1);
    expect(record).not.toHaveBeenCalled();

    advance(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 3, 20));

    advance(10 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('saves each settled page change one debounce after it', () => {
    const hook = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    record.mockClear();

    hook.rerender(args({ numPages: 20, pageNumber: 5 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 5, 20)]);

    hook.rerender(args({ numPages: 20, pageNumber: 6 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 5, 20), save(FILE_A, 6, 20)]);
  });

  it('is not restarted by a re-render with the same pending page', () => {
    const hook = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    record.mockClear();

    hook.rerender(args({ numPages: 20, pageNumber: 2 }));
    advance(500);
    hook.rerender(args({ numPages: 20, pageNumber: 2 }));
    advance(500);
    expect(calls()).toEqual([save(FILE_A, 2, 20)]);
  });

  it('restarts the debounce when the page changes again before it fires', () => {
    const hook = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    record.mockClear();

    hook.rerender(args({ numPages: 20, pageNumber: 2 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS - 1);
    hook.rerender(args({ numPages: 20, pageNumber: 4 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS - 1);
    expect(record).not.toHaveBeenCalled();
    advance(1);
    expect(calls()).toEqual([save(FILE_A, 4, 20)]);
  });

  it('debounces a change of numPages as well', () => {
    const hook = renderProgress(args({ numPages: 10, pageNumber: 5 }));
    record.mockClear();

    hook.rerender(args({ numPages: 12, pageNumber: 5 }));
    expect(record).not.toHaveBeenCalled();
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 5, 12)]);
  });
});

describe('usePdfProgress skipping identical saves', () => {
  it('does not save again when nothing changed after the first save', () => {
    const hook = renderProgress(args({ numPages: 10, pageNumber: 3 }));
    record.mockClear();

    hook.rerender(args({ numPages: 10, pageNumber: 3 }));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();
  });

  it('drops a pending save when the reader returns to the page already saved', () => {
    const hook = renderProgress(args({ numPages: 10, pageNumber: 3 }));
    record.mockClear();

    hook.rerender(args({ numPages: 10, pageNumber: 6 }));
    advance(400);
    hook.rerender(args({ numPages: 10, pageNumber: 3 }));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();

    // Nothing is pending either: unmounting writes nothing.
    hook.unmount();
    expect(record).not.toHaveBeenCalled();
  });

  it('saves the earlier page again after another page was written', () => {
    const hook = renderProgress(args({ numPages: 10, pageNumber: 3 }));
    record.mockClear();

    hook.rerender(args({ numPages: 10, pageNumber: 6 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    hook.rerender(args({ numPages: 10, pageNumber: 3 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);

    expect(calls()).toEqual([save(FILE_A, 6, 10), save(FILE_A, 3, 10)]);
  });
});

describe('usePdfProgress flushing', () => {
  function withPending() {
    const hook = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    expect(record).toHaveBeenCalledTimes(1);
    record.mockClear();
    hook.rerender(args({ numPages: 20, pageNumber: 5 }));
    expect(record).not.toHaveBeenCalled();
    return hook;
  }

  it('flushes the pending save on unmount', () => {
    const { unmount } = withPending();

    unmount();

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 5, 20));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('writes nothing on unmount when nothing is pending', () => {
    const { unmount } = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    record.mockClear();

    unmount();

    expect(record).not.toHaveBeenCalled();
  });

  it('flushes the pending save on pagehide', () => {
    withPending();

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 5, 20));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('flushes once when the document becomes hidden, and not when it becomes visible', () => {
    withPending();
    const visibility = vi.spyOn(document, 'visibilityState', 'get');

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
    expect(record).toHaveBeenCalledWith(save(FILE_A, 5, 20));

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('stops listening after unmount', () => {
    const { unmount } = renderProgress(args({ numPages: 20, pageNumber: 1 }));
    unmount();
    record.mockClear();

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(record).not.toHaveBeenCalled();
  });
});

describe('usePdfProgress switching files', () => {
  it('flushes the pending save to the old file with the old page, never to the new file', () => {
    const hook = renderProgress(args({ workFileId: FILE_A, numPages: 20, pageNumber: 1 }));
    hook.rerender(args({ workFileId: FILE_A, numPages: 20, pageNumber: 5 }));
    record.mockClear();

    hook.rerender(args({ workFileId: FILE_B, numPages: 8, pageNumber: 1, ready: true }));

    expect(calls()).toEqual([save(FILE_A, 5, 20), save(FILE_B, 1, 8)]);
    for (const input of calls()) {
      if (input.workFileId === FILE_B) {
        expect(input.locator).toMatchObject({ pageNumber: 1, total: 8 });
      }
    }
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 5, 20), save(FILE_B, 1, 8)]);
  });

  it('does not touch the new file while it is not ready, and an old timer never fires for it', () => {
    const hook = renderProgress(args({ workFileId: FILE_A, numPages: 20, pageNumber: 1 }));
    hook.rerender(args({ workFileId: FILE_A, numPages: 20, pageNumber: 5 }));
    record.mockClear();

    hook.rerender(args({ workFileId: FILE_B, numPages: 8, pageNumber: 1, ready: false }));

    expect(calls()).toEqual([save(FILE_A, 5, 20)]);
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 5, 20)]);

    hook.rerender(args({ workFileId: FILE_B, numPages: 8, pageNumber: 6, ready: false }));
    advance(2 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 5, 20)]);

    // The new file saves right away once its initial jump settles.
    hook.rerender(args({ workFileId: FILE_B, numPages: 8, pageNumber: 6, ready: true }));
    expect(calls()).toEqual([save(FILE_A, 5, 20), save(FILE_B, 6, 8)]);
  });

  it('saves the new file on its own page even when the page number matches the old pending one', () => {
    const hook = renderProgress(args({ workFileId: FILE_A, numPages: 20, pageNumber: 1 }));
    hook.rerender(args({ workFileId: FILE_A, numPages: 20, pageNumber: 5 }));
    record.mockClear();

    hook.rerender(args({ workFileId: FILE_B, numPages: 20, pageNumber: 5, ready: true }));

    expect(calls()).toEqual([save(FILE_A, 5, 20), save(FILE_B, 5, 20)]);
  });

  it('a pending save of file A never leaks into file B after a remount', () => {
    const first = renderProgress(args({ workFileId: FILE_A, numPages: 20, pageNumber: 1 }));
    first.rerender(args({ workFileId: FILE_A, numPages: 20, pageNumber: 12 }));
    first.unmount();
    record.mockClear();

    renderProgress(args({ workFileId: FILE_B, numPages: 8, pageNumber: 2 }));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);

    expect(calls()).toEqual([save(FILE_B, 2, 8)]);
  });
});

describe('usePdfProgress reachedEnd', () => {
  it('is false on every page before the last', () => {
    renderProgress(args({ numPages: 10, pageNumber: 9 }));

    expect(calls()).toEqual([save(FILE_A, 9, 10)]);
    expect(calls()[0]?.reachedEnd).toBe(false);
    expect(calls()[0]?.fraction).toBe(0.9);
  });

  it('is true on the last page, both on the first save and on a debounced one', () => {
    const first = renderProgress(args({ numPages: 10, pageNumber: 10 }));
    expect(calls()).toEqual([save(FILE_A, 10, 10)]);
    expect(calls()[0]?.reachedEnd).toBe(true);
    expect(calls()[0]?.fraction).toBe(1);
    first.unmount();

    record.mockClear();
    const second = renderProgress(args({ numPages: 10, pageNumber: 1 }));
    record.mockClear();
    second.rerender(args({ numPages: 10, pageNumber: 10 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 10, 10)]);
    expect(calls()[0]?.reachedEnd).toBe(true);
  });

  it('completes a one-page PDF on its first save', () => {
    renderProgress(args({ numPages: 1, pageNumber: 1, ready: true }));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      workFileId: FILE_A,
      locator: { type: 'pdf', pageNumber: 1, total: 1 },
      fraction: 1,
      reachedEnd: true,
    });
  });
});

describe('usePdfProgress clamping', () => {
  it('saves page 999 of 300 as page 300 (the last page, reachedEnd)', () => {
    renderProgress(args({ numPages: 300, pageNumber: 999 }));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith({
      workFileId: FILE_A,
      locator: { type: 'pdf', pageNumber: 300, total: 300 },
      fraction: 1,
      reachedEnd: true,
    });
  });

  it('clamps below 1 and non-finite page numbers to page 1', () => {
    const hook = renderProgress(args({ numPages: 300, pageNumber: 0 }));
    expect(record).toHaveBeenCalledWith(save(FILE_A, 1, 300));
    record.mockClear();

    // -5 clamps to the same page 1: nothing new to write.
    hook.rerender(args({ numPages: 300, pageNumber: -5 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();
    hook.unmount();

    renderProgress(args({ numPages: 300, pageNumber: Number.NaN }));
    expect(record).toHaveBeenCalledWith(save(FILE_A, 1, 300));
  });

  it('clamps a debounced page change that overshoots numPages', () => {
    const hook = renderProgress(args({ numPages: 300, pageNumber: 1 }));
    record.mockClear();

    hook.rerender(args({ numPages: 300, pageNumber: 999 }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);

    expect(calls()).toEqual([save(FILE_A, 300, 300)]);
  });
});

describe('usePdfProgress failures', () => {
  it('catches a rejected save, logs it and never throws', async () => {
    const failure = new Error('db is gone');
    record.mockRejectedValue(failure);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const hook = renderProgress(args({ numPages: 10, pageNumber: 1 }));
    await act(async () => Promise.resolve());
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]).toContain(failure);

    hook.rerender(args({ numPages: 10, pageNumber: 3 }));
    expect(() => hook.unmount()).not.toThrow();
    await act(async () => Promise.resolve());
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('saves nothing while the page count is invalid', () => {
    const hook = renderProgress(args({ numPages: 0, pageNumber: 1, ready: true }));
    renderProgress(args({ numPages: Number.NaN, pageNumber: 1, ready: true }));
    advance(5 * PDF_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();

    hook.rerender(args({ numPages: 4, pageNumber: 1, ready: true }));
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 1, 4));
  });
});

describe('usePdfProgress under StrictMode', () => {
  function strictWrapper({ children }: { children: ReactNode }) {
    return createElement(StrictMode, null, createElement(ToastProvider, null, children));
  }

  it('writes the initial page only once when effects run twice on mount', () => {
    const hook = renderHook((props: UsePdfProgressArgs) => usePdfProgress(props), {
      initialProps: args({ numPages: 10, pageNumber: 3, ready: true }),
      wrapper: strictWrapper,
    });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(save(FILE_A, 3, 10));

    hook.rerender(args({ numPages: 10, pageNumber: 4, ready: true }));
    advance(PDF_PROGRESS_DEBOUNCE_MS);
    expect(calls()).toEqual([save(FILE_A, 3, 10), save(FILE_A, 4, 10)]);
  });
});
