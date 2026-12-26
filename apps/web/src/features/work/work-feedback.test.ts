import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LABELS } from '../../constants/labels';
import { progressRepo, workRepo, type ProgressUndo } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { hideFromHistoryWithFeedback, undoHistoryHide } from '../history/history-feedback';
import { toggleWorkRead } from '../library/library-feedback';
import { markWorkFilesWithFeedback } from './work-feedback';

function fakeToast() {
  return { show: vi.fn(), dismiss: vi.fn() } satisfies ToastContextValue;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('order of actions that share a toast', () => {
  it('a late mark from the library does not replace the undo of a newer one from the work page', async () => {
    const toast = fakeToast();
    const fromLibrary = deferred<ProgressUndo>();
    vi.spyOn(progressRepo, 'markRead').mockReturnValueOnce(fromLibrary.promise);
    vi.spyOn(progressRepo, 'markUnread').mockResolvedValueOnce({ entries: [] });

    toggleWorkRead({ workId: 'w1', title: 'Obra', fileIds: ['f1'], markAsRead: true, toast });
    await markWorkFilesWithFeedback({ workId: 'w1', fileIds: ['f1'], markAsRead: false, toast });
    fromLibrary.resolve({ entries: [] });
    await settle();

    expect(toast.show).toHaveBeenCalledTimes(1);
    expect(toast.show).toHaveBeenCalledWith(
      expect.objectContaining({ message: FEEDBACK_LABELS.filesMarkedUnread(1) }),
    );
  });

  it('a late undo does not close the toast of a newer hide from history', async () => {
    const toast = fakeToast();
    const undo = deferred<void>();
    vi.spyOn(workRepo, 'unhideFromHistory').mockReturnValueOnce(undo.promise);
    vi.spyOn(workRepo, 'hideFromHistory').mockResolvedValueOnce(undefined);
    const onUndoSuccess = vi.fn();

    undoHistoryHide('w2', toast, { onUndoSuccess });
    hideFromHistoryWithFeedback('w2', toast);
    await settle();
    undo.resolve();
    await settle();

    expect(toast.show).toHaveBeenCalledTimes(1);
    expect(toast.dismiss).not.toHaveBeenCalled();
    expect(onUndoSuccess).toHaveBeenCalledTimes(1);
  });
});
