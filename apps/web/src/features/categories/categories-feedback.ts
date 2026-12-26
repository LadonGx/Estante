import { FEEDBACK_LABELS } from '../../constants/labels';
import { CategoryNameError, categoryRepo, workCategoryRepo, workRepo } from '../../data/repos';
import type { ToastContextValue } from '../../ui';
import { quotaErrorDescription } from '../settings/settings-feedback';

const seqByWork = new Map<string, number>();

function nextSeq(workId: string): number {
  const next = (seqByWork.get(workId) ?? 0) + 1;
  seqByWork.set(workId, next);
  return next;
}

function isLatestSeq(workId: string, seq: number): boolean {
  return seqByWork.get(workId) === seq;
}

export function workCategoriesToastKey(workId: string): string {
  return `work-categories:${workId}`;
}

export interface SaveWorkCategoriesParams {
  workId: string;
  nextIds: readonly string[];
  previousIds: readonly string[];
  toast: ToastContextValue;
  onStart?: () => void;
  onSuccess?: () => void;
  onFinally?: () => void;
}

/**
 * Saves the work's categories and reports failures with a retryable toast. The closure keeps the
 * failed payload and only needs repositories and the toast context, so retry and undo survive
 * closing the dialog or leaving the page.
 */
export function saveWorkCategories(params: SaveWorkCategoriesParams): void {
  const { workId, nextIds, previousIds, toast, onStart, onSuccess, onFinally } = params;
  const key = workCategoriesToastKey(workId);
  const seq = nextSeq(workId);
  onStart?.();

  void workCategoryRepo
    .setCategoriesForWork(workId, [...nextIds])
    .then(() => {
      if (!isLatestSeq(workId, seq)) return;
      onSuccess?.();
      toast.show({
        key,
        tone: 'success',
        message: FEEDBACK_LABELS.categoriesSaved,
        action: {
          label: FEEDBACK_LABELS.undo,
          onClick: () => {
            undoWorkCategories(workId, [...previousIds], toast);
          },
        },
      });
    })
    .catch((error: unknown) => {
      if (!isLatestSeq(workId, seq)) return;
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.categoriesFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            saveWorkCategories(params);
          },
        },
      });
    })
    .finally(() => {
      onFinally?.();
    });
}

/**
 * Restores the previous category ids, dropping categories deleted since the save. If the work was
 * deleted in the meantime, there is nothing to restore and nothing is written.
 */
export function undoWorkCategories(
  workId: string,
  previousIds: readonly string[],
  toast: ToastContextValue,
): void {
  const key = workCategoriesToastKey(workId);
  const seq = nextSeq(workId);

  void (async () => {
    const work = await workRepo.get(workId);
    if (!work) return;

    const activeCategories = await categoryRepo.listOrdered();
    const activeIds = new Set(activeCategories.map((category) => category.id));
    const restoreIds = previousIds.filter((categoryId) => activeIds.has(categoryId));

    await workCategoryRepo.setCategoriesForWork(workId, restoreIds);
    if (!isLatestSeq(workId, seq)) return;
    toast.dismiss(key);
  })().catch((error: unknown) => {
    if (!isLatestSeq(workId, seq)) return;
    toast.show({
      key,
      tone: 'error',
      message: FEEDBACK_LABELS.undoFailed,
      description: quotaErrorDescription(error),
      action: {
        label: FEEDBACK_LABELS.retry,
        onClick: () => {
          undoWorkCategories(workId, previousIds, toast);
        },
      },
    });
  });
}

export type ManageCategoryAction =
  | { kind: 'create'; name: string }
  | { kind: 'rename'; categoryId: string; name: string }
  | { kind: 'reorder'; categoryIds: string[] }
  | { kind: 'delete'; categoryId: string };

export type ManageCategoryActionKeyInput =
  | { kind: 'create' }
  | { kind: 'rename'; categoryId: string }
  | { kind: 'reorder' }
  | { kind: 'delete'; categoryId: string };

const manageSeqByKey = new Map<string, number>();

function nextManageSeq(key: string): number {
  const next = (manageSeqByKey.get(key) ?? 0) + 1;
  manageSeqByKey.set(key, next);
  return next;
}

function isLatestManageSeq(key: string, seq: number): boolean {
  return manageSeqByKey.get(key) === seq;
}

export function manageCategoryActionKey(action: ManageCategoryActionKeyInput): string {
  switch (action.kind) {
    case 'create':
      return 'manage-categories:create';
    case 'rename':
      return `manage-categories:rename:${action.categoryId}`;
    case 'reorder':
      return 'manage-categories:reorder';
    case 'delete':
      return `manage-categories:delete:${action.categoryId}`;
  }
}

export interface ManageCategoryHooks {
  onStart?: (key: string) => void;
  onSuccess?: (action: ManageCategoryAction) => void;
  onNameError?: (action: ManageCategoryAction, error: CategoryNameError) => void;
  onFinally?: (key: string) => void;
}

/**
 * Runs one manage-categories action. `CategoryNameError` stays a field error through
 * `onNameError`; every other failure shows a retryable toast whose retry keeps the action.
 */
export function runManageCategoryAction(
  action: ManageCategoryAction,
  toast: ToastContextValue,
  hooks?: ManageCategoryHooks,
): void {
  const key = manageCategoryActionKey(action);
  const seq = nextManageSeq(key);
  hooks?.onStart?.(key);

  let operation: Promise<unknown>;
  switch (action.kind) {
    case 'create':
      operation = categoryRepo.create(action.name);
      break;
    case 'rename':
      operation = categoryRepo.rename(action.categoryId, action.name);
      break;
    case 'reorder':
      operation = categoryRepo.reorder([...action.categoryIds]);
      break;
    case 'delete':
      operation = categoryRepo.softDelete(action.categoryId);
      break;
  }

  void operation
    .then(() => {
      if (!isLatestManageSeq(key, seq)) return;
      toast.dismiss(key);
      hooks?.onSuccess?.(action);
    })
    .catch((error: unknown) => {
      if (!isLatestManageSeq(key, seq)) return;
      if (error instanceof CategoryNameError) {
        toast.dismiss(key);
        hooks?.onNameError?.(action, error);
        return;
      }
      toast.show({
        key,
        tone: 'error',
        message: FEEDBACK_LABELS.manageCategoriesFailed,
        description: quotaErrorDescription(error),
        action: {
          label: FEEDBACK_LABELS.retry,
          onClick: () => {
            runManageCategoryAction(action, toast, hooks);
          },
        },
      });
    })
    .finally(() => {
      hooks?.onFinally?.(key);
    });
}
