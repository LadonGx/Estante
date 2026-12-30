import { act, fireEvent, renderHook, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { FEEDBACK_LABELS } from '../../../constants/labels';
import type { WorkFile } from '@estante/shared';
import { progressRepo, workFileRepo } from '../../../data/repos';
import { ToastProvider } from '../../../ui';
import {
  EPUB_PROGRESS_DEBOUNCE_MS,
  isAtBookEnd,
  lastLinearIndex,
  useEpubProgress,
  type EndProbe,
  type EpubRelocation,
} from './use-epub-progress';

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

const cfi = (n: number): string => `epubcfi(/6/${n * 2}!/4/2)`;

function at(n: number, fraction = n / 10, sectionIndex: number | null = 0): EpubRelocation {
  return { cfi: cfi(n), fraction, sectionIndex };
}

function reflowable(atEnd: boolean): EndProbe {
  return { isFixedLayout: false, sections: [{}, {}, {}], renderer: { atEnd } };
}

function renderProgress(workFileId: string, getEndProbe: () => EndProbe | null = () => null) {
  return renderHook(
    (props: { workFileId: string; getEndProbe: () => EndProbe | null }) => useEpubProgress(props),
    { initialProps: { workFileId, getEndProbe }, wrapper: ToastProvider },
  );
}

function saved(
  workFileId: string,
  n: number,
  fraction: number,
  reachedEnd = false,
): Parameters<typeof progressRepo.recordReadingSession>[0] {
  return {
    workFileId,
    locator: { type: 'epub', cfi: cfi(n), fraction },
    fraction,
    reachedEnd,
  };
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('useEpubProgress saving', () => {
  it('saves the first relocate immediately: opening counts as reading', () => {
    const { result } = renderProgress(FILE_A);

    act(() => result.current.report(at(3, 0.3)));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 3, 0.3));
  });

  it('debounces later relocates by ~1 s and saves only the latest', () => {
    const { result } = renderProgress(FILE_A);
    act(() => result.current.report(at(1, 0.1)));
    record.mockClear();

    act(() => result.current.report(at(2, 0.2)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS - 1);
    expect(record).not.toHaveBeenCalled();

    act(() => result.current.report(at(3, 0.3)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS - 1);
    expect(record).not.toHaveBeenCalled();

    advance(1);
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 3, 0.3));

    advance(10 * EPUB_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('drops a pending save when the reader comes back to the saved position', () => {
    const { result } = renderProgress(FILE_A);
    act(() => result.current.report(at(1, 0.1)));
    record.mockClear();

    act(() => result.current.report(at(2, 0.2)));
    act(() => result.current.report(at(1, 0.1)));
    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).not.toHaveBeenCalled();
  });

  it('clamps the fraction into 0..1 (foliate can report more than 1 on the last page)', () => {
    const { result } = renderProgress(FILE_A);

    act(() => result.current.report(at(1, 1.3)));
    act(() => result.current.report(at(2, -0.2)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).toHaveBeenNthCalledWith(1, saved(FILE_A, 1, 1));
    expect(record).toHaveBeenNthCalledWith(2, saved(FILE_A, 2, 0));
  });

  it('saves 0 when foliate gives no fraction', () => {
    const { result } = renderProgress(FILE_A);

    act(() => result.current.report({ cfi: cfi(1), fraction: undefined, sectionIndex: null }));
    act(() => result.current.report({ cfi: cfi(2), fraction: Number.NaN, sectionIndex: null }));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).toHaveBeenNthCalledWith(1, saved(FILE_A, 1, 0));
    expect(record).toHaveBeenNthCalledWith(2, saved(FILE_A, 2, 0));
  });

  it('never saves an empty cfi, and the next valid one still counts as the first', () => {
    const { result } = renderProgress(FILE_A);

    act(() => result.current.report({ cfi: '', fraction: 0.1, sectionIndex: 0 }));
    act(() => result.current.report({ cfi: undefined, fraction: 0.1, sectionIndex: 0 }));
    act(() => result.current.report({ cfi: null, fraction: 0.1, sectionIndex: 0 }));
    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);
    expect(record).not.toHaveBeenCalled();

    act(() => result.current.report(at(4, 0.4)));
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 4, 0.4));
  });

  it('logs a failed save instead of throwing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    record.mockRejectedValue(new Error('disk full'));
    const { result } = renderProgress(FILE_A);

    act(() => result.current.report(at(1)));
    await act(async () => {
      await Promise.resolve();
    });

    expect(error).toHaveBeenCalledWith('Could not save the reading progress', expect.any(Error));
  });
});

describe('useEpubProgress flushing', () => {
  function withPending() {
    const hook = renderProgress(FILE_A);
    act(() => hook.result.current.report(at(1, 0.1)));
    act(() => hook.result.current.report(at(2, 0.2)));
    record.mockClear();
    act(() => hook.result.current.report(at(5, 0.5)));
    expect(record).not.toHaveBeenCalled();
    return hook;
  }

  it('flushes on unmount', () => {
    const { unmount } = withPending();

    unmount();

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 5, 0.5));
    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
  });

  it('flushes on pagehide', () => {
    withPending();

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 5, 0.5));
  });

  it('flushes when the page becomes hidden, and not when it becomes visible', () => {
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
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 5, 0.5));
  });

  it('does nothing on a flush with nothing pending', () => {
    const { unmount } = renderProgress(FILE_A);
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    unmount();
    expect(record).not.toHaveBeenCalled();
  });

  it('flushes with the id captured when scheduled: another file never gets the old position', () => {
    const hook = withPending();

    hook.rerender({ workFileId: FILE_B, getEndProbe: () => null });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 5, 0.5));
    record.mockClear();

    // The new file starts from scratch: its first relocate saves at once, under its own id.
    act(() => hook.result.current.report(at(1, 0.1)));
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_B, 1, 0.1));

    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenCalledTimes(1);
    for (const [input] of record.mock.calls) {
      if (input.workFileId === FILE_B) expect(input.locator).toMatchObject({ cfi: cfi(1) });
    }
  });

  it('a timer of the old file never fires for the new one', () => {
    const hook = withPending();
    hook.rerender({ workFileId: FILE_B, getEndProbe: () => null });
    record.mockClear();

    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).not.toHaveBeenCalled();
  });
});

describe('useEpubProgress reachedEnd', () => {
  it('is true when the paginator is at its end, even with a low fraction', () => {
    const { result } = renderProgress(FILE_A, () => reflowable(true));

    act(() => result.current.report(at(1, 0.2)));

    expect(record).toHaveBeenCalledWith(saved(FILE_A, 1, 0.2, true));
  });

  it('is false when the paginator is not at its end, even with a fraction of 0.999 or more', () => {
    const { result } = renderProgress(FILE_A, () => reflowable(false));

    act(() => result.current.report(at(1, 0.999)));
    act(() => result.current.report(at(2, 1.2)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).toHaveBeenNthCalledWith(1, saved(FILE_A, 1, 0.999, false));
    expect(record).toHaveBeenNthCalledWith(2, saved(FILE_A, 2, 1, false));
  });

  it('reads atEnd at the turn: a layout that changes before the write does not answer for it', () => {
    let atEnd = false;
    const { result } = renderProgress(FILE_A, () => reflowable(atEnd));
    act(() => result.current.report(at(1, 0.1)));
    record.mockClear();

    act(() => result.current.report(at(2, 0.9)));
    atEnd = true;
    advance(EPUB_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenLastCalledWith(saved(FILE_A, 2, 0.9, false));

    act(() => result.current.report(at(3, 1)));
    atEnd = false;
    advance(EPUB_PROGRESS_DEBOUNCE_MS);
    expect(record).toHaveBeenLastCalledWith(saved(FILE_A, 3, 1, true));
  });

  it('uses the latest probe passed to the hook', () => {
    const hook = renderProgress(FILE_A, () => reflowable(false));
    act(() => hook.result.current.report(at(1, 0.1)));
    record.mockClear();

    hook.rerender({ workFileId: FILE_A, getEndProbe: () => reflowable(true) });
    act(() => hook.result.current.report(at(2, 0.2)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).toHaveBeenCalledWith(saved(FILE_A, 2, 0.2, true));
  });

  it('takes the answer it is given over the probe: an opened saved position is not read', () => {
    const { result } = renderProgress(FILE_A, () => reflowable(true));

    act(() => result.current.report({ ...at(4, 0.9), reachedEnd: false }));

    expect(record).toHaveBeenCalledWith(saved(FILE_A, 4, 0.9, false));
  });

  it('a retry of a failed write keeps what was read at the turn', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let atEnd = true;
    record.mockRejectedValueOnce(new Error('disk full'));
    // The retry asks first whether the file is still there and untouched.
    vi.spyOn(workFileRepo, 'get').mockResolvedValue({} as WorkFile);
    vi.spyOn(progressRepo, 'getByWorkFileId').mockResolvedValue(undefined);
    const hook = renderProgress(FILE_A, () => reflowable(atEnd));
    act(() => hook.result.current.report(at(1, 0.9)));
    atEnd = false;
    await act(async () => {
      await Promise.resolve();
    });

    record.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: FEEDBACK_LABELS.retry }));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    expect(record).toHaveBeenCalledWith(saved(FILE_A, 1, 0.9, true));
  });

  it('is false when there is no probe or it throws (view torn down)', () => {
    const none = renderProgress(FILE_A, () => null);
    act(() => none.result.current.report(at(1)));
    expect(record).toHaveBeenLastCalledWith(saved(FILE_A, 1, 0.1, false));
    none.unmount();
    record.mockClear();

    const broken = renderProgress(FILE_A, () => {
      throw new Error('renderer destroyed');
    });
    act(() => broken.result.current.report(at(1)));
    expect(record).toHaveBeenLastCalledWith(saved(FILE_A, 1, 0.1, false));
  });

  it('applies the fixed-layout rule: only the last linear section completes', () => {
    // sections 0..3, the last one (3) is non-linear: the last linear section is 2.
    const probe: EndProbe = {
      isFixedLayout: true,
      sections: [{}, {}, {}, { linear: 'no' }],
      renderer: { atEnd: true },
    };
    const { result } = renderProgress(FILE_A, () => probe);

    act(() => result.current.report(at(1, 0.99, 1)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);
    act(() => result.current.report(at(2, 0.5, 2)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);
    act(() => result.current.report(at(3, 1, 3)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).toHaveBeenNthCalledWith(1, saved(FILE_A, 1, 0.99, false));
    expect(record).toHaveBeenNthCalledWith(2, saved(FILE_A, 2, 0.5, true));
    // Section 3 is non-linear, and `atEnd` is ignored on fixed layout.
    expect(record).toHaveBeenNthCalledWith(3, saved(FILE_A, 3, 1, false));
  });
});

describe('useEpubProgress reportEnd', () => {
  it('saves the same place again, as read, at once', () => {
    const { result } = renderProgress(FILE_A, () => reflowable(false));
    act(() => result.current.report(at(2, 0.9)));
    record.mockClear();

    act(() => result.current.reportEnd(at(2, 0.9)));

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 2, 0.9, true));
  });

  it('takes the place of a waiting save, and is written only once', () => {
    const { result } = renderProgress(FILE_A, () => reflowable(false));
    act(() => result.current.report(at(1, 0.1)));
    act(() => result.current.report(at(2, 0.5)));
    record.mockClear();

    act(() => result.current.reportEnd(at(3, 0.9)));
    act(() => result.current.reportEnd(at(3, 0.9)));
    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(saved(FILE_A, 3, 0.9, true));
  });
});

describe('useEpubProgress while a jump settles', () => {
  const settling = { settling: true };

  function afterOpening() {
    const utils = renderProgress(FILE_A, () => reflowable(false));
    act(() => utils.result.current.report(at(1)));
    record.mockClear();
    return utils;
  }

  it('does not write by itself, however long the jump takes', () => {
    const { result } = afterOpening();

    act(() => result.current.report(at(2), settling));
    advance(10 * EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record).not.toHaveBeenCalled();
  });

  it('writes it after release, about a second later and once', () => {
    const { result } = afterOpening();
    act(() => result.current.report(at(2), settling));

    act(() => result.current.release());
    act(() => result.current.release());
    expect(record).not.toHaveBeenCalled();
    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record.mock.calls).toEqual([[saved(FILE_A, 2, 0.2)]]);
  });

  it('writes it when the page is hidden in between', () => {
    const { result } = afterOpening();
    act(() => result.current.report(at(2), settling));

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    act(() => result.current.release());
    advance(5 * EPUB_PROGRESS_DEBOUNCE_MS);

    expect(record.mock.calls).toEqual([[saved(FILE_A, 2, 0.2)]]);
  });

  it('release does not shorten or restart a debounce already running', () => {
    const { result } = afterOpening();
    act(() => result.current.report(at(2)));
    advance(EPUB_PROGRESS_DEBOUNCE_MS - 1);

    act(() => result.current.release());
    advance(1);

    expect(record).toHaveBeenCalledTimes(1);
  });
});

describe('isAtBookEnd', () => {
  const fixedSections = [{}, {}, {}, {}, { linear: 'no' }];

  it('reflowable: atEnd must be exactly true', () => {
    expect(isAtBookEnd(reflowable(true), 0)).toBe(true);
    expect(isAtBookEnd(reflowable(false), 0)).toBe(false);
    expect(isAtBookEnd({ ...reflowable(true), renderer: {} }, 0)).toBe(false);
    expect(isAtBookEnd({ ...reflowable(true), renderer: null }, 0)).toBe(false);
  });

  it('reflowable: notes after the last linear section are not the end of the book', () => {
    const probe = { ...reflowable(true), sections: [{}, {}, { linear: 'no' }] };
    expect(isAtBookEnd(probe, 2)).toBe(false);
    expect(isAtBookEnd(probe, 1)).toBe(true);
    expect(isAtBookEnd({ ...probe, sections: [{ linear: 'no' }] }, 0)).toBe(true);
  });

  it('fixed layout: section.current must be the last linear section', () => {
    const probe: EndProbe = { isFixedLayout: true, sections: fixedSections, renderer: {} };
    expect(lastLinearIndex(fixedSections)).toBe(3);
    expect(isAtBookEnd(probe, 3)).toBe(true);
    expect(isAtBookEnd(probe, 2)).toBe(false);
    expect(isAtBookEnd(probe, 4)).toBe(false);
    expect(isAtBookEnd(probe, null)).toBe(false);
  });

  it('fixed layout: no linear section at all is never the end', () => {
    const probe: EndProbe = {
      isFixedLayout: true,
      sections: [{ linear: 'no' }],
      renderer: {},
    };
    expect(lastLinearIndex(probe.sections)).toBe(-1);
    expect(isAtBookEnd(probe, 0)).toBe(false);
  });

  it('fixed layout: the other page of the last spread counts as the last spread', () => {
    const spreadOf = (section: object): { index: number } | undefined => {
      const index = fixedSections.indexOf(section);
      return index < 0 ? undefined : { index: Math.floor(index / 2) };
    };
    const probe: EndProbe = {
      isFixedLayout: true,
      sections: fixedSections,
      renderer: { getSpreadOf: spreadOf },
    };
    // Spreads: [0,1] [2,3] [4]. Section 2 shares its spread with the last linear one (3).
    expect(isAtBookEnd(probe, 2)).toBe(true);
    expect(isAtBookEnd(probe, 1)).toBe(false);
  });

  describe('fixed layout, spread of two sections [2,3] last', () => {
    const spreadOf = (section: object): { index: number } | undefined => {
      const index = fixedSections.indexOf(section);
      return index < 0 ? undefined : { index: Math.floor(index / 2) };
    };
    const probeWith = (viewport: { width: number; height: number }, spread?: string): EndProbe => ({
      isFixedLayout: true,
      sections: fixedSections,
      renderer: { getSpreadOf: spreadOf, spread, getBoundingClientRect: () => viewport },
    });

    it('landscape: both pages are on screen, so the first page of the last spread is the end', () => {
      const probe = probeWith({ width: 1200, height: 800 });
      expect(isAtBookEnd(probe, 2)).toBe(true);
      expect(isAtBookEnd(probe, 3)).toBe(true);
      expect(isAtBookEnd(probe, 1)).toBe(false);
    });

    it('portrait: one page at a time, only the last section itself is the end', () => {
      const probe = probeWith({ width: 600, height: 900 });
      expect(isAtBookEnd(probe, 2)).toBe(false);
      expect(isAtBookEnd(probe, 3)).toBe(true);
    });

    it('portrait viewport with spread "both" or "portrait" still shows both pages', () => {
      expect(isAtBookEnd(probeWith({ width: 600, height: 900 }, 'both'), 2)).toBe(true);
      expect(isAtBookEnd(probeWith({ width: 600, height: 900 }, 'portrait'), 2)).toBe(true);
      expect(isAtBookEnd(probeWith({ width: 600, height: 900 }, 'none'), 2)).toBe(false);
    });

    it('a square viewport is not portrait (foliate needs height > width)', () => {
      expect(isAtBookEnd(probeWith({ width: 800, height: 800 }), 2)).toBe(true);
    });
  });
});
