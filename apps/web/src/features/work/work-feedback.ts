import type { Work } from '@estante/shared';
import type { NavigateFunction } from 'react-router';
import { workPath } from '../../app/routes';
import { FEEDBACK_LABELS, WORK_LABELS } from '../../constants/labels';
import { progressRepo, workRepo, type ProgressUndo, type WorkPatch } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { quotaErrorDescription } from '../settings/settings-feedback';

const seqByKey = new Map<string, number>();

export function nextWorkActionSeq(key: string): number {
  const next = (seqByKey.get(key) ?? 0) + 1;
  seqByKey.set(key, next);
  return next;
}

export function isLatestWorkActionSeq(key: string, seq: number): boolean {
  return seqByKey.get(key) === seq;
}

/** Matches `library-feedback.ts` so library and work-page marks share one toast slot per work. */
export function workMarkToastKey(workId: string): string {
  return `work-mark:${workId}`;
}

/** Matches `library-feedback.ts` so library and work-page deletes share one toast slot per work. */
export function workDeleteToastKey(workId: string): string {
  return `work-delete:${workId}`;
}

export function workDeleteFilesToastKey(workId: string): string {
  return `work-delete-files:${workId}`;
}

export function workMoveFilesToastKey(workId: string): string {
  return `work-move-files:${workId}`;
}

export function workSplitFilesToastKey(workId: string): string {
  return `work-split-files:${workId}`;
}

export function workEditToastKey(workId: string): string {
  return `work-edit:${workId}`;
}

export interface MarkWorkFilesParams {
  workId: string;
  fileIds: readonly string[];
  markAsRead: boolean;
  toast: ToastContextValue;
}

/**
 * Marks one or more files of a work as read or unread. Retry and undo only depend on repositories
 * and the toast context, so they keep working after leaving the work page.
 */
export async function markWorkFilesWithFeedback(params: MarkWorkFilesParams): Promise<boolean> {
  const { workId, fileIds, markAsRead, toast } = params;
  const ids = [...fileIds];
  const key = workMarkToastKey(workId);
  const seq = nextWorkActionSeq(key);

  try {
    const undo = markAsRead ? await progressRepo.markRead(ids) : await progressRepo.markUnread(ids);
    if (!isLatestWorkActionSeq(key, seq)) return true;

    toast.show({
      key,
      tone: 'success',
      message: markAsRead
        ? FEEDBACK_LABELS.filesMarkedRead(ids.length)
        : FEEDBACK_LABELS.filesMarkedUnread(ids.length),
      action: {
        label: FEEDBACK_LABELS.undo,
        onClick: () => {
          undoWorkFilesMark(workId, undo, toast);
        },
      },
    });
    return true;
  } catch (error: unknown) {
    if (!isLatestWorkActionSeq(key, seq)) return false;

    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.markFailed,
      description: quotaErrorDescription(error),
      action: {
        label: FEEDBACK_LABELS.retry,
        onClick: () => {
          void markWorkFilesWithFeedback({ workId, fileIds: ids, markAsRead, toast });
        },
      },
    });
    return false;
  }
}

export function undoWorkFilesMark(
  workId: string,
  undo: ProgressUndo,
  toast: ToastContextValue,
): void {
  const key = workMarkToastKey(workId);
  const seq = nextWorkActionSeq(key);

  void progressRepo
    .undoMark(undo)
    .then(() => {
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
            undoWorkFilesMark(workId, undo, toast);
          },
        },
      });
    });
}

export interface DeleteWorkFilesParams {
  workId: string;
  fileIds: readonly string[];
  toast: ToastContextValue;
  onSuccess?: () => void;
}

export async function deleteWorkFilesWithFeedback(params: DeleteWorkFilesParams): Promise<boolean> {
  const { workId, fileIds, toast, onSuccess } = params;
  const ids = [...fileIds];
  const key = workDeleteFilesToastKey(workId);
  const seq = nextWorkActionSeq(key);

  try {
    await workRepo.softDeleteFiles(ids);
    if (isLatestWorkActionSeq(key, seq)) {
      toast.dismiss(key);
    }
    onSuccess?.();
    return true;
  } catch (error: unknown) {
    if (!isLatestWorkActionSeq(key, seq)) return false;
    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.deleteFilesFailed,
      description: quotaErrorDescription(error),
      action: {
        label: FEEDBACK_LABELS.retry,
        onClick: () => {
          void deleteWorkFilesWithFeedback({ workId, fileIds: ids, toast, onSuccess });
        },
      },
    });
    return false;
  }
}

export interface MoveWorkFilesParams {
  workId: string;
  fileIds: readonly string[];
  target: Work;
  toast: ToastContextValue;
  navigate: NavigateFunction;
  isStillOnWork: () => boolean;
  onSuccess?: () => void;
}

export async function moveWorkFilesWithFeedback(params: MoveWorkFilesParams): Promise<boolean> {
  const { workId, fileIds, target, toast, navigate, isStillOnWork, onSuccess } = params;
  const ids = [...fileIds];
  const key = workMoveFilesToastKey(workId);
  const seq = nextWorkActionSeq(key);

  try {
    const result = await workRepo.moveFilesToWork(ids, target.id);
    onSuccess?.();
    if (!isLatestWorkActionSeq(key, seq)) return true;

    if (result.emptiedWorkIds.includes(workId) && isStillOnWork()) {
      await navigate(workPath(target.id), { replace: true });
      toast.show({
        key,
        tone: 'success',
        message: WORK_LABELS.filesMoved(target.title),
      });
      return true;
    }

    toast.show({
      key,
      tone: 'success',
      message: WORK_LABELS.filesMoved(target.title),
      action: {
        label: WORK_LABELS.open,
        onClick: () => {
          void navigate(workPath(target.id));
        },
      },
    });
    return true;
  } catch (error: unknown) {
    if (!isLatestWorkActionSeq(key, seq)) return false;
    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.moveFilesFailed,
      description: quotaErrorDescription(error),
      action: {
        label: FEEDBACK_LABELS.retry,
        onClick: () => {
          void moveWorkFilesWithFeedback({
            workId,
            fileIds: ids,
            target,
            toast,
            navigate,
            isStillOnWork,
            onSuccess,
          });
        },
      },
    });
    return false;
  }
}

export interface SplitWorkFilesParams {
  workId: string;
  fileIds: readonly string[];
  toast: ToastContextValue;
  navigate: NavigateFunction;
  onSuccess?: () => void;
}

export async function splitWorkFilesWithFeedback(params: SplitWorkFilesParams): Promise<boolean> {
  const { workId, fileIds, toast, navigate, onSuccess } = params;
  const ids = [...fileIds];
  const key = workSplitFilesToastKey(workId);
  const seq = nextWorkActionSeq(key);

  try {
    const { newWork } = await workRepo.splitFilesToNewWork(ids);
    onSuccess?.();
    if (!isLatestWorkActionSeq(key, seq)) return true;

    toast.show({
      key,
      tone: 'success',
      message: WORK_LABELS.newWorkCreated,
      action: {
        label: WORK_LABELS.open,
        onClick: () => {
          void navigate(workPath(newWork.id));
        },
      },
    });
    return true;
  } catch (error: unknown) {
    if (!isLatestWorkActionSeq(key, seq)) return false;
    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.splitFilesFailed,
      description: quotaErrorDescription(error),
      action: {
        label: FEEDBACK_LABELS.retry,
        onClick: () => {
          void splitWorkFilesWithFeedback({
            workId,
            fileIds: ids,
            toast,
            navigate,
            onSuccess,
          });
        },
      },
    });
    return false;
  }
}

export interface EditWorkParams {
  workId: string;
  patch: WorkPatch;
  toast: ToastContextValue;
  onStart?: () => void;
  onSuccess?: () => void;
  onFinally?: () => void;
}

/**
 * Saves edits to a work and reports failures with a retryable error toast. The retry closure keeps
 * the submitted patch and only needs `workRepo` and the toast context, so it keeps working after
 * closing the dialog or leaving the page.
 */
export function editWorkWithFeedback(params: EditWorkParams): void {
  const { workId, patch, toast, onStart, onSuccess, onFinally } = params;
  const key = workEditToastKey(workId);
  const seq = nextWorkActionSeq(key);
  onStart?.();

  void workRepo
    .update(workId, patch)
    .then(() => {
      if (!isLatestWorkActionSeq(key, seq)) return;
      toast.dismiss(key);
      onSuccess?.();
    })
    .catch((error: unknown) => {
      if (!isLatestWorkActionSeq(key, seq)) return;
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.editWorkFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            editWorkWithFeedback(params);
          },
        },
      });
    })
    .finally(() => {
      onFinally?.();
    });
}
