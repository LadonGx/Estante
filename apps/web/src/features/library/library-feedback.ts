import { FEEDBACK_LABELS } from '../../constants/labels';
import { progressRepo, workRepo, type ProgressUndo } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { quotaErrorDescription } from '../settings/settings-feedback';

const markSeqByWork = new Map<string, number>();

function nextMarkSeq(workId: string): number {
  const next = (markSeqByWork.get(workId) ?? 0) + 1;
  markSeqByWork.set(workId, next);
  return next;
}

function isLatestMarkSeq(workId: string, seq: number): boolean {
  return markSeqByWork.get(workId) === seq;
}

function workMarkToastKey(workId: string): string {
  return `work-mark:${workId}`;
}

function workDeleteToastKey(workId: string): string {
  return `work-delete:${workId}`;
}

export interface ToggleWorkReadParams {
  workId: string;
  title: string;
  fileIds: string[];
  markAsRead: boolean;
  toast: ToastContextValue;
}

/**
 * Marks all files of a work as read or unread. Runs independently of component mount state so
 * toast retry and undo keep working after navigation.
 */
export function toggleWorkRead(params: ToggleWorkReadParams): void {
  const { workId, title, fileIds, markAsRead, toast } = params;
  const key = workMarkToastKey(workId);
  const seq = nextMarkSeq(workId);
  const operation = markAsRead ? progressRepo.markRead(fileIds) : progressRepo.markUnread(fileIds);

  void operation
    .then((undo) => {
      if (!isLatestMarkSeq(workId, seq)) return;
      toast.show({
        key,
        tone: 'success',
        message: markAsRead
          ? FEEDBACK_LABELS.markedRead(title)
          : FEEDBACK_LABELS.markedUnread(title),
        action: {
          label: FEEDBACK_LABELS.undo,
          onClick: () => {
            undoWorkMark(workId, undo, toast);
          },
        },
      });
    })
    .catch((error: unknown) => {
      if (!isLatestMarkSeq(workId, seq)) return;
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.markFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            toggleWorkRead(params);
          },
        },
      });
    });
}

export function undoWorkMark(workId: string, undo: ProgressUndo, toast: ToastContextValue): void {
  const key = workMarkToastKey(workId);
  const seq = nextMarkSeq(workId);

  void progressRepo
    .undoMark(undo)
    .then(() => {
      if (!isLatestMarkSeq(workId, seq)) return;
      toast.dismiss(key);
    })
    .catch((error: unknown) => {
      if (!isLatestMarkSeq(workId, seq)) return;
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.undoFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            undoWorkMark(workId, undo, toast);
          },
        },
      });
    });
}

export interface DeleteWorkCallbacks {
  onStart?: () => void;
  onSuccess?: () => void;
  onFinally?: () => void;
}

/**
 * Soft-deletes a work and reports failures via a retryable error toast. The retry action does not
 * depend on the originating dialog or screen remaining mounted.
 */
export function deleteWorkWithFeedback(
  workId: string,
  toast: ToastContextValue,
  callbacks?: DeleteWorkCallbacks,
): void {
  const key = workDeleteToastKey(workId);
  callbacks?.onStart?.();

  void workRepo
    .softDeleteWork(workId)
    .then(() => {
      toast.dismiss(key);
      callbacks?.onSuccess?.();
    })
    .catch((error: unknown) => {
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.deleteWorkFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            deleteWorkWithFeedback(workId, toast, callbacks);
          },
        },
      });
    })
    .finally(() => {
      callbacks?.onFinally?.();
    });
}
