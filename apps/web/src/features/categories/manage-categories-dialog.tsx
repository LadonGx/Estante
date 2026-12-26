import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactElement } from 'react';
import type { Category } from '@estante/shared';
import { CATEGORY_LABELS, CONFIRM_LABELS } from '../../constants/labels';
import { CategoryNameError, validateCategoryName, type CategoryNameReason } from '../../data/repos';
import { Button, Dialog, useToast } from '../../ui';
import {
  manageCategoryActionKey,
  runManageCategoryAction,
  type ManageCategoryAction,
  type ManageCategoryHooks,
} from './categories-feedback';
import styles from './manage-categories-dialog.module.css';

export interface ManageCategoriesDialogProps {
  open: boolean;
  onClose: () => void;
  categories: readonly Category[];
}

interface ManageCategoriesBodyProps {
  categories: readonly Category[];
}

function ManageCategoriesBody({ categories }: ManageCategoriesBodyProps): ReactElement {
  const toast = useToast();
  const createErrorId = useId();
  const renameErrorId = useId();

  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<CategoryNameReason | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [renameError, setRenameError] = useState<CategoryNameReason | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const editingIdRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    editingIdRef.current = editingId;
  }, [editingId]);

  const deletingCategory =
    confirmDeleteId !== null
      ? (categories.find((category) => category.id === confirmDeleteId) ?? null)
      : null;
  const createKey = manageCategoryActionKey({ kind: 'create' });
  const reorderKey = manageCategoryActionKey({ kind: 'reorder' });
  const isCreating = busyKey === createKey;

  function feedbackHooks(
    handleSuccess: (action: ManageCategoryAction) => void,
    handleNameError: (action: ManageCategoryAction, error: CategoryNameError) => void,
  ): ManageCategoryHooks {
    return {
      onStart: (key) => {
        if (mountedRef.current) setBusyKey(key);
      },
      onSuccess: (action) => {
        if (!mountedRef.current) return;
        handleSuccess(action);
      },
      onNameError: (action, error) => {
        if (!mountedRef.current) return;
        handleNameError(action, error);
      },
      onFinally: (key) => {
        if (!mountedRef.current) return;
        setBusyKey((prev) => (prev === key ? null : prev));
      },
    };
  }

  function handleCreate(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (busyKey !== null) return;

    const reason = validateCategoryName(newName, [...categories]);
    if (reason !== null) {
      setCreateError(reason);
      return;
    }

    const action: ManageCategoryAction = { kind: 'create', name: newName };
    runManageCategoryAction(
      action,
      toast,
      feedbackHooks(
        () => {
          setNewName((prev) => (prev === action.name ? '' : prev));
          setCreateError(null);
        },
        (_action, error) => {
          setCreateError(error.reason);
        },
      ),
    );
  }

  function startEdit(category: Category): void {
    setConfirmDeleteId(null);
    setEditingId(category.id);
    setEditingName(category.name);
    setRenameError(null);
  }

  function cancelEdit(): void {
    setEditingId(null);
    setEditingName('');
    setRenameError(null);
  }

  function submitRename(categoryId: string): void {
    if (busyKey !== null) return;

    const reason = validateCategoryName(editingName, [...categories], categoryId);
    if (reason !== null) {
      setRenameError(reason);
      return;
    }

    const action: ManageCategoryAction = { kind: 'rename', categoryId, name: editingName };
    runManageCategoryAction(
      action,
      toast,
      feedbackHooks(
        () => {
          if (editingIdRef.current === categoryId) {
            cancelEdit();
          }
        },
        (_action, error) => {
          if (editingIdRef.current === categoryId) {
            setRenameError(error.reason);
          }
        },
      ),
    );
  }

  function handleRenameSubmit(event: FormEvent<HTMLFormElement>, categoryId: string): void {
    event.preventDefault();
    submitRename(categoryId);
  }

  function handleRenameKeyDown(event: KeyboardEvent<HTMLInputElement>, categoryId: string): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitRename(categoryId);
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelEdit();
    }
  }

  function handleMove(fromIndex: number, toIndex: number): void {
    if (busyKey !== null || toIndex < 0 || toIndex >= categories.length) return;
    const ids = categories.map((category) => category.id);
    const [moved] = ids.splice(fromIndex, 1);
    if (moved === undefined) return;
    ids.splice(toIndex, 0, moved);

    runManageCategoryAction(
      { kind: 'reorder', categoryIds: ids },
      toast,
      feedbackHooks(
        () => undefined,
        () => undefined,
      ),
    );
  }

  function startDelete(categoryId: string): void {
    cancelEdit();
    setConfirmDeleteId(categoryId);
  }

  function handleConfirmDelete(categoryId: string): void {
    if (busyKey !== null) return;
    const action: ManageCategoryAction = { kind: 'delete', categoryId };
    runManageCategoryAction(
      action,
      toast,
      feedbackHooks(
        () => {
          setConfirmDeleteId((prev) => (prev === categoryId ? null : prev));
        },
        () => undefined,
      ),
    );
  }

  if (deletingCategory !== null) {
    const deleteKey = manageCategoryActionKey({
      kind: 'delete',
      categoryId: deletingCategory.id,
    });
    const isDeleting = busyKey === deleteKey;

    return (
      <div className={styles.confirmBox}>
        <p className={styles.confirmMessage}>
          {CONFIRM_LABELS.deleteCategory(deletingCategory.name)}
        </p>
        <div className={styles.confirmActions}>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmDeleteId(null)}
            disabled={busyKey !== null}
          >
            {CONFIRM_LABELS.cancel}
          </Button>
          <Button
            variant="primary"
            size="sm"
            className={styles.confirmDeleteButton}
            onClick={() => handleConfirmDelete(deletingCategory.id)}
            busy={isDeleting}
            disabled={busyKey !== null && !isDeleting}
          >
            {CONFIRM_LABELS.confirm}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <form className={styles.createForm} onSubmit={handleCreate} noValidate>
        <div className={styles.createRow}>
          <input
            type="text"
            className={styles.input}
            value={newName}
            onChange={(event) => {
              setNewName(event.target.value);
              if (createError !== null) setCreateError(null);
            }}
            placeholder={CATEGORY_LABELS.newPlaceholder}
            aria-label={CATEGORY_LABELS.newPlaceholder}
            aria-invalid={createError !== null}
            aria-describedby={createError !== null ? createErrorId : undefined}
            disabled={busyKey !== null}
          />
          <Button
            type="submit"
            variant="primary"
            size="sm"
            busy={isCreating}
            disabled={busyKey !== null && !isCreating}
          >
            {CATEGORY_LABELS.add}
          </Button>
        </div>
        {createError !== null ? (
          <p id={createErrorId} role="alert" className={styles.error}>
            {CATEGORY_LABELS.errors[createError]}
          </p>
        ) : null}
      </form>

      {categories.length === 0 ? (
        <p className={styles.empty}>{CATEGORY_LABELS.empty}</p>
      ) : (
        <ul className={styles.list}>
          {categories.map((category, index) => {
            const isEditing = editingId === category.id;
            const renameKey = manageCategoryActionKey({
              kind: 'rename',
              categoryId: category.id,
            });
            const isRenaming = busyKey === renameKey;

            return (
              <li key={category.id} className={styles.item}>
                {isEditing ? (
                  <form
                    className={styles.editForm}
                    onSubmit={(event) => handleRenameSubmit(event, category.id)}
                    noValidate
                  >
                    <div className={styles.editRow}>
                      <input
                        type="text"
                        className={styles.input}
                        value={editingName}
                        autoFocus
                        onChange={(event) => {
                          setEditingName(event.target.value);
                          if (renameError !== null) setRenameError(null);
                        }}
                        onKeyDown={(event) => handleRenameKeyDown(event, category.id)}
                        aria-label={CATEGORY_LABELS.rename}
                        aria-invalid={renameError !== null}
                        aria-describedby={renameError !== null ? renameErrorId : undefined}
                        disabled={busyKey !== null}
                      />
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        busy={isRenaming}
                        disabled={busyKey !== null && !isRenaming}
                      >
                        {CATEGORY_LABELS.save}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={cancelEdit}
                        disabled={busyKey !== null}
                      >
                        {CATEGORY_LABELS.cancel}
                      </Button>
                    </div>
                    {renameError !== null ? (
                      <p id={renameErrorId} role="alert" className={styles.error}>
                        {CATEGORY_LABELS.errors[renameError]}
                      </p>
                    ) : null}
                  </form>
                ) : (
                  <div className={styles.row}>
                    <span className={styles.name}>{category.name}</span>
                    <div className={styles.actions}>
                      <button
                        type="button"
                        className={styles.orderButton}
                        aria-label={CATEGORY_LABELS.moveUp}
                        title={CATEGORY_LABELS.moveUp}
                        aria-busy={busyKey === reorderKey}
                        disabled={index === 0 || busyKey !== null}
                        onClick={() => handleMove(index, index - 1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className={styles.orderButton}
                        aria-label={CATEGORY_LABELS.moveDown}
                        title={CATEGORY_LABELS.moveDown}
                        aria-busy={busyKey === reorderKey}
                        disabled={index === categories.length - 1 || busyKey !== null}
                        onClick={() => handleMove(index, index + 1)}
                      >
                        ↓
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEdit(category)}
                        disabled={busyKey !== null}
                      >
                        {CATEGORY_LABELS.rename}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className={styles.deleteButton}
                        onClick={() => startDelete(category.id)}
                        disabled={busyKey !== null}
                      >
                        {CATEGORY_LABELS.delete}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ManageCategoriesDialog({
  open,
  onClose,
  categories,
}: ManageCategoriesDialogProps): ReactElement {
  return (
    <Dialog open={open} onClose={onClose} title={CATEGORY_LABELS.dialogTitle}>
      <ManageCategoriesBody categories={categories} />
    </Dialog>
  );
}
