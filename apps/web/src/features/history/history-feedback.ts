import { FEEDBACK_LABELS, HISTORY_LABELS } from '../../constants/labels';
import { workRepo } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { quotaErrorDescription } from '../settings/settings-feedback';
import { isLatestWorkActionSeq, nextWorkActionSeq } from '../work/work-feedback';

export interface HistoryHideHooks {
  onStart?: () => void;
  onFailure?: () => void;
  onUndoSuccess?: () => void;
}

function hideToastKey(workId: string): string {
  return `history-hide:${workId}`;
}

/**
 * Hides a work from history and reports failures with a retryable toast. Retry and undo only
 * depend on repositories and the toast context, so they keep working after leaving the page.
 */
export function hideFromHistoryWithFeedback(
  workId: string,
  toast: ToastContextValue,
  hooks?: HistoryHideHooks,
): void {
  const key = hideToastKey(workId);
  const seq = nextWorkActionSeq(key);
  hooks?.onStart?.();

  void workRepo
    .hideFromHistory(workId)
    .then(() => {
      if (!isLatestWorkActionSeq(key, seq)) return;
      toast.show({
        key,
        tone: 'success',
        message: HISTORY_LABELS.removed,
        action: {
          label: FEEDBACK_LABELS.undo,
          onClick: () => {
            undoHistoryHide(workId, toast, hooks);
          },
        },
      });
    })
    .catch((error: unknown) => {
      hooks?.onFailure?.();
      if (!isLatestWorkActionSeq(key, seq)) return;
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.hideFromHistoryFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            hideFromHistoryWithFeedback(workId, toast, hooks);
          },
        },
      });
    });
}

export function undoHistoryHide(
  workId: string,
  toast: ToastContextValue,
  hooks?: HistoryHideHooks,
): void {
  const key = hideToastKey(workId);
  const seq = nextWorkActionSeq(key);

  void workRepo
    .unhideFromHistory(workId)
    .then(() => {
      hooks?.onUndoSuccess?.();
      if (!isLatestWorkActionSeq(key, seq)) return;
      toast.dismiss(key);
    })
    .catch((error: unknown) => {
      if (!isLatestWorkActionSeq(key, seq)) return;
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.undoFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            undoHistoryHide(workId, toast, hooks);
          },
        },
      });
    });
}
